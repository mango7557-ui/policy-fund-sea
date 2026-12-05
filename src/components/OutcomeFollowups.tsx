"use client";
import {useEffect,useState} from "react";
import {memberClient as db} from "../member-client";
import {koreaDate} from "../engines/notices";
type Reminder={id:string;report_id:string;template:string;due_on:string;read_at:string|null};
const messages:Record<string,string>={
 progress_21:"보고서 보관 후 3주가 됐습니다. 신청 여부와 추가자료 요청을 확인해 주세요.",
 result_45:"기관 결과를 확인할 시점입니다. 신청·승인 금액과 부결사유를 보고서에 기록해 주세요.",
 review_now:"부결 또는 불만 사항이 있습니다. 보고서 보관함에서 전문가 검토를 요청할 수 있습니다.",
 recheck_90:"분기 재진단 시점입니다. 매출·고용·차입·보증·만기 변화를 확인해 주세요.",
};
type Counts={state?:string;satisfaction?:string;count:number};
type Statistics={basis:string;outcomes:Counts[];satisfaction:Counts[];dueReminders:number};
export function OutcomeFollowups({user}:{user:string}){
 const [rows,setRows]=useState<Reminder[]>([]);
 const [stats,setStats]=useState<Statistics|null>(null);
 const [message,setMessage]=useState("");
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setRows([]);setStats(null);setMessage("");
  void db.from("bareunfund_reminders").select("id,report_id,template,due_on,read_at").eq("user_id",user).order("due_on").limit(200).abortSignal(controller.signal).then(({data,error})=>{
   if(controller.signal.aborted)return;
   if(error){setMessage("사후 점검 일정을 불러오지 못했습니다.");return;}
   setRows(data||[]);
  });
  void db.from("bareunfund_operators").select("user_id").eq("user_id",user).abortSignal(controller.signal).maybeSingle().then(async({data,error})=>{
   if(error||!data||controller.signal.aborted)return;
   const result=await db.rpc("bareunfund_v9_statistics");
   if(!controller.signal.aborted&&!result.error)setStats(result.data);
  });
  return()=>controller.abort();
 },[user,revision]);
 return <details><summary>결과 확인 알림 · 장기 점검</summary>
  <p>보고서를 회원 보관함에 저장하면 3주·45일·90일 점검 일정을 자동으로 만듭니다. 아래 알림은 이 보관함에서 확인합니다.</p>
  {rows.filter(r=>!r.read_at).map(r=><article key={r.id}><strong>{r.due_on} · {r.due_on<=koreaDate()?"확인할 시점":"예정"}</strong><p>{messages[r.template]}</p><small>보고서 {r.report_id.slice(0,8)}</small><button type="button" onClick={async()=>{
   const {data,error}=await db.from("bareunfund_reminders").update({read_at:new Date().toISOString()}).eq("id",r.id).eq("user_id",user).select("id");
   if(error||!data?.length)setMessage("알림 상태를 저장하지 못했습니다.");else setRevision(v=>v+1);
  }}>확인했어요</button></article>)}
  {!rows.length&&<p>저장된 보고서의 새 점검 일정이 여기에 표시됩니다.</p>}
  <p role="status">{message}</p>
  {stats&&<section><h4>운영자 결과 통계</h4><p>{stats.basis}</p><ul>{stats.outcomes.map(r=><li key={r.state}>{r.state} · {r.count}건</li>)}</ul><h4>서비스 만족도</h4><ul>{stats.satisfaction.map(r=><li key={r.satisfaction}>{r.satisfaction} · {r.count}건</li>)}</ul><p>미확인 기한 도래 알림 {stats.dueReminders}건</p></section>}
 </details>;
}
