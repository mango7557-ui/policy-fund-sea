import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const OPENAI_MODEL = 'gpt-5.4-mini';
export const budgetKrw = 30_000;
export const accountingKrwPerUsd = 2_000;
export const MONTHLY_LIMIT = Math.floor(budgetKrw * 1_000_000 / accountingKrwPerUsd);
export function monthKey(now = new Date()) { return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'}).format(now); }
export function parseKey(raw:string) {
  const text=raw.replace(/^\uFEFF+/,'').trim();
  const value=(text.match(/^[ \t]*OPENAI_API_KEY[ \t]*=[ \t]*(.*)$/m)?.[1] ?? text).trim().replace(/^["']|["']$/g,'');
  return /^sk-[A-Za-z0-9_-]{30,}$/.test(value) ? value : '';
}
export function openAIKey() {
  if(process.platform==='win32') {
    try {
      const raw=fs.readFileSync('D:\\bareunfund\\.env.openai');
      return parseKey(raw.toString(raw[0]===255&&raw[1]===254?'utf16le':'utf8'));
    } catch(e) { if((e as NodeJS.ErrnoException).code!=='ENOENT') return ''; }
  }
  return parseKey(process.env.OPENAI_API_KEY||'');
}
export function cost(input:number, output:number, cached=0) {
  if(![input,output,cached].every(n=>Number.isSafeInteger(n)&&n>=0)||cached>input) throw Error('INVALID_USAGE');
  return Math.ceil((input-cached)*0.75+cached*0.075+output*4.5);
}
type Ledger={month:string; charged:number; reservations:Record<string,number>};
export class Budget {
  constructor(private dir:string) {}
  private change<T>(fn:(s:Ledger)=>T, month=monthKey()):T {
    fs.mkdirSync(this.dir,{recursive:true});
    const lock=path.join(this.dir,'budget.lock');
    // Fail closed on contention or abandoned lock; never risk simultaneous spending.
    const fd=fs.openSync(lock,'wx');
    try {
      const file=path.join(this.dir,`${month}.json`);
      const s:Ledger=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{month,charged:0,reservations:{}};
      if(s.month!==month||!Number.isSafeInteger(s.charged)||s.charged<0||!s.reservations||Object.values(s.reservations).some(n=>!Number.isSafeInteger(n)||n<0)) throw Error('INVALID_LEDGER');
      const result=fn(s); const tmp=file+'.'+crypto.randomUUID()+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(s),{mode:0o600});fs.renameSync(tmp,file);return result;
    } finally {fs.closeSync(fd);fs.unlinkSync(lock);}
  }
  reserve(amount:number) {
    const month=monthKey(),id=crypto.randomUUID();
    this.change(s=>{if(!Number.isSafeInteger(amount)||amount<0||s.charged+Object.values(s.reservations).reduce((a,b)=>a+b,0)+amount>MONTHLY_LIMIT)throw Error('MONTHLY_BUDGET');s.reservations[id]=amount;},month);
    return {id,month};
  }
  settle(ticket:{id:string;month:string},amount:number) {
    this.change(s=>{if(!Object.hasOwn(s.reservations,ticket.id)||!Number.isSafeInteger(amount)||amount<0)throw Error('INVALID_SETTLEMENT');s.charged+=amount;delete s.reservations[ticket.id];},ticket.month);
  }
}
export async function openAIChat(system:string,history:{role:string;text:string}[],message:string) {
  const key=openAIKey();if(!key)throw Error('OPENAI_KEY_MISSING');
  const messages=[{role:'system',content:system.slice(0,16000)},...history.slice(-8).map(t=>({role:t.role==='assistant'?'assistant':'user',content:String(t.text??'').slice(0,1200)})),{role:'user',content:message.slice(0,1500)}];
  // UTF-8 bytes upper-bound ordinary text tokens; overhead covers framing.
  const reserve=cost(Buffer.byteLength(JSON.stringify(messages),'utf8')+4096,600);
  const budget=new Budget(path.join(process.env.BAREUN_DATA_DIR||path.join(process.cwd(),'.data'),'openai-budget'));
  const ticket=budget.reserve(reserve);
  // Unknown network outcomes retain their full reservation, including across restart.
  const response=await fetch('https://api.openai.com/v1/chat/completions',{
    method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
    body:JSON.stringify({model:OPENAI_MODEL,messages,max_completion_tokens:600,reasoning_effort:'none',store:false,service_tier:'default'}),signal:AbortSignal.timeout(45000)
  });
  if(!response.ok)throw Error('OPENAI_REQUEST_FAILED');
  const data=await response.json();
  const usage=data.usage;
  if(usage)budget.settle(ticket,cost(usage.prompt_tokens,usage.completion_tokens,usage.prompt_tokens_details?.cached_tokens||0));
  const text=data.choices?.[0]?.message?.content;
  if(typeof text!=='string'||!text.trim())throw Error('OPENAI_EMPTY_RESPONSE');
  return text.trim();
}
