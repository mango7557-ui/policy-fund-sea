import { NextRequest, NextResponse } from 'next/server';
import {operationsReadiness} from "../../../../server/operations-readiness";
import { authorized, integrationStatus, previewNotices, businessNumber, businessStatus } from '../../../../server/government-apis';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
let busy=false;
let lastRequest=0;
export async function GET(req:NextRequest) {
  if(!authorized(req.headers.get('authorization'))) return reply({error:'관리자 인증이 필요합니다.'},401);
  return reply({providers:integrationStatus(),services:operationsReadiness()});
}
export async function POST(req:NextRequest) {
  if(!authorized(req.headers.get('authorization'))) return reply({error:'관리자 인증이 필요합니다.'},401);
  // Reject oversized input before parsing, including chunked bodies.
  let raw='';
  if(!req.body)return reply({error:'입력이 없습니다.'},400);
  const reader=req.body.getReader();let bytes=0;const decoder=new TextDecoder();
  try {for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>2048){await reader.cancel();return reply({error:'입력이 너무 큽니다.'},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch{return reply({error:'입력을 읽지 못했습니다.'},400);}
  let body;
  try{body=JSON.parse(raw);}catch{return reply({error:'입력 형식을 확인해 주세요.'},400);}
  if(!body || !['nts','bizinfo','kstartup'].includes(body.provider))return reply({error:'기관을 확인해 주세요.'},400);
  let number='';
  if(body.provider==='nts'){
    if(body.consent!==true)return reply({error:'국세청 사업자번호 전송 동의가 필요합니다.'},400);
    try{number=businessNumber(body.businessNumber);}catch{return reply({error:'사업자등록번호 10자리를 확인해 주세요.'},400);}
  }
  if(busy || Date.now()-lastRequest<3000)return reply({error:'잠시 후 다시 조회해 주세요.'},429);
  busy=true;lastRequest=Date.now();
  try{return reply(body.provider==='nts'?await businessStatus(number):await previewNotices(body.provider));}
  catch(e){return reply({error:e instanceof Error && e.message==='NOT_CONFIGURED'?'인증키와 사용 설정이 필요합니다.':'기관 조회 실패: 승인 상태·호출 한도·서버 연결을 확인해 주세요.'},503);}
  finally{busy=false;}
}
