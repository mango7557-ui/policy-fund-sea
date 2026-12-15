"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  assessRepresentativeRisk,
  validateRepresentativeRiskInput,
  RISK_STATUS_LABELS,
  type RepresentativeRiskAssessment,
  type RepresentativeRiskInput,
  type RiskAnswer,
  type RiskCompanyState,
  type RiskEntityType,
  type RiskEvidence,
  type RiskFinding,
  type RiskLoan,
  type ShareSnapshot,
  type TaxExposure,
  type TaxJurisdiction,
} from "../engines/representative-risk";
import { koreaDate } from "../engines/notices";

export type ResponsibilityRiskCheckProps = {
  onAssessment?: (result: RepresentativeRiskAssessment | null) => void;
};

type TaxForm = { date: string; relationship: RiskAnswer; substance: RiskAnswer; amount: string; costs: string; payment: string };
type FormState = {
  entity: RiskEntityType;
  companyState: RiskCompanyState;
  asOf: string;
  loanExists: RiskAnswer;
  debtor: RiskLoan["debtor"];
  balance: string;
  guarantee: NonNullable<RiskLoan["guaranteeStatus"]>;
  collateral: RiskAnswer;
  ordinaryShares: RiskAnswer;
  shareDate: string;
  issued: string;
  self: string;
  related: string;
  others: string;
  national: TaxForm;
  local: TaxForm;
  overdue: RiskAnswer;
  wages: RiskAnswer;
  insurance: RiskAnswer;
  misuse: RiskAnswer;
};

const emptyTax = (): TaxForm => ({ date: "", relationship: "UNKNOWN", substance: "UNKNOWN", amount: "", costs: "", payment: "" });
const initialForm = (asOf = ""): FormState => ({
  entity: "UNKNOWN", companyState: "UNKNOWN", asOf, loanExists: "UNKNOWN", debtor: "UNKNOWN",
  balance: "", guarantee: "UNKNOWN", collateral: "UNKNOWN", ordinaryShares: "UNKNOWN", shareDate: "",
  issued: "", self: "", related: "", others: "", national: emptyTax(), local: emptyTax(),
  overdue: "UNKNOWN", wages: "UNKNOWN", insurance: "UNKNOWN", misuse: "UNKNOWN",
});
const numeric = (value: string): number | null => value.trim() === "" ? null : Number(value);
const choiceLabels: [RiskAnswer, string][] = [["UNKNOWN", "모르겠어요"], ["YES", "예"], ["NO", "아니요"]];

/** Only user responses are submitted to the local rule engine. Never upgrade evidence. */
function assessmentInput(form: FormState): RepresentativeRiskInput {
  const evidence: RiskEvidence = { source: "USER", status: "UNVERIFIED", asOfDate: form.asOf };
  const input: RepresentativeRiskInput = {
    entityType: form.entity, asOfDate: form.asOf, companyState: form.companyState,
    loansReviewed: form.loanExists === "NO", taxesReviewed: false,
    loans: form.loanExists === "NO" ? [] : form.loanExists === "YES" ? [{
      id: "sample-loan", originalDebtId: "sample-debt", debtor: form.debtor,
      balanceKrw: numeric(form.balance), guaranteeStatus: form.guarantee,
      guaranteeEvidence: evidence, personalCollateral: form.collateral, collateralEvidence: evidence,
      contractMatchesDebt: "UNKNOWN",
    }] : undefined,
    otherRisks: { overdue: form.overdue, unpaidWages: form.wages, unpaidSocialInsurance: form.insurance, suspiciousUse: form.misuse },
  };
  if (form.entity !== "UNLISTED_CORPORATION") return input;

  const sharesComplete = [form.issued, form.self, form.related, form.others].every(value => value.trim() !== "");
  let snapshot: ShareSnapshot | undefined;
  if (form.ordinaryShares === "YES" && sharesComplete && form.shareDate) {
    snapshot = {
      id: "simple-share-snapshot", referenceDate: form.shareDate, issuedShares: Number(form.issued),
      treasuryShares: 0, complexOwnership: "NO", evidence,
      shareholders: [
        { id: "self", shares: Number(form.self), votingShares: Number(form.self) },
        { id: "related-group", shares: Number(form.related), votingShares: Number(form.related) },
        { id: "other-group", shares: Number(form.others), votingShares: Number(form.others) },
      ],
    };
    input.shareSnapshots = [snapshot];
  }
  const tax = (jurisdiction: TaxJurisdiction, values: TaxForm): TaxExposure => ({
    id: jurisdiction === "NATIONAL" ? "national-tax" : "local-tax", jurisdiction,
    legalReferenceDate: values.date || undefined,
    snapshotId: snapshot?.id, subjectShareholderId: "self", relatedShareholderIds: ["related-group"],
    relationshipReview: values.relationship,
    dominantInfluence: jurisdiction === "NATIONAL" ? values.substance : "UNKNOWN",
    substantiveRights: jurisdiction === "LOCAL" ? values.substance : "UNKNOWN",
    // This simplified screen has no evidence of the number of shares actually exercised.
    exercisedVotingShares: null,
    amountDueKrw: numeric(values.amount), collectionCostsKrw: numeric(values.costs), corporatePaymentKrw: numeric(values.payment),
    evidence,
  });
  input.taxes = [tax("NATIONAL", form.national), tax("LOCAL", form.local)];
  return input;
}

