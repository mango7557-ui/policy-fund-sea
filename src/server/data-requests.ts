import fs from "node:fs";
import path from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {DATA_REQUEST_CATALOG,type DataRequestState,type DataRequestStatus} from "../engines/data-requests";
import {readDocument} from "./document-store";

export class DataRequestError extends Error { constructor(readonly status:number,message:string){super(message);} }
type State = DataRequestState & { rate:Record<string,number>; daily:{day:string;count:number};audit:{id:string;action:string;at:string;actor:string}[] };
const root=()=>path.resolve(process.env.BAREUN_DATA_DIR||path.join(process.cwd(),".data"));
const file=()=>path.join(root(),"data-requests.json");
function read():State {
  if(!fs.existsSync(file()))return{revision:0,requests:[],rate:{},daily:{day:"",count:0},audit:[]};
  if(fs.statSync(file()).size>3_000_000)throw new DataRequestError(503,"자료 요청 저장소를 확인해 주세요.");
  const value=JSON.parse(fs.readFileSync(file(),"utf8"));
  if(!value||!Array.isArray(value.requests)||!Number.isInteger(value.revision))throw new DataRequestError(503,"자료 요청 저장소를 확인해 주세요.");
  return value;
}
function change<T>(operation:(state:State)=>T):T {
  fs.mkdirSync(root(),{recursive:true});const lock=path.join(root(),"data-requests.lock");let descriptor:number;
  try{descriptor=fs.openSync(lock,"wx",0o600);}catch{throw new DataRequestError(409,"다른 자료 요청을 저장 중입니다. 다시 시도해 주세요.");}
  try{
    const state=read(),result=operation(state);state.revision++;
    const temp=file()+"."+randomUUID()+".tmp";
    try{fs.writeFileSync(temp,JSON.stringify(state),{flag:"wx",mode:0o600});fs.renameSync(temp,file());}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    return result;
  }finally{fs.closeSync(descriptor);fs.unlinkSync(lock);}
}
export function readDataRequests():DataRequestState {const {revision,requests}=read();return{revision,requests};}

export function createDataRequest(key:unknown,fingerprint:string){
  const item=DATA_REQUEST_CATALOG.find(item=>item.key===key&&item.kind==="service");
  if(!item)throw new DataRequestError(400,"등록할 공용 자료 요청을 선택해 주세요.");
  return change(state=>{
    const now=new Date().toISOString(),day=now.slice(0,10);
    if(state.daily.day!==day){state.daily={day,count:0};state.rate={};}
    const who=createHash("sha256").update(day+":"+fingerprint).digest("hex");
    if(state.daily.count>=200||Object.keys(state.rate).length>=1000|| (state.rate[who]||0)>=10)throw new DataRequestError(429,"오늘 자료 요청 한도에 도달했습니다. 내일 다시 이용해 주세요.");
    const repeatedKey=who+":"+item.key;
    if(state.rate[repeatedKey])return{ok:true,repeated:true,message:"같은 자료 요청이 이미 접수되었습니다."};
    state.rate[who]=(state.rate[who]||0)+1;state.rate[repeatedKey]=1;state.daily.count++;
    const existing=state.requests.find(request=>request.key===item.key&&["open","in_progress"].includes(request.status));
    if(existing){existing.count++;existing.updatedAt=now;}
    else{
      if(state.requests.length>=500)throw new DataRequestError(429,"관리자가 자료 요청을 정리하고 있습니다. 잠시 후 이용해 주세요.");
      state.requests.unshift({...item,id:randomUUID(),status:"open",createdAt:now,updatedAt:now,count:1});
    }
    return{ok:true,repeated:false,message:"자료 보완 요청을 등록했습니다. 상담 내용이나 개인정보는 전달하지 않았습니다."};
  });
}

export function updateDataRequest(input:{id?:unknown;status?:unknown;note?:unknown;documentId?:unknown;expectedRevision?:unknown},actor:string,activeBankDocuments:string[]){
  if(!["open","in_progress","fulfilled","dismissed"].includes(String(input.status))||typeof input.note!=="string"||input.note.length>1000)throw new DataRequestError(400,"처리 상태와 메모를 확인해 주세요.");
  change(state=>{
    if(state.revision!==input.expectedRevision)throw new DataRequestError(409,"요청 목록이 변경되었습니다. 새로 불러와 주세요.");
    const entry=state.requests.find(item=>item.id===input.id);if(!entry)throw new DataRequestError(404,"요청을 찾지 못했습니다.");
    if(input.status==="fulfilled"){
      if(typeof input.documentId!=="string"||!activeBankDocuments.includes(input.documentId)||!readDocument(input.documentId))throw new DataRequestError(400,"상담에 반영 중인 최신 자료를 연결해 주세요.");
      entry.documentId=input.documentId;
    }else delete entry.documentId;
    entry.status=input.status as DataRequestStatus;entry.note=input.note as string;entry.updatedAt=new Date().toISOString();
    state.audit.push({id:entry.id,action:entry.status,actor,at:entry.updatedAt});state.audit=state.audit.slice(-1000);
  });
  return readDataRequests();
}
