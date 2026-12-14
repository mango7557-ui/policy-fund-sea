"use client";
import { useEffect, useId, useRef, useState } from "react";
import { memberClient as db } from "../member-client";
import { isCurrentNotice, matchesNotice, Notice, safeOfficialLink, koreaDate } from "../engines/notices";
import {usesPublicPages} from '../public-site.mjs';
type PublicNotice=Notice & {firstSeen?:string;lastSeen?:string};
export function NoticeBoard({ initialRegion = "", initialSector = "" }: { initialRegion?: string; initialSector?: string }) {
 const heading=useId();const [rows,setRows]=useState<PublicNotice[]>([]);const [verified,setVerified]=useState<Notice[]>([]);
 const rail=useRef<HTMLDivElement>(null);
 const move=(direction:number)=>{const el=rail.current;if(el)el.scrollBy({left:direction*(el.clientWidth+16),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
 const [region,setRegion]=useState(initialRegion),[sector,setSector]=useState(initialSector);
 const [message,setMessage]=useState('이번 달 공고를 확인하고 있어요.');
 const [revision,setRevision]=useState(0),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{let active=true;let timer:ReturnType<typeof setTimeout>|undefined;const controller=new AbortController();let polls=0;
  void db.from('bareunfund_notices').select('id,title,institution,source_url,summary,regions,sectors,starts_on,ends_on,status,revision,verified_at,review_note').eq('status','verified').limit(200).then(({data})=>{if(active)setVerified((data||[]) as Notice[]);});
  const endpoint=`${usesPublicPages()?'https://chat.barunfund.kr':''}/api/chat?resource=notices`;
  async function load(){setBusy(true);try{
   const response=await fetch(endpoint,{cache:'no-store',signal:controller.signal});if(!response.ok)throw Error('Unavailable');
   const data=await response.json();if(!Array.isArray(data.cards)||!Array.isArray(data.sources))throw Error('Invalid response');if(!active)return;
   setRows(data.cards.map((n:PublicNotice)=>({...n,status:'pending',verified_at:null,revision:1,review_note:''})));
   setLoaded(true);
   const ready=data.sources.filter((s:{state:string})=>s.state==='ready');
   const failed=data.sources.filter((s:{state:string})=>s.state==='error');
   const unavailable=data.sources.filter((s:{state:string})=>s.state==='unconfigured');
   const checked=ready.map((s:{name:string;checkedAt:string})=>`${s.name} ${new Date(s.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`).join(' · ');
   setMessage(`${data.month} 접수 가능한 공고 ${data.cards.length}건. ${data.collecting?'최신 공고를 가져오는 중이에요.':checked?`최근 확인: ${checked}`:'연결된 공고가 아직 없어요.'}${failed.length?' 일부 기관 연결에 실패해 마지막 저장 자료를 보여드려요.':''}${unavailable.length?` ${unavailable.map((s:{name:string})=>s.name).join(', ')} 연결 설정이 필요해요.`:''}`);
   if(data.collecting&&polls++<60){timer=setTimeout(()=>void load(),5000);}else setBusy(false);
  }catch{if(active){setBusy(false);setMessage('공고를 불러오지 못했어요. 잠시 후 새로고침해 주세요.');}}}
  void load();return()=>{active=false;controller.abort();if(timer)clearTimeout(timer);};
 },[revision]);
 const manual=verified.filter(n=>isCurrentNotice(n));const officialUrls=new Set(manual.map(n=>n.source_url));
 const visible:PublicNotice[]=[...manual,...rows.filter(n=>!officialUrls.has(n.source_url))].filter(n=>matchesNotice(n,region.trim(),sector.trim()));
 return <section className="document-tools notice-board" aria-labelledby={heading}>
  <h2 id={heading}>우리 기업에 맞는 공고 찾아보기</h2>
  <p>이번 달 접수 가능한 공식 공고를 자동으로 모아 보여드려요. 자동 수집 자료이며, 신청 자격과 예산 소진 여부는 원문에서 확인해 주세요.</p>
  <div className="admin-toolbar"><label>사업장 지역<input value={region} onChange={e=>setRegion(e.target.value)} placeholder="예: 서울" maxLength={80}/></label>
   <label>업종<input value={sector} onChange={e=>setSector(e.target.value)} placeholder="예: 제조" maxLength={80}/></label>
   <button type="button" disabled={busy} onClick={()=>setRevision(x=>x+1)}>{busy?'공고 확인 중…':'공고 새로고침'}</button></div>
  <p role="status">{message}</p>
  <p>방문할 때 자동 확인하고, 새 자료는 최대 1시간 간격으로 가져옵니다. 마감되거나 수집 목록에서 제외된 공고는 1개월 보관 후 자동 삭제합니다. 지역·업종 정보가 없는 공고도 표시되므로 원문을 확인해 주세요.</p>
  {loaded&&!visible.length&&<p>현재 조건에 맞는 이번 달 공고가 없습니다.</p>}
  {!!visible.length&&<><div className="notice-navigation"><span>공고 {visible.length}건 <small>옆으로 넘겨 살펴보세요</small></span><div>
   <button type="button" aria-label="이전 공고 보기" aria-controls={heading+'-cards'} onClick={()=>move(-1)}>←</button>
   <button type="button" aria-label="다음 공고 보기" aria-controls={heading+'-cards'} onClick={()=>move(1)}>→</button>
  </div></div><div ref={rail} id={heading+'-cards'} className="notice-card-rail" role="region" aria-label="공고 카드 목록, 좌우로 스크롤" tabIndex={0}>
   {visible.map(n=>{const href=safeOfficialLink(n.source_url);return <a key={n.id} className="notice-landscape-card" href={href||undefined} target="_blank" rel="noopener noreferrer" aria-label={`${n.title}, ${n.institution}, ${n.ends_on?'마감 '+n.ends_on:'마감일 원문 확인'}, 공식 공고 새 창으로 보기`} title={n.title}>
    <span className="notice-card-top"><span>{n.status==='verified'?'확인 완료':'공식기관 공고'}</span><span aria-hidden="true">↗</span></span>
    <h3>{n.title}</h3><span className="notice-card-agency">{n.institution}</span>
    <span className="notice-card-bottom"><span>{n.ends_on?'마감 '+n.ends_on:'마감일 원문 확인'}</span><span aria-hidden="true">→</span></span>
   </a>;})}
  </div></>}
 </section>;
}
export function NoticeOperations({user}:{user:string}) {
  const [operator,setOperator]=useState(false);
  const [rows,setRows]=useState<Notice[]>([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [revision,setRevision]=useState(0);
  const [history,setHistory]=useState<{revision:number;state:string;reason:string;occurred_at:string}[]>([]);
  useEffect(()=>{let active=true;
    void db.from("bareunfund_operators").select("user_id").eq("user_id",user).maybeSingle().then(async ({data,error})=>{
      if(!active)return;setOperator(Boolean(data)&&!error);
      if(data&&!error){const result=await db.from("bareunfund_notices").select("*").order("updated_at",{ascending:false}).limit(200);
        if(active){setRows(result.data||[]);if(result.error)setMessage("검증 목록 조회에 실패했습니다.");}}
    }); return()=>{active=false;};
  },[user,revision]);
  async function run(action:()=>Promise<void>){setBusy(true);setMessage("");try{await action();setRevision(x=>x+1);}catch{setMessage("저장하지 못했습니다. 권한·필수항목·중복 출처번호를 확인해 주세요.");}finally{setBusy(false);}}
  if(!operator)return null;
  return <details className="document-tools"><summary>운영자 · 공고 검증</summary><div className="document-tool-body">
    <p>등록·내용 수정 후에는 검증대기로 돌아갑니다. 공식 원문을 대조한 뒤 별도로 승인해야 공개됩니다. 기한이 지난 공고는 자동으로 공개 목록에서 제외됩니다.</p>
    <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const f=new FormData(form);void run(async()=>{
      const {error}=await db.from("bareunfund_notices").insert({source_key:String(f.get("source_key")).trim(),title:String(f.get("title")).trim(),institution:String(f.get("institution")).trim(),source_url:String(f.get("source_url")).trim(),summary:String(f.get("summary")),regions:String(f.get("regions")).split(",").map(x=>x.trim()).filter(Boolean),sectors:String(f.get("sectors")).split(",").map(x=>x.trim()).filter(Boolean),starts_on:f.get("starts_on")||null,ends_on:f.get("ends_on")||null});
      if(error)throw error;form.reset();setMessage("검증대기에 등록했습니다.");
    });}}>
      {[["source_key","출처 고유번호",200],["title","공고명",300],["institution","기관",150],["source_url","공식 HTTPS 주소",2000]].map(([key,label,max])=><label key={key}>{label}<input name={String(key)} required maxLength={Number(max)} type={key==="source_url"?"url":"text"} pattern={key==="source_url"?"https://.*":undefined}/></label>)}
      <label>대상·내용·준비사항<textarea name="summary" required maxLength={10000}/></label><label>지역 (쉼표로 구분)<input name="regions" maxLength={500}/></label><label>업종 (쉼표로 구분)<input name="sectors" maxLength={500}/></label>
      <label>접수 시작일<input name="starts_on" type="date"/></label><label>접수 마감일<input name="ends_on" type="date"/></label><button disabled={busy}>검증대기 등록</button>
    </form>
    {rows.map(n=><article key={n.id}><h4>{n.title} · {n.status} · v{n.revision}</h4><p>{n.summary}</p><a href={safeOfficialLink(n.source_url)||undefined} target="_blank" rel="noopener noreferrer">원문 확인</a>
      <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{
        const state=String(f.get("status"));
        if(state==="verified"&&n.ends_on&&n.ends_on<koreaDate()){setMessage("접수기한이 지난 공고는 공개할 수 없습니다.");return;}
        const {data,error}=await db.from("bareunfund_notices").update({status:state,review_note:String(f.get("review_note"))}).eq("id",n.id).eq("revision",n.revision).select("id");
        if(error)throw error;if(!data?.length){setMessage("다른 담당자가 수정했습니다. 최신 목록에서 다시 확인하세요.");return;}setMessage("검증 상태를 기록했습니다.");
      });}}><label>검증 상태<select name="status" defaultValue={n.status}><option value="pending">검증대기</option><option value="verified">원문 검증완료·공개</option><option value="closed">마감·예산소진</option><option value="rejected">제외</option></select></label>
        <label>확인한 조건·변경 사유<textarea name="review_note" required maxLength={4000} defaultValue={n.review_note}/></label><button disabled={busy}>검증 기록 저장</button></form>
      <button disabled={busy} type="button" onClick={()=>void run(async()=>{const {data,error}=await db.from("bareunfund_notice_history").select("revision,state,reason,occurred_at").eq("notice_id",n.id).order("revision",{ascending:false});if(error)throw error;setHistory(data||[]);})}>변경 이력</button>
    </article>)}
    {!!history.length&&<ul>{history.map(h=><li key={h.revision}>v{h.revision} · {h.state} · {h.occurred_at} · {h.reason}</li>)}</ul>}
    <p role="status">{busy?"저장 중…":message}</p>
  </div></details>;
}