const missingLabels: [string, string][] = [
  ["entityType", "사업자 유형과 적용 대상"], ["companyState", "현재 사업 상태"],
  ["loansReviewed", "전체 대출·보증·담보 목록"], ["taxesReviewed", "세금 자료와 검토할 세목 목록"],
  ["contractMatchesDebt", "대출과 약정서의 일치 여부"], ["contractDate", "계약 체결일"],
  ["guaranteeStatus/guaranteeEvidence", "개인보증 유무·해지 여부를 확인할 약정서"],
  ["guaranteeEvidence", "개인보증 약정서와 변경·해지 자료"], ["guaranteeLimitKrw", "보증 범위와 한도"],
  ["personalCollateral/collateralEvidence", "개인 담보 제공 여부와 계약 자료"], ["collateralEvidence", "개인 담보계약·등기 자료"],
  ["covenant", "기관별 책임경영 약정과 사전동의 조건"], ["debtor", "실제 채무자"],
  ["historicalRule", "해당 기준일에 적용되는 법령"], ["legalReferenceDate", "세목별 법정 기준일"],
  ["relationshipReview", "국세·지방세 각각의 특수관계인 범위"], ["relatedShareholderIds", "기준일 주주명부와 관계인 범위"],
  ["snapshotId", "같은 기준일의 주주명부와 주식 수"], ["subjectShareholderId", "진단 대상 주주의 주식 수"],
  ["referenceDate", "세금 기준일과 주주명부 기준일 일치 여부"], ["treasuryShares", "자기주식 보유 여부"],
  ["complexOwnership", "명의·의결권·소유권 다툼 여부"], ["shareholders", "발행주식과 주주별 주식 합계"],
  ["votingShares", "의결권이 있는 주식 수"], ["issuedShares", "총발행주식 수"],
  ["amountDueKrw", "해당 세금의 체납액"], ["collectionCostsKrw", "징수비"], ["corporatePaymentKrw", "법인재산으로 충당할 금액"],
  ["dominantInfluence", "국세의 지배적 경영 영향력 요건"], ["substantiveRights", "지방세의 주주권 실질 행사 요건"],
  ["exercisedVotingShares", "본인이 실질적으로 권리를 행사하는 주식 수"],
  ["unpaidWages", "임금·퇴직금 체납 여부"], ["unpaidSocialInsurance", "4대보험 체납 여부"],
  ["suspiciousUse", "용도 외 사용·허위자료 등의 사실관계"], ["overdue", "연체 여부"],
  ["balanceKrw", "대출 잔액"], ["originalDebtId", "은행·보증기관 채권이 같은 원채무인지와 잔액"],
  ["asOfDate", "진단 기준일"], ["evidence", "해당 항목의 증빙 확인"],
];

function missingLabel(value: string): string {
  const prefix = value.includes("national-tax") ? "국세 · " : value.includes("local-tax") ? "지방세 · " : value.includes("shareSnapshots") ? "주주 자료 · " : "";
  const found = missingLabels.find(([key]) => value.includes(key));
  return prefix + (found?.[1] || "입력 자료의 값과 기준일 확인");
}
const uniqueMissing = (values: string[]) => [...new Set(values.map(missingLabel))];
const money = (value: number | null) => value === null ? "자료 확인 필요" : `${value.toLocaleString("ko-KR")}원`;

