import { DIAGNOSIS_QUESTIONS, type AnswerKey, type Answers, type freeDiagnosis } from "./document-advisor";
import institutionCriteria from "../data/v9-institution-criteria.json";

type ReportRow = { label: string; value: string };
type ReportSection = { title: string; text?: string; rows?: ReportRow[]; items?: string[] };
export type BarunPort = { highlights: ReportRow[]; sections: ReportSection[] };

const missing = "미입력";
const row = (label: string, value?: string): ReportRow => ({ label, value: value?.trim() || missing });
const measured = (value: string | undefined, unit: string) => {
  const text = value?.trim();
  if (!text) return undefined;
  return /^\d[\d,]*(\.\d+)?$/.test(text) ? text + unit : text;
};

export function createBarunPort(answers: Answers, diagnosis: ReturnType<typeof freeDiagnosis>): BarunPort {
  const p = answers.profile || {};
  const branch = answers.branch || {};
  const growth = answers.fundingPlan?.growth;
  const repayment = answers.fundingPlan?.repayment;
  const label = (key: AnswerKey) => DIAGNOSIS_QUESTIONS.find(q => q.key === key)?.choices.find(c => c.value === answers[key])?.label;
  const requested = measured(p.fundingRequest, "만원");
  const hold = diagnosis.structure || diagnosis.status === "현재 곤란" || answers.credit === "review";
  const direction = hold || diagnosis.branch || ["working", "facility", "refinance"].includes(answers.purpose || "")
    ? diagnosis.direction : "먼저 자금을 어디에 쓸지 확인해 주세요.";
  const firstRoute = diagnosis.branch?.routes[0] || direction;
  const institutionReview = (criteria: string) => hold ? "검토 보류 · " + diagnosis.action : criteria;
  const overview = [
    row("기업명", p.tradeName), row("업종", p.sector || branch.activity), row("개업일", p.opened),
    row("업력·성장단계", branch.stage), row("임직원", measured(p.employees, "명")),
    row("매출 기준기간", p.period), row("기준기간 매출", measured(p.sales, "만원")),
    row("필요자금", requested), row("자금 용도", label("purpose") || branch.sectorPurpose),
    row("필요시기", p.fundingDate),
  ];
  const domains = [
    row("성장성", growth?.forecast || branch.market), row("수익성", label("finance")),
    row("재무안정성", branch.recovery),
    row("유동성·현금흐름", repayment ? "연간 영업현금흐름 " + repayment.annualCashFlow.toLocaleString("ko-KR") + "만원" : branch.runway),
    row("고용·사업규모", measured(p.employees, "명")), row("세무신뢰도", label("tax") && "미납 세금 질문에 대한 응답 · " + label("tax")),
    row("금융부담·차입여력", p.debt && "기말 차입 잔액 " + measured(p.debt, "만원")),
    row("기술·인증역량", growth?.ip || branch.technology), row("자금조달 적합성", diagnosis.status),
  ];
  const materials = ["자금사용계획과 사용 시기", "재무제표와 기준기간 매출 자료", "금융거래확인서와 최근 보증 잔액"];
  if (p.vat !== "면세") materials.push("해당하는 경우 부가가치세 신고자료");
  if (p.vat?.includes("면세")) materials.push("면세 매출 증빙");
  if (p.adjust === "예" || p.books === "예") materials.push("세무조정계산서 및 장부");
  if (answers.purpose === "facility") materials.push("시설 견적서와 설치 계획");
  if (answers.purpose === "working" || branch.contracts || growth?.commercial) materials.push("수주·계약 또는 지출 증빙");
  return {
    highlights: [row("종합판정", diagnosis.status), row("필요자금", requested), row("우선 검토 방향", direction)],
    sections: [
      { title: "기업 기본현황", rows: overview },
      { title: "바른포트 종합진단", text: "9개 영역의 상담 입력과 확인 상태입니다. 영역점수를 입력한 경우 별도 점수 표의 근거와 자료 기준일을 함께 확인하세요.", rows: domains, items: diagnosis.reasons },
      { title: "외부 신용정보와 바른포트의 구분", text: "바른포트는 바른자금의 기업자금 진단 리포트입니다. 자체 진단은 입력된 기업정보를 FDSS 기준으로 해석합니다. 외부 신용등급과 대표자 신용정보는 별도 자료이며, 이번 보고서에서 조회하거나 평가하지 않았습니다." },
      { title: "기관별 자금조달 적합도", text: "개발 기준 v9.0 86쪽의 기관군별 검토요소입니다. 공고와 증빙 대조 후 상대적 준비도를 검토합니다. 기관 내부 배점이나 승인확률을 뜻하지 않습니다.", rows: institutionCriteria.map(([name,criteria])=>row(name,institutionReview(criteria))) },
      { title: "권고 자금조달 구조", text: "기관별 금액과 조합은 자금수요와 기관 회신을 확인한 뒤 결정합니다.", rows: [
        row("Plan A · 우선 검토", hold ? diagnosis.action : firstRoute),
        row("Plan B · 보완 경로", hold ? "제한 요인을 확인한 뒤 보완 계획을 다시 검토하세요." : "미충족 금액이 생기면 기존 차입과 보증 잔액을 반영해 보완 경로를 검토하세요."),
        row("Alternative · 일정 변경", "접수 지연 시 같은 용도의 대체 공고와 자금 사용 일정을 대조하세요."),
      ] },
      { title: "실행절차 및 우선 준비자료", text: "공고·접수시기 확인 → 기업·재무자료 준비 → 신청·제출 → 평가·추가자료 대응 → 필요 시 현장확인 → 기관 결정 후 약정·실행", items: materials },
      { title: "예상과 다른 결과 발생 시 대안", rows: [
        row("승인금액 부족", "필요액과 확정액의 차이를 계산해 상환 가능한 범위에서 보완안을 검토하세요."),
        row("예산소진", "같은 목적의 다른 정책자금·지역 공고의 접수 여부를 확인하세요."),
        row("추가자료 요청", "기관의 요청 항목과 제출기한을 확인하고 대체 증빙 허용 여부를 문의하세요."),
        row("부결", "기관이 안내한 사유와 재신청 조건을 확인하고, 복잡한 사안은 전문가에게 검토를 요청하세요."),
      ] },
      { title: "최종 의견", text: direction, items: [...new Set([diagnosis.action, ...(diagnosis.branch?.missing || []), ...diagnosis.missing])] },
      { title: "진행 결과와 사후 확인", text: "개발 기준 v9.0 · 88~90쪽. 결과와 만족도는 각각 확인합니다.", rows: [
        row("발행 2~4주 후", "신청 여부·진행 단계·필요한 추가자료를 확인하세요."),
        row("발행 30~60일 후", "기관명·신청액·승인액·금리·소요기간·부결사유를 기록하세요."),
        row("일부승인", "확정 조달액을 제외한 부족액을 다시 계산하고 보완 경로를 검토하세요."),
        row("예산소진", "기업 적격 여부와 구분해 같은 목적의 타기관·지자체·보증·은행을 확인하세요."),
        row("선별 후속상담", "불만·부결·복합사례·미응답이면 전문가의 후속 확인을 요청하세요."),
        row("다음 자금계획", "만기·매출·고용·시설투자·수주·신용 변화가 생기면 재진단하세요."),
      ] },
    ],
  };
}
