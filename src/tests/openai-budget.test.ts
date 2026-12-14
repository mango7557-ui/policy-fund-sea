import {describe,it,expect,afterEach,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Budget,cost,MONTHLY_LIMIT,monthKey,openAIChat} from '../server/openai-chat';
const dirs:string[]=[];
function setup(){const d=fs.mkdtempSync(path.join(os.tmpdir(),'bareun-budget-'));dirs.push(d);return {d,b:new Budget(d)};}
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();for(const d of dirs.splice(0))fs.rmSync(d,{recursive:true,force:true});});
describe('OpenAI spending guard',()=>{
it('prices input/output/cache and rejects invalid usage',()=>{expect(cost(1000000,1000000,0)).toBe(5250000);expect(cost(1000000,0,1000000)).toBe(75000);expect(()=>cost(1,0,2)).toThrow();});
it('uses Korean calendar month',()=>expect(monthKey(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01'));
it('retains in-flight reservations across restart and refuses excess',()=>{const {d,b}=setup();b.reserve(MONTHLY_LIMIT);expect(()=>new Budget(d).reserve(1)).toThrow('MONTHLY_BUDGET');});
it('releases unused reservation only on known usage',()=>{const {b}=setup();const t=b.reserve(MONTHLY_LIMIT);b.settle(t,100);expect(()=>b.reserve(MONTHLY_LIMIT-100)).not.toThrow();expect(()=>b.settle(t,0)).toThrow();});
it('fails closed for concurrent writer and corrupt ledger',()=>{const {d,b}=setup();fs.writeFileSync(path.join(d,'budget.lock'),'');expect(()=>b.reserve(1)).toThrow();fs.unlinkSync(path.join(d,'budget.lock'));fs.writeFileSync(path.join(d,monthKey()+'.json'),'bad');expect(()=>b.reserve(1)).toThrow();});
it('calls only selected model and records measured usage without storing messages',async()=>{const {d}=setup();vi.stubEnv('BAREUN_DATA_DIR',d);vi.stubEnv('OPENAI_API_KEY','sk-'+'x'.repeat(40));const fetcher=vi.fn(async(_url:unknown,_options:any)=>new Response(JSON.stringify({choices:[{message:{content:'어떤 사업을 하고 계세요?'}}],usage:{prompt_tokens:100,completion_tokens:20}})));vi.stubGlobal('fetch',fetcher);expect(await openAIChat('test',[],'hello')).toContain('사업');const body=JSON.parse(fetcher.mock.calls[0][1].body);expect(body.model).toBe('gpt-5.4-mini');expect(body.store).toBe(false);const ledger=fs.readFileSync(path.join(d,'openai-budget',monthKey()+'.json'),'utf8');expect(JSON.parse(ledger).charged).toBe(165);expect(ledger).not.toContain('hello');});
});

it('parses BOM and checks KRW limit',async()=>{
 const {parseKey,accountingKrwPerUsd,budgetKrw}=await import('../server/openai-chat');
 const key='sk-'+'z'.repeat(40);
 expect(parseKey('\uFEFFOPENAI_API_KEY = "'+key+'"\r\n')).toBe(key);
 expect(parseKey('sk-...abcd')).toBe('');
 expect(MONTHLY_LIMIT*accountingKrwPerUsd/1000000).toBe(30000);
 expect(budgetKrw).toBe(30000);
});
