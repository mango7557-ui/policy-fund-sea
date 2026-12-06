import {calculateAutomaticScore,validateScoreInput} from "./automatic-score";
import {axes,extendedVersion,institutionModels,specialModels,type Axis,type ExtendedInput} from "./extended-input";
import {verifyEvidence} from "./evidence-verification";
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const date=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const allSpecialKeys=new Set(Object.values(specialModels).flatMap(m=>m.metrics.flatMap(x=>x.facts?.map((_,j)=>x.id+'_'+j)||[])));
export function validateExtendedInput(v:unknown):asserts v is ExtendedInput{
 if(!object(v)||v.version!==extendedVersion||typeof v.companyReference!=='string'||!v.companyReference.trim()||v.companyReference.length>100)throw Error('기업 식별명과 확장 진단 버전을 확인하세요.');
 validateScoreInput(v.base);
 if(!object(v.specialFacts)||!object(v.institutions)||!Array.isArray(v.documents)||v.documents.length>6)throw Error('유형별 입력과 증빙은 최대 6개로 확인하세요.');
 for(const [k,f] of Object.entries(v.specialFacts))if(!allSpecialKeys.has(k)||!['yes','no'].includes(String(f)))throw Error('유형별 근거 확인값이 올바르지 않습니다.');
 if(v.market!==undefined&&!['idea','poc','contract','repeat'].includes(String(v.market)))throw Error('시장검증 단계를 확인하세요.');
 for(const k of ['monthlyIn','monthlyOut'])if(v[k]!==undefined&&(typeof v[k]!=='number'||!Number.isSafeInteger(v[k])||(v[k] as number)<0||(v[k] as number)>1e15))throw Error('월 현금 유입·유출은 원 단위 정수로 입력하세요.');
 for(const [id,f] of Object.entries(v.institutions)){
  if(!institutionModels.some(m=>m.id===id)||!object(f))throw Error('기관 입력을 확인하세요.');
  if(f.qualification!==undefined&&!['yes','no'].includes(String(f.qualification)))throw Error('기본조건 확인값을 확인하세요.');
  if(f.source!==undefined&&(typeof f.source!=='string'||f.source.length>500))throw Error('공고 출처 길이를 확인하세요.');
  if(f.checkedOn!==undefined&&!date(f.checkedOn))throw Error('공고 확인일을 확인하세요.');
 }
 for(const d of v.documents){
  if(!object(d)||typeof d.name!=='string'||!d.name.trim()||d.name.length>200||/[\\/\x00-\x1f]/.test(d.name)||typeof d.sha256!=='string'||!/^[a-f0-9]{64}$/.test(d.sha256)||!['text','pdf','ocr'].includes(String(d.method))||typeof d.text!=='string'||d.text.length>20000||typeof d.coverage!=='string'||d.coverage.length>100)throw Error('증빙 파일명·지문·판독량을 확인하세요.');
  if(d.confidence!==undefined&&(typeof d.confidence!=='number'||!Number.isFinite(d.confidence)||d.confidence<0||d.confidence>100))throw Error('OCR 신뢰도 범위를 확인하세요.');
  if(d.edited!==undefined&&typeof d.edited!=='boolean'||d.extractionWarnings!==undefined&&(!Array.isArray(d.extractionWarnings)||d.extractionWarnings.length>30||d.extractionWarnings.some(x=>typeof x!=='string'||x.length>300)))throw Error('판독 경고 형식을 확인하세요.');
 }
}
type PreparedAxis={key:Axis;points:number;available:number;weight:number};
export function assessExtended(raw:unknown,today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date())){
 validateExtendedInput(raw);const input=raw,base=calculateAutomaticScore(input.base,today);const evidence=verifyEvidence(input.documents,input.base,input.companyReference);
 const gates:string[]=[];
 const age=input.base.currentDate?(Date.parse(input.base.asOf)-Date.parse(input.base.currentDate))/86400000:Infinity;
 if(!Number.isFinite(age)||age<0||age>30)gates.push('30일 이내 현재 자료 기준일 확인 필요');
 if(!input.base.states.tax||!input.base.states.arrears||!input.base.states.business)gates.push('현재 납세·연체·사업 상태 확인 필요');
 if(input.base.states.tax==='arrears'||input.base.states.arrears==='arrears')gates.push('체납·연체 확인 · 전문가 검토 우선');
 if(input.base.states.tax==='installment')gates.push('분납·유예의 기관별 예외 확인 필요');
 if(input.base.states.business&&input.base.states.business!=='active')gates.push('휴폐업·회생 상태의 별도 검토 필요');
 if(input.base.numbers.equity!==undefined&&input.base.numbers.equity<=0)gates.push('자본총계 0 이하 · 구조개선 검토');
 if(input.base.profile==='restructuring')gates.push('구조개선형은 준비도와 무관하게 전문가 검토 우선');
 if(evidence.conflicts.length)gates.push('증빙의 수치·기업·기간 상충 해소 필요');
 if(!input.documents.length)gates.push('증빙 미제출 · 기관별 순위 보류');
 if(input.documents.length&&(!evidence.matched||evidence.unmapped))gates.push('대사할 입력값·추가 관찰항목의 확인 필요');
 if(evidence.documents.some(d=>d.issues.length))gates.push('판독·미대사 자료의 원본 확인 필요');
 let prepared:PreparedAxis[]=[];
 const model=input.base.profile==='general'?null:specialModels[input.base.profile];
 const special=model?{
  title:model.title,version:extendedVersion,metrics:model.metrics.map(m=>{
   if(m.market){const p=input.market===undefined?null:{idea:0,poc:5,contract:15,repeat:20}[input.market];return {...m,points:p,available:p===null?0:20,weight:20,observation:input.market||'미확인'};}
   if(m.cash){
    const cash=input.base.numbers.cash;const known=cash!==undefined&&input.monthlyIn!==undefined&&input.monthlyOut!==undefined&&Number.isFinite(age)&&age>=0&&age<=30;
    const burn=known?input.monthlyOut!-input.monthlyIn!:null;
    const months=known&&burn!>0?cash!/burn!:null;
    // Integer cross-products at the 3/6/12-month boundaries.
    const points=!known?null:burn!<=0?(input.monthlyIn!>0?20:0):BigInt(cash!)>=BigInt(burn!)*12n?20:BigInt(cash!)>=BigInt(burn!)*6n?15:BigInt(cash!)>=BigInt(burn!)*3n?10:cash!>0?5:0;
    return {...m,points,available:known?20:0,weight:20,observation:months===null?(known?(burn!<=0?'순현금 소진 없음 · 활동 여부 확인':'미확인'):'미확인'):`약 ${months.toFixed(2)}개월`};
   }
   const known=m.facts!.map((_,j)=>input.specialFacts[m.id+'_'+j]);
   return {...m,points:known.some(x=>x!==undefined)?known.filter(x=>x==='yes').length*5:null,available:known.filter(x=>x!==undefined).length*5,weight:20,observation:`${known.filter(x=>x!==undefined).length}/4개 확인`};
  })
 }:null;
 if(special){prepared=axes.map(key=>{const list=special.metrics.filter(m=>m.axis===key);return {key,points:list.reduce((s,m)=>s+(m.points??0),0),available:list.reduce((s,m)=>s+m.available,0),weight:list.reduce((s,m)=>s+m.weight,0)};});}
 else{
  const domainMap:Record<Axis,string[]>={business:['growth','technology'],finance:['profit','stability','cash','borrowing'],operations:['employment'],compliance:['tax'],purpose:['fit']};
  prepared=axes.map(key=>{const list=base.domains.filter(d=>domainMap[key].includes(d.key));return {key,points:list.reduce((s,d)=>s+d.points,0),available:list.reduce((s,d)=>s+d.available,0),weight:list.reduce((s,d)=>s+d.weight,0)};});
  gates.push(...base.gates);
 }
 const uniqueGates=[...new Set(gates)];
 const institutions=institutionModels.map(m=>{
  const pieces=prepared.map((a,j)=>({axis:a.key,points:a.weight?a.points/a.weight*m.weights[j]:0,available:a.weight?a.available/a.weight*m.weights[j]:0,weight:m.weights[j]}));
  const points=pieces.reduce((s,p)=>s+p.points,0),available=pieces.reduce((s,p)=>s+p.available,0);
  const f=input.institutions[m.id];const problems:string[]=[];
  if(f?.qualification===undefined)problems.push('공고 기본조건 입력 확인 필요');else if(f.qualification==='no')problems.push('기본조건 미충족 입력 · 해당 상품 재확인');
  let sourceValid=false;
  try{const url=new URL(f?.source||'');sourceValid=url.protocol==='https:'&&!url.username&&!url.password&&m.hosts.some(h=>url.hostname===h||url.hostname.endsWith('.'+h));}catch{}
  if(!sourceValid)problems.push(m.hosts.length?'허용 기관 공식 출처 확인 필요':'개별 은행·조합·투자기관의 출처 검토 필요');
  const days=f?.checkedOn?(Date.parse(input.base.asOf)-Date.parse(f.checkedOn))/86400000:Infinity;
  if(!Number.isFinite(days)||days<0||days>30)problems.push('30일 이내 공고 확인일 필요');
  if(available<99.999999)problems.push('평가 입력 부족 · 100점 환산하지 않음');
  if(uniqueGates.length)problems.push('위험·증빙 검토 우선');
  return {id:m.id,name:m.name,points:Math.round(points*100)/100,available:Math.round(available*100)/100,complete:available>=99.999999,rank:null as number|null,
   status:problems.length?'추가 확인 필요':'내부 준비도 잠정 비교',problems,axes:pieces,source:f?.source||'',checkedOn:f?.checkedOn||'',qualifiedByInput:f?.qualification||'unknown'};
 });
 // No lender approval decision. Only compare complete, unblocked internal readiness inputs.
 const ordered=institutions.filter(x=>!x.problems.length).sort((a,b)=>b.points-a.points||a.id.localeCompare(b.id));
 let position=0,last:number|null=null;for(let j=0;j<ordered.length;j++){if(ordered[j].points!==last)position=j+1;ordered[j].rank=position;last=ordered[j].points;}
 return {version:extendedVersion,calculatedAt:new Date().toISOString(),companyReference:input.companyReference,asOf:input.base.asOf,profile:input.base.profile,
  special:special?{...special,points:special.metrics.reduce((s,m)=>s+(m.points??0),0),available:special.metrics.reduce((s,m)=>s+m.available,0),note:'특수유형 내부 준비도 참고값 · 일반기업 점수와 직접 비교하지 않음'}:null,
  institutions,evidence,gates:uniqueGates,stage:null,verification:'고객 입력·판독 내용 기반 · 전문가 검토 전',
  note:'v9.0·v5.0~v5.2의 평가 관점을 내부 준비도 모형으로 구현했습니다. 신규 가중치와 현금 유지기간 구간은 실기업 보정 전 잠정 기준입니다. 기관 비공개 배점·신용등급·승인확률이 아닙니다. 공고 URL은 입력 출처의 도메인·확인일을 검사하며 공고 내용·발급 진위는 별도 검토가 필요합니다.'};
}
export type ExtendedResult=ReturnType<typeof assessExtended>;