function assessmentText(result: RepresentativeRiskAssessment): string {
  return [
    "바른자금 · 대표자 책임·경영위험 간편 확인", `진단일 ${result.assessedAt} · ${result.statusLabel}`,
    "사용자 응답 기준 · 증빙 미검증 · 자동 저장하지 않은 결과", result.disclaimer,
    ...result.taxAssessments.flatMap(tax => [
      tax.jurisdiction === "NATIONAL" ? "국세 간편 입력" : "지방세 간편 입력",
      `법정 기준일 ${tax.legalReferenceDate || "모름"}`,
      `입력 그룹 지분비율 ${tax.shareRatioPct === null ? "계산 보류" : `${tax.shareRatioPct}%`}`,
      `법인재산 충당 후 부족액 ${money(tax.shortfallKrw)}`,
      `조건부 추정 납세한도 ${money(tax.estimatedLimitKrw)}`,
    ]),
    ...result.findings.map(finding => `${RISK_STATUS_LABELS[finding.status]} · ${finding.title}\n${finding.detail}\n다음 행동: ${finding.action}\n근거 ${finding.ruleId}`),
    "추가 확인 자료", ...uniqueMissing(result.missingFields), "다음 행동", ...result.actions,
    `진단 기준 버전 ${result.ruleVersion}`, "출처", ...result.sources.map(source => `${source.title}\n${source.url}\n${source.note}`),
  ].join("\n\n");
}

function FindingList({ findings }: { findings: RiskFinding[] }) {
  if (!findings.length) return <p>이 영역은 아직 입력하지 않았습니다.</p>;
  return <ul className="risk-findings">{findings.map((finding, index) => <li key={`${finding.ruleId}-${finding.loanId || finding.taxId || index}`}>
    <div><span className={`risk-status risk-status-${finding.status.toLowerCase()}`}>{RISK_STATUS_LABELS[finding.status]}</span><h4>{finding.title}</h4></div>
    <p>{finding.detail}</p><p className="risk-next-action">다음 행동 · {finding.action}</p><small>판단 근거 {finding.ruleId}</small>
  </li>)}</ul>;
}

