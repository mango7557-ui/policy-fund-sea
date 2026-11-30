/** v4.2: evidence-oriented preparation review, never an agency grade. */
export const growthFields = [
  {key:'team',label:'기술·연구 인력',options:['상근 인력과 경력 자료 있음','외부 협력 중심','확인 필요']},
  {key:'rnd',label:'최근 3년 연구개발 실적',options:['투자·과제·개발 실적 자료 있음','개발 계획만 있음','확인 필요']},
  {key:'ip',label:'특허·기술 권리',options:['등록·권리자·제품 연결 자료 있음','출원 중','보유하지 않음','확인 필요']},
  {key:'commercial',label:'사업화 실적',options:['매출·납품 계약 있음','시제품·LOI·MOU 있음','계획 단계','확인 필요']},
  {key:'difference',label:'경쟁제품 대비 강점',options:['품질·원가·납기 비교 자료 있음','대표자 예상','확인 필요']},
  {key:'market',label:'시장·고객 수요 근거',options:['기준연도가 있는 외부 자료·고객 조사 있음','대표자 예상','확인 필요']},
  {key:'customers',label:'판매처 안정성',options:['거래처별 매출·계약 자료 있음','상위 거래처 의존도가 큼','거래처 확보 중','확인 필요']},
  {key:'production',label:'생산·공급 준비',options:['설비·인력·원재료 계획 자료 있음','외주 계약 자료 있음','준비 중','확인 필요']},
  {key:'forecast',label:'매출·이익 전망 근거',options:['과거 실적과 수주·계약으로 설명 가능','대표자 예상','확인 필요']},
  {key:'conflict',label:'자료 간 기간·단위·기업명 일치',options:['아직 대조하지 않음','불일치 발견','일치한다고 입력함']},
] as const;
export type GrowthInput = Partial<Record<typeof growthFields[number]['key'],string>>;
export type RepaymentInput = { annualCashFlow: number; annualExistingPayment: number; annualNewPayment: number; requestedExternal: number };
export function assessGrowth(business: string, input: GrowthInput = {}, repayment?: RepaymentInput, externalNeed?: number) {
  const enabled = ['technology','facility'].includes(business);
  const required = enabled ? growthFields : [];
  const accepted = required.filter(f=>f.options.some(option=>option===input[f.key]));
  const missing = required.filter(f=>!accepted.includes(f) || input[f.key]==='확인 필요').map(f=>f.label);
  const warnings: string[] = [];
  if (enabled && input.conflict==='불일치 발견') warnings.push('자료의 기간·단위·기업명 불일치를 먼저 해소해야 합니다.');
  if (enabled && ['대표자 예상','확인 필요',undefined].includes(input.forecast)) warnings.push('매출·이익 전망을 뒷받침할 과거 실적과 계약 자료가 필요합니다.');
  if (enabled && input.customers==='상위 거래처 의존도가 큼') warnings.push('주요 거래처 이탈 시 매출·현금흐름 영향을 검토하세요.');
  let cashSurplus: number | null = null;
  if (repayment) {
    if (Object.values(repayment).some(n=>!Number.isFinite(n)) || repayment.annualExistingPayment<0 || repayment.annualNewPayment<0 || repayment.requestedExternal<0) throw Error('현금흐름과 상환 금액을 확인해 주세요.');
    cashSurplus = repayment.annualCashFlow - repayment.annualExistingPayment - repayment.annualNewPayment;
    if (cashSurplus<0) warnings.push('입력한 연간 영업현금흐름보다 기존·추가 원리금 부담이 큽니다. 추가차입보다 상환계획 조정과 전문가 검토가 우선입니다.');
    if (externalNeed !== undefined && repayment.requestedExternal>externalNeed) warnings.push('희망 외부조달액이 계산한 필요액보다 큽니다. 중복 비용과 자금 용도를 다시 확인하세요.');
  }
  const hold = (enabled && input.conflict==='불일치 발견') || (cashSurplus!==null && cashSurplus<0);
  return {enabled,status:hold?'추천 보류 · 전문가 검토':enabled?'조건부 심화진단':'기본 자금수요 확인',missing,warnings,cashSurplus,
    confidence:'고객 입력 · 증빙 대조 전',source:'기술기업·성장성·자금수요 추가설계서 v4.2',
    note:'특허 수나 대표자의 예상만으로 점수를 부여하지 않습니다. 기관 기술등급·신용등급·승인한도 평가가 아닙니다.'};
}
