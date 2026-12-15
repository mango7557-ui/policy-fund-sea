import {NextRequest,NextResponse} from "next/server";
import {createDataRequest,DataRequestError} from "./data-requests";
export async function dataRequestHttp(req:NextRequest){
  const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
  const respond=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
  const origin=req.headers.get("origin");
  if(origin&&!new Set(["https://barunfund.kr","https://www.barunfund.kr","https://chat.barunfund.kr","https://mango7557-ui.github.io",req.nextUrl.origin]).has(origin))return respond({error:"바른자금 상담 화면에서 요청해 주세요."},403);
  if(req.method==="OPTIONS")return new NextResponse(null,{status:204,headers});
  if(req.method!=="POST")return respond({error:"자료 요청 등록만 지원합니다."},405);
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json"||!req.body)return respond({error:"요청 형식을 확인해 주세요."},415);
  try{
    const reader=req.body.getReader();let bytes=0;const chunks:Uint8Array[]=[];
    for(;;){const r=await reader.read();if(r.done)break;bytes+=r.value.length;if(bytes>1024){await reader.cancel();return respond({error:"요청 내용이 너무 큽니다."},413);}chunks.push(r.value);}
    const input=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(key=>key!=="key"))return respond({error:"자료 종류만 선택해 주세요. 상담 내용은 보내지 마세요."},400);
    const fingerprint=(req.headers.get("x-real-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]||"anonymous").slice(0,100);
    return respond(createDataRequest(input.key,fingerprint),201);
  }catch(error){return respond({error:error instanceof DataRequestError?error.message:"자료 요청을 처리하지 못했습니다."},error instanceof DataRequestError?error.status:400);}
}