export function ResponsibilityRiskCheck({ onAssessment }: ResponsibilityRiskCheckProps) {
  const id = useId();
  const [form, setForm] = useState<FormState>(initialForm);
  const [assessment, setAssessment] = useState<RepresentativeRiskAssessment | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => { setForm(previous => ({ ...previous, asOf: koreaDate() })); }, []);
  useEffect(() => { if (assessment) resultHeading.current?.focus(); }, [assessment]);
  useEffect(() => { if (errors.length) errorBox.current?.focus(); }, [errors]);

  function update<Key extends keyof FormState>(key: Key, value: FormState[Key]) {
    setForm(previous => ({ ...previous, [key]: value }));
    setAssessment(null); setErrors([]); onAssessment?.(null);
    setAnnouncement(assessment ? "입력이 바뀌었습니다. 결과 확인을 다시 눌러 주세요." : "");
  }
  function updateTax(key: "national" | "local", field: keyof TaxForm, value: string) {
    update(key, { ...form[key], [field]: value });
  }
  function submit() {
    const input = assessmentInput(form);
    const validation = validateRepresentativeRiskInput(input);
    if (!validation.valid) { setErrors(uniqueMissing(validation.errors)); return; }
    const result = assessRepresentativeRisk(input);
    setAssessment(result); setErrors([]); setAnnouncement(`간편 확인 결과: ${result.statusLabel}.`); onAssessment?.(result);
  }
  function download() {
    if (!assessment) return;
    const url = URL.createObjectURL(new Blob([assessmentText(assessment)], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `바른자금-책임위험-간편확인-${assessment.assessedAt}.txt`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    setAnnouncement("간편 확인 결과를 텍스트 파일로 내려받았습니다.");
  }
  const select = (key: "loanExists" | "collateral" | "ordinaryShares" | "overdue" | "wages" | "insurance" | "misuse", label: string, help?: string) => <label className="risk-field" key={key}>
    <span>{label}</span><select value={form[key]} aria-describedby={help ? `${id}-${key}-help` : undefined} onChange={event => update(key, event.target.value as RiskAnswer)}>
      {choiceLabels.map(([value, text]) => <option value={value} key={value}>{text}</option>)}
    </select>{help && <small id={`${id}-${key}-help`}>{help}</small>}
  </label>;
  const numberField = (key: "balance" | "issued" | "self" | "related" | "others", label: string) => <label className="risk-field" key={key}>
    <span>{label}</span><input type="number" inputMode="numeric" min="0" max={Number.MAX_SAFE_INTEGER} step="1" value={form[key]} aria-describedby={`${id}-number-help`} onChange={event => update(key, event.target.value)} placeholder="모르면 비워 두세요" />
  </label>;
  const taxFields = (key: "national" | "local", label: string) => <fieldset className="risk-tax-fieldset" key={key}>
    <legend>{label}</legend>
    <p id={`${id}-${key}-help`}>{key === "national" ? "납세의무 성립일의 지분과 지배적 경영 영향력을 확인합니다." : "해당 세목의 과세기준일 등과 주주권의 실질적 행사를 확인합니다. 국세와 기준이 같다고 가정하지 않습니다."}</p>
    <div className="risk-input-grid">
      <label className="risk-field"><span>해당 세목의 법정 기준일</span><input type="date" max={form.asOf || undefined} value={form[key].date} aria-describedby={`${id}-${key}-help`} onChange={event => updateTax(key, "date", event.target.value)} /></label>
      <label className="risk-field"><span>이 세목의 특수관계인 범위를 검토했나요?</span><select value={form[key].relationship} onChange={event => updateTax(key, "relationship", event.target.value)}><option value="UNKNOWN">모르겠어요</option><option value="YES">자료로 검토했어요 · 증빙 미검증</option><option value="NO">아직 검토하지 않았어요</option></select></label>
      <label className="risk-field"><span>{key === "national" ? "본인이 경영에 지배적 영향력을 행사하나요?" : "본인이 해당 주식의 권리를 실질적으로 행사하나요?"}</span><select value={form[key].substance} onChange={event => updateTax(key, "substance", event.target.value)}>{choiceLabels.map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
      {([["amount", "체납액 (원)"], ["costs", "징수비 (원)"], ["payment", "법인재산 충당액 (원)"]] as const).map(([field, text]) => <label className="risk-field" key={field}><span>{text}</span><input type="number" inputMode="numeric" min="0" max={Number.MAX_SAFE_INTEGER} step="1" value={form[key][field]} aria-describedby={`${id}-number-help`} placeholder="모르면 비워 두세요" onChange={event => updateTax(key, field, event.target.value)} /></label>)}
    </div>
  </fieldset>;

  return <details className="responsibility-risk-check">
    <summary><span>대표자 책임·경영위험 간편 확인</span><span className="risk-optional-label">선택 · 무료</span></summary>
    <div className="risk-content">
      <div className="risk-intro"><h2>대출·보증·세금, 책임의 근거를 나눠 살펴보세요</h2><p>지분이 많다는 이유만으로 법인 대출이 대표자 개인의 빚이 되는 것은 아닙니다. 아는 항목만 입력하면 확인할 자료와 다음 행동을 정리해 드립니다.</p></div>
      <p className="risk-privacy-note">이 화면의 상세 입력은 현재 화면에서만 사용하며 AI 대화에 보내거나 자동 저장하지 않습니다. 새로고침하면 사라집니다. 이름·주민등록번호·계좌번호는 입력하지 마세요.</p>
      <form onSubmit={event => { event.preventDefault(); submit(); }}>
        <fieldset><legend>1. 사업자와 현재 상황</legend><div className="risk-input-grid">
          <label className="risk-field"><span>사업자 유형</span><select value={form.entity} onChange={event => update("entity", event.target.value as RiskEntityType)}><option value="UNKNOWN">모르겠어요</option><option value="SOLE_PROPRIETOR">개인사업자</option><option value="UNLISTED_CORPORATION">비상장 주식회사</option><option value="OTHER">그 밖의 법인·단체</option></select></label>
          <label className="risk-field"><span>현재 사업 상태</span><select value={form.companyState} onChange={event => update("companyState", event.target.value as RiskCompanyState)}>{([['UNKNOWN','모르겠어요'],['NORMAL','정상 운영'],['SUSPENDED','휴업'],['CLOSED','폐업 신고'],['DISSOLVED','해산'],['LIQUIDATION','청산'],['REHABILITATION','회생'],['BANKRUPTCY','파산']] as const).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label className="risk-field"><span>진단 기준일</span><input type="date" required value={form.asOf} onChange={event => update("asOf", event.target.value)} /></label>
        </div>{form.entity === "OTHER" && <p className="risk-help">특수한 회사 형태·비영리·조합 등은 별도 검토 대상입니다. 이 화면에서 책임을 확정하지 않습니다.</p>}</fieldset>

        <fieldset><legend>2. 대출·보증·담보</legend><p>여기서는 확인할 대출 한 건을 입력합니다. 전체 대출, 은행 채권과 보증기관 구상채권의 중복 여부, 약정은 후속 검토가 필요합니다.</p>
          <div className="risk-input-grid">{select("loanExists", "현재 사업과 관련된 대출이 있나요?")}</div>
          {form.loanExists === "YES" && <div className="risk-input-grid">
            <label className="risk-field"><span>계약서상 채무자는 누구인가요?</span><select value={form.debtor} onChange={event => update("debtor", event.target.value as RiskLoan["debtor"])}><option value="UNKNOWN">모르겠어요</option><option value="INDIVIDUAL">개인 본인</option><option value="CORPORATION">법인</option></select></label>
            {numberField("balance", "이 대출의 잔액 (원)")}
            <label className="risk-field"><span>개인 연대보증이 있나요?</span><select value={form.guarantee} onChange={event => update("guarantee", event.target.value as FormState["guarantee"])}><option value="UNKNOWN">모르겠어요</option><option value="ACTIVE">있어요</option><option value="NONE">없다고 알고 있어요</option><option value="RELEASED">해지됐다고 알고 있어요</option></select><small>보증 없음·해지 응답도 약정서 확인 전에는 면책으로 판단하지 않습니다.</small></label>
            {select("collateral", "개인 소유 재산을 담보로 제공했나요?", "개인보증과 담보재산의 위험은 각각 확인합니다.")}
          </div>}
        </fieldset>

        {form.entity === "UNLISTED_CORPORATION" && <fieldset><legend>3. 주식 수와 세금 · 선택 입력</legend>
          <p>실제 주식 수를 입력하는 간편 시뮬레이션입니다. 관계인과 기타 주주는 합계로 입력하며, 개인별 법적 책임은 판단하지 않습니다. 국세·지방세의 관계인 범위가 다르면 해당 세목은 전문가와 별도로 확인하세요.</p>
          <div className="risk-input-grid">{select("ordinaryShares", "모든 주식에 의결권이 있고, 자기주식과 명의·권리 다툼이 없나요?", "아니요·모르겠어요이면 이 화면에서 지분비율을 계산하지 않습니다. 주식 종류별 자료를 전문가에게 확인하세요.")}</div>
          {form.ordinaryShares === "YES" && <div className="risk-input-grid">
            <label className="risk-field"><span>주주명부 기준일</span><input type="date" max={form.asOf || undefined} value={form.shareDate} onChange={event => update("shareDate", event.target.value)} /><small>현재 지분으로 과거 세금 책임을 판단하지 않습니다.</small></label>
            {numberField("issued", "총발행주식 수 (주)")}{numberField("self", "본인 보유주식 수 (주)")}{numberField("related", "관계인 보유주식 합계 · 본인 제외 (주)")}{numberField("others", "나머지 주주 보유주식 합계 (주)")}
          </div>}
          <details className="risk-tax-details"><summary>국세·지방세 기준일과 금액 입력</summary><p>알고 있는 세목 하나씩을 입력하세요. 관계인 범위·기준일이 확인된 경우에만 지분 산식을 보여줍니다. 자료를 확인하기 전에는 개인의 납세책임 금액을 제시하지 않습니다.</p>{taxFields("national", "국세")}{taxFields("local", "지방세")}</details>
        </fieldset>}

        <fieldset><legend>{form.entity === "UNLISTED_CORPORATION" ? "4" : "3"}. 함께 확인할 경영위험</legend><div className="risk-input-grid">
          {select("overdue", "현재 연체된 금융채무가 있나요?")}{select("wages", "지급하지 못한 임금·퇴직금이 있나요?")}{select("insurance", "4대보험 체납이 있나요?")}{select("misuse", "자금 용도 외 사용·허위자료 등 확인할 사안이 있나요?")}
        </div></fieldset>
        <p id={`${id}-number-help`} className="risk-help">금액은 원, 주식 수는 주 단위의 0 이상 정수입니다. 모르면 비워 두세요. 실제로 없다고 확인한 금액·주식만 0으로 입력하세요.</p>
        {errors.length > 0 && <div className="risk-errors" role="alert" tabIndex={-1} ref={errorBox}><strong>입력 형식을 다시 확인해 주세요.</strong><ul>{errors.map(error => <li key={error}>{error}</li>)}</ul><p>숫자는 0 이상 정수, 날짜는 유효한 기준일로 입력해 주세요.</p></div>}
        <div className="risk-actions"><button type="submit" className="risk-primary">입력한 내용으로 결과 확인</button><button type="button" onClick={() => { setForm(initialForm(koreaDate())); setAssessment(null); setErrors([]); setAnnouncement("입력과 결과를 지웠습니다."); onAssessment?.(null); }}>입력 지우기</button></div>
      </form>
      <p role="status" className="risk-announcement">{announcement}</p>

      {assessment && <section className="risk-results" aria-labelledby={`${id}-result-title`}>
        <header><div><p className="risk-result-eyebrow">사용자 응답 기준 · 증빙 미검증</p><h3 id={`${id}-result-title`} ref={resultHeading} tabIndex={-1}>간편 확인 결과</h3></div><span className={`risk-status risk-status-${assessment.status.toLowerCase()}`}>{assessment.statusLabel}</span></header>
        {assessment.hasUnresolvedItems && <p className="risk-unresolved">확인되지 않은 중요 항목이 있습니다. 알려진 위험과 자료 확인 필요 항목을 함께 살펴보세요.</p>}
        <p>{assessment.disclaimer}</p>
        {assessment.taxAssessments.length > 0 && <div className="risk-tax-results">{assessment.taxAssessments.map(tax => <article key={tax.taxId}><h4>{tax.jurisdiction === "NATIONAL" ? "국세" : "지방세"} · 간편 시뮬레이션</h4><dl>
          <div><dt>법정 기준일</dt><dd>{tax.legalReferenceDate || "자료 확인 필요"}</dd></div>
          <div><dt>입력 그룹의 지분비율</dt><dd>{tax.shareRatioPct === null ? "계산 보류" : `${tax.shareRatioPct.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}%`}</dd></div>
          <div><dt>50% 초과 여부</dt><dd>{tax.exceedsHalf === null ? "자료 확인 필요" : tax.exceedsHalf ? "초과 · 다른 법정 요건 별도 확인" : "초과하지 않음 · 입력 범위"}</dd></div>
          <div><dt>법인재산 충당 후 부족액</dt><dd>{money(tax.shortfallKrw)}</dd></div>
          <div><dt>조건부 추정 납세한도</dt><dd>{money(tax.estimatedLimitKrw)}</dd></div>
        </dl><small>지분 산식과 부족액은 개인책임 확정액이 아닙니다.</small></article>)}</div>}
        <details open className="risk-result-detail"><summary>대출·보증·담보의 근거와 다음 행동</summary><FindingList findings={assessment.findings.filter(finding => finding.domain === "FINANCE")} /></details>
        <details className="risk-result-detail"><summary>세금·경영위험의 근거와 다음 행동</summary><FindingList findings={assessment.findings.filter(finding => finding.domain !== "FINANCE")} /></details>
        {assessment.missingFields.length > 0 && <section className="risk-missing"><h4>추가로 확인할 자료</h4><ul>{uniqueMissing(assessment.missingFields).map(item => <li key={item}>{item}</li>)}</ul></section>}
        <details className="risk-sources"><summary>출처와 진단 기준 확인</summary><p>진단일 {assessment.assessedAt} · 기준 버전 {assessment.ruleVersion}</p><ul>{assessment.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title} <span className="risk-new-window">(새 창)</span></a><p>{source.note}</p></li>)}</ul></details>
        <div className="risk-actions"><button type="button" onClick={download}>이 결과 텍스트로 내려받기</button></div>
      </section>}
      <aside className="risk-next-step"><h3>자료를 확인한 다음 단계</h3><p>기업 종합진단은 59,000원 기준으로 준비 중이며 결제·접수는 아직 제공하지 않습니다. 제공 범위와 부가세·취소·환불 조건은 출시 전에 안내합니다.</p><p>전문가 검토가 필요하면 기존 상담 보고서를 보관한 뒤 회원 보관함에서 상담 범위·비용과 공유 항목을 확인하고 별도로 동의해 주세요. 이 입력만으로 상담이 신청되거나 자료가 전문가에게 전달되지는 않습니다.</p></aside>
    </div>
  </details>;
}
