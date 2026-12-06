import {expect,it} from "vitest";
import {calculateAutomaticScore as calculate,validateScoreInput} from "../engines/automatic-score";
import {automaticScoreVersion,factGroups,type AutoScoreInput} from "../engines/score-input";
import {createConsultationReport,reportText} from "../engines/consultation-report";
export function fixture():AutoScoreInput{return {
 version:automaticScoreVersion,profile:"general",asOf:"2026-12-06",financialDate:"2025-12-31",currentDate:"2026-12-06",periodsComparable:"yes",evidence:"합성 검산 자료 · 실제 기업정보 아님",
 numbers:{revenuePrevious2:100000000,revenuePrevious:110000000,revenueLatest:126500000,currentRevenue:105000000,currentPreviousRevenue:100000000,monthsCompared:10,
 operatingProfit:8855000,netProfit:3795000,depreciation:3795000,liabilities:150000000,equity:100000000,assets:250000000,borrowings:75000000,
 currentAssets:170000000,currentLiabilities:100000000,operatingCashFlow:7590000,cash:20000000,operatingOutflows90d:30000000,
 employeesNow:10,employeesBefore:10,financialRevenueAdjusted:126500000,taxRevenueAdjusted:126000000,cashInterestInCFO:5410000,maintenanceCapex:0,debtService12m:10000000,newDebtService12m:0},
 facts:Object.fromEntries(factGroups.flatMap(g=>g.fields.map(([k])=>[k,"yes"]))),
 states:{payroll:"timely",filing:"timely",tax:"clear",arrears:"clear",business:"active"},dates:{execution:"2027-01-10",needed:"2027-01-10"},
 maturities:[2000000,0,2000000,0,2000000,0,2000000,0,2000000,0,0,0],
};}
const run=(i:AutoScoreInput)=>calculate(i,"2026-12-06");
const metric=(i:AutoScoreInput,id:string)=>run(i).metrics.find(m=>m.id===id)!;
it.each([
 ["G2",{revenuePrevious2:100,revenuePrevious:100,revenueLatest:100},3],
 ["G2",{revenuePrevious2:100,revenuePrevious:110,revenueLatest:105},0],
 ["G3",{currentRevenue:110,currentPreviousRevenue:100},3],
 ["G3",{currentRevenue:90,currentPreviousRevenue:100},1],
 ["P2",{revenueLatest:100000000,netProfit:5000000},3],
 ["P2",{revenueLatest:100000000,netProfit:1000000},2],
 ["P2",{revenueLatest:100000000,netProfit:1},1],
 ["P2",{revenueLatest:100000000,netProfit:0},0],
 ["P3",{revenueLatest:100000000,operatingProfit:0,depreciation:15000000},3],
 ["P3",{revenueLatest:100000000,operatingProfit:0,depreciation:8000000},2],
 ["P3",{revenueLatest:100000000,operatingProfit:-1,depreciation:0},0],
 ["S2",{assets:100000000,liabilities:60000000,equity:40000000},4],
 ["S2",{assets:100000000,liabilities:75000000,equity:25000000},3],
 ["S2",{assets:100000000,liabilities:90000000,equity:10000000},1],
 ["S3",{assets:250000000,borrowings:50000000},4],
 ["S3",{assets:250000000,borrowings:87500000},3],
 ["S3",{assets:250000000,borrowings:125000000},1],
 ["C1",{currentAssets:200,currentLiabilities:100},4],
 ["C1",{currentAssets:150,currentLiabilities:100},3],
 ["C1",{currentAssets:100,currentLiabilities:100},2],
 ["C1",{currentAssets:70,currentLiabilities:100},1],
 ["C1",{currentAssets:69,currentLiabilities:100},0],
 ["C2",{revenueLatest:100000000,operatingCashFlow:10000000},5],
 ["C2",{revenueLatest:100000000,operatingCashFlow:5000000},4],
 ["C2",{revenueLatest:100000000,operatingCashFlow:1},2],
 ["C2",{revenueLatest:100000000,operatingCashFlow:0},0],
 ["C3",{cash:30000000,operatingOutflows90d:30000000},3],
 ["C3",{cash:15000000,operatingOutflows90d:30000000},2],
 ["C3",{cash:5000000,operatingOutflows90d:30000000},1],
 ["C3",{cash:4999999,operatingOutflows90d:30000000},0],
 ["E1",{employeesNow:90,employeesBefore:100},3],
 ["E1",{employeesNow:75,employeesBefore:100},1],
 ["E1",{employeesNow:74,employeesBefore:100},0],
] as [string,Record<string,number>,number][])("validates %s proposed band %j",(id,values,points)=>{const i=fixture();Object.assign(i.numbers,values);expect(metric(i,id).points).toBe(points);});
it.each([
 ["E2","payroll","settled",1],["E2","payroll","overdue",0],["E2","payroll","not_applicable",3],
 ["T1","filing","settled",2],["T1","filing","overdue",0],["T1","filing","not_due",4],
 ["T2","tax","installment",2],["T2","tax","arrears",0],
])("validates categorical %s %s %s",(id,key,state,points)=>{const i=fixture();i.states[String(key)]=String(state);expect(metric(i,String(id)).points).toBe(points);});
it("reproduces the proposal's independent 84-point fixture, all 27 metrics, with no unverified grade",()=>{
 const r=run(fixture());expect(r).toMatchObject({points:84,available:100,complete:true,hold:false,stage:null});
 expect(r.domains.map(d=>d.points)).toEqual([12,8,12,9,10,10,9,7,7]);expect(r.metrics).toHaveLength(27);
 expect(r.verification).toContain("미검증");expect(r.status).toContain("검토 대기");
});
it.each([[119999999,6],[120000000,8],[120000001,8],[109999999,4],[110000000,6],[100000000,4],[99999999,2],[90000000,2],[89999999,0]])("G1 compares exact integer-won boundaries at %i",(sales,points)=>{
 const i=fixture();i.numbers.revenuePrevious=100000000;i.numbers.revenueLatest=sales;expect(metric(i,"G1").points).toBe(points);
});
it.each([[10000000,6],[9999999,4],[5000000,4],[4999999,2],[0,0],[-1,0]])("P1 distinguishes 0, open and closed boundaries at %i",(profit,points)=>{
 const i=fixture();i.numbers.revenueLatest=100000000;i.numbers.operatingProfit=profit;expect(metric(i,"P1").points).toBe(points);
});
it.each([[100000000,7],[100000001,5],[200000000,5],[200000001,3],[300000000,3],[500000000,1],[500000001,0]])("S1 exact debt boundaries at %i",(debt,points)=>{
 const i=fixture();i.numbers.liabilities=debt;i.numbers.equity=100000000;i.numbers.assets=debt+100000000;expect(metric(i,"S1").points).toBe(points);
});
it.each([[15000000,6],[14999999,4],[12000000,4],[11999999,2],[10000000,2],[9999999,0]])("B1 exact repayment coverage at %i",(resource,points)=>{
 const i=fixture();i.numbers.operatingCashFlow=resource;i.numbers.cashInterestInCFO=0;expect(metric(i,"B1").points).toBe(points);
});
it.each([[1000000,2],[1000001,1],[5000000,1],[5000001,0]])("T3 reconciliation boundary %i",(gap,points)=>{
 const i=fixture();i.numbers.financialRevenueAdjusted=100000000;i.numbers.taxRevenueAdjusted=100000000-gap;expect(metric(i,"T3").points).toBe(points);
});
it("missing and confirmed zero differ and partial checklist capacity is not normalized",()=>{
 const i=fixture();delete i.numbers.revenuePrevious;delete i.facts.site; i.facts.executionPlan="no";
 const r=run(i);expect(metric(i,"G1").points).toBeNull();expect(metric(i,"G2").points).toBeNull();expect(metric(i,"E3")).toMatchObject({points:1,available:2,weight:3});
 expect(r.available).toBe(87);expect(r.complete).toBe(false);expect(r.stage).toBeNull();
});
it("handles 0 denominators, no obligations, negative equity and missing cash-flow data explicitly",()=>{
 const i=fixture();i.numbers.currentLiabilities=0;expect(metric(i,"C1").points).toBe(4);
 i.numbers.currentAssets=0;expect(metric(i,"C1").points).toBeNull();
 i.numbers.debtService12m=0;expect(metric(i,"B1").points).toBe(6);
 i.numbers.operatingCashFlow=-100;i.numbers.cashInterestInCFO=0;expect(metric(i,"B1").points).toBe(0);expect(run(i).hold).toBe(true);
 i.numbers.equity=-1;expect(metric(i,"S1").points).toBeNull();expect(run(i).gates.join()).toContain("자본총계");
 delete i.numbers.operatingCashFlow;expect(metric(i,"C2").points).toBeNull();expect(metric(i,"B1").points).toBeNull();
});
it.each(["startup","sole","restructuring"] as const)("does not issue a general grade to %s",profile=>{const i=fixture();i.profile=profile;expect(run(i)).toMatchObject({hold:true,stage:null});});
it("tax and loan arrears hold recommendations even when other metrics are high",()=>{
 const i=fixture();i.states.tax="arrears";i.states.arrears="arrears";expect(run(i).gates.join()).toContain("체납·연체");expect(metric(i,"T2").points).toBe(0);
});
it("stale, future, noncomparable and inconsistent balance data cannot produce an unqualified result",()=>{
 const i=fixture();i.currentDate="2026-11-05";expect(metric(i,"G3").points).toBeNull();expect(run(i).hold).toBe(true);
 i.currentDate="2026-12-07";expect(run(i).hold).toBe(true);
 i.financialDate="2024-12-31";expect(metric(i,"P1").points).toBeNull();
 const a=fixture();a.numbers.assets=1;expect(metric(a,"S1").points).toBeNull();expect(run(a).gates.join()).toContain("대사");
 const b=fixture();b.periodsComparable="no";expect(metric(b,"G1").points).toBeNull();expect(metric(b,"T3").points).toBeNull();
});
it("validates dates, raw shapes, version, amounts, integer currency and exact 12-month maturity input",()=>{
 for(const mutate of [(i:AutoScoreInput)=>{i.numbers.assets=-1;},(i:AutoScoreInput)=>{i.numbers.netProfit=NaN;},(i:AutoScoreInput)=>{i.numbers.assets=1.5;},(i:AutoScoreInput)=>{i.asOf="2026-02-30";},(i:AutoScoreInput)=>{i.maturities=[1];}]){const i=fixture();mutate(i);expect(()=>run(i)).toThrow();}
 expect(()=>validateScoreInput({})).toThrow();const i=fixture();i.asOf="2026-12-07";expect(()=>run(i)).toThrow();
});
it("maturity concentration uses contiguous three-month windows and no assumed rollover",()=>{
 const i=fixture();i.maturities=Array(12).fill(1);expect(metric(i,"B2")).toMatchObject({value:25,points:3});
 i.maturities=[0,0,0,0,0,0,0,0,0,0,0,12];expect(metric(i,"B2")).toMatchObject({value:100,points:0});
});
it("date equality is allowed but past execution dates are pending",()=>{
 const i=fixture();expect(metric(i,"F3").points).toBe(2);i.dates.execution="2026-12-05";expect(metric(i,"F3").points).toBeNull();expect(run(i).hold).toBe(true);
});
it("preserves raw input, version and deterministic calculation evidence in report export",()=>{
 const report=createConsultationReport({},[{role:"user",text:"운영자금이 필요해요",time:"10:00"}]);const input=fixture();report.automaticScore={input,result:run(input)};
 const text=reportText(report);expect(text).toContain(automaticScoreVersion);expect(text).toContain("원시 입력");expect(text).toContain("미검증");
});
