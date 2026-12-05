export const outcomeStates = ["미신청", "신청/심사중", "추가서류", "일부승인", "승인", "부결", "예산소진", "철회"] as const;
export type FundingOutcome = {
  id?:string;
  state: typeof outcomeStates[number]; institution: string; target: number; approved: number;
  reason: string; satisfaction: string; recordedAt: string;
};
export function redesignFunding(outcome: FundingOutcome) {
  if (!outcomeStates.includes(outcome.state) || ![outcome.target,outcome.approved].every(v=>Number.isFinite(v)&&v>=0)) throw Error("입력값을 확인해 주세요.");
  const confirmed = ["승인","일부승인"].includes(outcome.state) ? outcome.approved : 0;
  const gap = Math.max(0, outcome.target-confirmed);
  const actions: Record<FundingOutcome["state"], string> = {
    "미신청":"미진행 이유와 준비자료를 확인하고 접수 일정을 정하세요.",
    "신청/심사중":"기관의 예상 처리기간과 추가자료 요청 여부를 확인하세요.",
    "추가서류":"요청사유·제출기한·대체 증빙 허용 여부를 확인하세요.",
    "일부승인":"부족액에 맞춰 보완 자금을 검토하고 기존 승인과 보증의 중복 제한을 확인하세요.",
    "승인":"실제 실행액과 금리·만기를 기록하고 다음 점검 일정을 정하세요.",
    "부결":"기관의 부결사유와 재신청 조건을 확인하고 전문가 검토 후 대안을 설계하세요.",
    "예산소진":"기업 적격 여부와 구분해 같은 목적의 타기관·지자체·보증·은행 경로를 확인하세요.",
    "철회":"철회사유와 재접촉 희망 시점을 기록하세요.",
  };
  return {confirmed,gap,action:actions[outcome.state],expertReview:outcome.state==="부결"||outcome.satisfaction==="불만"};
}
