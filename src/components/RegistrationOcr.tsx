"use client";
import { useEffect, useRef, useState } from 'react';
import type { Worker } from 'tesseract.js';
import type { CompanyProfile } from '../engines/company-profile';
import { confirmedRegistration, registrationCandidates } from '../engines/registration-ocr';
export function RegistrationOcr({onApply}:{onApply:(value:CompanyProfile)=>void}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[candidates,setCandidates]=useState<CompanyProfile|null>(null),[confirmed,setConfirmed]=useState(false);
  const worker=useRef<Worker|null>(null),generation=useRef(0);
  useEffect(()=>()=>{generation.current++;void worker.current?.terminate();},[]);
  async function recognize(file:File){
    const current=++generation.current;setCandidates(null);setConfirmed(false);setMessage('');
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8_000_000){setMessage('8MB 이하 PNG·JPG·WebP 사진을 선택해 주세요. PDF는 해당 쪽을 사진으로 저장해 주세요.');return;}
    setBusy(true);
    let bitmap:ImageBitmap|undefined;
    try{
      bitmap=await createImageBitmap(file);
      if(bitmap.width*bitmap.height>24_000_000)throw Error('사진 해상도가 너무 큽니다. 2,400만 화소 이하로 줄여 주세요.');
      bitmap.close();bitmap=undefined;
      setMessage('문자 인식 준비 중… 처음에는 언어 파일 다운로드 시간이 필요해요.');
      const {createWorker}=await import('tesseract.js');
      const instance=await createWorker('kor+eng',1,{logger:m=>{if(current===generation.current&&m.status==='recognizing text')setMessage(`사진을 읽고 있어요 · ${Math.round(m.progress*100)}%`);}});
      if(current!==generation.current){await instance.terminate();return;}worker.current=instance;
      const result=await instance.recognize(file);
      if(current===generation.current){setCandidates(registrationCandidates(result.data.text));setMessage('인식 결과는 틀릴 수 있어요. 원본과 대조해 수정한 뒤 적용해 주세요. 등록증 진위 확인은 별도입니다.');}
    }catch{if(current===generation.current)setMessage('사진을 읽지 못했어요. 선명한 사진으로 다시 시도하거나 아래 항목을 직접 입력해 주세요.');}
    finally{bitmap?.close();await worker.current?.terminate();worker.current=null;if(current===generation.current)setBusy(false);}
  }
  return <details><summary>등록증 사진에서 정보 읽기</summary><p>사진은 브라우저에서 읽으며 서버에 업로드하지 않습니다. 문자 인식 도구·언어 파일은 외부 배포 서버에서 내려받습니다. 주민등록번호는 가린 사진을 사용해 주세요.</p>
    <label>사업자등록증 사진<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void recognize(file);}}/></label>
    <p role="status">{message}</p>
    {candidates&&<><div className="funding-needs-grid">{[['tradeName','상호'],['registrationNo','사업자등록번호'],['opened','개업일'],['vat','과세유형']].map(([key,label])=><label key={key}>{label}{key==='vat'?<select value={candidates[key]||''} onChange={e=>{setCandidates({...candidates,[key]:e.target.value});setConfirmed(false);}}><option value="">확인 필요</option>{['일반과세','간이과세','면세','과세·면세 겸업','고유번호만 보유','확인 필요'].map(v=><option key={v}>{v}</option>)}</select>:<input maxLength={120} value={candidates[key]||''} onChange={e=>{setCandidates({...candidates,[key]:e.target.value});setConfirmed(false);}}/>}</label>)}</div>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>등록증 원본과 대조하고 입력값을 확인했습니다.</label>
      <button type="button" disabled={!confirmed} onClick={()=>{onApply(confirmedRegistration(candidates,confirmed));setCandidates(null);setConfirmed(false);setMessage('확인한 항목을 입력했어요. 기업·사업장 관리번호 등 나머지 항목도 확인해 주세요.');}}>확인한 항목 적용</button>
      <button type="button" onClick={()=>{setCandidates(null);setConfirmed(false);setMessage('인식 결과를 지웠습니다.');}}>인식 결과 지우기</button></>}
  </details>;
}
