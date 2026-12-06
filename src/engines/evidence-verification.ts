import {numberGroups,type AutoScoreInput} from "./score-input";
import type {EvidenceDocument} from "./extended-input";
const fields=new Set<string>(numberGroups.flatMap(g=>g.fields.map(f=>f[0])));
const canonicalKeys=new Map([...fields,'taxArrears','loanArrears'].map(k=>[k.toLowerCase(),k]));
const aliases:Record<string,string>={"매출액":"revenueLatest","매출":"revenueLatest","전기매출액":"revenuePrevious","전전기매출액":"revenuePrevious2","영업이익":"operatingProfit","당기순이익":"netProfit","상각비":"depreciation","부채총계":"liabilities","자본총계":"equity","자산총계":"assets","차입금":"borrowings","유동자산":"currentAssets","유동부채":"currentLiabilities","영업활동현금흐름":"operatingCashFlow","현금성자산":"cash","체납액":"taxArrears","연체금액":"loanArrears"};
const moneyKeys=new Set([...fields].filter(k=>!["employeesNow","employeesBefore","monthsCompared"].includes(k)));
const units:Record<string,number>={"원":1,"KRW":1,"천원":1000,"백만원":1000000,"명":1,"개월":1};
const identity=(s:string)=>s.normalize("NFKC").replace(/[\s-]/g,"").toLowerCase();
const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export type Observation={field:string;value:number;unit:string;date:string;company:string;line:number;raw:string};
function csv(line:string){const cells:string[]=[];let cell="",quoted=false;for(let j=0;j<line.length;j++){const c=line[j];if(c==='"'){if(quoted&&line[j+1]==='"'){cell+='"';j++;}else quoted=!quoted;}else if(c===","&&!quoted){cells.push(cell.trim());cell="";}else cell+=c;}cells.push(cell.trim());return quoted?[]:cells;}
export function parseEvidence(text:string){
 const lines=text.replace(/\r/g,"").split("\n");let company="",date="",unit="";const rows:Observation[]=[];const issues:string[]=[];
 for(let j=0;j<lines.length;j++){
  const line=lines[j].trim();if(!line)continue;
  const meta=line.match(/^(기업식별|사업자등록번호|기준일|단위|company|asof|unit)\s*[:：]\s*(.+)$/i);
  if(meta){const k=meta[1].toLowerCase();if(['기업식별','사업자등록번호','company'].includes(k))company=meta[2].trim();else if(['기준일','asof'].includes(k))date=meta[2].trim();else unit=meta[2].trim();continue;}
  const cells=csv(line);let label="",amount="",u=unit,d=date,c=company;
  if(cells.length===5){[c,label,amount,u,d]=cells;}else{const pair=line.match(/^([^:：=]+)\s*[:：=]\s*([()\-\d, .]+)\s*(원|천원|백만원|명|개월)?\s*$/);if(!pair)continue;label=pair[1].trim();amount=pair[2].trim();u=pair[3]||unit;}
  const compact=label.replace(/\s/g,"");const field=canonicalKeys.get(compact.toLowerCase())||(Object.hasOwn(aliases,compact)?aliases[compact]:undefined);if(!field)continue;
  u=u.replace(/\s/g,'');if(u.toLowerCase()==='krw')u='KRW';
  const number=amount.trim().replace(/^\((.*)\)$/,"-$1").replace(/,/g,"");
  if(!/^-?\d+$/.test(number)||!units[u]||!validDate(d)||!c.trim()){issues.push(`${j+1}행: 기업·기준일·단위·정수 금액을 확인하세요.`);continue;}
  if((moneyKeys.has(field)||["taxArrears","loanArrears"].includes(field))&&!['원','KRW','천원','백만원'].includes(u)){issues.push(`${j+1}행: 금액 단위가 아닙니다.`);continue;}
  if(["employeesNow","employeesBefore"].includes(field)&&u!=="명"||field==="monthsCompared"&&u!=="개월"){issues.push(`${j+1}행: 인원·개월 단위를 확인하세요.`);continue;}
  const value=Number(number)*units[u];if(!Number.isSafeInteger(value)||Math.abs(value)>1e15){issues.push(`${j+1}행: 값의 범위를 확인하세요.`);continue;}
  rows.push({field,value,unit:u,date:d,company:c,line:j+1,raw:line.slice(0,300)});
 }
 return {rows,issues};
}
function previousYear(date:string,offset:number){if(!validDate(date))return "";const y=Number(date.slice(0,4))-offset;const m=Number(date.slice(5,7)),day=Number(date.slice(8));return `${y}-${String(m).padStart(2,'0')}-${String(Math.min(day,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,'0')}`;}
export function expectedEvidenceDate(key:string,base:AutoScoreInput){
 if(key==='revenuePrevious')return previousYear(base.financialDate,1);
 if(key==='revenuePrevious2')return previousYear(base.financialDate,2);
 if(key==='currentPreviousRevenue')return previousYear(base.currentDate,1);
 if(['currentRevenue','monthsCompared','cash','operatingOutflows90d','employeesNow','debtService12m','newDebtService12m','taxArrears','loanArrears'].includes(key))return base.currentDate;
 if(key==='employeesBefore')return previousYear(base.currentDate,1);
 return base.financialDate;
}
export function verifyEvidence(documents:EvidenceDocument[],base:AutoScoreInput,companyReference:string){
 const results:{name:string;sha256:string;method:string;coverage:string;confidence?:number;observations:(Observation&{status:string;expected:number|null})[];issues:string[]}[]=[];
 const hashes=new Set<string>();const conflicts:string[]=[];const observations=new Map<string,number>();let matched=0,unmapped=0;
 for(const doc of documents){
  if(hashes.has(doc.sha256)){conflicts.push("동일 파일 지문 중복: "+doc.name);continue;}hashes.add(doc.sha256);
  const parsed=parseEvidence(doc.text),issues=[...parsed.issues,...(doc.extractionWarnings||[])];
  if(doc.edited)issues.push("사용자가 판독 내용을 수정함 · 원본 대조 필요");
  const checked=parsed.rows.map(row=>{
   let status="일치";const expected=base.numbers[row.field]??null;const key=row.field+'|'+row.date;
   if(identity(row.company)!==identity(companyReference)){status="기업 불일치";conflicts.push(doc.name+": 기업 식별 불일치");}
   else if(row.date!==expectedEvidenceDate(row.field,base)){status="기간 불일치";conflicts.push(doc.name+": "+row.field+" 기준일 불일치");}
   else if(observations.has(key)&&observations.get(key)!==row.value){status="증빙 간 값 상충";conflicts.push(row.field+": 증빙 간 값 상충");}
   else if(row.field==='taxArrears'||row.field==='loanArrears'){
    const declared=row.field==='taxArrears'?base.states.tax:base.states.arrears;
    if(row.value<0){status="금액 확인 필요";conflicts.push(row.field+": 음수 금액");}
    else if(row.value>0&&declared==='clear'){status="입력 상태와 상충";conflicts.push(row.field+": 미납·연체 없음 입력과 상충");}
    else{status="문서 기재 관찰값 · 원기관 확인 필요";unmapped++;}
   }else if(expected===null){status="대조할 입력 없음";unmapped++;}
   else if(expected!==row.value){status="입력값 불일치";conflicts.push(row.field+": 입력값과 증빙 수치 불일치");}
   else matched++;
   observations.set(key,row.value);return {...row,status,expected};
  });
  if(!checked.length)issues.push("엄격한 형식으로 읽힌 수치 없음 · 원문·표를 확인하세요.");
  if(doc.method==='ocr')issues.push("OCR 판독은 원본 수치·부호·단위 대조가 필요합니다.");
  if(doc.confidence!==undefined&&doc.confidence<85)issues.push("OCR 평균 신뢰도 85 미만 · 자동 확정 금지");
  if(doc.coverage!=='all')issues.push("일부 페이지만 판독했습니다. 제외 페이지 확인이 필요합니다.");
  results.push({name:doc.name,sha256:doc.sha256,method:doc.method,coverage:doc.coverage,confidence:doc.confidence,observations:checked,issues});
 }
 for(const d of results){const groups=new Map<string,Record<string,number>>();for(const row of d.observations){if(!['assets','liabilities','equity'].includes(row.field))continue;const key=identity(row.company)+'|'+row.date;const group=groups.get(key)||{};group[row.field]=row.value;groups.set(key,group);}for(const group of groups.values())if(group.assets!==undefined&&group.liabilities!==undefined&&group.equity!==undefined&&Math.abs(group.assets-group.liabilities-group.equity)>Math.max(1,Math.abs(group.assets)*0.001))conflicts.push(d.name+': 문서 내 자산=부채+자본 대사 불일치');}
 return {version:"barun-evidence-v0.1-2026-12-06",documents:results,matched,unmapped,conflicts:[...new Set(conflicts)],
  status:conflicts.length?"수치·기업·기간 상충 확인 필요":!documents.length?"증빙 미제출":matched&&results.every(r=>!r.issues.length)?"기재 수치와 입력 대사 일치 · 진위 미확인":"판독·자료 보완 필요",
  authenticityVerified:false,rawFilesStored:false,
  note:"고객 기기에서 읽은 텍스트와 입력 수치의 대사입니다. 파일 지문은 식별용이며 발급 진위·위변조 여부를 인증하지 않습니다. 원본은 서버로 전송·저장하지 않고 판독 내용·지문은 보고서 저장 시 함께 보관됩니다."};
}
