import {scoreDomains} from "./barun-score";
import {automaticScoreVersion,numberGroups,factGroups,scoreStates,type AutoScoreInput} from "./score-input";
type Metric={id:string;domain:string;points:number|null;available:number;weight:number;value:number|string|null;note:string};
type Ratio={numerator:number;denominator:number;scale:number};
const fraction=(numerator:number,denominator:number,scale=100):Ratio=>({numerator,denominator,scale});
const numeric=(x:Ratio)=>x.numerator/x.denominator*x.scale;
// Compare integer-won ratios before display rounding, avoiding floating-point boundary errors.
const compare=(x:Ratio,boundary:number)=>{
 const left=BigInt(x.numerator)*BigInt(x.scale)*1000n;
 const right=BigInt(x.denominator)*BigInt(Math.round(boundary*1000));
 return left<right?-1:left>right?1:0;
};
export type AutoScoreResult=ReturnType<typeof calculateAutomaticScore>;
const signed=new Set(["operatingProfit","netProfit","equity","operatingCashFlow"]);
const numberKeys=new Set<string>(numberGroups.flatMap(g=>g.fields.map(f=>f[0])));
const factKeys=new Set<string>(factGroups.flatMap(g=>g.fields.map(f=>f[0])));
const profiles=["general","startup","sole","agriculture","restructuring"];
function validDate(d:string){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;}
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
export function validateScoreInput(input:unknown):asserts input is AutoScoreInput {
 if(!obj(input)||input.version!==automaticScoreVersion||!profiles.includes(String(input.profile)))throw Error("점수 기준 버전과 기업유형을 확인하세요.");
 for(const k of ["asOf","financialDate","currentDate"])if(typeof input[k]!=="string"||(input[k]!==""&&!validDate(input[k] as string)))throw Error("날짜를 확인하세요.");
 if(!input.asOf||typeof input.evidence!=="string"||!input.evidence.trim()||input.evidence.length>3000)throw Error("진단 기준일과 자료 출처를 입력하세요.");
 if(input.periodsComparable!==undefined&&!["yes","no"].includes(String(input.periodsComparable)))throw Error("비교 기간 확인값이 올바르지 않습니다.");
 for(const k of ["numbers","facts","states","dates"])if(!obj(input[k]))throw Error("산정 입력 형식을 확인하세요.");
 for(const [k,v] of Object.entries(input.numbers as object)){
  if(!numberKeys.has(k)||typeof v!=="number"||!Number.isSafeInteger(v)||Math.abs(v)>1e15||(!signed.has(k)&&v<0))throw Error("원 단위 정수·인원·개월 수를 확인하세요: "+k);
  if(["employeesNow","employeesBefore","monthsCompared"].includes(k)&&!Number.isInteger(v))throw Error("인원·개월 수는 정수로 입력하세요.");
 }
 for(const [k,v] of Object.entries(input.facts as object))if(!factKeys.has(k)||!["yes","no"].includes(String(v)))throw Error("증빙 확인값을 확인하세요.");
 for(const [k,v] of Object.entries(input.states as object))if(!scoreStates.some(s=>s.key===k&&s.options.some(o=>o[0]===v)))throw Error("상태값을 확인하세요.");
 for(const [k,v] of Object.entries(input.dates as object))if(!["execution","needed"].includes(k)||typeof v!=="string"||!validDate(v))throw Error("실행·필요일을 확인하세요.");
 if(input.maturities!==undefined&&(!Array.isArray(input.maturities)||input.maturities.length!==12||input.maturities.some(v=>typeof v!=="number"||!Number.isSafeInteger(v)||v<0||v>1e15)))throw Error("월별 만기 원금은 원 단위 정수 12개를 입력하세요.");
 if(input.maturities!==undefined&&(input.maturities as number[]).reduce((s,v)=>s+v,0)>1e15)throw Error("월별 만기 원금 합계가 입력 범위를 초과했습니다.");
}
export function calculateAutomaticScore(raw:unknown, today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul"}).format(new Date())){
 validateScoreInput(raw);const i=raw,n=i.numbers;const metrics:Metric[]=[];const gates=new Set<string>();const warnings=new Set<string>();
 if(!validDate(today)||i.asOf>today)throw Error("진단 기준일은 오늘 이후일 수 없습니다.");
 const age=(d:string)=>(Date.parse(i.asOf)-Date.parse(d))/86400000;
 const currentOK=!!i.currentDate&&age(i.currentDate)>=0&&age(i.currentDate)<=30;
 const oldest=new Date(i.asOf+"T00:00:00Z");const month=oldest.getUTCMonth()-18;
 // Month arithmetic with day clamped to the last day of the target month.
 const last=new Date(Date.UTC(oldest.getUTCFullYear(),month+1,0));
 const limit=new Date(Date.UTC(oldest.getUTCFullYear(),month,Math.min(oldest.getUTCDate(),last.getUTCDate()))).toISOString().slice(0,10);
 const financialOK=!!i.financialDate&&i.financialDate<=i.asOf&&i.financialDate>=limit;
 const comparable=i.periodsComparable==="yes";
 if(!financialOK)gates.add("결산 기준일 확인·18개월 이내 자료 보완");
 if(!currentOK)gates.add("30일 이내 현재 자료 확인 필요");
 if(!comparable)gates.add("같은 회계범위·기간의 비교 자료 확인 필요");
 if(["startup","sole","restructuring"].includes(i.profile))gates.add("특수유형 전용 검토 필요 · 일반형 종합단계 보류");
 if(i.profile==="agriculture")warnings.add("계절·생산주기가 같은 비교 자료인지 전문가 확인 필요");
 const all=(...keys:string[])=>keys.every(k=>n[k]!==undefined);
 const v=(k:string)=>n[k]!;
 const add=(id:string,domain:string,weight:number,value:number|string|Ratio|null,points:number|null,note:string,usable=true)=>{
  const p=usable?points:null;
  metrics.push({id,domain,weight,value:usable?(value&&typeof value==="object"?numeric(value):value):null,points:p,available:p===null?0:weight,note:usable?note:"자료·기준일·비교기간 확인 필요"});
 };
 const pct=(a:string,b:string)=>all(a,b)&&v(b)>0?fraction(v(a),v(b)):null;
 const high=(x:Ratio|null,rows:[number,number][],fallback=0)=>x===null?null:rows.find(r=>compare(x,r[0])>=0)?.[1]??fallback;
 const low=(x:Ratio|null,rows:[number,number][],fallback=0)=>x===null?null:rows.find(r=>compare(x,r[0])<=0)?.[1]??fallback;
 const f=financialOK,fc=f&&comparable,c=currentOK;
 const g1=all("revenueLatest","revenuePrevious")&&v("revenuePrevious")>0?fraction(v("revenueLatest")-v("revenuePrevious"),v("revenuePrevious")):null;
 add("G1","growth",8,g1,high(g1,[[20,8],[10,6],[0,4],[-10,2]]),"최근 결산 매출 증가율 (%)",fc);
 const g2=all("revenuePrevious2","revenuePrevious","revenueLatest")&&[v("revenuePrevious2"),v("revenuePrevious"),v("revenueLatest")].every(x=>x>0);
 const [r0,r1,r2]=[v("revenuePrevious2"),v("revenuePrevious"),v("revenueLatest")];
 add("G2","growth",4,g2?`${r0} → ${r1} → ${r2}`:null,g2?(r0<r1&&r1<r2?4:r0<=r1&&r1<=r2?3:r2>r1?2:0):null,"3개년 매출 흐름",fc);
 const g3=all("currentRevenue","currentPreviousRevenue","monthsCompared")&&v("currentPreviousRevenue")>0&&v("monthsCompared")>=3&&v("monthsCompared")<=12?fraction(v("currentRevenue")-v("currentPreviousRevenue"),v("currentPreviousRevenue")):null;
 add("G3","growth",3,g3,high(g3,[[10,3],[0,2],[-10,1]]),"전년 동기간 누적 매출 증가율 (%)",c&&comparable);
 const p1=pct("operatingProfit","revenueLatest"),p2=pct("netProfit","revenueLatest");
 const p3=all("operatingProfit","depreciation","revenueLatest")&&v("revenueLatest")>0?fraction(v("operatingProfit")+v("depreciation"),v("revenueLatest")):null;
 add("P1","profit",6,p1,p1===null?null:high(p1,[[10,6],[5,4]],p1.numerator>0?2:0),"영업이익률 (%)",f);
 add("P2","profit",3,p2,p2===null?null:high(p2,[[5,3],[1,2]],p2.numerator>0?1:0),"순이익률 (%)",f);
 add("P3","profit",3,p3,p3===null?null:high(p3,[[15,3],[8,2]],p3.numerator>0?1:0),"EBITDA 마진 (%)",f);
 const s1=pct("liabilities","equity"),s2=pct("equity","assets"),s3=pct("borrowings","assets");
 if(n.equity!==undefined&&v("equity")<=0)gates.add("자본총계 0 이하 · 구조개선 검토 우선");
 const mismatch=all("assets","liabilities","equity")&&Math.abs(v("assets")-v("liabilities")-v("equity"))>Math.max(1,v("assets")*0.001);
 if(mismatch)gates.add("자산·부채·자본 원자료 대사 필요");
 add("S1","stability",7,s1,low(s1,[[100,7],[200,5],[300,3],[500,1]]),"부채비율 (%)",f&&!mismatch);
 add("S2","stability",4,s2,high(s2,[[40,4],[25,3],[10,1]]),"자기자본비율 (%)",f&&!mismatch);
 add("S3","stability",4,s3,low(s3,[[20,4],[35,3],[50,1]]),"차입금의존도 (%)",f&&!mismatch);
 let c1=pct("currentAssets","currentLiabilities");let c1p=high(c1,[[200,4],[150,3],[100,2],[70,1]]);
 if(all("currentAssets","currentLiabilities")&&v("currentLiabilities")===0&&v("currentAssets")>0){c1=null;c1p=4;}
 const c2=pct("operatingCashFlow","revenueLatest"),c3=all("cash","operatingOutflows90d")&&v("operatingOutflows90d")>0?fraction(v("cash")*3,v("operatingOutflows90d"),1):null;
 add("C1","cash",4,c1p===4&&c1===null?"유동부채 없음 확인":c1,c1p,"유동비율 (%)",f);
 add("C2","cash",5,c2,c2===null?null:high(c2,[[10,5],[5,4]],c2.numerator>0?2:0),"영업현금흐름률 (%)",f);
 add("C3","cash",3,c3,high(c3,[[3,3],[1.5,2],[0.5,1]]),"운영 현금 완충기간 (개월) · 계획값",c);
 const e1=pct("employeesNow","employeesBefore");
 add("E1","employment",4,e1,high(e1,[[100,4],[90,3],[75,1]]),"고용 유지율 (%)",c);
 const state=(key:string,mapping:Record<string,number>)=>i.states[key]===undefined?null:mapping[i.states[key]!]??null;
 add("E2","employment",3,i.states.payroll??null,state("payroll",{timely:3,settled:1,overdue:0,not_applicable:3}),"급여·고용 의무 이행",c);
 const checks=(id:string,domain:string,keys:string[],usable:boolean)=>{
  const known=usable?keys.filter(k=>i.facts[k]!==undefined):[];
  metrics.push({id,domain,weight:keys.length,available:known.length,points:known.length?known.filter(k=>i.facts[k]==="yes").length:null,value:known.length?`${known.length}/${keys.length}개 확인`:null,note:"증빙 미확인은 0점으로 간주하지 않음"});
 };
 checks("E3","employment",["site","executionPlan","costBasis"],c);
 add("T1","tax",4,i.states.filing??null,state("filing",{timely:4,settled:2,overdue:0,not_due:4}),"적용 세목 신고 이행",c);
 add("T2","tax",4,i.states.tax??null,state("tax",{clear:4,installment:2,arrears:0}),"현재 납세 이행",c);
 const t3=all("financialRevenueAdjusted","taxRevenueAdjusted")?fraction(Math.abs(v("financialRevenueAdjusted")-v("taxRevenueAdjusted")),Math.max(Math.abs(v("financialRevenueAdjusted")),Math.abs(v("taxRevenueAdjusted")),1)):null;
 add("T3","tax",2,t3,low(t3,[[1,2],[5,1]]),"기준 조정 후 잔여 차이율 (%)",f&&comparable);
 if(fc&&t3!==null&&compare(t3,5)>0)gates.add("조정 후 매출자료 불일치 5% 초과");
 if([i.states.tax,i.states.arrears].includes("arrears"))gates.add("현재 체납·연체 · 전문가 검토 우선");
 if(i.states.filing==="overdue"||i.states.payroll==="overdue")gates.add("현재 신고·고용 의무 미이행 확인 필요");
 if(i.states.tax==="installment")gates.add("납부 유예·분납의 상품별 자격 확인 필요");
 if(i.states.business&&i.states.business!=="active")gates.add("휴폐업·회생 등 사업 상태 확인 필요");
 if(!i.states.arrears||!i.states.business)gates.add("현재 연체·사업 상태 추가 확인 필요");
 const resource=all("operatingCashFlow","cashInterestInCFO","maintenanceCapex")?v("operatingCashFlow")+v("cashInterestInCFO")-v("maintenanceCapex"):null;
 const service=all("debtService12m","newDebtService12m")?v("debtService12m")+v("newDebtService12m"):null;
 const b1=resource!==null&&service!==null&&service>0?fraction(resource,service,1):null;
 const b1p=resource!==null&&service===0?(resource>=0?6:0):high(b1,[[1.5,6],[1.2,4],[1,2]]);
 add("B1","borrowing",6,service===0&&resource!==null?"원리금 의무 없음":b1,b1p,"상환재원 / 기존·신규 원리금 (배)",f&&c);
 if(f&&c&&resource!==null&&service!==null&&resource<service)gates.add("상환재원 부족 · 신규 차입 전문가 점검");
 if(f&&n.operatingCashFlow!==undefined&&v("operatingCashFlow")<0)gates.add("영업현금흐름 음수 · 차입 부담 점검");
 let b2:Ratio|null=null;
 if(i.maturities){const total=i.maturities.reduce((a,b)=>a+b,0);b2=total===0?fraction(0,1):fraction(Math.max(...Array.from({length:10},(_,j)=>i.maturities!.slice(j,j+3).reduce((a,b)=>a+b,0))),total);}
 add("B2","borrowing",3,b2,low(b2,[[25,3],[50,2],[75,1]]),"3개월 최대 원금 만기 집중도 (%)",c);
 checks("B3","borrowing",["debtReconciled","newTerms","collateralRoom"],c);
 checks("K1","technology",["delivery","transaction","planLink"],c);
 checks("K2","technology",["license","competence"],c);
 checks("K3","technology",["relationship","alternative"],c);
 checks("F1","fit",["usagePlan","amountBasis","netNeed"],c);
 checks("F2","fit",["businessPurpose","permittedPurpose"],c);
 const datesKnown=!!i.dates.execution&&!!i.dates.needed;
 if(datesKnown&&(i.dates.execution!<i.asOf||i.dates.needed!<i.asOf))gates.add("실행·필요일이 진단 기준일 이전 · 일정 재확인");
 const futureDates=datesKnown&&i.dates.execution!>=i.asOf&&i.dates.needed!>=i.asOf;
 add("F3","fit",2,futureDates?`${i.dates.execution} / ${i.dates.needed}`:null,futureDates?(i.dates.execution!<=i.dates.needed!?2:0):null,"근거 있는 예상 실행일과 필요일",c);
 const domains=scoreDomains.map(d=>{const list=metrics.filter(m=>m.domain===d.key);return {...d,points:list.reduce((s,m)=>s+(m.points??0),0),available:list.reduce((s,m)=>s+m.available,0)};});
 const points=domains.reduce((s,d)=>s+d.points,0),available=domains.reduce((s,d)=>s+d.available,0);
 const complete=available===100;const hold=gates.size>0;
 if(!complete)warnings.add("미확인 항목의 배점을 제외한 부분 결과 · 100점으로 환산하지 않음");
 return {version:automaticScoreVersion,calculatedAt:new Date().toISOString(),asOf:i.asOf,profile:i.profile,points,available,complete,hold,
  status:hold?"전문가 확인·자료 보완 우선":complete?"참고 계산 완료 · 증빙 검토 대기":"부분 계산 · 자료 보완 필요",
  stage:null,verification:"고객 입력 · 증빙 미검증",domains,metrics,gates:[...gates],warnings:[...warnings],
  note:"일반형 v0.1의 잠정 환산기준으로 계산한 내부 참고값입니다. 실기업 보정·전문가 검토 전이며 금융기관 신용등급·승인확률이 아닙니다. 종합 진단단계는 증빙 검토 전 발행하지 않습니다."};
}
