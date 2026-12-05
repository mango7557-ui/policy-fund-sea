export type FundingCandidate = {
 id:string; institution:string; limit:number; annualRate:number; months:number; fee:number;
 exclusiveGroup:string; source:string; checkedOn:string; available:boolean;
};
export type FundingStrategy = { target:number; monthlyCapacity:number; candidates:FundingCandidate[] };
export type FundingCombination = {allocations:{id:string;institution:string;amount:number}[];funded:number;gap:number;cost:number;monthly:number};
const epsilon=0.000001;
/** Enumerate vertices of the bounded amount and monthly repayment constraints (at most six candidates). */
export function compareFunding(input:FundingStrategy):FundingCombination[] {
 if(!Number.isFinite(input.target)||input.target<=0||input.target>1e9||!Number.isFinite(input.monthlyCapacity)||input.monthlyCapacity<=0)throw Error("목표액과 월 상환여력을 확인해 주세요.");
 if(input.candidates.length>6||new Set(input.candidates.map(c=>c.id)).size!==input.candidates.length)throw Error("서로 다른 후보를 6개까지 입력하세요.");
 for(const c of input.candidates){
  if(!c.id||!c.institution.trim()||![c.limit,c.annualRate,c.months,c.fee].every(Number.isFinite)||c.limit<=0||c.limit>1e9||c.annualRate<0||c.annualRate>100||!Number.isInteger(c.months)||c.months<1||c.months>600||c.fee<0||c.fee>1e9)throw Error("후보의 금액·금리·기간·수수료를 확인해 주세요.");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(c.checkedOn)||!Number.isFinite(Date.parse(c.checkedOn))||new Date(c.checkedOn).toISOString().slice(0,10)!==c.checkedOn||!c.source.trim())throw Error("조건의 출처와 확인일을 기록해 주세요.");
 }
 const rows=input.candidates.filter(c=>c.available);
 const n=rows.length;
 if(!n)return [];
 const monthly=rows.map(c=>1/c.months+c.annualRate/1200);
 const cost=rows.map(c=>c.annualRate/100*c.months/12);
 const results=new Map<string,FundingCombination>();
 function evaluate(amounts:number[]){
  if(amounts.some((v,i)=>!Number.isFinite(v)||v < -epsilon || v > rows[i].limit+epsilon))return;
  const x=amounts.map(v=>Math.abs(v)<epsilon?0:v);
  const funded=x.reduce((sum,v)=>sum+v,0);
  const payment=x.reduce((sum,v,i)=>sum+v*monthly[i],0);
  if(!funded||funded>input.target+epsilon||payment>input.monthlyCapacity+epsilon)return;
  const used=rows.filter((_,i)=>x[i]>epsilon);
  const groups=used.map(c=>c.exclusiveGroup.trim()).filter(Boolean);
  if(new Set(groups).size!==groups.length)return;
  const key=x.map(v=>v.toFixed(4)).join(",");
  results.set(key,{allocations:rows.flatMap((c,i)=>x[i]>epsilon?[{id:c.id,institution:c.institution,amount:x[i]}]:[]),
   funded,gap:Math.max(0,input.target-funded),monthly:payment,cost:x.reduce((sum,v,i)=>sum+v*cost[i]+(v>epsilon?rows[i].fee:0),0)});
 }
 function bounds(free:number[],index:number,x:number[]){
  if(index<n){
   if(free.includes(index))return bounds(free,index+1,x);
   x[index]=0;bounds(free,index+1,x);x[index]=rows[index].limit;bounds(free,index+1,x);return;
  }
  const left=input.target-x.reduce((s,v)=>s+v,0);
  const capacity=input.monthlyCapacity-x.reduce((s,v,i)=>s+v*monthly[i],0);
  if(!free.length){evaluate(x);return;}
  if(free.length===1){
   const i=free[0];evaluate(x.map((v,j)=>j===i?left:v));evaluate(x.map((v,j)=>j===i?capacity/monthly[i]:v));return;
  }
  const [i,j]=free;const divisor=monthly[i]-monthly[j];
  if(Math.abs(divisor)<Number.EPSILON*16)return;
  const a=(capacity-left*monthly[j])/divisor;
  const y=[...x];y[i]=a;y[j]=left-a;evaluate(y);
 }
 bounds([],0,Array(n).fill(0));
 for(let i=0;i<n;i++){
  bounds([i],0,Array(n).fill(0));
  for(let j=i+1;j<n;j++)bounds([i,j],0,Array(n).fill(0));
 }
 return [...results.values()].sort((a,b)=>Math.abs(a.gap-b.gap)>epsilon?a.gap-b.gap:a.cost-b.cost||a.monthly-b.monthly).slice(0,3);
}
