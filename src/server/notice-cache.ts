import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {providers,fetchJson} from '../../scripts/integrations/providers.mjs';
import {koreaDate} from '../engines/notices';

type FeedRow={source_key:string;title:string;institution:string;source_url:string;summary:string;starts_on:string|null;ends_on:string|null;regions:string[];sectors:string[];source_fingerprint:string};
export type CachedNotice=FeedRow & {id:string;firstSeen:string;lastSeen:string;archivedOn:string|null};
type SourceState={attemptedAt:string;checkedAt:string;state:'ready'|'error'|'unconfigured';count:number};
type Store={version:1;rows:CachedNotice[];sources:Record<string,SourceState>};
const ids=['bizinfo','kstartup'] as const;
const dir=()=>path.join(process.env.BAREUN_DATA_DIR||path.join(process.cwd(),'.data'),'notices');
const file=()=>path.join(dir(),'collected.json');
const lock=()=>path.join(dir(),'collect.lock');
const blank=():Store=>({version:1,rows:[],sources:{}});
function read():Store {if(!fs.existsSync(file()))return blank();const s=JSON.parse(fs.readFileSync(file(),'utf8'));if(s.version!==1||!Array.isArray(s.rows))throw Error('Invalid notice store');return s;}
function write(s:Store){fs.mkdirSync(dir(),{recursive:true});const temp=file()+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(temp,JSON.stringify(s),{mode:0o600});fs.renameSync(temp,file());}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}}
export function monthLater(day:string){const [y,m,d]=day.split('-').map(Number);const next=new Date(Date.UTC(y,m,1));const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();next.setUTCDate(Math.min(d,last));return next.toISOString().slice(0,10);}
export function retain(rows:CachedNotice[],today:string){return rows.map(n=>({...n,archivedOn:n.archivedOn||(n.ends_on&&n.ends_on<today?n.ends_on:null)})).filter(n=>!n.archivedOn||monthLater(n.archivedOn)>today);}
export function thisMonth(n:CachedNotice,today:string){const end=monthLater(today.slice(0,7)+'-01');return !n.archivedOn&&(!n.ends_on||n.ends_on>=today)&&(!n.starts_on||n.starts_on<end);}
export function mergeFeed(old:CachedNotice[],fresh:FeedRow[],provider:string,today:string){
 const prior=new Map(old.map(n=>[n.source_key,n]));const found=new Set(fresh.map(n=>n.source_key));
 const other=old.filter(n=>!n.source_key.startsWith(provider+':')||!found.has(n.source_key)).map(n=>n.source_key.startsWith(provider+':')?{...n,archivedOn:n.archivedOn||today}:n);
 return retain([...other,...fresh.map(n=>({...n,id:n.source_key,firstSeen:prior.get(n.source_key)?.firstSeen||today,lastSeen:today,archivedOn:n.ends_on&&n.ends_on<today?n.ends_on:null}))],today);
}
function acquire(){fs.mkdirSync(dir(),{recursive:true});try{const fd=fs.openSync(lock(),'wx');fs.closeSync(fd);return true;}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;return false;}}
function recoverLock(){if(fs.existsSync(lock())&&Date.now()-fs.statSync(lock()).mtimeMs>10*60_000)fs.unlinkSync(lock());}
const names={bizinfo:'기업마당',kstartup:'창업지원포털'};
export function noticeSnapshot(){
 recoverLock();let s=read();
 // Remove expired copies on every read, even if credentials or upstream services fail.
 if(acquire()){try{s=read();const rows=retain(s.rows,koreaDate());if(JSON.stringify(rows)!==JSON.stringify(s.rows)){s.rows=rows;write(s);}}finally{fs.unlinkSync(lock());}}
 return {source:'server',month:koreaDate().slice(0,7),collecting:fs.existsSync(lock()),cards:retain(s.rows,koreaDate()).filter(n=>thisMonth(n,koreaDate())).sort((a,b)=>b.firstSeen.localeCompare(a.firstSeen)||a.title.localeCompare(b.title)),sources:ids.map(id=>({id,name:names[id],...(s.sources[id]||{state:'unconfigured',checkedAt:'',count:0})})),retention:'마감되거나 수집 목록에서 제외된 공고는 1개월 보관 후 삭제합니다.'};
}
export async function collectNotices(){
 recoverLock();if(!acquire())return;
 try{
  let s=read();s.rows=retain(s.rows,koreaDate());
  for(const id of ids){
   const p=providers[id];const prev=s.sources[id];
   if(prev&&Date.now()-Date.parse(prev.attemptedAt)<(prev.state==='ready'?60:15)*60_000)continue;
   const now=new Date().toISOString();
   if(!process.env[p.key]||process.env[p.enabled]!=='true'){s.sources[id]={attemptedAt:now,checkedAt:prev?.checkedAt||'',state:'unconfigured',count:0};continue;}
   s.sources[id]={attemptedAt:now,checkedAt:prev?.checkedAt||'',state:'error',count:prev?.count||0};write(s);
   try{
    const rows:FeedRow[]=[];const seen=new Set<string>();const deadline=Date.now()+120_000;let complete=false;
    for(let page=1;page<=200;page++){
     if(Date.now()>deadline)throw Error('Collection deadline');
     const pageRows=p.parse(await fetchJson(p.url(process.env[p.key]!,page,'Y'))) as FeedRow[];
     if(pageRows.some(n=>seen.has(n.source_key)))throw Error('Repeated page');
     pageRows.forEach(n=>{seen.add(n.source_key);rows.push(n);});
     if(pageRows.length<100){complete=true;break;}
    }
    if(!complete)throw Error('Incomplete collection');
    s.rows=mergeFeed(s.rows,rows,id,koreaDate());s.sources[id]={attemptedAt:now,checkedAt:new Date().toISOString(),state:'ready',count:rows.length};
   }catch{/* Keep last good data. Do not log credential-bearing upstream errors. */}
   write(s);
  }
  write(s);
 }finally{fs.unlinkSync(lock());}
}
