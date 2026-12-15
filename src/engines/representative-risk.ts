/**
 * BZ-RISK-01: deterministic pre-consultation guidance, never a liability ruling.
 * Monetary inputs are KRW safe integers. Missing values are never coerced to zero.
 * Historical tax rules outside the verified period require a separate ruleset.
 */
export const REPRESENTATIVE_RISK_RULE_VERSION = "BZ-RISK-01.2026-12-15.v1";
export const REPRESENTATIVE_RISK_DISCLAIMER = "본 결과는 입력정보와 확인된 자료에 기초한 사전 위험 안내이며, 개인책임 확정 또는 면책을 보장하지 않습니다. 약정서와 관할기관의 판단, 전문가 검토가 필요할 수 있습니다. 공식 신용점수나 기관 심사등급이 아닙니다.";
export type RiskStatus = "LOW" | "CAUTION" | "HIGH" | "PENDING";
export type RiskAnswer = "YES" | "NO" | "UNKNOWN" | "DISPUTED";
export type RiskEntityType = "SOLE_PROPRIETOR" | "UNLISTED_CORPORATION" | "OTHER" | "UNKNOWN";
export type RiskCompanyState = "NORMAL" | "SUSPENDED" | "CLOSED" | "DISSOLVED" | "LIQUIDATION" | "REHABILITATION" | "BANKRUPTCY" | "UNKNOWN";
export type TaxJurisdiction = "NATIONAL" | "LOCAL";
export const RISK_STATUS_LABELS: Record<RiskStatus, string> = { LOW: "낮음(확인 범위)", CAUTION: "주의", HIGH: "높음", PENDING: "판정 보류" };

export interface RiskEvidence {
  source: "USER" | "DOCUMENT" | "API";
  status: "CONFIRMED" | "UNVERIFIED" | "CONFLICTING";
  asOfDate: string;
  /** A masked document reference, not an account number or personal identifier. */
  reference?: string;
}
export interface RiskCovenant {
  institution: "KOSME" | "OTHER";
  applies?: RiskAnswer;
  evidence?: RiskEvidence;
  signedShares?: number | null;
  disposedShares?: number | null;
  plannedDisposedShares?: number | null;
  leavingManagement?: RiskAnswer;
  priorWrittenConsent?: RiskAnswer;
}
export interface RiskLoan {
  id: string;
  /** Bank and guarantee-agency claims on the same original debt share this ID. */
  originalDebtId: string;
  debtor: "INDIVIDUAL" | "CORPORATION" | "UNKNOWN";
  institution?: string;
  contractDate?: string;
  balanceKrw?: number | null;
  guaranteeStatus?: "ACTIVE" | "NONE" | "RELEASED" | "UNKNOWN";
  guaranteeLimitKrw?: number | null;
  guaranteeEvidence?: RiskEvidence;
  personalCollateral?: RiskAnswer;
  collateralEvidence?: RiskEvidence;
  contractMatchesDebt?: RiskAnswer;
  covenant?: RiskCovenant;
}
export interface RiskShareholder {
  id: string;
  shares: number;
  votingShares?: number | null;
}
export interface ShareSnapshot {
  id: string;
  referenceDate: string;
  issuedShares: number;
  treasuryShares?: number | null;
  complexOwnership?: RiskAnswer;
  shareholders: RiskShareholder[];
  evidence?: RiskEvidence;
}
export interface TaxExposure {
  id: string;
  jurisdiction: TaxJurisdiction;
  legalReferenceDate?: string;
  snapshotId?: string;
  subjectShareholderId?: string;
  /** Explicitly reviewed under this jurisdiction; kinship alone is not inferred. */
  relatedShareholderIds?: string[];
  relationshipReview?: RiskAnswer;
  dominantInfluence?: RiskAnswer;
  substantiveRights?: RiskAnswer;
  exercisedVotingShares?: number | null;
  amountDueKrw?: number | null;
  collectionCostsKrw?: number | null;
  corporatePaymentKrw?: number | null;
  evidence?: RiskEvidence;
}
export interface OtherRiskInput {
  overdue?: RiskAnswer;
  unpaidWages?: RiskAnswer;
  unpaidSocialInsurance?: RiskAnswer;
  suspiciousUse?: RiskAnswer;
}
export interface RepresentativeRiskInput {
  entityType: RiskEntityType;
  asOfDate: string;
  companyState?: RiskCompanyState;
  loansReviewed?: boolean;
  taxesReviewed?: boolean;
  loans?: RiskLoan[];
  shareSnapshots?: ShareSnapshot[];
  taxes?: TaxExposure[];
  otherRisks?: OtherRiskInput;
}
export interface RiskSource {
  id: string;
  title: string;
  url: string;
  verifiedOn: string | null;
  effectiveFrom: string | null;
  verifiedThrough: string | null;
  note: string;
}
export const REPRESENTATIVE_RISK_SOURCES: readonly RiskSource[] = [
  { id: "NATIONAL_TAX_39", title: "국세기본법 제39조", url: "https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1025195923", verifiedOn: "2026-12-15", effectiveFrom: "2026-10-02", verifiedThrough: "2026-12-15", note: "국세의 성립일·지배적 영향력·의결권·부족액 요건. 법률 제21987호의 확인 범위 밖은 별도 검토." },
  { id: "LOCAL_TAX_46", title: "지방세기본법 제46조", url: "https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1031546361", verifiedOn: "2026-12-15", effectiveFrom: "2026-10-02", verifiedThrough: "2026-12-15", note: "지방세의 과세기준일 등·주주권 실질 행사·의결권·부족액 요건. 법률 제22017호의 확인 범위 밖은 별도 검토." },
  { id: "FSC_GUARANTEE_2018", title: "금융위원회 2018년 공공기관 연대보증 폐지 안내", url: "https://www.fsc.go.kr/no010101/73054", verifiedOn: "2026-12-15", effectiveFrom: "2018-04-02", verifiedThrough: null, note: "당시 신규·증액분 정책 안내이며 개별 보증의 해지 증빙을 대신하지 않음." },
  { id: "KOSME_CONTRACT", title: "중진공 대출약정 변경 및 사전 승인·동의 안내", url: "https://digital.kosmes.or.kr/dh/SG/MAP/SGMAP001M2.do?lmsClCd=MG2010", verifiedOn: null, effectiveFrom: null, verifiedThrough: null, note: "공식 원문 자동 열람 미완료. 1/2 처분 경고는 해당 조항이 확인된 개별 약정에만 적용; 최신 원문·적용 여부는 기관 확인 필요." },
];

