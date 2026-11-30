"use client";
import { useEffect, useState } from 'react';
type Requirement={id:number;part:string;requirement:string;status:string;remaining:string;evidence:{path:string;sha256:string}[]};
export function ImplementationAudit({token,connected}:{token:string;connected:boolean}){
  const [rows,setRows]=useState<Requirement[]>([]),[query,setQuery]=useState(''),[note,setNote]=useState('');
  useEffect(()=>{setRows([]);setNote('');if(!connected)return;const abort=new AbortController();
    fetch('/api/admin/references?view=implementation',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:abort.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(b=>{if(!abort.signal.aborted){setRows(b.requirements);setNote(b.verification);}}).catch(()=>{if(!abort.signal.aborted)setNote('대조표를 읽지 못했습니다.');});return()=>abort.abort();
  },[token,connected]);
  return <section className="admin-panel"><h2>500개 요구사항 반영 대조</h2>{!connected?<p>서버 관리자 인증 후 확인할 수 있습니다.</p>:<><p>{note}</p><label>번호·요구사항·상태 검색<input value={query} onChange={e=>setQuery(e.target.value)} maxLength={100}/></label><p>대조 항목 {rows.length}개</p>{rows.filter(r=>`${r.id} ${r.requirement} ${r.status} ${r.part}`.includes(query)).map(r=><details key={r.id}><summary>{r.id}. {r.requirement} · {r.status}</summary><p>{r.part}</p><p>남은 확인: {r.remaining}</p>{r.evidence.map(e=><p key={e.path}>{e.path}<br/><small>대조 시점 SHA-256: {e.sha256}</small></p>)}</details>)}</>}</section>;
}
