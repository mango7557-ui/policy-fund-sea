import fs from "node:fs";
import path from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {addDocument,readDocument,DocumentError,type StoredDocument} from "./document-store";
import {ingestBankDocument} from "./data-bank";
const CHUNK=512*1024,MAX=25*1024*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
const root=()=>path.resolve(process.env.BAREUN_DATA_DIR||path.join(process.cwd(),".data"),"uploads");
type Meta={owner:string;name:string;size:number;sha256:string;category:string;note:string;familyId?:string;allowConsultation:boolean;createdAt:number;received:number;documentId?:string};
function location(id:unknown){if(typeof id!=="string"||!uuid.test(id))throw new DocumentError(400,"업로드 번호를 확인해 주세요.");return path.join(root(),id);}
function read(id:unknown,session:string){const dir=location(id);let meta:Meta;try{meta=JSON.parse(fs.readFileSync(path.join(dir,"meta.json"),"utf8"));}catch{throw new DocumentError(404,"업로드를 다시 시작해 주세요.");}if(meta.owner!==hash(session))throw new DocumentError(403,"현재 로그인에서 시작한 업로드만 사용할 수 있습니다.");if(Date.now()-meta.createdAt>2*3600000)throw new DocumentError(410,"업로드 시간이 지났습니다. 다시 시작해 주세요.");return{dir,meta};}
function save(dir:string,meta:Meta){const temp=path.join(dir,"meta."+randomUUID()+".tmp");try{fs.writeFileSync(temp,JSON.stringify(meta),{flag:"wx",mode:0o600});fs.renameSync(temp,path.join(dir,"meta.json"));}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}}
async function locked<T>(dir:string,fn:()=>T|Promise<T>){let fd:number;const file=path.join(dir,"upload.lock");try{fd=fs.openSync(file,"wx",0o600);}catch{throw new DocumentError(409,"파일을 처리 중입니다. 잠시 후 다시 시도해 주세요.");}try{return await fn();}finally{fs.closeSync(fd);fs.unlinkSync(file);}}
function archiveExpiredUploads(){
  for(const id of fs.readdirSync(root()).filter(id=>uuid.test(id))){
    const dir=location(id);
    if(!fs.lstatSync(dir).isDirectory()||fs.lstatSync(dir).isSymbolicLink()||fs.existsSync(path.join(dir,"upload.lock")))continue;
    try{
      const meta=JSON.parse(fs.readFileSync(path.join(dir,"meta.json"),"utf8"));
      if(!Number.isFinite(meta.createdAt)||Date.now()-meta.createdAt<=2*3600000)continue;
      const archive=path.join(root(),"expired");fs.mkdirSync(archive,{recursive:true});
      if(fs.lstatSync(archive).isSymbolicLink())throw new DocumentError(500,"임시 보관 경로를 확인해 주세요.");
      fs.renameSync(dir,path.join(archive,id));
    }catch(error){if(error instanceof DocumentError)throw error;}
  }
}
export function beginDocumentUpload(input:Record<string,unknown>,session:string){
  if(typeof input.name!=="string"||input.name.length>200||/[\\/\x00-\x1f]/.test(input.name)||!/\.(txt|md|csv|docx|xlsx|pdf|png|jpe?g|webp|gif|bmp|tiff?|heic)$/i.test(input.name)||!Number.isInteger(input.size)||Number(input.size)<1||Number(input.size)>MAX||typeof input.sha256!=="string"||!/^[a-f0-9]{64}$/.test(input.sha256))throw new DocumentError(400,"25MB 이하 문서·사진 파일을 선택해 주세요.");
  if(typeof input.category!=="string"||input.category.length>100||typeof input.note!=="string"||input.note.length>4000||(input.familyId!==undefined&&(typeof input.familyId!=="string"||!uuid.test(input.familyId))))throw new DocumentError(400,"자료 분류와 설명을 확인해 주세요.");
  fs.mkdirSync(root(),{recursive:true});
  archiveExpiredUploads();
  const active=fs.readdirSync(root()).filter(id=>uuid.test(id));
  if(active.length>=100)throw new DocumentError(429,"미완료 업로드가 많습니다. 기존 업로드를 취소해 주세요.");
  const own=active.filter(id=>{try{const m=JSON.parse(fs.readFileSync(path.join(root(),id,"meta.json"),"utf8"));return m.owner===hash(session);}catch{return false;}});
  if(own.length>=3)throw new DocumentError(429,"한 번에 파일 세 개까지 올릴 수 있습니다.");
  const id=randomUUID(),dir=location(id);fs.mkdirSync(dir,{mode:0o700});
  save(dir,{owner:hash(session),name:input.name,size:Number(input.size),sha256:input.sha256,category:input.category,note:input.note,familyId:input.familyId as string|undefined,allowConsultation:input.allowConsultation!==false,createdAt:Date.now(),received:0});
  return{uploadId:id,chunkSize:CHUNK};
}
export async function addDocumentChunk(input:Record<string,unknown>,session:string){
  const {dir}=read(input.uploadId,session);
  return locked(dir,()=>{
    const {meta}=read(input.uploadId,session),index=input.index;
    if(!Number.isInteger(index)||Number(index)<0||Number(index)>=Math.ceil(meta.size/CHUNK)||typeof input.base64!=="string"||input.base64.length>Math.ceil(CHUNK/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.base64))throw new DocumentError(400,"파일 조각을 다시 전송해 주세요.");
    const bytes=Buffer.from(input.base64,"base64"),expected=Math.min(CHUNK,meta.size-Number(index)*CHUNK);
    if(bytes.length!==expected)throw new DocumentError(400,"파일 크기가 일치하지 않습니다.");
    const file=path.join(dir,String(index)+".part");
    if(fs.existsSync(file)){if(hash(fs.readFileSync(file))!==hash(bytes))throw new DocumentError(409,"이미 전송한 파일 내용과 다릅니다.");return{received:meta.received};}
    if(Number(index)!==meta.received)throw new DocumentError(409,"파일을 순서대로 전송해 주세요.");
    fs.writeFileSync(file,bytes,{flag:"wx",mode:0o600});meta.received++;save(dir,meta);return{received:meta.received};
  });
}
function removeParts(dir:string){for(const name of fs.readdirSync(dir)){if(/^\d+\.part$/.test(name)||name==="meta.json")fs.unlinkSync(path.join(dir,name));}}
export async function finishDocumentUpload(input:Record<string,unknown>,session:string,actor:string){
  const {dir}=read(input.uploadId,session);
  const result=await locked(dir,async()=>{
    const {meta}=read(input.uploadId,session);
    if(meta.received!==Math.ceil(meta.size/CHUNK))throw new DocumentError(409,"파일 전송이 아직 끝나지 않았습니다.");
    const bytes=Buffer.concat(Array.from({length:meta.received},(_,i)=>fs.readFileSync(path.join(dir,i+".part"))));
    if(bytes.length!==meta.size||hash(bytes)!==meta.sha256)throw new DocumentError(400,"파일 무결성 검사가 일치하지 않습니다. 다시 올려 주세요.");
    let document:StoredDocument;
    if(meta.documentId){const existing=readDocument(meta.documentId);if(!existing)throw new DocumentError(409,"보관 원본을 확인해 주세요.");document=existing.info;}
    else{document=addDocument(meta.name,meta.category,meta.note,bytes);meta.documentId=document.id;save(dir,meta);}
    const result=await ingestBankDocument(document,bytes,{familyId:meta.familyId,allowConsultation:meta.allowConsultation},actor);
    removeParts(dir);return{document,...result};
  });fs.rmdirSync(dir);return result;
}
export async function cancelDocumentUpload(id:unknown,session:string){const {dir}=read(id,session);await locked(dir,()=>removeParts(dir));fs.rmdirSync(dir);return{ok:true};}
