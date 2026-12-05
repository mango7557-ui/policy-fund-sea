import {expect,it} from "vitest";
import {calculateBarunScore,scoreDomains} from "../engines/barun-score";
it("uses v9 weights without normalizing missing evidence or bypassing risk holds",()=>{
 expect(scoreDomains.reduce((s,d)=>s+d.weight,0)).toBe(100);
 const x={points:{growth:10},evidence:"검토 기록",asOf:"2026-12-06"};
 expect(calculateBarunScore(x,false)).toMatchObject({points:10,available:15,complete:false});
 expect(calculateBarunScore(x,true).status).toContain("제한요인");
 expect(()=>calculateBarunScore({...x,points:{growth:16}},false)).toThrow();
});
