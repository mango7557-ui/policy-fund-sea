import { describe, expect, it } from "vitest";
import {
  assessRepresentativeRisk,
  validateRepresentativeRiskInput,
  type RepresentativeRiskInput,
  type RiskEvidence,
  type RiskLoan,
  type ShareSnapshot,
  type TaxExposure,
} from "../engines/representative-risk";

const verified: RiskEvidence = { source: "DOCUMENT", status: "CONFIRMED", asOfDate: "2026-12-15", reference: "masked-document" };
const base = (): RepresentativeRiskInput => ({
  entityType: "UNLISTED_CORPORATION", asOfDate: "2026-12-15", companyState: "NORMAL",
  loansReviewed: true, taxesReviewed: true, loans: [], taxes: [],
  otherRisks: { overdue: "NO", unpaidWages: "NO", unpaidSocialInsurance: "NO", suspiciousUse: "NO" },
});
const loan = (changes: Partial<RiskLoan> = {}): RiskLoan => ({
  id: "bank-loan", originalDebtId: "original-1", debtor: "CORPORATION", balanceKrw: 300_000_000,
  guaranteeStatus: "NONE", guaranteeEvidence: { ...verified }, personalCollateral: "NO",
  collateralEvidence: { ...verified }, contractMatchesDebt: "YES",
  covenant: { institution: "OTHER", applies: "NO", evidence: { ...verified } }, ...changes,
});
const snapshot = (changes: Partial<ShareSnapshot> = {}): ShareSnapshot => ({
  id: "snapshot-tax-date", referenceDate: "2026-11-01", issuedShares: 10_000,
  treasuryShares: 0, complexOwnership: "NO", evidence: { ...verified },
  shareholders: [
    { id: "self", shares: 4_000, votingShares: 4_000 },
    { id: "related", shares: 1_500, votingShares: 1_500 },
    { id: "other", shares: 4_500, votingShares: 4_500 },
  ], ...changes,
});
const tax = (changes: Partial<TaxExposure> = {}): TaxExposure => ({
  id: "national-tax", jurisdiction: "NATIONAL", legalReferenceDate: "2026-11-01",
  snapshotId: "snapshot-tax-date", subjectShareholderId: "self", relatedShareholderIds: ["related"],
  relationshipReview: "YES", dominantInfluence: "YES", substantiveRights: "YES",
  exercisedVotingShares: 4_000, amountDueKrw: 50_000_000, collectionCostsKrw: 0, corporatePaymentKrw: 0,
  evidence: { ...verified }, ...changes,
});
const taxInput = (share = snapshot(), exposure = tax()): RepresentativeRiskInput => ({ ...base(), shareSnapshots: [share], taxes: [exposure] });

