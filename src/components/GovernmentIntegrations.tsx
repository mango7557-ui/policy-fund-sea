"use client";
import { useEffect, useState } from 'react';
type Provider={id:string;name:string;state:string;configured:boolean;enabled:boolean};
export function GovernmentIntegrations({token,connected}:{token:string;connected:boolean}){
  const [services,setServices]=useState<Provider[]>([]);
  const [providers,setProviders]=useState<Provider[]>([]),[number,setNumber]=useState(''),[consent,setConsent]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<unknown>(null),[busy,setBusy]=useState(false);
  useEffect(()=>{
    setProviders([]);setServices([]);setResult(null);setError('');setNumber('');setConsent(false);
    if(!connected)return;
    const abort=new AbortController();
    fetch('/api/admin/integrations',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:abort.signal}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error);if(!abort.signal.aborted){setProviders(b.providers);setServices(b.services||[]);}}).catch(()=>{if(!abort.signal.aborted)setError('연동 상태를 읽지 못했습니다. 서버 업데이트와 인증을 확인해 주세요.');});
    return()=>abort.abort();
  },[connected,token]);
  async function check(provider:string){
    setBusy(true);setResult(null);setError('');
    try{const r=await fetch('/api/admin/integrations',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({provider,...(provider==='nts'?{businessNumber:number,consent}:{})}),signal:AbortSignal.timeout(35000)});const b=await r.json();if(!r.ok)throw Error(b.error);setResult(b);}
    catch(e){setError(e instanceof Error?e.message:'조회에 실패했습니다.');}finally{setBusy(false);}
  }
  return <section className="admin-panel"><h2>정부 API 연결 확인</h2><p>키는 서버에서만 관리합니다. 공고 조회는 연결 점검용이며, 정식 수집된 공고도 검토 후 공개됩니다.</p>
    {!connected?<p>연결·백업에서 서버 관리자 인증 후 이용해 주세요.</p>:<>
      {providers.map(p=><div key={p.id}><h3>{p.name}</h3><p>{p.state}</p>{p.id==='nts'?<>
        <label>조회할 사업자등록번호<input value={number} onChange={e=>{setNumber(e.target.value);setResult(null);setConsent(false);}} maxLength={12} inputMode="numeric" autoComplete="off" placeholder="000-00-00000" /></label>
        <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} />조회 권한을 확인했으며 사업자번호를 국세청에 전송하는 데 동의합니다. 조회 내용은 이 화면에만 표시합니다.</label>
        <button disabled={busy||!p.configured||!p.enabled||!consent||!number} onClick={()=>check(p.id)}>사업자 상태 조회</button>
      </>:<button disabled={busy||!p.configured||!p.enabled} onClick={()=>check(p.id)}>공고 연결 테스트</button>}</div>)}
      <h3>결제·발송 연결 준비</h3>{services.map(s=><p key={s.id}>{s.name} · {s.state}</p>)}<p>계약, 운영키, 공급자별 연동과 검수가 완료된 뒤 유료 판매·외부 발송을 활성화합니다. 회원 보관함의 점검 일정은 별도로 동작합니다.</p>
      {busy&&<p role="status">공식 기관에 조회 중…</p>}{error&&<p role="alert">{error}</p>}
      {result!==null&&<details open><summary>조회 결과 · 자동 저장하지 않음</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(result,null,2)}</pre></details>}
    </>}
  </section>;
}
