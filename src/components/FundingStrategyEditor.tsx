"use client";
import {useState} from "react";
import {compareFunding,type FundingCandidate,type FundingStrategy} from "../engines/funding-combinations";
export function FundingStrategyEditor({initial,blocked,onSave}:{initial?:FundingStrategy;blocked:boolean;onSave:(value:FundingStrategy)=>void}){
 const [candidates,setCandidates]=useState<FundingCandidate[]>(initial?.candidates||[]);
 const [error,setError]=useState("");
 const update=(id:string,change:Partial<FundingCandidate>)=>setCandidates(rows=>rows.map(c=>c.id===id?{...c,...change}:c));
 if(blocked)return <p>제한요인·재무위험을 먼저 확인해야 합니다. 전문가 확인 후 자금 후보를 비교해 주세요.</p>;
 return <details className="report-actions"><summary>자금 후보 비교 · 상환부담 점검</summary><form onSubmit={e=>{
  e.preventDefault();setError("");
  const f=new FormData(e.currentTarget);
  const value={target:Number(f.get("target")),monthlyCapacity:Number(f.get("capacity")),candidates};
  try {compareFunding(value);onSave(value);}catch(e){setError(e instanceof Error?e.message:"입력을 확인해 주세요.");}
 }}>
  <p>기관에서 안내받은 조건이나 검토용 계획값을 입력하세요. 이 계산은 입력 후보 안에서 부족액과 비용을 비교합니다.</p>
  <label>목표액 (만원)<input name="target" type="number" min="1" max="1000000000" required defaultValue={initial?.target}/></label>
  <label>월 상환여력 (만원)<input name="capacity" type="number" min="0.01" step="any" max="1000000000" required defaultValue={initial?.monthlyCapacity}/></label>
  {candidates.map((c,index)=><fieldset key={c.id}><legend>자금 후보 {index+1}</legend>
   <label>기관·상품<input required maxLength={100} value={c.institution} onChange={e=>update(c.id,{institution:e.target.value})}/></label>
   <label>검토 가능액 (만원)<input type="number" min="1" max="1000000000" required value={c.limit} onChange={e=>update(c.id,{limit:Number(e.target.value)})}/></label>
   <label>연 금리 (%)<input type="number" min="0" max="100" step="any" required value={c.annualRate} onChange={e=>update(c.id,{annualRate:Number(e.target.value)})}/></label>
   <label>분할상환 기간 (개월)<input type="number" min="1" max="600" required value={c.months} onChange={e=>update(c.id,{months:Number(e.target.value)})}/></label>
   <label>전체 보증료·수수료 (만원)<input type="number" min="0" max="1000000000" step="any" required value={c.fee} onChange={e=>update(c.id,{fee:Number(e.target.value)})}/></label>
   <label>함께 쓸 수 없는 보증·중복 그룹<input placeholder="겹치는 후보에 같은 이름을 적으세요" maxLength={80} value={c.exclusiveGroup} onChange={e=>update(c.id,{exclusiveGroup:e.target.value})}/></label>
   <label>조건 출처<input required maxLength={300} value={c.source} onChange={e=>update(c.id,{source:e.target.value})}/></label>
   <label>조건 확인일<input type="date" required value={c.checkedOn} onChange={e=>update(c.id,{checkedOn:e.target.value})}/></label>
   <label><input type="checkbox" checked={c.available} onChange={e=>update(c.id,{available:e.target.checked})}/>현재 검토에 포함 · 예산소진·부결·마감이면 해제</label>
   <button type="button" onClick={()=>setCandidates(rows=>rows.filter(v=>v.id!==c.id))}>이 후보 제외</button>
  </fieldset>)}
  <button type="button" disabled={candidates.length>=6} onClick={()=>setCandidates(rows=>[...rows,{id:crypto.randomUUID(),institution:"",limit:1000,annualRate:0,months:36,fee:0,exclusiveGroup:"",source:"",checkedOn:new Date().toISOString().slice(0,10),available:true}])}>후보 추가 (최대 6개)</button>
  <p>매월 원금을 균등하게 나눠 갚는 계획으로 계산합니다. 금리는 고정으로 두고 이자가 줄어드는 효과를 제외한 보수적 비용 상한을 비교합니다. 거치·만기일시상환·변동금리와 상품별 최소 실행금액은 별도 검토가 필요합니다.</p>
  <button type="submit" disabled={!candidates.length}>후보 비교를 새 보고서에 반영</button><p role="alert">{error}</p>
 </form></details>;
}
