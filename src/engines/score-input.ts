export const automaticScoreVersion = "barun-score-v0.1-2026-12-06";
export type ScoreProfile = "general"|"startup"|"sole"|"agriculture"|"restructuring";
export type Fact = "yes"|"no";
export type AutoScoreInput = {
 version:typeof automaticScoreVersion; profile:ScoreProfile; asOf:string; financialDate:string; currentDate:string;
 periodsComparable?:Fact; evidence:string;
 numbers:Record<string,number|undefined>; facts:Record<string,Fact|undefined>;
 states:Record<string,string|undefined>; dates:Record<string,string|undefined>; maturities?:number[];
};
export const numberGroups = [
 {name:"성장성",fields:[["revenuePrevious2","전전기 결산 매출"],["revenuePrevious","전기 결산 매출"],["revenueLatest","최근 결산 매출"],["currentRevenue","당기 누적 매출"],["currentPreviousRevenue","전년 같은 기간 매출"],["monthsCompared","누적 매출 비교 개월 수 (3~12)"]]},
 {name:"수익성",fields:[["operatingProfit","최근 결산 영업이익"],["netProfit","최근 결산 당기순이익"],["depreciation","영업비용에 포함된 감가·무형자산 상각비 합계"]]},
 {name:"재무안정성",fields:[["liabilities","부채총계"],["equity","자본총계"],["assets","자산총계"],["borrowings","이자부 차입금 잔액"]]},
 {name:"유동성·현금흐름",fields:[["currentAssets","유동자산"],["currentLiabilities","유동부채"],["operatingCashFlow","최근 결산 영업활동현금흐름"],["cash","사용제한 없는 현재 현금성 자산"],["operatingOutflows90d","향후 90일 운영 현금지출 (원리금 제외)"]]},
 {name:"고용",fields:[["employeesNow","현재 정기 고용인원"],["employeesBefore","12개월 전 정기 고용인원"]]},
 {name:"세무자료 대사",fields:[["financialRevenueAdjusted","조정 후 재무 매출"],["taxRevenueAdjusted","비교 기준 조정 후 세무 매출"]]},
 {name:"상환재원·원리금",fields:[["cashInterestInCFO","영업현금흐름에서 차감된 현금지급이자"],["maintenanceCapex","같은 기간 유지보수 설비 현금지출"],["debtService12m","향후 12개월 기존 원리금"],["newDebtService12m","같은 기간 검토하는 신규 원리금 (없음이 확인되면 0)"]]},
] as const;
export const factGroups = [
 {name:"운영계획",fields:[["site","현재 사업장·운영 기반 확인"],["executionPlan","인력·외주·설비와 연결된 90일 실행계획"],["costBasis","물량·비용 산출 근거"]]},
 {name:"금융조건",fields:[["debtReconciled","기존 부채 잔액·금리·만기·보증 대사"],["newTerms","신규 조건 출처·확인일"],["collateralRoom","담보·보증 중복과 가용여력 확인"]]},
 {name:"기술·사업 실행",fields:[["delivery","제품·서비스 수행 증빙"],["transaction","계약·발주·판매·납품 증빙"],["planLink","증빙과 이번 계획 연결"],["license","업종 필수 인허가·권리 유효 또는 해당 의무 없음"],["competence","관련 기술·자격·절차·숙련이력"],["relationship","핵심 고객·공급·수행관계 유지 근거"],["alternative","거래 중단·핵심인력 이탈 시 대체 수단"]]},
 {name:"자금수요",fields:[["usagePlan","항목·금액별 사용계획"],["amountBasis","견적·계약 등 금액 근거"],["netNeed","자체자금·확정조달·중복항목 차감"],["businessPurpose","사업 내용과 사용용도 일치"],["permittedPurpose","공고·약정의 허용용도와 중복제한 확인"]]},
] as const;
export const scoreStates = [
 {key:"payroll",name:"최근 3개월 급여·필수 고용 의무",options:[["timely","기한 내 이행"],["settled","지연 있었으나 해소"],["overdue","현재 미이행"],["not_applicable","해당 의무 없음 확인"]]},
 {key:"filing",name:"최근 12개월 적용 세목 신고",options:[["timely","기한 내 신고"],["settled","지연신고 해소"],["overdue","현재 기한 지난 미신고"],["not_due","아직 신고기한 도래 전 확인"]]},
 {key:"tax",name:"현재 국세·지방세 납부",options:[["clear","체납 없음"],["installment","공식 유예·분납 약정 이행 중"],["arrears","체납·약정 미이행"]]},
 {key:"arrears",name:"현재 대출·카드 연체",options:[["clear","현재 연체 없음"],["arrears","현재 연체 있음"]]},
 {key:"business",name:"현재 사업 상태",options:[["active","정상 운영"],["paused","휴업"],["closed","폐업"],["restructuring","회생·워크아웃"]]},
] as const;
