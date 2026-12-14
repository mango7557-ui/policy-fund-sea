import {NextRequest,NextResponse} from 'next/server';
import {collectNotices,noticeSnapshot} from './notice-cache';
export function noticeRequest(req:NextRequest){
 const headers:Record<string,string>={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
 if(process.env.NODE_ENV!=='production')headers['Access-Control-Allow-Origin']='https://barunfund.kr';
 if(req.method==='OPTIONS')return new NextResponse(null,{status:204,headers});
 if(req.method!=='GET')return NextResponse.json({error:'조회만 가능합니다.'},{status:405,headers});
 try{noticeSnapshot();void collectNotices().catch(()=>{});return NextResponse.json(noticeSnapshot(),{headers});}
 catch{return NextResponse.json({error:'공고 저장소를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.'},{status:503,headers});}
}
