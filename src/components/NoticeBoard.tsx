"use client";
import { useEffect, useId, useRef, useState } from "react";
import { memberClient as db } from "../member-client";
import { isCurrentNotice, matchesNotice, Notice, safeOfficialLink, koreaDate } from "../engines/notices";
import { resolveFundingAlias, type FundingAliasCandidate } from "../engines/funding-alias";
import {usesPublicPages} from '../public-site.mjs';
import {MapPin, Building2, RefreshCw, ArrowUpRight, ChevronLeft, ChevronRight, Search} from 'lucide-react';
type PublicNotice=Notice & {firstSeen?:string;lastSeen?:string};
const availabilityLabels:Record<FundingAliasCandidate['availability'],string>={OPEN:'접수기간 내 · 원문 재확인',CLOSED:'접수 종료',UPCOMING:'접수 시작 전',SOURCE_UNKNOWN:'최신 공고 확인 필요'};
export function NoticeBoard({ initialRegion = "", initialSector = "" }: { initialRegion?: string; initialSector?: string }) {
 const heading=useId();const [rows,setRows]=useState<PublicNotice[]>([]);const [verified,setVerified]=useState<Notice[]>([]);
 const rail=useRef<HTMLDivElement>(null);
 const move=(direction:number)=>{const el=rail.current;if(el)el.scrollBy({left:direction*(el.clientWidth+16),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
 const [region,setRegion]=useState(initialRegion),[sector,setSector]=useState(initialSector);
 const [fundingQuery,setFundingQuery]=useState(''),[submittedQuery,setSubmittedQuery]=useState('');
 const fundingInput=useRef<HTMLInputElement>(null);
 const [message,setMessage]=useState('이번 달 공고를 확인하고 있어요.');
 const [warning,setWarning]=useState('');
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
   setWarning(failed.length?'일부 기관의 연결이 지연되고 있어요. 수집이 완료된 공고부터 보여드려요.':unavailable.length?'일부 기관은 연결 준비 중이에요. 연결된 기관의 공고부터 보여드려요.':'');
   const checked=ready.map((s:{name:string;checkedAt:string})=>`${s.name} ${new Date(s.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`).join(' · ');
   setMessage(`${data.month} 접수 가능한 공고 ${data.cards.length}건. ${data.collecting?'최신 공고를 가져오는 중이에요.':checked?`최근 확인: ${checked}`:'연결된 공고가 아직 없어요.'}${failed.length?' 일부 기관 연결에 실패해 마지막 저장 자료를 보여드려요.':''}${unavailable.length?` ${unavailable.map((s:{name:string})=>s.name).join(', ')} 연결 설정이 필요해요.`:''}`);
   if(data.collecting&&polls++<60){timer=setTimeout(()=>void load(),5000);}else setBusy(false);
  }catch{if(active){setBusy(false);setWarning('새 공고를 불러오지 못했어요. 잠시 후 새로고침해 주세요.');setMessage('공고를 불러오지 못했어요. 잠시 후 새로고침해 주세요.');}}}
  void load();return()=>{active=false;controller.abort();if(timer)clearTimeout(timer);};
 },[revision]);
 const manual=verified.filter(n=>isCurrentNotice(n));const officialUrls=new Set(manual.map(n=>n.source_url));
 const visible:PublicNotice[]=[...manual,...rows.filter(n=>!officialUrls.has(n.source_url))].filter(n=>matchesNotice(n,region.trim(),sector.trim()));
 const catalogUrls=new Set(verified.map(n=>n.source_url));
 const searchCatalog=[...verified,...rows.filter(n=>!catalogUrls.has(n.source_url))].filter(n=>matchesNotice(n,region.trim(),sector.trim()));
 const aliasResult=submittedQuery?resolveFundingAlias(submittedQuery,searchCatalog):null;
 return <section className="document-tools notice-board" aria-labelledby={heading}>
  <div className="notice-heading"><div><h2 id={heading}>우리 기업에 맞는 공고</h2><p>새로운 지원 기회, 여기서 찾아보세요.</p></div><span className="notice-month">{Number(koreaDate().slice(5,7))}월 접수 공고</span></div>
  <div className="notice-search-panel"><div className="notice-search-intro"><strong>어디에서, 어떤 사업을 하시나요?</strong><span>지역과 업종을 입력하면 목록을 좁힐 수 있어요.</span></div>
   <div className="notice-search-fields"><label><span><MapPin size={17} aria-hidden="true"/> 사업장 지역</span><input value={region} onChange={e=>setRegion(e.target.value)} placeholder="지역을 입력하세요 · 예: 서울" maxLength={80}/></label>
    <label><span><Building2 size={17} aria-hidden="true"/> 업종</span><input value={sector} onChange={e=>setSector(e.target.value)} placeholder="업종을 입력하세요 · 예: 제조" maxLength={80}/></label>
    <button className="notice-refresh" type="button" disabled={busy} onClick={()=>setRevision(x=>x+1)}><RefreshCw size={18} aria-hidden="true"/>{busy?'확인 중…':'최신 공고 확인'}</button></div>
   <form className="notice-alias-search" role="search" aria-label="자금 이름으로 공고 후보 찾기" onSubmit={event=>{event.preventDefault();setSubmittedQuery(fundingQuery.trim());}}>
    <label htmlFor={heading+'-funding-name'}>자금 이름이나 목적</label>
    <div className="notice-alias-input-row"><input ref={fundingInput} id={heading+'-funding-name'} type="search" value={fundingQuery} onChange={event=>{setFundingQuery(event.target.value);if(!event.target.value.trim())setSubmittedQuery('');}} maxLength={200} placeholder="예: 성장독려자금, 시설 투자" aria-describedby={heading+'-alias-help'}/>
     <button type="submit"><Search size={18} aria-hidden="true"/>공고 후보 찾기</button>
     <button type="button" className="notice-alias-reset" disabled={!fundingQuery&&!submittedQuery} onClick={()=>{setFundingQuery('');setSubmittedQuery('');fundingInput.current?.focus();}}>검색 지우기</button>
    </div>
    <p id={heading+'-alias-help'}>정확한 이름을 몰라도 괜찮아요. 비슷한 목적의 공고를 찾은 뒤 공식 명칭과 신청 조건을 확인해요.</p>
   </form>
  </div>
  {warning&&<p className="notice-warning" role="status">{warning}</p>}
  <div role="status" aria-live="polite" aria-atomic="true" className="notice-alias-announcement">{aliasResult&&<p>“{aliasResult.query}” · 공고 후보 {aliasResult.candidates.length}건. {aliasResult.message}</p>}</div>
  {aliasResult&&<section className="notice-alias-results" aria-labelledby={heading+'-alias-title'}>
   <h3 id={heading+'-alias-title'}>자금 이름 확인 결과</h3><p>{aliasResult.clarificationQuestion}</p>
   {(region||sector)&&<p>지역·업종 필터가 적용되어 있어요. <button type="button" onClick={()=>{setRegion('');setSector('');}}>지역·업종 조건 해제</button></p>}
   {!searchCatalog.length&&<p>{busy?'공고를 불러오는 중이에요. 수집된 공고부터 다시 확인합니다.':'현재 불러온 공고가 없습니다. 최신 공고를 확인하거나 기관의 원문에서 찾아주세요.'}</p>}
   {!!aliasResult.candidates.length&&<><p className="notice-alias-caution">아래는 확인할 후보입니다. 접수기간 내 공고도 예산·접수 상태와 업종·업력 등 자격조건을 원문에서 다시 확인해야 합니다.</p>
    <ul className="notice-alias-list">{aliasResult.candidates.map(candidate=><li key={candidate.id}><article>
     <div className="notice-alias-meta"><span className={'notice-alias-state state-'+candidate.availability.toLowerCase()}>{availabilityLabels[candidate.availability]}</span><span>{candidate.nameMatch==='exact'?'이름 일치 · 조건 확인 필요':'유사 목적 · 명칭 확인 필요'}</span></div>
     <h4>{candidate.officialName}</h4><p className="notice-alias-agency">{candidate.institution}</p>
     <p>{candidate.reason}</p><p className="notice-alias-source">기록된 확인일 · {candidate.checkedAt?new Date(candidate.checkedAt).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'미확인'} · 자료 버전 {candidate.revision}</p>
     <a href={candidate.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={candidate.officialName+', 공식 공고 새 창으로 보기'}>공식 공고 보기 <ArrowUpRight size={16} aria-hidden="true"/></a>
    </article></li>)}</ul></>}
  </section>}
  {!aliasResult&&loaded&&!visible.length&&<div className="notice-empty"><strong>조건에 맞는 공고가 아직 없어요.</strong><p>지역이나 업종을 바꿔 다시 살펴보세요.</p>{(region||sector)&&<button type="button" onClick={()=>{setRegion('');setSector('');}}>전체 공고 보기</button>}</div>}
  {!aliasResult&&!!visible.length&&<><div className="notice-navigation"><span>{region||sector?'검색 결과':'살펴볼 공고'} <strong>{visible.length}</strong>건 <small>카드를 누르면 공식 공고로 이동해요</small></span><div>
   <button type="button" aria-label="이전 공고 보기" aria-controls={heading+'-cards'} onClick={()=>move(-1)}><ChevronLeft size={20}/></button>
   <button type="button" aria-label="다음 공고 보기" aria-controls={heading+'-cards'} onClick={()=>move(1)}><ChevronRight size={20}/></button>
  </div></div><div ref={rail} id={heading+'-cards'} className="notice-card-rail" role="region" aria-label="공고 카드 목록, 좌우로 스크롤" tabIndex={0}>
   {visible.map(n=>{const href=safeOfficialLink(n.source_url);return <a key={n.id} className="notice-landscape-card" href={href||undefined} target="_blank" rel="noopener noreferrer" aria-label={`${n.title}, ${n.institution}, ${n.ends_on?'마감 '+n.ends_on:'마감일 원문 확인'}, 공식 공고 새 창으로 보기`} title={n.title}>
    <span className="notice-card-top"><span>{n.status==='verified'?'담당자 확인':'지원사업'}</span><ArrowUpRight size={16} aria-hidden="true"/></span>
    <h3>{n.title}</h3><span className="notice-card-agency">{n.institution}</span>
    <span className="notice-card-bottom"><span>{n.ends_on?'마감 '+n.ends_on:'마감일 원문 확인'}</span><span aria-hidden="true">→</span></span>
   </a>;})}
  </div></>}
  <details className="notice-collection-info"><summary>공고 출처와 업데이트 안내</summary><p>{message}</p><p>공식기관에서 자동 수집한 자료입니다. 신청 자격과 예산 소진 여부는 원문에서 확인해 주세요. 지역·업종 정보가 없는 공고도 함께 표시됩니다.</p><p>방문 시 자동 확인하고 최대 1시간 간격으로 갱신합니다. 마감·목록 제외 공고는 1개월 보관 후 삭제합니다.</p></details>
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
