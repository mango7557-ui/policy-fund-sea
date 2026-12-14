import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {parseBriefings,type Briefing} from '../briefings';
export type StoredBriefing=Briefing & {id:string;published:boolean;updatedAt:string};
export type BriefingStore={revision:number;cards:StoredBriefing[]};
export class BriefingError extends Error{constructor(public status:number,message:string){super(message);}}
const directory=()=>path.resolve(process.env.BAREUN_DATA_DIR||path.join(process.cwd(),'.data'),'briefings');
const target=()=>path.join(directory(),'index.json');
export function readBriefings():BriefingStore{
 if(fs.existsSync(target())){const data=JSON.parse(fs.readFileSync(target(),'utf8'));if(!Number.isSafeInteger(data.revision)||!Array.isArray(data.cards))throw Error('Invalid briefing store');return data;}
 const seed=path.join(process.cwd(),'public','card-news.json');
 const cards=fs.existsSync(seed)?parseBriefings(JSON.parse(fs.readFileSync(seed,'utf8'))):[];
 return {revision:0,cards:cards.map((c,i)=>({...c,id:createHash('sha256').update(`${i}:${c.date}:${c.title}`).digest('hex').slice(0,32),published:true,updatedAt:''}))};
}
export function saveBriefing(input:unknown):BriefingStore{
 if(!input||typeof input!=='object')throw new BriefingError(400,'입력을 확인해 주세요.');
 const {revision,card}=input as {revision:number;card:StoredBriefing};
 if(!Number.isSafeInteger(revision)||revision<0||!card||typeof card.published!=='boolean'||(card.id&&!/^[a-z0-9-]{16,40}$/.test(card.id)))throw new BriefingError(400,'입력 형식을 확인해 주세요.');
 let clean:Briefing;try{clean=parseBriefings([card])[0];}catch(e){throw new BriefingError(400,e instanceof Error?e.message:'입력을 확인해 주세요.');}
 if(!clean.date||(!clean.body.trim()&&!clean.src))throw new BriefingError(400,'발행일과 본문 또는 사진을 입력해 주세요.');
 if(clean.src.startsWith('data:')){
  const bytes=Buffer.from(clean.src.split(',')[1],'base64');
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  const valid=clean.src.startsWith('data:image/png;')?png:clean.src.startsWith('data:image/jpeg;')?jpeg:webp;
  if(!valid||bytes.length>600*1024)throw new BriefingError(400,'사진은 600KB 이하의 실제 JPG·PNG·WebP 파일을 사용해 주세요.');
 }
 fs.mkdirSync(directory(),{recursive:true});
 const lock=path.join(directory(),'write.lock');let fd:number;
 try{fd=fs.openSync(lock,'wx',0o600);}catch{throw new BriefingError(409,'다른 저장이 진행 중이에요. 잠시 후 다시 시도해 주세요.');}
 const temp=path.join(directory(),randomUUID()+'.tmp');
 try{
  const current=readBriefings();if(revision!==current.revision)throw new BriefingError(409,'다른 관리자가 수정했어요. 목록을 다시 불러온 후 저장해 주세요.');
  const index=current.cards.findIndex(c=>c.id===card.id);
  if(card.id&&index<0)throw new BriefingError(404,'브리핑을 찾을 수 없어요. 목록을 다시 불러와 주세요.');
  const saved={...clean,id:card.id||randomUUID(),published:card.published,updatedAt:new Date().toISOString()};
  const cards=[...current.cards];if(index<0)cards.unshift(saved);else cards[index]=saved;
  if(cards.length>200)throw new BriefingError(400,'최대 200편까지 등록할 수 있어요.');
  const next={revision:current.revision+1,cards};const json=JSON.stringify(next);
  if(Buffer.byteLength(json)>50*1024*1024)throw new BriefingError(413,'자료 저장 한도를 초과했어요. 사진 크기를 줄여 주세요.');
  fs.writeFileSync(temp,json,{flag:'wx',mode:0o600});
  if(fs.existsSync(target()))fs.copyFileSync(target(),path.join(directory(),`backup-${current.revision}.json`));
  fs.renameSync(temp,target());return next;
 }finally{fs.rmSync(temp,{force:true});fs.closeSync(fd);fs.unlinkSync(lock);}
}