export interface RiskFinding {
  ruleId: string;
  domain: "DATA" | "FINANCE" | "TAX" | "MANAGEMENT";
  status: RiskStatus;
  title: string;
  detail: string;
  action: string;
  missingFields: string[];
  sourceIds: string[];
  loanId?: string;
  taxId?: string;
  estimateKrw?: number | null;
}
export interface TaxRiskAssessment {
  taxId: string;
  jurisdiction: TaxJurisdiction;
  legalReferenceDate: string | null;
  snapshotId: string | null;
  shareRatioPct: number | null;
  exceedsHalf: boolean | null;
  votingShares: number | null;
  groupVotingShares: number | null;
  shortfallKrw: number | null;
  estimatedLimitKrw: number | null;
  status: RiskStatus;
  missingFields: string[];
}
export interface RepresentativeRiskAssessment {
  ruleVersion: string;
  assessedAt: string;
  status: RiskStatus;
  statusLabel: string;
  hasUnresolvedItems: boolean;
  findings: RiskFinding[];
  finance: { uniqueDebtCount: number; totalRecordedDebtKrw: number | null; duplicateClaimCount: number };
  taxAssessments: TaxRiskAssessment[];
  missingFields: string[];
  actions: string[];
  disclaimer: string;
  sources: RiskSource[];
}

const answerValues = ["YES", "NO", "UNKNOWN", "DISPUTED"];
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const knownAnswer = (value: unknown) => value === "YES" || value === "NO";
const unique = (values: string[]) => [...new Set(values)];
const confirmed = (evidence: RiskEvidence | undefined, asOfDate: string) => !!evidence && evidence.status === "CONFIRMED" && evidence.source !== "USER" && isDate(evidence.asOfDate) && evidence.asOfDate <= asOfDate;

