"use client";
import {useState} from "react";
import {scoreDomains,calculateBarunScore,type ScoreInput} from "../engines/barun-score";
export function BarunScoreEditor({initial,hold,onSave}:{initial?:ScoreInput;hold:boolean;onSave:(score:ScoreInput)=>void}){
 const [error,setError]=useState("");
 return <details className="report-actions"><summary>바른포트 영역점수 · 검토근거 입력</summary><form onSubmit={e=>{
  e.preventDefault();const f=new FormData(e.currentTarget);const points:ScoreInput["points"]={};
  for(const d of scoreDomains){const value=String(f.get(d.key)||"").trim();if(value)points[d.key]=Number(value);}
  const value={points,evidence:String(f.get("evidence")),asOf:String(f.get("asOf"))};
  try{calculateBarunScore(value,hold);setError("");onSave(value);}catch(e){setError(e instanceof Error?e.message:"입력을 확인하세요.");}
 }}>
  <p>검토자가 산정한 영역점수와 근거를 옮겨 적으세요. 원문에 없는 세부 환산기준은 별도 검토가 필요합니다. 빈 항목은 미확인으로 남습니다.</p>
  {scoreDomains.map(d=><label key={d.key}>{d.name} (0~{d.weight}점)<input name={d.key} type="number" min="0" max={d.weight} step="0.01" defaultValue={initial?.points[d.key]}/></label>)}
  <label>자료 기준일<input name="asOf" type="date" required defaultValue={initial?.asOf}/></label>
  <label>점수 산정 근거·자료 출처·검토자 메모<textarea name="evidence" maxLength={3000} required defaultValue={initial?.evidence}/></label>
  <button type="submit">점수와 근거를 새 보고서 사본에 반영</button><p role="alert">{error}</p>
 </form></details>;
}
