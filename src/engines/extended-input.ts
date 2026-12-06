import type {AutoScoreInput,Fact,ScoreProfile} from "./score-input";
export const extendedVersion="barun-extended-v0.1-2026-12-06";
export type Axis="business"|"finance"|"operations"|"compliance"|"purpose";
export type SpecialMetric={id:string;title:string;axis:Axis;facts?:readonly string[];market?:boolean;cash?:boolean};
export const specialModels:Record<Exclude<ScoreProfile,"general">,{title:string;metrics:SpecialMetric[]}>={
 startup:{title:"창업·스타트업 준비도",metrics:[
  {id:"ST1",title:"고객·시장 검증 단계",axis:"business",market:true},
  {id:"ST2",title:"개발·사업화 실행",axis:"operations",facts:["개발·서비스 단계 증빙","담당자·외주 역할 명시","검증 가능한 다음 이정표","사업화 일정과 비용 근거"]},
  {id:"ST3",title:"현금 런웨이",axis:"finance",cash:true},
  {id:"ST4",title:"지분·권리·관리 준비",axis:"compliance",facts:["지분·공동사업 구조 확인","기술·콘텐츠 사용권 확인","적용 인허가 또는 해당 없음 확인","기존 투자조건·의무 또는 투자 없음 확인"]},
  {id:"ST5",title:"자금계획 준비",axis:"purpose",facts:["용도별 소요액 근거","사업화·투자·융자 목적 구분","자체자금·확정자금 차감","다음 조달까지의 실행계획"]},
 ]},
 sole:{title:"1인·개인사업 운영 준비도",metrics:[
  {id:"SO1",title:"고객·거래 지속성",axis:"business",facts:["거래·판매 증빙","반복고객 또는 후속계약 근거","주요 거래 중단 대응계획","전년 동기간 또는 개업 후 매출 근거"]},
  {id:"SO2",title:"현금 유지기간",axis:"finance",cash:true},
  {id:"SO3",title:"대체 실행역량",axis:"operations",facts:["수행 가능한 주문·업무량 근거","핵심 업무 절차 정리","외주·협력 등 대체수단","납기·서비스 유지계획"]},
  {id:"SO4",title:"장부·사업주 자금 구분",axis:"compliance",facts:["사업수입·지출 장부","사업·가계자금 구분자료","신고·납세자료 또는 기한 전 확인","사업주 인출·추가투입 계획"]},
  {id:"SO5",title:"필요자금 계획",axis:"purpose",facts:["사용항목·금액 근거","필요시기·상환 일정","기존 채무와 신규 부담 구분","확정자금·자기자금 차감"]},
 ]},
 agriculture:{title:"농어업·계절형 준비도",metrics:[
  {id:"AG1",title:"매출·생산물 수요",axis:"business",facts:["주요 품목·사업범위 증빙","출하·판매·납품 실적","계약·수요 또는 판매계획 근거","가격·수량 변동 대응계획"]},
  {id:"AG2",title:"비수기 현금 유지기간",axis:"finance",cash:true},
  {id:"AG3",title:"시설·사업권 실행기반",axis:"operations",facts:["농지·어선·시설 보유 또는 임차 근거","설비·생산·조업 계획","필수 투입자재·인력 확보 근거","기후·질병·조업 중단 대응계획"]},
  {id:"AG4",title:"등록·허가 확인",axis:"compliance",facts:["경영체 등록 또는 비대상 근거","적용 허가·면허 또는 비대상 근거","법인·개인·사업자 지위 확인","등록·허가 유효기간 확인"]},
  {id:"AG5",title:"생산주기·자금용도",axis:"purpose",facts:["동일 생산·어기·수확기 비교자료","지원금과 본업 매출 구분","계절별 유입·지출 계획","운영·시설·가공·유통 용도 구분"]},
 ]},
 restructuring:{title:"회생·구조개선 실행 준비도",metrics:[
  {id:"RE1",title:"회복 매출 근거",axis:"business",facts:["유지 고객·회수 가능 매출 근거","회복 수주·계약 또는 구조전환 계획","일회성 적자와 구조적 손실 구분","매출·비용 개선 가정 근거"]},
  {id:"RE2",title:"단기 현금 지속기간",axis:"finance",cash:true},
  {id:"RE3",title:"구조개선 실행",axis:"operations",facts:["실행 담당자·일정 명시","원가·고정비 개선계획","자산·재고·미수금 회수계획","실행 점검·중단 기준"]},
  {id:"RE4",title:"채무·법적 상태 정리",axis:"compliance",facts:["전체 채무·연체·담보 대사","세금·임금 등 우선 확인항목 정리","채권자 협의 또는 협의계획","회생·조정 절차 상태 근거"]},
  {id:"RE5",title:"정상화 자금계획",axis:"purpose",facts:["생존 운영비와 성장 투자 구분","확정 조달과 미확정 조달 분리","만기별 상환·유예 시나리오","신규차입 외 대안 검토"]},
 ]},
};
export const institutionModels=[
 {id:"kosmes",name:"중진공",weights:[25,25,15,15,20],hosts:["kosmes.or.kr","mss.go.kr"]},
 {id:"semas",name:"소진공",weights:[15,25,20,20,20],hosts:["semas.or.kr","mss.go.kr"]},
 {id:"kodit",name:"신용보증기금",weights:[25,30,15,15,15],hosts:["kodit.or.kr","kodit.co.kr"]},
 {id:"kibo",name:"기술보증기금",weights:[40,15,10,15,20],hosts:["kibo.or.kr"]},
 {id:"koreg",name:"지역신용보증재단",weights:[15,25,20,20,20],hosts:["koreg.or.kr"]},
 {id:"nongshinbo",name:"농신보",weights:[20,20,20,25,15],hosts:["nonghyup.com"]},
 {id:"bank",name:"은행",weights:[15,45,10,15,15],hosts:["ibk.co.kr"]},
 {id:"mutual",name:"상호금융",weights:[15,30,20,20,15],hosts:["kfcc.co.kr"]},
 {id:"export",name:"수출금융",weights:[30,25,15,15,15],hosts:["koreaexim.go.kr","ksure.or.kr"]},
 {id:"investment",name:"투자기관",weights:[45,15,15,10,15],hosts:[]},
] as const;
export const axes:Axis[]=["business","finance","operations","compliance","purpose"];
export const axisNames:Record<Axis,string>={business:"사업·성장",finance:"재무·현금",operations:"실행기반",compliance:"의무·권리 정리",purpose:"자금계획"};
export type InstitutionFact={qualification?:Fact;source?:string;checkedOn?:string};
export type EvidenceDocument={name:string;sha256:string;method:"text"|"pdf"|"ocr";text:string;coverage:string;confidence?:number;edited?:boolean;extractionWarnings?:string[]};
export type ExtendedInput={version:typeof extendedVersion;companyReference:string;base:AutoScoreInput;specialFacts:Record<string,Fact|undefined>;market?:"idea"|"poc"|"contract"|"repeat";monthlyIn?:number;monthlyOut?:number;institutions:Record<string,InstitutionFact|undefined>;documents:EvidenceDocument[]};
