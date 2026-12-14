"use client";
import {useEffect,useState} from "react";
type Card={title:string;src:string};
export function CardNews(){
 const [cards,setCards]=useState<Card[]>([]),[editing,setEditing]=useState(false),[note,setNote]=useState("");
 useEffect(()=>{fetch("./card-news.json").then(r=>r.ok?r.json():[]).then(v=>{if(Array.isArray(v))setCards(v.filter(c=>typeof c.title==="string"&&typeof c.src==="string"&&/^(\.\/|https:\/\/)/.test(c.src)))}).catch(()=>{});setEditing(new URLSearchParams(location.search).get("cards")==="edit")},[]);
 async function upload(files:FileList|null){
  if(!files)return;const next:Card[]=[];
  for(const f of Array.from(files)){if(!["image/jpeg","image/png","image/webp"].includes(f.type)||f.size>8*1024*1024){setNote("사진은 한 장당 8MB 이하의 JPG, PNG, WebP 파일로 올려주세요.");continue}
   const src=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(f)});next.push({title:f.name.replace(/\.[^.]+$/,""),src})}
  setCards(c=>[...c,...next]);setNote("현재 화면의 미리보기입니다. 게시 자료를 저장해 홈페이지에 반영하면 모두에게 공개됩니다.");
 }
 function download(){const url=URL.createObjectURL(new Blob([JSON.stringify(cards,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="card-news.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 return <section aria-label="자금 이야기 카드뉴스" style={{margin:"32px 0",padding:"24px",border:"1px solid #dbe6e2",borderRadius:24,background:"var(--card-bg, #f5faf7)",color:"#153e39"}}>
 <h2 style={{fontSize:"clamp(22px,3vw,30px)",marginBottom:8}}>한 장씩 보는 자금 이야기</h2><p>궁금한 자금 정보를 카드뉴스로 쉽게 살펴보세요.</p>
 {editing&&<div style={{padding:"16px 0"}}><label>카드뉴스 사진 추가 <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={e=>void upload(e.target.files)}/></label><p>A4 세로 비율 · 권장 크기 1240 × 1754 · 장당 최대 8MB</p><button onClick={download} disabled={!cards.length}>게시 자료 저장</button><p role="status">{note||"올린 사진은 이 화면에서 미리 볼 수 있습니다. 창을 닫기 전에 게시 자료를 저장하세요."}</p></div>}
 {!cards.length&&<p>새로운 카드뉴스를 준비하고 있어요.</p>}
 <div style={{display:"flex",gap:20,overflowX:"auto",scrollSnapType:"x mandatory",paddingBottom:16}}>
 {cards.map((c,i)=><article key={i} style={{flex:"0 0 min(80vw,360px)",scrollSnapAlign:"start"}}><img src={c.src} alt={c.title} loading="lazy" style={{width:"100%",aspectRatio:"210/297",objectFit:"contain",background:"white",borderRadius:12,border:"1px solid #dbe6e2"}}/><p>{i+1}. {c.title}</p>{editing&&<div><input aria-label={i+1+"번 카드 설명"} value={c.title} onChange={e=>setCards(a=>a.map((v,j)=>j===i?{...v,title:e.target.value}:v))}/><button disabled={!i} onClick={()=>setCards(a=>{const b=[...a];[b[i-1],b[i]]=[b[i],b[i-1]];return b})}>앞으로</button><button onClick={()=>setCards(a=>a.filter((_,j)=>i!==j))}>삭제</button></div>}</article>)}
 </div></section>
}

