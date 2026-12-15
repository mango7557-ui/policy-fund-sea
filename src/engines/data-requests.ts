export type DataRequestStatus = "open" | "in_progress" | "fulfilled" | "dismissed";
export type DataSuggestion = { key: string; title: string; reason: string; kind: "business" | "service" };
export type DataRequest = DataSuggestion & { id: string; status: DataRequestStatus; createdAt: string; updatedAt: string; count: number; note?: string; documentId?: string };
export type DataRequestState = { revision: number; requests: DataRequest[] };
export const DATA_REQUEST_CATALOG: DataSuggestion[] = [
  {key:"official-notice",kind:"service",title:"공식 공고 원문 보완",reason:"신청 조건과 접수 기간을 확인할 수 있는 최신 공식 공고가 필요합니다."},
  {key:"funding-name",kind:"service",title:"자금 명칭과 공식 사업명 확인",reason:"익숙한 자금 이름이 어떤 공식 사업을 뜻하는지 확인할 자료가 필요합니다."},
  {key:"institution-rules",kind:"service",title:"기관별 최신 안내 자료 보완",reason:"기관별 신청 조건과 준비 자료를 확인할 최신 안내가 필요합니다."},
  {key:"guarantee-document",kind:"business",title:"보증·담보 약정 내용 확인",reason:"계약서에서 대표자 보증과 담보 범위를 확인해 주세요. 개인 계약서는 공용 자료실에 올리지 마세요."},
  {key:"tax-share-document",kind:"business",title:"주주와 세금 관련 자료 확인",reason:"주식 보유 내역, 세금 종류와 발생 시점을 확인해 주세요. 개인 식별정보는 상담에 입력하지 마세요."},
  {key:"business-basic",kind:"business",title:"사업 현황 정리",reason:"사업 형태, 업종, 사업 시작 시점과 자금 용도를 확인해 주세요. 사업자등록번호 전체는 필요하지 않습니다."},
  {key:"financial-summary",kind:"business",title:"매출·대출 현황 정리",reason:"최근 매출과 대출 잔액을 대략 정리해 주세요. 계좌번호나 전체 재무서류는 공용 자료실에 올리지 마세요."},
];

export function suggestDataRequests(message: string, reply: string, hasReferences: boolean): DataSuggestion[] {
  const text=message.slice(0,1500), keys:string[]=[];
  if(/연대보증|개인보증|담보|보증약정/.test(text))keys.push("guarantee-document");
  if(/과점주주|납세의무|지분|주주|세금.*책임/.test(text))keys.push("tax-share-document");
  if(/재무제표|부채비율|대출잔액|매출.*자료/.test(text))keys.push("financial-summary");
  if(/사업자등록|창업.*준비.*자료/.test(text))keys.push("business-basic");
  const uncertain=!hasReferences||/확인.*필요|자료.*없|확정.*어렵|원문.*확인/.test(reply);
  if(uncertain&&/성장독려|자금.*이름|공식.*명칭|비공식/.test(text))keys.push("funding-name");
  else if(uncertain&&/공고|접수기간|신청기간|모집기간|지원사업/.test(text))keys.push("official-notice");
  else if(uncertain&&/기관별|보증기관|중진공|소진공|기보|신보/.test(text))keys.push("institution-rules");
  return keys.slice(0,3).map(key=>DATA_REQUEST_CATALOG.find(item=>item.key===key)!);
}
