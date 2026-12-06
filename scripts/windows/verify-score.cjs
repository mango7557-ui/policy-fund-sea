// Synthetic operational check; never use real company or member data.
const assert=require('node:assert/strict');
const endpoint=process.argv[2]||'http://127.0.0.1:38571/api/chat';
const version='barun-score-v0.1-2026-12-06';
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
const later=new Date(Date.parse(day)+30*86400000).toISOString().slice(0,10);
const year=Number(day.slice(0,4));
const factKeys=['site','executionPlan','costBasis','debtReconciled','newTerms','collateralRoom','delivery','transaction','planLink','license','competence','relationship','alternative','usagePlan','amountBasis','netNeed','businessPurpose','permittedPurpose'];
function example(){return {
 version,profile:'general',asOf:day,financialDate:`${year-1}-12-31`,currentDate:day,periodsComparable:'yes',evidence:'Synthetic deployment verification; no real company data',
 numbers:{revenuePrevious2:100000000,revenuePrevious:110000000,revenueLatest:126500000,currentRevenue:105000000,currentPreviousRevenue:100000000,monthsCompared:10,operatingProfit:8855000,netProfit:3795000,depreciation:3795000,liabilities:150000000,equity:100000000,assets:250000000,borrowings:75000000,currentAssets:170000000,currentLiabilities:100000000,operatingCashFlow:7590000,cash:20000000,operatingOutflows90d:30000000,employeesNow:10,employeesBefore:10,financialRevenueAdjusted:126500000,taxRevenueAdjusted:126000000,cashInterestInCFO:5410000,maintenanceCapex:0,debtService12m:10000000,newDebtService12m:0},
 facts:Object.fromEntries(factKeys.map(k=>[k,'yes'])),states:{payroll:'timely',filing:'timely',tax:'clear',arrears:'clear',business:'active'},dates:{execution:later,needed:later},maturities:[2000000,0,2000000,0,2000000,0,2000000,0,2000000,0,0,0]
};}
async function post(input){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'calculate_score',input}),signal:AbortSignal.timeout(15000)});return {r,body:await r.json()};}
async function main(){
 const normal=await post(example());assert.equal(normal.r.status,200);assert.equal(normal.r.headers.get('cache-control'),'no-store');
 assert.equal(normal.body.result.version,version);assert.equal(normal.body.result.points,84);assert.equal(normal.body.result.available,100);assert.equal(normal.body.result.hold,false);assert.equal(normal.body.result.stage,null);
 const partial=example();partial.numbers={};partial.facts={};partial.states={};partial.dates={};delete partial.maturities;
 const p=await post(partial);assert.equal(p.body.result.available,0);assert.equal(p.body.result.complete,false);
 const held=example();held.states.tax='arrears';const h=await post(held);assert.equal(h.body.result.hold,true);assert.equal(h.body.result.stage,null);
 const zero=example();zero.numbers.equity=0;zero.numbers.assets=zero.numbers.liabilities;const z=await post(zero);assert.equal(z.body.result.metrics.find(m=>m.id==='S1').points,null);assert.equal(z.body.result.hold,true);
 const bad=await post({});assert.equal(bad.r.status,400);
 const health=await (await fetch(endpoint,{signal:AbortSignal.timeout(15000)})).json();assert.equal(health.scoreVersion,version);
 console.log(JSON.stringify({score:'PASS',version,normal:84,capacity:100,missing:'not normalized',arrears:'held',zeroEquity:'held',invalidInput:400,chatConnected:health.connected,chatModel:health.model},null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={example};