/** Reject malformed numeric/enumeration data; absent optional values stay unknown. */
export function validateRepresentativeRiskInput(input: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(input)) return { valid: false, errors: ["input: 객체가 필요합니다."] };
  const choice = (value: unknown, allowed: string[], path: string, required = false) => {
    if (value === undefined && !required) return;
    if (typeof value !== "string" || !allowed.includes(value)) errors.push(`${path}: 허용된 값을 선택해 주세요.`);
  };
  const date = (value: unknown, path: string, required = false) => {
    if (value === undefined && !required) return;
    if (!isDate(value)) errors.push(`${path}: 유효한 YYYY-MM-DD 날짜가 필요합니다.`);
  };
  const amount = (value: unknown, path: string, required = false) => {
    if ((value === undefined || value === null) && !required) return;
    if (!isAmount(value)) errors.push(`${path}: 0 이상의 안전한 정수가 필요합니다.`);
  };
  const identifier = (value: unknown, path: string, required = true) => {
    if (value === undefined && !required) return;
    if (typeof value !== "string" || !value.trim() || value.length > 120) errors.push(`${path}: 1~120자 식별자가 필요합니다.`);
  };
  const evidence = (value: unknown, path: string) => {
    if (value === undefined) return;
    if (!isRecord(value)) { errors.push(`${path}: 증빙 객체가 필요합니다.`); return; }
    choice(value.source, ["USER", "DOCUMENT", "API"], `${path}.source`, true);
    choice(value.status, ["CONFIRMED", "UNVERIFIED", "CONFLICTING"], `${path}.status`, true);
    date(value.asOfDate, `${path}.asOfDate`, true);
    if (value.reference !== undefined && (typeof value.reference !== "string" || value.reference.length > 200)) errors.push(`${path}.reference: 200자 이하 문서 참조만 허용됩니다.`);
  };
  const rows = (value: unknown, path: string, check: (row: Record<string, unknown>, path: string) => void) => {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > 200) { errors.push(`${path}: 200개 이하 배열이 필요합니다.`); return; }
    const ids = new Set<unknown>();
    value.forEach((row, index) => {
      const itemPath = `${path}[${index}]`;
      if (!isRecord(row)) { errors.push(`${itemPath}: 객체가 필요합니다.`); return; }
      identifier(row.id, `${itemPath}.id`);
      if (ids.has(row.id)) errors.push(`${itemPath}.id: 중복 식별자입니다.`);
      ids.add(row.id);
      check(row, itemPath);
    });
  };
  choice(input.entityType, ["SOLE_PROPRIETOR", "UNLISTED_CORPORATION", "OTHER", "UNKNOWN"], "entityType", true);
  date(input.asOfDate, "asOfDate", true);
  choice(input.companyState, ["NORMAL", "SUSPENDED", "CLOSED", "DISSOLVED", "LIQUIDATION", "REHABILITATION", "BANKRUPTCY", "UNKNOWN"], "companyState");
  for (const key of ["loansReviewed", "taxesReviewed"]) if (input[key] !== undefined && typeof input[key] !== "boolean") errors.push(`${key}: 참/거짓 값이 필요합니다.`);
  rows(input.loans, "loans", (loan, path) => {
    identifier(loan.originalDebtId, `${path}.originalDebtId`);
    choice(loan.debtor, ["INDIVIDUAL", "CORPORATION", "UNKNOWN"], `${path}.debtor`, true);
    choice(loan.guaranteeStatus, ["ACTIVE", "NONE", "RELEASED", "UNKNOWN"], `${path}.guaranteeStatus`);
    choice(loan.personalCollateral, answerValues, `${path}.personalCollateral`);
    choice(loan.contractMatchesDebt, answerValues, `${path}.contractMatchesDebt`);
    amount(loan.balanceKrw, `${path}.balanceKrw`);
    amount(loan.guaranteeLimitKrw, `${path}.guaranteeLimitKrw`);
    date(loan.contractDate, `${path}.contractDate`);
    evidence(loan.guaranteeEvidence, `${path}.guaranteeEvidence`);
    evidence(loan.collateralEvidence, `${path}.collateralEvidence`);
    if (loan.covenant !== undefined) {
      if (!isRecord(loan.covenant)) { errors.push(`${path}.covenant: 객체가 필요합니다.`); return; }
      const covenant = loan.covenant;
      choice(covenant.institution, ["KOSME", "OTHER"], `${path}.covenant.institution`, true);
      for (const key of ["applies", "leavingManagement", "priorWrittenConsent"]) choice(covenant[key], answerValues, `${path}.covenant.${key}`);
      for (const key of ["signedShares", "disposedShares", "plannedDisposedShares"]) amount(covenant[key], `${path}.covenant.${key}`);
      evidence(covenant.evidence, `${path}.covenant.evidence`);
    }
  });
  rows(input.shareSnapshots, "shareSnapshots", (snapshot, path) => {
    date(snapshot.referenceDate, `${path}.referenceDate`, true);
    amount(snapshot.issuedShares, `${path}.issuedShares`, true);
    amount(snapshot.treasuryShares, `${path}.treasuryShares`);
    choice(snapshot.complexOwnership, answerValues, `${path}.complexOwnership`);
    evidence(snapshot.evidence, `${path}.evidence`);
    if (!Array.isArray(snapshot.shareholders)) errors.push(`${path}.shareholders: 주주 배열이 필요합니다.`);
    rows(snapshot.shareholders, `${path}.shareholders`, (holder, holderPath) => {
      amount(holder.shares, `${holderPath}.shares`, true);
      amount(holder.votingShares, `${holderPath}.votingShares`);
      if (isAmount(holder.shares) && isAmount(holder.votingShares) && holder.votingShares > holder.shares) errors.push(`${holderPath}.votingShares: 보유주식 수를 초과합니다.`);
    });
  });
  rows(input.taxes, "taxes", (tax, path) => {
    choice(tax.jurisdiction, ["NATIONAL", "LOCAL"], `${path}.jurisdiction`, true);
    date(tax.legalReferenceDate, `${path}.legalReferenceDate`);
    for (const key of ["snapshotId", "subjectShareholderId"]) identifier(tax[key], `${path}.${key}`, false);
    for (const key of ["relationshipReview", "dominantInfluence", "substantiveRights"]) choice(tax[key], answerValues, `${path}.${key}`);
    for (const key of ["exercisedVotingShares", "amountDueKrw", "collectionCostsKrw", "corporatePaymentKrw"]) amount(tax[key], `${path}.${key}`);
    evidence(tax.evidence, `${path}.evidence`);
    if (tax.relatedShareholderIds !== undefined) {
      if (!Array.isArray(tax.relatedShareholderIds) || tax.relatedShareholderIds.length > 200) errors.push(`${path}.relatedShareholderIds: 200개 이하 식별자 배열이 필요합니다.`);
      else { tax.relatedShareholderIds.forEach((id, index) => identifier(id, `${path}.relatedShareholderIds[${index}]`)); if (new Set(tax.relatedShareholderIds).size !== tax.relatedShareholderIds.length) errors.push(`${path}.relatedShareholderIds: 중복 식별자입니다.`); }
    }
  });
  if (input.otherRisks !== undefined) {
    if (!isRecord(input.otherRisks)) errors.push("otherRisks: 객체가 필요합니다.");
    else for (const key of ["overdue", "unpaidWages", "unpaidSocialInsurance", "suspiciousUse"]) choice(input.otherRisks[key], answerValues, `otherRisks.${key}`);
  }
  return { valid: errors.length === 0, errors };
}

