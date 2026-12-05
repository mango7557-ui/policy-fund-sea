import {expect,it} from "vitest";
import {redesignFunding,type FundingOutcome} from "../engines/funding-outcome";
const input:FundingOutcome={state:"일부승인",institution:"시험기관",target:5000,approved:3000,reason:"",satisfaction:"보통",recordedAt:"2026-12-05"};
it("recalculates a shortfall and never treats a rejected application as approved",()=>{
 expect(redesignFunding(input).gap).toBe(2000);
 expect(redesignFunding({...input,state:"부결"}).gap).toBe(5000);
 expect(redesignFunding({...input,state:"부결"}).expertReview).toBe(true);
 expect(redesignFunding({...input,approved:6000}).gap).toBe(0);
 expect(()=>redesignFunding({...input,approved:NaN})).toThrow();
});
