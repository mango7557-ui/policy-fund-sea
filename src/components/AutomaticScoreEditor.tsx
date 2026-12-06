"use client";
import {useState} from "react";
import {usesPublicPages} from "../public-site.mjs";
import {automaticScoreVersion,numberGroups,factGroups,scoreStates,type AutoScoreInput,type Fact} from "../engines/score-input";
import type {AutoScoreResult} from "../engines/automatic-score";
export type AutomaticAssessment={input:AutoScoreInput;result:AutoScoreResult};
async function endpoint(){
 if(!usesPublicPages())return "/api/chat";
 const r=await fetch("./server-connection.json",{cache:"no-store",signal:AbortSignal.timeout(4000)});
 if(!r.ok)throw Error("상담 서버 주소를 확인하지 못했습니다.");
 const c=await r.json();if(c.chatOrigin!=="https://chat.barunfund.kr")throw Error("검증된 상담 서버 연결이 필요합니다.");
 return c.chatOrigin+"/api/chat";
}
export function AutomaticScoreEditor({initial,onSave}:{initial?:AutomaticAssessment;onSave:(s:AutomaticAssessment)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");const i=initial?.input;
 const defaultDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul"}).format(new Date());
 return <details className="report-actions automatic-score-editor"><summary>기업자료로 바른포트 점수 자동 계산</summary>
 <p>알고 계신 항목부터 입력하세요. 빈 항목은 미확인으로 남고, 확인된 점수만 계산합니다. 금액은 모두 원 단위입니다.</p>
 <p>계산할 때 입력한 기업자료를 바른자금 상담 서버로 전송합니다. 생성형 AI로 보내지 않으며, 보고서는 회원 보관함에서 직접 저장할 때 보관됩니다.</p>
 <form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError("");const f=new FormData(e.currentTarget);
  try{
   const numbers:AutoScoreInput["numbers"]={},facts:AutoScoreInput["facts"]={},states:AutoScoreInput["states"]={},dates:AutoScoreInput["dates"]={};
   for(const g of numberGroups)for(const [key]of g.fields){const s=String(f.get(key)??"").trim();if(s)numbers[key]=Number(s);}
   for(const g of factGroups)for(const [key]of g.fields){const s=String(f.get(key)??"");if(s)facts[key]=s as Fact;}
   for(const s of scoreStates){const value=String(f.get(s.key)??"");if(value)states[s.key]=value;}
   for(const k of ["execution","needed"]){const value=String(f.get(k)??"");if(value)dates[k]=value;}
   const maturityText=String(f.get("maturities")??"").trim();
   const periods=String(f.get("periodsComparable")??"");
   const input:AutoScoreInput={version:automaticScoreVersion,profile:String(f.get("profile")) as AutoScoreInput["profile"],asOf:String(f.get("asOf")),financialDate:String(f.get("financialDate")),currentDate:String(f.get("currentDate")),evidence:String(f.get("evidence")),numbers,facts,states,dates,...(periods?{periodsComparable:periods as Fact}:{}),...(maturityText?{maturities:maturityText.split(/[,，\s]+/).map(Number)}:{})};
   const r=await fetch(await endpoint(),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"calculate_score",input}),signal:AbortSignal.timeout(15000)});
   const body=await r.json();if(!r.ok)throw Error(body.error||"자동 산정 요청을 완료하지 못했습니다.");
   if(body.result?.version!==automaticScoreVersion||!Array.isArray(body.result?.metrics)||body.result.metrics.length!==27)throw Error("산정 결과 형식을 확인하지 못했습니다.");
   onSave({input,result:body.result});
  }catch(e){setError(e instanceof Error?e.message:"입력과 서버 연결을 확인하세요.");}finally{setBusy(false);}
 }}>
 <label>기업유형<select name="profile" defaultValue={i?.profile||"general"}><option value="general">일반기업</option><option value="startup">창업초기·비교자료 부족</option><option value="sole">직원 없는 1인 기업</option><option value="agriculture">농어업·계절형</option><option value="restructuring">회생·구조개선</option></select></label>
 <label>진단 기준일<input type="date" name="asOf" required defaultValue={i?.asOf||defaultDay}/></label>
 <label>최근 결산 종료일<input type="date" name="financialDate" defaultValue={i?.financialDate}/></label>
 <label>현재 고용·납세·금융·현금 자료 기준일<input type="date" name="currentDate" defaultValue={i?.currentDate}/></label>
 <label>매출 비교자료의 기간·회계범위·계절이 같은가요?<select name="periodsComparable" defaultValue={i?.periodsComparable||""}><option value="">아직 확인하지 못했어요</option><option value="yes">같은 기준으로 비교했어요</option><option value="no">맞지 않아 추가 확인이 필요해요</option></select></label>
 {numberGroups.map(g=><details key={g.name}><summary>{g.name} 자료 입력</summary>{g.fields.map(([key,label])=><label key={key}>{label}{!["employeesNow","employeesBefore","monthsCompared"].includes(key)&&" (원)"}<input name={key} type="number" step="1" min={["operatingProfit","netProfit","equity","operatingCashFlow"].includes(key)?undefined:0} max="1000000000000000" defaultValue={i?.numbers[key]}/></label>)}</details>)}
 <details><summary>신고·납부·사업 상태 확인</summary>{scoreStates.map(s=><label key={s.key}>{s.name}<select name={s.key} defaultValue={i?.states[s.key]||""}><option value="">미확인</option>{s.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}</details>
 {factGroups.map(g=><details key={g.name}><summary>{g.name} 근거 확인</summary>{g.fields.map(([key,label])=><label key={key}>{label}<select name={key} defaultValue={i?.facts[key]||""}><option value="">아직 확인하지 못했어요</option><option value="yes">근거를 확인했어요</option><option value="no">없거나 충족하지 못해요</option></select></label>)}</details>)}
 <details><summary>원금 만기·실행 일정</summary><label>향후 12개월 월별 만기 원금 (원, 12개 금액을 쉼표로 구분)<textarea name="maturities" maxLength={300} defaultValue={i?.maturities?.join(", ")} placeholder="예: 0, 0, 1000000, 0, 0, 1000000, 0, 0, 1000000, 0, 0, 1000000"/></label><label>출처로 확인한 예상 실행일<input name="execution" type="date" defaultValue={i?.dates.execution}/></label><label>자금이 필요한 날짜<input name="needed" type="date" defaultValue={i?.dates.needed}/></label></details>
 <label>자료 출처·대상기간·확인한 조건·메모<textarea name="evidence" maxLength={3000} required defaultValue={i?.evidence}/></label>
 <p>잠정 기준 v0.1의 참고 계산입니다. 입력 사실과 증빙은 전문가 검토가 필요하며, 승인확률·신용등급을 생성하지 않습니다.</p>
 <button type="submit" disabled={busy}>{busy?"자료로 점수를 계산하고 있어요…":"자동 계산하고 새 보고서에 반영"}</button><p role="alert">{error}</p>
 </form></details>;
}
export function AutomaticScoreSummary({assessment}:{assessment:AutomaticAssessment}){
 const r=assessment.result;
 return <section aria-label="바른포트 자동 산정 결과"><h3>바른포트 자동 산정 · 참고 결과</h3><p><strong>{r.points}점 / 확인된 배점 {r.available}점</strong> · 전체 배점 100점</p><p>{r.status} · {r.verification}</p>
 <dl>{r.domains.map(d=><div key={d.key}><dt>{d.name}</dt><dd>{d.points}점 / 확인 {d.available}점 (영역 배점 {d.weight}점)</dd></div>)}</dl>
 <ul>{r.gates.map(g=><li key={g}>{g}</li>)}{r.warnings.map(w=><li key={w}>{w}</li>)}</ul>
 <details><summary>항목별 계산값과 미확인 자료</summary><dl>{r.metrics.map(m=><div key={m.id}><dt>{m.id} · {m.note}</dt><dd>{m.points===null?"미산정":`${m.points}점 / 확인 ${m.available}점`} · 값 {m.value===null?"미확인":typeof m.value==="number"?m.value.toLocaleString("ko-KR",{maximumFractionDigits:4}):m.value}</dd></div>)}</dl></details>
 <p>{r.note}</p><p>자료 기준일 {r.asOf} · 산정 기준 {r.version}</p><p>{assessment.input.evidence}</p></section>;
}
