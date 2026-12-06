const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {example:general}=require('./verify-score.cjs');
const endpoint=process.argv[2]||'http://127.0.0.1:38571/api/chat';
const version='barun-extended-v0.1-2026-12-06';
function example(){
 const base=general();base.profile='startup';
 const text=['revenueLatest','assets','liabilities','equity'].map(k=>`DEMO-001,${k},${base.numbers[k]},원,${base.financialDate}`).join('\n');
 return {version,companyReference:'DEMO-001',base,market:'repeat',monthlyIn:1000000,monthlyOut:2000000,
 specialFacts:Object.fromEntries(['ST2','ST4','ST5'].flatMap(k=>[0,1,2,3].map(j=>[k+'_'+j,'yes']))),
 institutions:{kibo:{qualification:'yes',source:'https://www.kibo.or.kr/',checkedOn:base.asOf}},
 documents:[{name:'synthetic.csv',sha256:crypto.createHash('sha256').update(text).digest('hex'),method:'text',coverage:'all',text}]};
}
async function post(input){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'extended_assessment',input}),signal:AbortSignal.timeout(15000)});return {response:r,body:await r.json()};}
async function main(){
 const a=await post(example());assert.equal(a.response.status,200);assert.equal(a.response.headers.get('cache-control'),'no-store');const r=a.body.result;
 assert.equal(r.version,version);assert.equal(r.special.points,100);assert.equal(r.special.available,100);assert.equal(r.institutions.length,10);assert.equal(r.institutions.find(m=>m.id==='kibo').rank,1);assert.equal(r.evidence.matched,4);assert.equal(r.evidence.authenticityVerified,false);assert.equal(r.stage,null);
 const mismatch=example();mismatch.companyReference='OTHER';const b=await post(mismatch);assert(b.body.result.evidence.conflicts.length);assert(b.body.result.institutions.every(m=>m.rank===null));
 const partial=example();delete partial.specialFacts.ST2_0;const c=await post(partial);assert.equal(c.body.result.special.available,95);assert(c.body.result.institutions.every(m=>m.rank===null));
 const recovery=example();recovery.base.profile='restructuring';recovery.specialFacts=Object.fromEntries(['RE1','RE3','RE4','RE5'].flatMap(k=>[0,1,2,3].map(j=>[k+'_'+j,'yes'])));const d=await post(recovery);assert.equal(d.body.result.special.points,100);assert(d.body.result.gates.some(g=>g.includes('구조개선형')));assert(d.body.result.institutions.every(m=>m.rank===null));
 const invalid=await post({});assert.equal(invalid.response.status,400);
 const health=await(await fetch(endpoint,{signal:AbortSignal.timeout(15000)})).json();assert.equal(health.extendedVersion,version);
 console.log(JSON.stringify({extended:'PASS',version,profiles:4,institutionModels:10,startupReadiness:100,matchedNumericRows:4,identityMismatch:'held',missingFacts:'partial capacity 95',restructuring:'expert first',authenticityVerified:false,chatConnected:health.connected,chatModel:health.model},null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={example};
