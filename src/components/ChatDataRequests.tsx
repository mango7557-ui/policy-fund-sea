"use client";
import {useEffect,useState} from "react";
import {usesPublicPages} from "../public-site.mjs";
import {DATA_REQUEST_CATALOG,type DataSuggestion} from "../engines/data-requests";

export function ChatDataRequests({suggestions}:{suggestions:DataSuggestion[]}){
  const [items,setItems]=useState<DataSuggestion[]>([]),[checked,setChecked]=useState<string[]>([]),[sent,setSent]=useState<string[]>([]),[busy,setBusy]=useState(""),[notice,setNotice]=useState("");
  useEffect(()=>{setItems(previous=>[...new Map([...previous,...suggestions.map(s=>DATA_REQUEST_CATALOG.find(item=>item.key===s.key)).filter((item):item is DataSuggestion=>!!item)].map(item=>[item.key,item])).values()]);},[suggestions]);
  if(!items.length)return null;
  async function request(key:string){
    if(busy)return;setBusy(key);setNotice("");
    try{
      const response=await fetch(`${usesPublicPages()?"https://chat.barunfund.kr":""}/api/chat?resource=data-requests`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key}),signal:AbortSignal.timeout(15000)});
      const data=await response.json();if(!response.ok)throw new Error(data.error||"요청을 등록하지 못했습니다.");
      setSent(previous=>[...previous,key]);setNotice(data.message||"자료 보완 요청을 등록했습니다.");
    }catch(error){setNotice(error instanceof Error?error.message:"잠시 후 다시 시도해 주세요.");}finally{setBusy("");}
  }
  return <section className="chat-data-requests" aria-label="상담에 필요한 자료"><h3>함께 확인할 자료</h3><p>필요한 자료를 모아 두었어요. 준비한 항목은 표시해 주세요.</p><ul>{items.map(item=><li key={item.key}><div><strong>{item.title}</strong><p>{item.reason}</p></div>{item.kind==="business"?<label><input type="checkbox" checked={checked.includes(item.key)} onChange={event=>setChecked(previous=>event.target.checked?[...previous,item.key]:previous.filter(key=>key!==item.key))}/> 준비했어요</label>:<button type="button" disabled={!!busy||sent.includes(item.key)} onClick={()=>void request(item.key)}>{sent.includes(item.key)?"요청 접수됨":busy===item.key?"등록 중…":"자료 보완 요청"}</button>}</li>)}</ul><p className="data-request-privacy">준비 표시는 이 화면에서만 유지됩니다. 보완 요청을 누르면 자료 종류만 관리자에게 전달되며, 상담 내용과 개인 자료는 전송하지 않습니다.</p>{notice&&<p role="status">{notice}</p>}</section>;
}
