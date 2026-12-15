import { profileFields, CompanyProfile } from "./company-profile";
import { fieldsFor } from "./business-branches";
import { calculateFundingNeeds } from "./funding-needs";
import { assessGrowth } from "./growth-diagnosis";
import { redesignFunding, type FundingOutcome } from "./funding-outcome";
import {compareFunding,type FundingStrategy} from "./funding-combinations";
import {calculateBarunScore,type ScoreInput} from "./barun-score";
import type {AutomaticAssessment} from "../components/AutomaticScoreEditor";
import type {ExtendedAssessment} from "../components/ExtendedAssessmentEditor";
import { Answers, DIAGNOSIS_QUESTIONS, freeDiagnosis } from "./document-advisor";
import { createBarunPort, type BarunPort } from "./barunport";
import type { RepresentativeRiskAssessment } from "./representative-risk";

export type ReportMessage = { role: "user" | "assistant"; text: string; time: string; source?: string };
export type ConsultationReport = Omit<ReturnType<typeof createConsultationReport>, "barunPort"> & { barunPort?: BarunPort };
function reportId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
}
export function createConsultationReport(answers: Answers, messages: ReportMessage[], responsibilityRisk?: RepresentativeRiskAssessment) {
  const id=reportId();
  const diagnosis = freeDiagnosis(answers);
  const facts = DIAGNOSIS_QUESTIONS.filter(q => answers[q.key]).map(q => ({
    question: q.text,
    answer: q.choices.find(c => c.value === answers[q.key])?.label || "추가 확인 필요",
  }));
  return {
    id,
    lineageId: id as string | undefined,
    createdAt: new Date().toISOString(),
    title: "바른포트 기업자금 진단 리포트",
    outcome: undefined as FundingOutcome | undefined,
    strategy: undefined as FundingStrategy | undefined,
    score: undefined as ScoreInput | undefined,
    automaticScore: undefined as AutomaticAssessment | undefined,
    extendedAssessment: undefined as ExtendedAssessment | undefined,
    responsibilityRisk: responsibilityRisk ? structuredClone(responsibilityRisk) : undefined,
    barunPort: createBarunPort(answers, diagnosis),
    profile: answers.profile ? {...answers.profile} : undefined as CompanyProfile | undefined,
    facts: [...facts, ...profileFields(answers.profile || {}).filter(f => answers.profile?.[f.key]).map(f => ({question:f.label, answer:answers.profile![f.key]!}))],
    branchInputs: { ...answers.branch },
    fundingPlan: answers.fundingPlan ? { ...answers.fundingPlan, growth:{...answers.fundingPlan.growth},repayment:answers.fundingPlan.repayment?{...answers.fundingPlan.repayment}:undefined,values:{...answers.fundingPlan.values},result:calculateFundingNeeds(answers.fundingPlan.values),assessment:assessGrowth(answers.fundingPlan.business,answers.fundingPlan.growth,answers.fundingPlan.repayment,calculateFundingNeeds(answers.fundingPlan.values).external) } : undefined,
    trace: { rulesVersion:"bareun-fdss-2026-11-29", sourceDate:diagnosis.referenceDate, evidenceStatus:"고객 입력 · 증빙 미검증", modelSources:[...new Set(messages.filter(m=>m.role==="assistant"&&m.source).map(m=>m.source!))], expertStatus:"미검토" },
    diagnosis,
    messages: messages.map(({ role, text, time, source }) => ({ role, text, time, source })),
    disclaimer: "사용자 입력과 상담 시점의 내부 진단 규칙에 따른 사전 안내입니다. 증빙·공식 공고·전문가 검토를 거치지 않았으며 승인 여부나 조달금액을 확정하지 않습니다.",
  };
}
export function reportText(report: ConsultationReport) {
  const d = report.diagnosis;
  return [
    report.title, new Date(report.createdAt).toLocaleString("ko-KR"), report.disclaimer,
    ...(report.responsibilityRisk ? ["대표자 책임·경영위험 사전 확인", report.responsibilityRisk.disclaimer, JSON.stringify(report.responsibilityRisk, null, 2)] : []),
    ...(report.score?["바른포트 입력 영역점수",JSON.stringify(calculateBarunScore(report.score,report.diagnosis.structure||report.diagnosis.status==="현재 곤란")),report.score.evidence,"기준일 "+report.score.asOf]:[]),
    ...(report.automaticScore?["바른포트 자동 산정 · 미검증 참고 결과",JSON.stringify(report.automaticScore.result,null,2),report.automaticScore.input.evidence,"원시 입력·기준 버전",JSON.stringify(report.automaticScore.input,null,2)]:[]),
    ...(report.extendedAssessment?["특수유형·기관별·증빙 대사 · 내부 참고 결과",JSON.stringify(report.extendedAssessment.result,null,2),"확장 입력·증빙 판독 수치·지문",JSON.stringify(report.extendedAssessment.input,null,2)]:[]),
    ...(report.barunPort ? [
      ...report.barunPort.highlights.map(r => r.label + " · " + r.value),
      ...report.barunPort.sections.flatMap((s, i) => [
        (i + 1) + ". " + s.title, ...(s.text ? [s.text] : []),
        ...(s.rows || []).map(r => r.label + " · " + r.value), ...(s.items || []),
      ]),
    ] : ["진단 요약", d.status, d.direction, "판단 근거", ...d.reasons]),
    "확인한 정보", ...report.facts.map(f => f.question + "\n" + f.answer),
    "기업 유형별 입력", ...fieldsFor(report.branchInputs || {}).filter(f => report.branchInputs?.[f.key]).map(f => f.label + " · " + report.branchInputs[f.key]),
    "추가 확인", ...d.missing, ...(d.branch?.missing || []),
    ...(report.fundingPlan ? ["3년 자금수요 · 고객 계획 기준",JSON.stringify(report.fundingPlan,null,2),"외부조달 필요액은 승인 한도가 아닙니다."] : []),
    "다음 행동", d.action, ...(d.branch ? [d.branch.reason, ...d.branch.routes, d.branch.notice] : []),
    "상담 기록", ...report.messages.map(m => (m.role === "user" ? "대표님" : "바름이") + " · " + m.text + (m.source ? "\n출처 · " + m.source : "")),
    ...(report.outcome ? ["진행 결과", report.outcome.state, report.outcome.institution, "부족액 "+redesignFunding(report.outcome).gap+"만원", redesignFunding(report.outcome).action, "고객 만족도 "+report.outcome.satisfaction, report.outcome.reason] : []),
    ...(report.strategy && !report.extendedAssessment?.result.gates.length && !report.automaticScore?.result.hold && !d.structure && d.status!=="현재 곤란" ? ["입력 후보별 자금 비교",...compareFunding(report.strategy).map((r,i)=>"비교안 "+(i+1)+" · "+r.allocations.map(a=>a.institution+" "+a.amount.toFixed(2)+"만원").join(" + ")+" / 부족액 "+r.gap.toFixed(2)+"만원 / 보수적 총비용 "+r.cost.toFixed(2)+"만원 / 초기 월 상환부담 "+r.monthly.toFixed(2)+"만원"),...report.strategy.candidates.map(c=>c.institution+" · "+c.source+" · 확인일 "+c.checkedOn),"기관 승인과 실제 제안 조건은 별도 확인이 필요합니다."] : []),
  ].join("\n\n");
}