function assessTax(tax: TaxExposure, input: RepresentativeRiskInput): TaxRiskAssessment {
  const path = `taxes.${tax.id}`;
  const missing: string[] = [];
  const result: TaxRiskAssessment = { taxId: tax.id, jurisdiction: tax.jurisdiction, legalReferenceDate: tax.legalReferenceDate ?? null, snapshotId: tax.snapshotId ?? null, shareRatioPct: null, exceedsHalf: null, votingShares: null, groupVotingShares: null, shortfallKrw: null, estimatedLimitKrw: null, status: "PENDING", missingFields: missing };
  if (input.entityType !== "UNLISTED_CORPORATION") missing.push("entityType: 비상장 주식회사 외 유형 별도 검토");
  if (!tax.legalReferenceDate) missing.push(`${path}.legalReferenceDate`);
  else if (tax.legalReferenceDate < "2026-10-02" || tax.legalReferenceDate > "2026-12-15" || tax.legalReferenceDate > input.asOfDate || input.asOfDate > "2026-12-15") missing.push(`${path}.historicalRule: 해당 기준일의 법령 버전 검토`);
  if (!confirmed(tax.evidence, input.asOfDate)) missing.push(`${path}.evidence`);
  if (tax.relationshipReview !== "YES") missing.push(`${path}.relationshipReview`);
  if (!Array.isArray(tax.relatedShareholderIds)) missing.push(`${path}.relatedShareholderIds`);
  const snapshot = (input.shareSnapshots ?? []).find(item => item.id === tax.snapshotId);
  let subject: RiskShareholder | undefined;
  if (!snapshot) missing.push(`${path}.snapshotId`);
  else {
    const snapshotPath = `shareSnapshots.${snapshot.id}`;
    if (snapshot.referenceDate !== tax.legalReferenceDate || snapshot.referenceDate > input.asOfDate) missing.push(`${snapshotPath}.referenceDate: 세목 기준일 불일치`);
    if (!confirmed(snapshot.evidence, input.asOfDate)) missing.push(`${snapshotPath}.evidence`);
    if (snapshot.treasuryShares !== 0) missing.push(`${snapshotPath}.treasuryShares: 자기주식 확인·전문가 검토`);
    if (snapshot.complexOwnership !== "NO") missing.push(`${snapshotPath}.complexOwnership: 명의·의결권 다툼 확인`);
    const total = snapshot.shareholders.reduce((sum, holder) => sum + BigInt(holder.shares), BigInt(0));
    const shareDataValid = total === BigInt(snapshot.issuedShares) && snapshot.shareholders.every(holder => isAmount(holder.votingShares));
    if (total !== BigInt(snapshot.issuedShares)) missing.push(`${snapshotPath}.shareholders: 발행주식 합계 불일치`);
    if (!snapshot.shareholders.every(holder => isAmount(holder.votingShares))) missing.push(`${snapshotPath}.votingShares`);
    subject = snapshot.shareholders.find(holder => holder.id === tax.subjectShareholderId);
    if (!subject) missing.push(`${path}.subjectShareholderId`);
    const memberIds = unique([...(tax.relatedShareholderIds ?? []), ...(tax.subjectShareholderId ? [tax.subjectShareholderId] : [])]);
    const allMembersFound = memberIds.every(id => snapshot.shareholders.some(holder => holder.id === id));
    if (!allMembersFound) missing.push(`${path}.relatedShareholderIds: 주주명부에 없는 관계인`);
    if (shareDataValid) {
      const voting = snapshot.shareholders.reduce((sum, holder) => sum + BigInt(holder.votingShares!), BigInt(0));
      if (voting === BigInt(0)) missing.push(`${snapshotPath}.votingShares: 의결권 분모 0`);
      else if (subject && allMembersFound && Array.isArray(tax.relatedShareholderIds) && tax.relationshipReview === "YES" && snapshot.referenceDate === tax.legalReferenceDate && snapshot.treasuryShares === 0 && snapshot.complexOwnership === "NO") {
        const group = snapshot.shareholders.filter(holder => memberIds.includes(holder.id)).reduce((sum, holder) => sum + BigInt(holder.votingShares!), BigInt(0));
        result.votingShares = Number(voting);
        result.groupVotingShares = Number(group);
        result.shareRatioPct = Number(group * BigInt(10000) / voting) / 100;
        result.exceedsHalf = group * BigInt(2) > voting;
      }
    }
  }
  for (const key of ["amountDueKrw", "collectionCostsKrw", "corporatePaymentKrw"] as const) if (!isAmount(tax[key])) missing.push(`${path}.${key}`);
  if (isAmount(tax.amountDueKrw) && isAmount(tax.collectionCostsKrw) && isAmount(tax.corporatePaymentKrw)) {
    const payable = BigInt(tax.amountDueKrw) + BigInt(tax.collectionCostsKrw);
    if (payable > BigInt(Number.MAX_SAFE_INTEGER)) missing.push(`${path}.amountDueKrw: 합계 범위 초과`);
    else if (BigInt(tax.corporatePaymentKrw) > payable) missing.push(`${path}.corporatePaymentKrw: 법정 징수금 초과 충당액`);
    else result.shortfallKrw = Number(payable - BigInt(tax.corporatePaymentKrw));
  }
  const substantiveField = tax.jurisdiction === "NATIONAL" ? "dominantInfluence" : "substantiveRights";
  if (!knownAnswer(tax[substantiveField])) missing.push(`${path}.${substantiveField}`);
  if (!isAmount(tax.exercisedVotingShares)) missing.push(`${path}.exercisedVotingShares`);
  else if (subject && isAmount(subject.votingShares) && tax.exercisedVotingShares > subject.votingShares) missing.push(`${path}.exercisedVotingShares: 본인 의결권 보유 수 초과`);
  if (missing.length === 0 && result.exceedsHalf !== null && result.shortfallKrw !== null && result.votingShares !== null) {
    if (!result.exceedsHalf || tax[substantiveField] === "NO" || result.shortfallKrw === 0) {
      result.status = result.exceedsHalf || (tax.amountDueKrw ?? 0) > 0 ? "CAUTION" : "LOW";
      // null means there is no conditional liability estimate, not an exemption ruling.
    } else {
      result.status = "CAUTION";
      // Display-only floor to KRW. Statutory rounding/application remains expert review.
      result.estimatedLimitKrw = Number(BigInt(result.shortfallKrw) * BigInt(tax.exercisedVotingShares!) / BigInt(result.votingShares));
    }
  }
  return result;
}