describe("대표자 책임·경영위험 BZ-RISK-01", () => {
  it("QA-01: 정확히 50%는 초과 요건을 충족하지 않는다", () => {
    const share = snapshot({ shareholders: [{ id: "self", shares: 5_000, votingShares: 5_000 }, { id: "other", shares: 5_000, votingShares: 5_000 }] });
    const result = assessRepresentativeRisk(taxInput(share, tax({ relatedShareholderIds: [], exercisedVotingShares: 5_000 })));
    expect(result.taxAssessments[0]).toMatchObject({ shareRatioPct: 50, exceedsHalf: false, estimatedLimitKrw: null });
  });

  it("QA-02: 본인 40%와 확인된 관계인 15%는 55%이나 실질 요건을 생략하지 않는다", () => {
    const result = assessRepresentativeRisk(taxInput(snapshot(), tax({ dominantInfluence: "UNKNOWN" })));
    expect(result.taxAssessments[0]).toMatchObject({ shareRatioPct: 55, exceedsHalf: true, status: "PENDING", estimatedLimitKrw: null });
    expect(result.missingFields).toContain("taxes.national-tax.dominantInfluence");
  });

  it("QA-03: 무의결권 2,000주를 분모·분자에서 제외하고 본인별 한도만 계산한다", () => {
    const share = snapshot({ shareholders: [{ id: "self", shares: 3_200, votingShares: 3_200 }, { id: "related", shares: 1_200, votingShares: 1_200 }, { id: "other", shares: 5_600, votingShares: 3_600 }] });
    const result = assessRepresentativeRisk(taxInput(share, tax({ exercisedVotingShares: 3_200 })));
    expect(result.taxAssessments[0]).toMatchObject({ votingShares: 8_000, groupVotingShares: 4_400, shareRatioPct: 55, exceedsHalf: true, estimatedLimitKrw: 20_000_000 });
    const spouse = assessRepresentativeRisk(taxInput(share, tax({ subjectShareholderId: "related", relatedShareholderIds: ["self"], exercisedVotingShares: 1_200 })));
    expect(spouse.taxAssessments[0].estimatedLimitKrw).toBe(7_500_000);
  });

  it("QA-04: 지분 100%만으로 법인 대출을 개인 금융책임으로 분류하지 않는다", () => {
    const input = { ...base(), loans: [loan()], shareSnapshots: [snapshot({ shareholders: [{ id: "self", shares: 10_000, votingShares: 10_000 }] })] };
    const result = assessRepresentativeRisk(input);
    expect(result.status).toBe("LOW");
    expect(result.finance.totalRecordedDebtKrw).toBe(300_000_000);
    expect(result.findings.some(item => item.ruleId === "FIN-04")).toBe(true);
    expect(result.findings.some(item => item.domain === "FINANCE" && (item.status === "HIGH" || item.status === "CAUTION"))).toBe(false);
    expect(result).not.toHaveProperty("score");
  });

  it("QA-05: 지분이 없어도 확인된 유효 개인보증은 높음으로 표시한다", () => {
    const result = assessRepresentativeRisk({ ...base(), loans: [loan({ guaranteeStatus: "ACTIVE", guaranteeLimitKrw: 100_000_000 })], shareSnapshots: [snapshot({ shareholders: [{ id: "other", shares: 10_000, votingShares: 10_000 }] })] });
    expect(result.status).toBe("HIGH");
    expect(result.findings.find(item => item.ruleId === "FIN-02")).toMatchObject({ status: "HIGH", missingFields: [] });
    expect(result.findings.find(item => item.ruleId === "FIN-02")).not.toHaveProperty("estimateKrw");
  });

  it("QA-06: 2017년 보증을 정책 폐지만으로 해지된 것으로 처리하지 않는다", () => {
    const result = assessRepresentativeRisk({ ...base(), loans: [loan({ contractDate: "2017-03-01", guaranteeStatus: "UNKNOWN", guaranteeEvidence: undefined })] });
    expect(result.status).toBe("PENDING");
    expect(result.findings.some(item => item.ruleId === "FIN-04")).toBe(false);
    expect(result.missingFields.join()).toContain("guaranteeStatus/guaranteeEvidence");
  });

  it("QA-07: 세목 기준일 60% 스냅샷을 사용하고 현재 40%로 재판정하지 않는다", () => {
    const historical = snapshot({ referenceDate: "2026-10-02", shareholders: [{ id: "self", shares: 6_000, votingShares: 6_000 }, { id: "other", shares: 4_000, votingShares: 4_000 }] });
    const current = snapshot({ id: "current", referenceDate: "2026-12-15", shareholders: [{ id: "self", shares: 4_000, votingShares: 4_000 }, { id: "other", shares: 6_000, votingShares: 6_000 }] });
    const result = assessRepresentativeRisk({ ...taxInput(historical, tax({ legalReferenceDate: "2026-10-02", relatedShareholderIds: [], exercisedVotingShares: 6_000 })), shareSnapshots: [current, historical] });
    expect(result.taxAssessments[0]).toMatchObject({ shareRatioPct: 60, estimatedLimitKrw: 30_000_000, snapshotId: "snapshot-tax-date" });
  });

  it("QA-08: 법인재산 충당 후 부족액에 본인 권리행사 지분만 곱한다", () => {
    const result = assessRepresentativeRisk(taxInput(snapshot(), tax({ amountDueKrw: 70_000_000, collectionCostsKrw: 1_000_000, corporatePaymentKrw: 21_000_000 })));
    expect(result.taxAssessments[0]).toMatchObject({ shortfallKrw: 50_000_000, estimatedLimitKrw: 20_000_000, status: "CAUTION" });
    expect(result.disclaimer).toContain("개인책임 확정 또는 면책을 보장하지 않습니다");
  });

  it("QA-09: 확인된 중진공 약정의 6,000주 중 누적 3,000주 처분은 동의 경고", () => {
    const covenant: RiskLoan["covenant"] = { institution: "KOSME", applies: "YES", evidence: { ...verified }, signedShares: 6_000, disposedShares: 1_000, plannedDisposedShares: 2_000, leavingManagement: "NO", priorWrittenConsent: "NO" };
    const result = assessRepresentativeRisk({ ...base(), loans: [loan({ covenant })] });
    expect(result.findings.find(item => item.ruleId === "FIN-06")).toMatchObject({ status: "CAUTION", title: "사전 서면동의 확인" });
    const other = assessRepresentativeRisk({ ...base(), loans: [loan({ covenant: { ...covenant, institution: "OTHER" } })] });
    expect(other.findings.find(item => item.ruleId === "FIN-06")?.status).toBe("PENDING");
    const below = assessRepresentativeRisk({ ...base(), loans: [loan({ covenant: { ...covenant, plannedDisposedShares: 1_999 } })] });
    expect(below.findings.some(item => item.title === "사전 서면동의 확인")).toBe(false);
  });

  it("QA-10: 개인 담보는 보증 없음과 별개로 표시한다", () => {
    const result = assessRepresentativeRisk({ ...base(), loans: [loan({ personalCollateral: "YES" })] });
    expect(result.status).toBe("HIGH");
    expect(result.findings.find(item => item.ruleId === "FIN-04")?.status).toBe("LOW");
    expect(result.findings.find(item => item.ruleId === "FIN-03")?.status).toBe("HIGH");
  });

  it("미검증·불일치 개인 담보 응답은 확인된 높음으로 집계하지 않는다", () => {
    for (const changes of [
      { collateralEvidence: undefined },
      { collateralEvidence: { ...verified, source: "USER" as const, status: "UNVERIFIED" as const } },
      { contractMatchesDebt: "NO" as const },
    ]) {
      const result = assessRepresentativeRisk({ ...base(), loans: [loan({ personalCollateral: "YES", ...changes })] });
      expect(result.status).toBe("CAUTION");
      expect(result.hasUnresolvedItems).toBe(true);
      expect(result.findings.find(item => item.ruleId === "FIN-03")).toMatchObject({ status: "CAUTION", missingFields: ["loans.bank-loan.collateralEvidence"] });
    }
  });

  it("미래 계약일의 보증·담보를 현재 유효 위험 또는 없음으로 확정하지 않는다", () => {
    const future = { contractDate: "2027-01-01" };
    const risky = assessRepresentativeRisk({ ...base(), loans: [loan({ ...future, guaranteeStatus: "ACTIVE", guaranteeLimitKrw: 100_000_000, personalCollateral: "YES" })] });
    expect(risky.status).toBe("CAUTION");
    expect(risky.hasUnresolvedItems).toBe(true);
    expect(risky.findings.find(item => item.ruleId === "FIN-02")?.status).toBe("CAUTION");
    expect(risky.findings.find(item => item.ruleId === "FIN-03")?.status).toBe("CAUTION");
    expect(risky.missingFields).toContain("loans.bank-loan.contractDate");
    const none = assessRepresentativeRisk({ ...base(), loans: [loan(future)] });
    expect(none.status).toBe("PENDING");
    expect(none.findings.some(item => item.ruleId === "FIN-04")).toBe(false);
    expect(none.findings.find(item => item.ruleId === "FIN-06")?.status).toBe("PENDING");
  });

  it("개인 명의 잔액 0은 현재 중대채무 위험 대신 잔존의무를 확인한다", () => {
    const result = assessRepresentativeRisk({ ...base(), entityType: "SOLE_PROPRIETOR", loans: [loan({ debtor: "INDIVIDUAL", balanceKrw: 0 })] });
    expect(result.finance.totalRecordedDebtKrw).toBe(0);
    expect(result.status).toBe("CAUTION");
    expect(result.hasUnresolvedItems).toBe(true);
    expect(result.findings.find(item => item.ruleId === "FIN-01")).toMatchObject({ status: "CAUTION", title: "개인 명의 계약의 잔존의무 확인" });
    expect(result.missingFields.join()).toContain("remainingObligations");
    expect(result.findings.find(item => item.ruleId === "FIN-01")?.detail).toContain("잔액 0만으로 면책을 확정하지 않습니다");
  });

  it("개인 명의 잔액 누락·미래 계약은 현재 잔액이 확인된 높음과 구분한다", () => {
    for (const changes of [{ balanceKrw: undefined }, { contractDate: "2027-01-01" }]) {
      const result = assessRepresentativeRisk({ ...base(), entityType: "SOLE_PROPRIETOR", loans: [loan({ debtor: "INDIVIDUAL", ...changes })] });
      expect(result.findings.find(item => item.ruleId === "FIN-01")?.status).toBe("CAUTION");
      expect(result.hasUnresolvedItems).toBe(true);
    }
  });

  it("QA-11: 개인 명의 채무와 법인 폐업에 대한 안내를 구분한다", () => {
    const personal = assessRepresentativeRisk({ ...base(), entityType: "SOLE_PROPRIETOR", loans: [loan({ debtor: "INDIVIDUAL" })] });
    expect(personal.findings.find(item => item.ruleId === "FIN-01")?.status).toBe("HIGH");
    const closed = assessRepresentativeRisk({ ...base(), companyState: "CLOSED", loans: [loan()] });
    expect(closed.findings.find(item => item.ruleId === "MGT-02")?.detail).toContain("자동 소멸한다고 판단할 수 없습니다");
    expect(closed.finance.totalRecordedDebtKrw).toBe(300_000_000);
  });

  it("QA-12: 관계·의결권 누락은 보류하고 동일 원채무는 한 번만 합산한다", () => {
    const share = snapshot();
    share.shareholders[1].votingShares = undefined;
    const input = { ...taxInput(share, tax({ relationshipReview: "UNKNOWN" })), loans: [loan(), loan({ id: "guarantor-recourse" })] };
    const result = assessRepresentativeRisk(input);
    expect(result.taxAssessments[0]).toMatchObject({ status: "PENDING", shareRatioPct: null, estimatedLimitKrw: null });
    expect(result.finance).toEqual({ uniqueDebtCount: 1, duplicateClaimCount: 1, totalRecordedDebtKrw: 300_000_000 });
  });

  it("국세 지배적 영향력과 지방세 실질적 주주권 요건은 따로 확인한다", () => {
    const national = tax({ dominantInfluence: "YES", substantiveRights: "UNKNOWN" });
    const local = tax({ id: "local-tax", jurisdiction: "LOCAL", dominantInfluence: "YES", substantiveRights: "UNKNOWN", relationshipReview: "UNKNOWN" });
    const result = assessRepresentativeRisk({ ...taxInput(), taxes: [national, local] });
    expect(result.taxAssessments[0].estimatedLimitKrw).toBe(20_000_000);
    expect(result.taxAssessments[1].estimatedLimitKrw).toBeNull();
    expect(result.taxAssessments[1].missingFields).toContain("taxes.local-tax.substantiveRights");
    expect(result.taxAssessments[1].missingFields).toContain("taxes.local-tax.relationshipReview");
  });

  it("50%로 표시가 반올림되어도 원래 정수비교로 초과 여부를 계산한다", () => {
    const issuedShares = 9_000_000_000_000_001;
    const selfShares = 4_500_000_000_000_001;
    const share = snapshot({ issuedShares, shareholders: [{ id: "self", shares: selfShares, votingShares: selfShares }, { id: "other", shares: issuedShares - selfShares, votingShares: issuedShares - selfShares }] });
    const result = assessRepresentativeRisk(taxInput(share, tax({ relatedShareholderIds: [], exercisedVotingShares: selfShares })));
    expect(result.taxAssessments[0].shareRatioPct).toBe(50);
    expect(result.taxAssessments[0].exceedsHalf).toBe(true);
  });

  it("과거·미래 법률 버전은 현재 법령으로 확정하지 않는다", () => {
    for (const date of ["2020-01-01", "2027-01-01"]) {
      const result = assessRepresentativeRisk(taxInput(snapshot({ referenceDate: date }), tax({ legalReferenceDate: date })));
      expect(result.taxAssessments[0]).toMatchObject({ estimatedLimitKrw: null, status: "PENDING" });
      expect(result.missingFields.join()).toContain("historicalRule");
    }
  });

  it("현재 주주명부를 과거 기준일 자료로 조용히 대체하지 않는다", () => {
    const result = assessRepresentativeRisk(taxInput(snapshot({ referenceDate: "2026-12-15" })));
    expect(result.taxAssessments[0]).toMatchObject({ shareRatioPct: null, estimatedLimitKrw: null, status: "PENDING" });
    expect(result.missingFields.join()).toContain("세목 기준일 불일치");
  });

  it("자기주식·명의 다툼·주식 합계 불일치는 자동 판정을 중단한다", () => {
    for (const changes of [{ treasuryShares: 10 }, { treasuryShares: undefined }, { complexOwnership: "DISPUTED" as const }, { issuedShares: 10_001 }]) {
      const result = assessRepresentativeRisk(taxInput(snapshot(changes)));
      expect(result.taxAssessments[0]).toMatchObject({ shareRatioPct: null, estimatedLimitKrw: null, status: "PENDING" });
    }
  });

  it("USER 또는 OCR 미검증 응답은 계약 없음·면책 증빙으로 사용하지 않는다", () => {
    const selfReported: RiskEvidence = { ...verified, source: "USER", status: "UNVERIFIED" };
    const result = assessRepresentativeRisk({ ...taxInput(snapshot({ evidence: selfReported }), tax({ evidence: selfReported })), loans: [loan({ guaranteeEvidence: selfReported, collateralEvidence: selfReported })] });
    expect(result.status).toBe("PENDING");
    expect(result.taxAssessments[0]).toMatchObject({ shareRatioPct: 55, estimatedLimitKrw: null });
    expect(result.findings.some(item => item.ruleId === "FIN-04")).toBe(false);
  });

  it("확인된 높음은 유지하고 미확인 핵심항목 배지를 함께 제공한다", () => {
    const result = assessRepresentativeRisk({ ...base(), companyState: "UNKNOWN", loans: [loan({ guaranteeStatus: "ACTIVE", guaranteeLimitKrw: 100_000_000 })], taxesReviewed: undefined });
    expect(result.status).toBe("HIGH");
    expect(result.hasUnresolvedItems).toBe(true);
    expect(result.missingFields).toEqual(expect.arrayContaining(["companyState", "taxesReviewed"]));
  });

  it("전체 미입력 및 목록 누락은 0이나 낮음으로 대체하지 않는다", () => {
    const empty = assessRepresentativeRisk({ entityType: "UNKNOWN", asOfDate: "2026-12-15" });
    expect(empty.status).toBe("PENDING");
    expect(empty.finance.totalRecordedDebtKrw).toBeNull();
    const omittedLists = assessRepresentativeRisk({ ...base(), loans: undefined, taxes: undefined });
    expect(omittedLists.status).toBe("PENDING");
    expect(omittedLists.missingFields).toEqual(expect.arrayContaining(["loans", "taxes"]));
    expect(assessRepresentativeRisk(base()).status).toBe("LOW");
  });

  it("동일 원채무의 상충 잔액은 임의로 더하거나 큰 금액을 선택하지 않는다", () => {
    const result = assessRepresentativeRisk({ ...base(), loans: [loan(), loan({ id: "recourse", balanceKrw: 100_000_000 })] });
    expect(result.finance).toMatchObject({ uniqueDebtCount: 1, totalRecordedDebtKrw: null, duplicateClaimCount: 1 });
    expect(result.status).toBe("PENDING");
    expect(result.findings.some(item => item.ruleId === "FIN-08")).toBe(true);
  });

  it("문자열 숫자·음수·중복 ID·잘못된 날짜는 입력 오류로 반환한다", () => {
    const invalid = [
      { ...base(), asOfDate: "2026-02-30" },
      { ...base(), loans: [loan({ balanceKrw: -1 })] },
      { ...base(), loans: [loan({ balanceKrw: Number.NaN })] },
      { ...base(), loans: [loan({ balanceKrw: Number.MAX_SAFE_INTEGER + 1 })] },
      { ...base(), loans: [loan(), loan()] },
      { ...base(), shareSnapshots: [snapshot({ shareholders: [{ id: "self", shares: 5, votingShares: 6 }] })] },
      { ...base(), loans: [{ ...loan(), balanceKrw: "300000000" }] },
      null,
    ];
    for (const input of invalid) {
      expect(validateRepresentativeRiskInput(input).valid).toBe(false);
      expect(assessRepresentativeRisk(input as RepresentativeRiskInput).status).toBe("PENDING");
    }
  });

  it("과도한 충당액·본인 주식수와 다른 권리행사 수로 한도를 계산하지 않는다", () => {
    for (const exposure of [tax({ corporatePaymentKrw: 50_000_001 }), tax({ exercisedVotingShares: 4_001 })]) {
      expect(assessRepresentativeRisk(taxInput(snapshot(), exposure)).taxAssessments[0]).toMatchObject({ estimatedLimitKrw: null, status: "PENDING" });
    }
  });

  it("실질 요건 부인·부족액 0을 개인책임 확정액 0으로 출력하지 않는다", () => {
    for (const exposure of [tax({ dominantInfluence: "NO" }), tax({ corporatePaymentKrw: 50_000_000 })]) {
      expect(assessRepresentativeRisk(taxInput(snapshot(), exposure)).taxAssessments[0].estimatedLimitKrw).toBeNull();
    }
  });

  it("입력을 변경하지 않고 동일 입력에 같은 버전·결과를 제공한다", () => {
    const input = taxInput();
    const before = JSON.stringify(input);
    const first = assessRepresentativeRisk(input);
    expect(assessRepresentativeRisk(input)).toEqual(first);
    expect(JSON.stringify(input)).toBe(before);
    expect(first.ruleVersion).toBe("BZ-RISK-01.2026-12-15.v1");
    expect(first.sources.find(source => source.id === "KOSME_CONTRACT")?.verifiedOn).toBeNull();
    expect(first.sources.find(source => source.id === "NATIONAL_TAX_39")?.effectiveFrom).toBe("2026-10-02");
  });
});
