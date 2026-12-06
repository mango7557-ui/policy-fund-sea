"use client";
import {useState} from "react";
import {usesPublicPages} from "../public-site.mjs";
import {automaticScoreVersion,type AutoScoreInput,type Fact,type ScoreProfile,scoreStates} from "../engines/score-input";
import {axisNames,extendedVersion,institutionModels,specialModels,type EvidenceDocument,type ExtendedInput} from "../engines/extended-input";
import type {ExtendedResult} from "../engines/extended-assessment";
import type {AutomaticAssessment} from "./AutomaticScoreEditor";
export type ExtendedAssessment={input:ExtendedInput;result:ExtendedResult};
export function ExtendedAssessmentEditor({base,initial,company,onSave}:{base?:AutomaticAssessment;initial?:ExtendedAssessment;company?:string;onSave:(a:ExtendedAssessment)=>void}){
 const prior=initial?.input;const [profile,setProfile]=useState<ScoreProfile>(prior?.base.profile||base?.input.profile||"general");
 const [documents,setDocuments]=useState<EvidenceDocument[]>(prior?.documents||[]),[busy,setBusy]=useState(false),[reading,setReading]=useState(false),[message,setMessage]=useState(''),[consent,setConsent]=useState(false);
 const seed=base?.input||prior?.base;const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
 const model=profile==='general'?null:specialModels[profile];
 async function server(){if(!usesPublicPages())return '/api/chat';const r=await fetch('./server-connection.json',{cache:'no-store',signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error('상담 서버 연결 설정을 확인하세요.');const data=await r.json();if(data.chatOrigin!=='https://chat.barunfund.kr')throw Error('검증된 상담 서버 연결이 필요합니다.');return data.chatOrigin+'/api/chat';}
 function template(){const text='기업식별,항목,값,단위,기준일\nDEMO-001,revenueLatest,126500000,원,2025-12-31\nDEMO-001,assets,250000000,원,2025-12-31\nDEMO-001,liabilities,150000000,원,2025-12-31\nDEMO-001,equity,100000000,원,2025-12-31\n';const url=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='바른자금-증빙대사-양식.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <details className="report-actions automatic-score-editor"><summary>특수유형·기관별 평가 · 증빙 자동 대사</summary>
 <p>일반형 자료가 있으면 가져와 사용합니다. 유형별 준비도와 기관별 잠정 비교는 금융기관의 승인 평가와 구분합니다.</p>
 <form onSubmit={async e=>{e.preventDefault();if(busy||reading)return;setBusy(true);setMessage('');const f=new FormData(e.currentTarget);
  try{
   if(documents.length&&!consent)throw Error('판독 수치의 서버 대사 안내를 확인해 주세요.');
   const specialFacts:ExtendedInput['specialFacts']={},institutions:ExtendedInput['institutions']={};
   for(const m of model?.metrics||[])for(let j=0;j<(m.facts?.length||0);j++){const key=m.id+'_'+j,value=String(f.get(key)||'');if(value)specialFacts[key]=value as Fact;}
   for(const m of institutionModels){const qualification=String(f.get(m.id+'Qualification')||''),source=String(f.get(m.id+'Source')||'').trim(),checkedOn=String(f.get(m.id+'Date')||'');institutions[m.id]={...(qualification?{qualification:qualification as Fact}:{}),...(source?{source}:{}),...(checkedOn?{checkedOn}:{})};}
   const numbers={...(seed?.numbers||{})};const cash=String(f.get('specialCash')||'').trim();if(cash)numbers.cash=Number(cash);
   const states={...(seed?.states||{})};for(const key of ['tax','arrears','business']){const value=String(f.get('extended_'+key)||'');if(value)states[key]=value;else delete states[key];}
   const inputBase:AutoScoreInput={version:automaticScoreVersion,profile,asOf:String(f.get('extendedAsOf')),financialDate:seed?.financialDate||'',currentDate:String(f.get('extendedCurrentDate')),numbers,facts:{...(seed?.facts||{})},states,dates:{...(seed?.dates||{})},evidence:String(f.get('extendedEvidence')), ...(seed?.periodsComparable?{periodsComparable:seed.periodsComparable}:{}),...(seed?.maturities?{maturities:[...seed.maturities]}:{})};
   const monthlyIn=String(f.get('monthlyIn')||'').trim(),monthlyOut=String(f.get('monthlyOut')||'').trim(),market=String(f.get('market')||'');
   const input:ExtendedInput={version:extendedVersion,companyReference:String(f.get('companyReference')).trim(),base:inputBase,specialFacts,institutions,documents,...(monthlyIn?{monthlyIn:Number(monthlyIn)}:{}),...(monthlyOut?{monthlyOut:Number(monthlyOut)}:{}),...(market?{market:market as ExtendedInput['market']}:{})};
   const r=await fetch(await server(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'extended_assessment',input}),signal:AbortSignal.timeout(15000)});const body=await r.json();if(!r.ok)throw Error(body.error||'평가 요청을 완료하지 못했습니다.');
   if(body.result?.version!==extendedVersion||!Array.isArray(body.result.institutions)||body.result.institutions.length!==10)throw Error('확장 진단 결과 형식을 확인하세요.');onSave({input,result:body.result});
  }catch(e){setMessage(e instanceof Error?e.message:'입력과 서버 연결을 확인하세요.');}finally{setBusy(false);}
 }}>
 <label>기업 식별명 (증빙의 기업식별과 같게 입력)<input name="companyReference" required maxLength={100} defaultValue={prior?.companyReference||company}/></label>
 <label>평가할 기업유형<select value={profile} onChange={e=>setProfile(e.target.value as ScoreProfile)}><option value="general">일반기업 · 일반형 자료 사용</option><option value="startup">창업·스타트업</option><option value="sole">직원 없는 1인·개인사업</option><option value="agriculture">농어업·계절형</option><option value="restructuring">회생·구조개선</option></select></label>
 <label>확장 진단 기준일<input type="date" name="extendedAsOf" defaultValue={prior?.base.asOf||seed?.asOf||today} required/></label>
 <label>현재 현금·납세·연체 자료 기준일<input type="date" name="extendedCurrentDate" defaultValue={prior?.base.currentDate||seed?.currentDate}/></label>
 <details><summary>현재 납세·연체·사업 상태</summary>{scoreStates.filter(s=>['tax','arrears','business'].includes(s.key)).map(s=><label key={s.key}>{s.name}<select name={'extended_'+s.key} defaultValue={prior?.base.states[s.key]||seed?.states[s.key]||''}><option value="">미확인</option>{s.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}</details>
 {model&&<section><h4>{model.title}</h4><p>각 영역 20점이며, 미확인은 해당 배점에서 제외합니다. 현금 유지기간은 월 유입·유출의 계획값으로 계산합니다.</p>
 <label>현재 사용 가능한 현금 (원)<input name="specialCash" type="number" min="0" max="1000000000000000" step="1" defaultValue={prior?.base.numbers.cash??seed?.numbers.cash}/></label>
 <label>계획상 월 현금 유입 (원)<input name="monthlyIn" type="number" min="0" max="1000000000000000" step="1" defaultValue={prior?.monthlyIn}/></label>
 <label>계획상 월 현금 유출 (원)<input name="monthlyOut" type="number" min="0" max="1000000000000000" step="1" defaultValue={prior?.monthlyOut}/></label>
 {model.metrics.map(m=><details key={m.id}><summary>{m.title}</summary>{m.market?<label>현재 확인된 시장 단계<select name="market" defaultValue={prior?.market||''}><option value="">미확인</option><option value="idea">아이디어 단계</option><option value="poc">PoC·실증</option><option value="contract">유료고객·수주 계약</option><option value="repeat">반복매출</option></select></label>:m.cash?<p>사용 가능한 현금 ÷ 월 순현금 소진액으로 계산합니다. 자금이 소진되지 않는 경우에도 실제 영업활동과 계획 근거를 확인해야 합니다.</p>:m.facts?.map((label,j)=><label key={j}>{label}<select name={m.id+'_'+j} defaultValue={prior?.specialFacts[m.id+'_'+j]||''}><option value="">미확인</option><option value="yes">근거를 확인했어요</option><option value="no">없거나 충족하지 못해요</option></select></label>)}</details>)}
 </section>}
 <details><summary>기관별 공고·기본조건 입력</summary><p>확인하지 못한 조건을 충족으로 선택하지 마세요. 은행은 현재 IBK, 상호금융은 MG 공식 출처를 검사하며 다른 개별 기관·투자기관은 출처 검토 대기로 남습니다. 도메인 검사는 공고 내용이나 신청자격의 검증을 대신하지 않습니다.</p>{institutionModels.map(m=><details key={m.id}><summary>{m.name} 공고 확인</summary><label>{m.name} 기본조건<select name={m.id+'Qualification'} defaultValue={prior?.institutions[m.id]?.qualification||''}><option value="">미확인</option><option value="yes">공고 기본조건 충족으로 확인·입력</option><option value="no">미충족 또는 다른 경로 확인 필요</option></select></label><label>{m.name} 공식 공고 URL<input type="url" name={m.id+'Source'} maxLength={500} defaultValue={prior?.institutions[m.id]?.source}/></label><label>{m.name} 공고 확인일<input type="date" name={m.id+'Date'} defaultValue={prior?.institutions[m.id]?.checkedOn}/></label></details>)}</details>
 <details><summary>증빙 파일 읽기 · 수치 자동 대사</summary><p>원본 파일은 기기 안에서 읽습니다. 숫자로 인식된 항목·기업식별·기준일·단위만 아래에서 확인하고 서버로 보냅니다. 원본 발급 진위는 확인하지 않습니다. PDF는 최대 10쪽, 스캔 OCR은 앞 3쪽까지 처리하며 제외 페이지를 표시합니다.</p><p>TXT·CSV·텍스트 PDF 또는 선명한 사진을 사용하세요. ‘기업식별: DEMO-001’, ‘기준일: 2025-12-31’, ‘단위: 원’, ‘매출액: 126500000’처럼 식별·기간·단위가 있는 자료를 읽습니다. 표 형식이 다르면 자동 확정하지 않습니다.</p>
 <button type="button" onClick={template}>대사 CSV 양식 내려받기</button>
 <label>증빙 선택 (각 10MB 이하, 최대 6개)<input type="file" accept=".txt,.csv,.pdf,.png,.jpg,.jpeg,.webp" disabled={reading||busy||documents.length>=6} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;setReading(true);setMessage('');try{const {readEvidenceFile}=await import('../browser/read-evidence');const doc=await readEvidenceFile(file,setMessage);setDocuments(old=>[...old,doc].slice(0,6));setConsent(false);setMessage('판독된 수치와 원본을 대조해 주세요.');}catch(e){setMessage(e instanceof Error?e.message:'파일 판독 실패');}finally{setReading(false);}}}/></label>
 {documents.map((d,j)=><section key={d.sha256+'-'+j}><h4>{d.name}</h4><p>{d.method} · {d.coverage} · 지문 {d.sha256.slice(0,16)}…</p>{d.extractionWarnings?.map((w,k)=><p key={k}>{w}</p>)}<label>{d.name} 판독 수치 CSV (원본 대조 후 수정 가능)<textarea maxLength={20000} value={d.text} onChange={e=>{const text=e.target.value;setDocuments(old=>old.map((v,k)=>k===j?{...v,text,edited:true}:v));setConsent(false);}}/></label><button type="button" disabled={reading||busy} onClick={()=>{setDocuments(old=>old.filter((_,k)=>k!==j));setConsent(false);}}>이 검토 사본에서 제외</button></section>)}
 {documents.length>0&&<label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>판독 수치·기업식별·파일 지문을 바른자금 서버로 대사 요청하고, 회원 보고서를 저장할 때 함께 보관하는 내용을 확인했습니다. 원본 파일은 전송되지 않습니다.</label>}
 </details>
 <label>자료 출처·확인 근거·검토 메모<textarea name="extendedEvidence" maxLength={3000} required defaultValue={prior?.base.evidence||seed?.evidence}/></label>
 <p>내부 준비도 잠정 모형입니다. 자료가 일치해도 공고 자격·기관 승인·증빙 진위를 확정하지 않습니다.</p><button type="submit" disabled={reading||busy}>{busy?'유형·기관·증빙을 대사하고 있어요…':'유형·기관·증빙 평가하고 새 보고서에 반영'}</button><p role="status">{message}</p>
 </form></details>;
}
export function ExtendedAssessmentSummary({assessment}:{assessment:ExtendedAssessment}){
 const r=assessment.result;
 return <section aria-label="특수유형 기관별 증빙 평가 결과"><h3>특수유형·기관별·증빙 평가</h3><p>{r.companyReference} · {r.asOf} · {r.verification}</p>
 {r.special&&<section><h4>{r.special.title}</h4><p><strong>{r.special.points}점 / 확인된 배점 {r.special.available}점</strong> · 준비도 전체 배점 100점</p><dl>{r.special.metrics.map(m=><div key={m.id}><dt>{m.title}</dt><dd>{m.points===null?'미산정':`${m.points}점 / 확인 ${m.available}점`} · {m.observation}</dd></div>)}</dl><p>{r.special.note}</p></section>}
 {r.gates.length>0&&<><h4>우선 확인할 항목</h4><ul>{r.gates.map(g=><li key={g}>{g}</li>)}</ul></>}
 <h4>10개 기관군의 내부 준비도 비교</h4><p>부분점수는 100점으로 환산하지 않습니다. 순위가 있더라도 미검증 입력에 따른 잠정 비교이며 실제 승인순위가 아닙니다.</p>{r.institutions.map(m=><details key={m.id}><summary>{m.name} · {m.points}점 / 확인 {m.available}점 · {m.rank===null?'순위 보류':`잠정 ${m.rank}순위`}</summary><p>{m.status}</p><ul>{m.problems.map(p=><li key={p}>{p}</li>)}</ul><dl>{m.axes.map(a=><div key={a.axis}><dt>{axisNames[a.axis]}</dt><dd>{a.points.toFixed(2)}점 / 확인 {a.available.toFixed(2)}점 (배점 {a.weight})</dd></div>)}</dl><p>입력 출처 {m.source||'미입력'} · 확인일 {m.checkedOn||'미확인'}</p></details>)}
 <h4>증빙 자동 대사</h4><p>{r.evidence.status} · 수치 일치 {r.evidence.matched}행 · 대조 입력 없음·추가 관찰 {r.evidence.unmapped}행</p><ul>{r.evidence.conflicts.map(c=><li key={c}>{c}</li>)}</ul>
 {r.evidence.documents.map(d=><details key={d.sha256}><summary>{d.name} · {d.observations.length}개 판독값</summary><p>판독 {d.method} · 범위 {d.coverage} · SHA256 {d.sha256}</p><ul>{d.issues.map((p,j)=><li key={j}>{p}</li>)}</ul><dl>{d.observations.map((o,j)=><div key={j}><dt>{o.field} · {o.date}</dt><dd>{o.value.toLocaleString('ko-KR')} · {o.status} · 대조 입력 {o.expected===null?'없음':o.expected.toLocaleString('ko-KR')}</dd></div>)}</dl></details>)}
 <p>{r.evidence.note}</p><p>{r.note}</p><p>기준 {r.version}</p></section>;
}