export function assessRepresentativeRisk(input: RepresentativeRiskInput): RepresentativeRiskAssessment {
  const findings: RiskFinding[] = [];
  const taxAssessments: TaxRiskAssessment[] = [];
  const finance: RepresentativeRiskAssessment["finance"] = { uniqueDebtCount: 0, totalRecordedDebtKrw: null, duplicateClaimCount: 0 };
  const add = (finding: RiskFinding) => findings.push(finding);
  const pending = (domain: RiskFinding["domain"], ruleId: string, title: string, missingFields: string[], extra: Partial<RiskFinding> = {}) => add({ domain, ruleId, status: "PENDING", title, detail: "입력 누락·자료 미확인·적용 범위 확인이 필요합니다. 위험이 없는 것으로 처리하지 않습니다.", action: "표시된 자료를 보완하고 해당 계약기관 또는 전문가에게 확인하세요.", missingFields, sourceIds: [], ...extra });
  const finish = (): RepresentativeRiskAssessment => {
    const missingFields = unique(findings.flatMap(finding => finding.missingFields));
    const hasUnresolvedItems = missingFields.length > 0 || findings.some(finding => finding.status === "PENDING");
    const status: RiskStatus = findings.some(finding => finding.status === "HIGH") ? "HIGH" : findings.some(finding => finding.status === "CAUTION") ? "CAUTION" : hasUnresolvedItems || !findings.length ? "PENDING" : "LOW";
    return { ruleVersion: REPRESENTATIVE_RISK_RULE_VERSION, assessedAt: typeof input?.asOfDate === "string" ? input.asOfDate : "", status, statusLabel: RISK_STATUS_LABELS[status], hasUnresolvedItems, findings, finance, taxAssessments, missingFields, actions: unique(findings.filter(finding => finding.status !== "LOW").map(finding => finding.action)), disclaimer: REPRESENTATIVE_RISK_DISCLAIMER, sources: REPRESENTATIVE_RISK_SOURCES.map(source => ({ ...source })) };
  };
  const validation = validateRepresentativeRiskInput(input);
  if (!validation.valid) { pending("DATA", "DATA-01", "입력값 검증 필요", validation.errors); return finish(); }
  if (input.entityType === "UNKNOWN" || input.entityType === "OTHER") pending("DATA", "DATA-02", "기업 형태 및 적용 법령 확인", ["entityType"]);
  if (!input.companyState || input.companyState === "UNKNOWN") pending("MANAGEMENT", "MGT-01", "사업 상태 확인 필요", ["companyState"]);
  else if (input.companyState !== "NORMAL") add({ ruleId: "MGT-02", domain: "MANAGEMENT", status: "CAUTION", title: "사업정리·채무 확인", detail: "휴업·폐업 신고만으로 법인 채무나 계약의무가 자동 소멸한다고 판단할 수 없습니다. 해산·청산·회생·파산은 각각 절차와 책임 검토가 필요합니다.", action: "잔존 채무·개인보증·세금을 구분해 정리하고 필요 시 법률·세무 상담을 받으세요.", missingFields: [], sourceIds: [] });

  const loans = input.loans ?? [];
  if (input.loansReviewed !== true) pending("FINANCE", "FIN-05", "대출·보증·담보 목록 확인 필요", ["loansReviewed"]);
  if (input.loans === undefined) pending("FINANCE", "FIN-05", "금융채무 목록 미입력", ["loans"]);
  if (input.loans?.length === 0 && input.loansReviewed === true) add({ ruleId: "FIN-00", domain: "FINANCE", status: "LOW", title: "입력된 금융채무 없음", detail: "검토 완료로 표시한 목록에 금융채무가 없습니다. 입력 범위 밖의 채무까지 면책된다는 의미는 아닙니다.", action: "새 채무·보증·담보 발생 시 목록을 갱신하세요.", missingFields: [], sourceIds: [] });
  const debtGroups = new Map<string, RiskLoan[]>();
  loans.forEach(loan => debtGroups.set(loan.originalDebtId, [...(debtGroups.get(loan.originalDebtId) ?? []), loan]));
  finance.uniqueDebtCount = debtGroups.size;
  finance.duplicateClaimCount = loans.length - debtGroups.size;
  let totalDebt = BigInt(0);
  let debtTotalComplete = input.loansReviewed === true && input.loans !== undefined;
  for (const [debtId, claims] of debtGroups) {
    const balances = claims.map(claim => claim.balanceKrw);
    const consistentBalance = balances.every(value => isAmount(value) && value === balances[0]);
    const consistentDebtor = claims.every(claim => claim.debtor === claims[0].debtor);
    if (!consistentBalance || !consistentDebtor) { debtTotalComplete = false; pending("FINANCE", "FIN-08", "동일 원채무 잔액·채무자 확인", [`loans.originalDebtId.${debtId}: 잔액 누락 또는 자료 불일치`]); }
    else totalDebt += BigInt(balances[0]!);
  }
  if (totalDebt > BigInt(Number.MAX_SAFE_INTEGER)) { debtTotalComplete = false; pending("FINANCE", "DATA-01", "채무 합계 범위 확인", ["loans.balanceKrw: 합계 범위 초과"]); }
  finance.totalRecordedDebtKrw = debtTotalComplete ? Number(totalDebt) : null;

  for (const loan of loans) {
    const path = `loans.${loan.id}`;
    const matching = loan.contractMatchesDebt === "YES";
    const contractCurrent = !loan.contractDate || loan.contractDate <= input.asOfDate;
    const matchingCurrentContract = matching && contractCurrent;
    if (!matching) pending("FINANCE", "FIN-05", "채무와 약정 일치 확인", [`${path}.contractMatchesDebt`], { loanId: loan.id });
    if (!contractCurrent) pending("FINANCE", "FIN-05", "계약 기준일 확인", [`${path}.contractDate`], { loanId: loan.id });
    if (loan.debtor === "INDIVIDUAL") {
      const hasCurrentBalance = isAmount(loan.balanceKrw) && loan.balanceKrw > 0 && contractCurrent;
      add({ ruleId: "FIN-01", domain: "FINANCE", status: hasCurrentBalance ? "HIGH" : "CAUTION", title: loan.balanceKrw === 0 ? "개인 명의 계약의 잔존의무 확인" : hasCurrentBalance ? "개인 명의 사업채무" : "개인 명의 채무의 현재 잔액 확인", detail: loan.balanceKrw === 0 ? "입력된 대출잔액은 0원입니다. 현재 상환잔액이 있다는 의미로 분류하지 않으며, 미정산 이자·비용·계속적 거래약정 등 남은 의무와 계약 종료 여부를 확인해야 합니다. 잔액 0만으로 면책을 확정하지 않습니다." : "개인 명의 채무는 법인대표자 연대보증 면제 여부와 별도로 검토해야 합니다. 진단일 현재의 채무와 잔액을 확인하세요.", action: loan.balanceKrw === 0 ? "기관의 완제·계약종료 자료와 미정산 이자·비용 등 잔존의무를 확인하세요." : "채무자·현재 잔액·상환조건과 개인 자산에 미치는 영향을 확인하세요.", missingFields: [...(loan.balanceKrw === 0 ? [`${path}.remainingObligations: 완제·계약종료 및 미정산 의무 확인`] : isAmount(loan.balanceKrw) ? [] : [`${path}.balanceKrw`]), ...(!contractCurrent ? [`${path}.contractDate`] : [])], sourceIds: ["FSC_GUARANTEE_2018"], loanId: loan.id });
    }
    else if (loan.debtor === "UNKNOWN") pending("FINANCE", "FIN-05", "실제 채무자 확인", [`${path}.debtor`], { loanId: loan.id });
    if (loan.guaranteeStatus === "ACTIVE") {
      const verified = matchingCurrentContract && confirmed(loan.guaranteeEvidence, input.asOfDate);
      add({ ruleId: "FIN-02", domain: "FINANCE", status: verified ? "HIGH" : "CAUTION", title: verified ? "계약상 개인보증 책임 가능성" : "개인보증 응답의 약정 확인 필요", detail: "개인보증은 지분율과 별개입니다. 보증의 유효성·한도·기간·범위를 확인해야 하며 대출잔액 전액을 개인책임으로 확정하지 않습니다.", action: "보증약정과 변경·해지 내역을 해당 기관에서 확인하세요.", missingFields: [...(verified ? [] : [`${path}.guaranteeEvidence`]), ...(isAmount(loan.guaranteeLimitKrw) ? [] : [`${path}.guaranteeLimitKrw`])], sourceIds: ["FSC_GUARANTEE_2018"], loanId: loan.id });
    } else if ((loan.guaranteeStatus === "NONE" || loan.guaranteeStatus === "RELEASED") && matchingCurrentContract && confirmed(loan.guaranteeEvidence, input.asOfDate)) add({ ruleId: "FIN-04", domain: "FINANCE", status: "LOW", title: "확인된 계약상 개인보증 위험 미확인", detail: "검토된 약정·해지 자료 범위에서 개인보증 책임이 확인되지 않았습니다. 지분율만으로 법인 금융채무를 개인에게 귀속하지 않으며 담보·세금·별도 위법행위는 따로 검토합니다.", action: "확인한 약정과 보증 해지 자료를 보관하세요.", missingFields: [], sourceIds: ["FSC_GUARANTEE_2018"], loanId: loan.id });
    else pending("FINANCE", "FIN-05", "개인보증 상태 판정 보류", [`${path}.guaranteeStatus/guaranteeEvidence`], { loanId: loan.id, sourceIds: ["FSC_GUARANTEE_2018"], detail: "2018년 정책이나 기관명·대출일만으로 기존 보증 해지를 추정하지 않습니다. 보증 없음·해지는 해당 계약의 확인된 증빙이 필요합니다." });
    if (loan.personalCollateral === "YES") {
      const verified = matchingCurrentContract && confirmed(loan.collateralEvidence, input.asOfDate);
      add({ ruleId: "FIN-03", domain: "FINANCE", status: verified ? "HIGH" : "CAUTION", title: verified ? "개인 담보재산 위험" : "개인 담보 응답의 계약 확인 필요", detail: "개인보증 유무와 별도로 담보 제공 재산에 위험이 있을 수 있습니다. 담보가액을 개인의 일반 채무책임과 합산하지 않습니다.", action: "담보계약·등기·채권최고액·피담보채무 범위를 확인하세요.", missingFields: verified ? [] : [`${path}.collateralEvidence`], sourceIds: [], loanId: loan.id });
    }
    else if (loan.personalCollateral !== "NO" || !confirmed(loan.collateralEvidence, input.asOfDate) || !matchingCurrentContract) pending("FINANCE", "FIN-03", "개인 담보 제공 여부 확인", [`${path}.personalCollateral/collateralEvidence`], { loanId: loan.id });
    if (!loan.covenant) pending("FINANCE", "FIN-06", "기관별 경영 약정 유무 확인", [`${path}.covenant`], { loanId: loan.id });
    if (loan.covenant) {
      const covenant = loan.covenant;
      const covenantPath = `${path}.covenant`;
      if (covenant.applies === "NO" && confirmed(covenant.evidence, input.asOfDate) && matchingCurrentContract) continue;
      if (covenant.institution !== "KOSME" || covenant.applies !== "YES" || !confirmed(covenant.evidence, input.asOfDate) || !matchingCurrentContract) { pending("FINANCE", "FIN-06", "기관별 경영 약정 확인", [covenantPath], { loanId: loan.id, sourceIds: ["KOSME_CONTRACT"] }); continue; }
      const shareInputsKnown = isAmount(covenant.signedShares) && covenant.signedShares > 0 && isAmount(covenant.disposedShares) && isAmount(covenant.plannedDisposedShares);
      const atLeastHalf = shareInputsKnown && (BigInt(covenant.disposedShares!) + BigInt(covenant.plannedDisposedShares!)) * BigInt(2) >= BigInt(covenant.signedShares!);
      if (atLeastHalf || covenant.leavingManagement === "YES") add({ ruleId: "FIN-06", domain: "FINANCE", status: "CAUTION", title: "사전 서면동의 확인", detail: "확인된 중진공 약정을 전제로 경영 탈퇴 또는 체결 당시 보유주식의 1/2 이상 누적 처분 조건에 해당할 수 있습니다. 증자·감자·주식분할 및 다른 기관 약정은 별도 검토합니다.", action: covenant.priorWrittenConsent === "YES" ? "서면동의의 대상·범위·유효성을 기관과 확인하세요." : "주식 처분·경영 탈퇴 전에 해당 기관의 사전 서면동의 필요 여부를 확인하세요.", missingFields: knownAnswer(covenant.priorWrittenConsent) ? [] : [`${covenantPath}.priorWrittenConsent`], sourceIds: ["KOSME_CONTRACT"], loanId: loan.id });
      else if (!shareInputsKnown || !knownAnswer(covenant.leavingManagement)) pending("FINANCE", "FIN-06", "약정 체결 당시 주식·처분 이력 확인", [covenantPath], { loanId: loan.id, sourceIds: ["KOSME_CONTRACT"] });
    }
  }

  if (input.taxesReviewed !== true) pending("TAX", "TAX-07", "세금 자료 확인 필요", ["taxesReviewed"]);
  if (input.taxes === undefined) pending("TAX", "TAX-07", "세목 목록 미입력", ["taxes"]);
  if (input.taxes?.length === 0 && input.taxesReviewed === true) add({ ruleId: "TAX-00", domain: "TAX", status: "LOW", title: "입력된 체납·검토 세목 없음", detail: "입력 범위에 검토할 세목이 없습니다. 납세증명과 관할기관 자료를 기준으로 갱신하세요.", action: "세금·징수비·법인재산 충당 자료를 확인하세요.", missingFields: [], sourceIds: [] });
  for (const tax of input.taxes ?? []) {
    const assessment = assessTax(tax, input);
    taxAssessments.push(assessment);
    const sourceIds = [tax.jurisdiction === "NATIONAL" ? "NATIONAL_TAX_39" : "LOCAL_TAX_46"];
    add({ ruleId: assessment.status === "PENDING" ? "TAX-07" : assessment.estimatedLimitKrw !== null ? "TAX-06" : "TAX-04", domain: "TAX", status: assessment.status, title: assessment.status === "PENDING" ? "제2차 납세의무 자료 확인 필요" : assessment.exceedsHalf ? "과점주주 지분 요건 검토" : "지분 50% 초과 요건 미충족(입력 범위)", detail: tax.jurisdiction === "NATIONAL" ? "국세는 납세의무 성립일의 지분·특수관계·경영에 대한 지배적 영향력을 별도로 확인합니다. 추정 한도는 부족액과 본인 권리행사 주식 수에 따른 조건부 계산이며 개인책임 확정액이 아닙니다." : "지방세는 해당 세목의 과세기준일·납세의무성립일 또는 납기개시일과 주주권의 실질적 행사를 확인합니다. 국세와 별도 판단하며 간주취득세 계산을 포함하지 않습니다.", action: "해당 기준일의 주주명부·법별 특수관계·실질 요건·징수금 부족액을 세무 전문가에게 확인하세요. 추정액의 원 미만 버림은 화면 표시용입니다.", missingFields: assessment.missingFields, sourceIds, taxId: tax.id, estimateKrw: assessment.estimatedLimitKrw });
  }
  const otherLabels: Record<keyof OtherRiskInput, string> = { overdue: "연체", unpaidWages: "임금·퇴직금 체납", unpaidSocialInsurance: "4대보험 체납", suspiciousUse: "용도 외 사용·허위자료 등 위반 의심" };
  for (const key of Object.keys(otherLabels) as (keyof OtherRiskInput)[]) {
    const answer = input.otherRisks?.[key];
    if (!knownAnswer(answer)) pending("MANAGEMENT", "MGT-03", `${otherLabels[key]} 확인 필요`, [`otherRisks.${key}`]);
    else if (answer === "YES") add({ ruleId: key === "suspiciousUse" ? "FIN-07" : "MGT-03", domain: "MANAGEMENT", status: key === "suspiciousUse" ? "HIGH" : "CAUTION", title: `${otherLabels[key]} 검토`, detail: "법인의 부담과 대표자에게 별도로 성립할 수 있는 책임을 구분해야 합니다. 응답만으로 위법행위나 개인 전액 책임을 확정하지 않습니다.", action: key === "unpaidWages" || key === "unpaidSocialInsurance" ? "체납 내역과 지급 계획을 확인하고 노무·세무·법률 상담을 받으세요." : "원인과 관련 자료를 정리해 해당 기관 또는 법률 전문가에게 확인하세요.", missingFields: [], sourceIds: [] });
  }
  return finish();
}
