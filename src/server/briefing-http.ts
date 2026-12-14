import {NextRequest,NextResponse} from 'next/server';
import {createHash,timingSafeEqual} from 'node:crypto';
import {BriefingError,readBriefings,saveBriefing} from './briefing-store';
const origins=new Set(['https://barunfund.kr','https://www.barunfund.kr','https://mango7557-ui.github.io']);
const authorized=(req:NextRequest,bodyToken?:unknown)=>{const key=process.env.ADMIN_ACCESS_TOKEN;const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]||(typeof bodyToken==='string'?bodyToken:'');const hash=(s:string)=>createHash('sha256').update(s).digest();return Boolean(key)&&timingSafeEqual(hash(key||''),hash(token));};
export async function briefingRequest(req:NextRequest){
 const origin=req.headers.get('origin');
 const allowed=!origin||origins.has(origin)||origin===req.nextUrl.origin;
 const headers:Record<string,string>={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
 if(origin&&allowed&&process.env.NODE_ENV!=='production')headers['Access-Control-Allow-Origin']=origin;
 if(process.env.NODE_ENV!=='production'){headers['Access-Control-Allow-Methods']='GET, POST, OPTIONS';headers['Access-Control-Allow-Headers']='Content-Type, Authorization';}
 const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
 if(!allowed)return reply({error:'허용된 홈페이지에서 이용해 주세요.'},403);
 if(req.method==='OPTIONS')return new NextResponse(null,{status:204,headers});
 const admin=req.nextUrl.searchParams.get('admin')==='1'||req.method!=='GET';
 if(req.method==='GET'&&admin&&!authorized(req))return reply({error:'관리자 연결 키를 확인해 주세요.'},401);
 try{
  if(req.method==='GET'){const data=readBriefings();return reply({source:'server',...data,cards:admin?data.cards:data.cards.filter(c=>c.published)});}
  if(req.method!=='POST')return reply({error:'지원하지 않는 요청입니다.'},405);
  if(req.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'입력 형식을 확인해 주세요.'},415);
  if(!req.body)return reply({error:'내용이 없어요.'},400);
  const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>950*1024){await reader.cancel();return reply({error:'사진을 600KB 이하로 줄여 주세요.'},413);}chunks.push(value);}
  let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply({error:'입력 형식을 확인해 주세요.'},400);}
  if(!authorized(req,input?.adminToken))return reply({error:'관리자 연결 키를 확인해 주세요.'},401);
  if(input?.action==='list')return reply({source:'server',...readBriefings()});
  return reply({source:'server',...saveBriefing(input)});
 }catch(e){return reply({error:e instanceof BriefingError?e.message:'서버 자료를 처리하지 못했어요. 잠시 후 다시 시도해 주세요.'},e instanceof BriefingError?e.status:500);}
}
