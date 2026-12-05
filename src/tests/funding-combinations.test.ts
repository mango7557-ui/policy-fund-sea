import {expect,it} from "vitest";
import {compareFunding,type FundingCandidate} from "../engines/funding-combinations";
const candidate=(id:string,rate:number,limit=3000):FundingCandidate=>({id,institution:id,limit,annualRate:rate,months:36,fee:0,exclusiveGroup:"",source:"기관 상담 조건",checkedOn:"2026-12-06",available:true});
it("compares costs, excludes exhausted budgets and preserves the financing gap",()=>{
 const r=compareFunding({target:5000,monthlyCapacity:300,candidates:[candidate("A",3),candidate("B",6)]});
 expect(r[0].gap).toBe(0);expect(r[0].allocations.find(v=>v.id==="A")?.amount).toBe(3000);
 expect(compareFunding({target:5000,monthlyCapacity:300,candidates:[candidate("A",3),{...candidate("B",6),available:false}]})[0].gap).toBe(2000);
});
it("enforces overlapping guarantee constraints and cash capacity",()=>{
 const rows=[{...candidate("A",3),exclusiveGroup:"same"},{...candidate("B",4),exclusiveGroup:"same"}];
 expect(compareFunding({target:5000,monthlyCapacity:300,candidates:rows})[0].gap).toBe(2000);
 const r=compareFunding({target:5000,monthlyCapacity:30,candidates:[candidate("A",3)]});
 expect(r[0].monthly).toBeLessThanOrEqual(30.000001);
 expect(r[0].gap).toBeGreaterThan(0);
 expect(()=>compareFunding({target:NaN,monthlyCapacity:30,candidates:[]})).toThrow();
});
