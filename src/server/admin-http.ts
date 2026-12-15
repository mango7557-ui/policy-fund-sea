import {NextRequest, NextResponse} from 'next/server';
import {adminAuthStatus, setupAdmin, loginAdmin, requireAdminSession, changeAdminCredentials, logoutAdmin, AdminAuthError} from './admin-auth';
import {readTraining, writeTraining} from './training-store';
import {documentInventory, addDocument, readDocument, changeDocument, DocumentError} from './document-store';
import {readMasterCoaching, proposeMasterChange, applyMasterProposal, cancelMasterProposal} from './master-coaching';
import {readBriefings, saveBriefing, BriefingError} from './briefing-store';
import {readDataBank,ingestBankDocument,changeBankVersion,syncBankDocumentAvailability} from './data-bank';
import {readDataRequests,updateDataRequest} from './data-requests';
import {beginDocumentUpload,addDocumentChunk,finishDocumentUpload,cancelDocumentUpload} from './document-upload';

const origins = new Set(['https://barunfund.kr','https://www.barunfund.kr','https://mango7557-ui.github.io']);
const maxBytes = 950 * 1024;
const adminStatus = () => ({...adminAuthStatus(), version:'20261215.3',dataBankVersion:'20261215.1'});
async function limitedJson(req:NextRequest) {
  if(req.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new AdminAuthError(415,'입력 형식을 확인해 주세요.');
  if(!req.body) throw new AdminAuthError(400,'요청 내용이 없습니다.');
  const reader=req.body.getReader(); const chunks:Uint8Array[]=[]; let size=0;
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw new AdminAuthError(413,'등록할 자료를 600KB 이하로 줄여 주세요.');}chunks.push(value);}
  try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new AdminAuthError(400,'입력 형식을 확인해 주세요.');}
}
export async function adminRequest(req:NextRequest) {
  const origin=req.headers.get('origin');
  const allowed=!origin||origins.has(origin)||origin===req.nextUrl.origin||origin===`${req.nextUrl.protocol}//${req.headers.get('host')}`;
  const headers:Record<string,string>={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin'};
  // Production nginx supplies CORS headers for the existing /api/chat endpoint.
  if(process.env.NODE_ENV!=='production'&&origin&&allowed){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Methods']='POST, GET, OPTIONS';headers['Access-Control-Allow-Headers']='Content-Type';}
  const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
  if(!allowed)return reply({error:'바른자금 관리자 화면에서 이용해 주세요.'},403);
  if(req.method==='OPTIONS')return new NextResponse(null,{status:204,headers});
  if(req.method==='GET'){try{return reply(adminStatus());}catch{return reply({error:'관리자 계정 저장소를 확인해 주세요.'},503);}}
  if(req.method!=='POST')return reply({error:'지원하지 않는 요청입니다.'},405);
  try {
    const input=await limitedJson(req);
    switch(input.action){
      case 'status':return reply(adminStatus());
      case 'setup':return reply(setupAdmin(input));
      case 'login':return reply(loginAdmin(input));
    }
    const actor=requireAdminSession(input.session);
    switch(input.action){
      case 'account':return reply(changeAdminCredentials(input.session,input));
      case 'logout':logoutAdmin(input.session);return reply({ok:true});
      case 'dashboard.list':return reply({training:readTraining(),...documentInventory(),coaching:readMasterCoaching()});
      case 'bank.list':return reply({bank:readDataBank()});
      case 'bank.change':return reply({bank:changeBankVersion(input,actor.username)});
      case 'bank.integrate': {
        const stored=typeof input.documentId==='string'?readDocument(input.documentId):null;
        if(!stored)throw new AdminAuthError(404,'통합할 원본 자료를 선택해 주세요.');
        return reply(await ingestBankDocument(stored.info,stored.bytes,{familyId:input.familyId,allowConsultation:input.allowConsultation!==false,preserveExistingReference:true},actor.username));
      }
      case 'request.list':return reply(readDataRequests());
      case 'request.update':{
        const ids=readDataBank().families.flatMap(f=>f.versions.filter(v=>v.id===f.currentVersionId&&v.consultationEnabled&&v.status==='current').map(v=>v.documentId));
        return reply(updateDataRequest(input,actor.username,ids));
      }
      case 'upload.begin':return reply(beginDocumentUpload(input,input.session),201);
      case 'upload.chunk':return reply(await addDocumentChunk(input,input.session));
      case 'upload.finish':return reply({...await finishDocumentUpload(input,input.session,actor.username),...documentInventory()},201);
      case 'upload.cancel':return reply(await cancelDocumentUpload(input.uploadId,input.session));
      case 'training.save':return reply({training:writeTraining(input.training)});
      case 'master.history':return reply({state:readMasterCoaching()});
      case 'master.propose':return reply(proposeMasterChange(input,actor.username));
      case 'master.apply':return reply(applyMasterProposal(input,actor.username));
      case 'master.cancel':return reply({state:cancelMasterProposal(input.proposalId,actor.username)});
      case 'briefing.list':return reply({source:'server',...readBriefings()});
      case 'briefing.save':return reply({source:'server',...saveBriefing(input)});
      case 'document.upload': {
        if(typeof input.base64!=='string'||!input.base64.length||input.base64.length>820000||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.base64))throw new AdminAuthError(400,'파일 내용을 확인해 주세요.');
        const bytes=Buffer.from(input.base64,'base64');if(bytes.length>600*1024)throw new AdminAuthError(413,'파일은 600KB 이하여야 합니다.');
        if(typeof input.name!=='string'||!/\.(txt|md|pdf|docx|png|jpe?g|webp|csv|xlsx)$/i.test(input.name))throw new AdminAuthError(400,'문서 또는 사진 파일을 선택해 주세요.');
        const document=addDocument(input.name,input.category??'학습 자료',input.note??'',bytes);
        return reply({document,...await ingestBankDocument(document,bytes,{familyId:input.familyId,allowConsultation:input.allowConsultation!==false},actor.username),...documentInventory()},201);
      }
      case 'document.download': {
        if(typeof input.id!=='string')throw new AdminAuthError(400,'자료를 선택해 주세요.');const document=readDocument(input.id);if(!document)throw new AdminAuthError(404,'자료를 찾지 못했습니다.');
        return reply({name:document.info.name,base64:document.bytes.toString('base64')});
      }
      case 'document.change': {
        if(!['edit','trash','restore'].includes(input.operation))throw new AdminAuthError(400,'변경 방식을 확인해 주세요.');
        const changed=changeDocument(input.id,input.revision,input.operation,input);
        if(input.operation!=='edit'){
          try{syncBankDocumentAvailability(input.id,input.operation==='restore',actor.username);}
          catch(error){changeDocument(input.id,changed.revision??changed.id,input.operation==='restore'?'trash':'restore');throw error;}
        }
        return reply(documentInventory());
      }
      default:return reply({error:'지원하지 않는 작업입니다.'},400);
    }
  } catch(error) {
    const e=error as {status?:number;message?:string;retryAfterSeconds?:number};
    if(e.retryAfterSeconds)headers['Retry-After']=String(e.retryAfterSeconds);
    if(error instanceof AdminAuthError||error instanceof DocumentError||error instanceof BriefingError||(typeof e.status==='number'&&e.status>=400&&e.status<=499))return reply({error:e.message},e.status);
    if(e.message==='CONFLICT')return reply({error:'다른 화면에서 수정했습니다. 최신 자료를 불러온 후 다시 저장해 주세요.'},409);
    return reply({error:'요청을 처리하지 못했습니다. 입력 내용과 서버 상태를 확인해 주세요.'},400);
  }
}
