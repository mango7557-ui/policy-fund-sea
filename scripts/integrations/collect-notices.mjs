import { createClient } from "@supabase/supabase-js";
import { providers, fetchJson } from "./providers.mjs";
// Only approved providers run; keys and database credentials stay on the server.
const selected=process.argv[2]||"bizinfo";
const provider=providers[selected];
if(!provider){console.error("지원 소스: bizinfo 또는 kstartup");process.exit(2);}
const missing=[provider.key,"BAREUN_SUPABASE_URL","BAREUN_SUPABASE_SERVICE_KEY"].filter(k=>!process.env[k]);
if(missing.length){console.error("연결 대기: "+missing.join(", "));process.exit(2);}
if(process.env[provider.enabled]!=="true"){console.error("수집 비활성: 활용승인 및 서버 설정 필요");process.exit(2);}
const base=new URL(process.env.BAREUN_SUPABASE_URL);
if(base.origin!=="https://wmzszltshcrywplytzcg.supabase.co")throw new Error("Unexpected data destination");
const db=createClient(base.origin,process.env.BAREUN_SUPABASE_SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
let inserted=0,changed=0,unchanged=0,conflicts=0;
try {
 // Include closed notices so closing/change information can invalidate prior reviews.
 for(const phase of (selected === "kstartup" ? ["Y","N"] : ["Y"])) {
 for(let page=1;page<=200;page++){
  const rows=provider.parse(await fetchJson(provider.url(process.env[provider.key],page,phase)));
  for(const n of rows){
   const found=await db.from("bareunfund_notices").select("id,revision,source_fingerprint").eq("source_key",n.source_key).maybeSingle();if(found.error)throw found.error;
   if(found.data?.source_fingerprint===n.source_fingerprint){unchanged++;continue;}
   if(found.data){
    const {regions: _regions,sectors: _sectors,...data}=n;
    const r=await db.from("bareunfund_notices").update({...data,status:"pending",verified_at:null,verified_by:null,review_note:"공식 공고 변경 감지: 재검증 필요"}).eq("id",found.data.id).eq("revision",found.data.revision).select("id");
    if(r.error)throw r.error;if(r.data.length)changed++;else conflicts++;
   }else{const r=await db.from("bareunfund_notices").insert({...n,status:"pending"});if(r.error?.code==="23505"){conflicts++;continue;}if(r.error)throw r.error;inserted++;}
  }
  if(rows.length<100)break;
  if(page===200)throw Error("Pagination limit: incomplete collection");
 }
 }
 console.log(JSON.stringify({provider:selected,inserted,changed,unchanged,conflicts,publication:"human_review_required"}));
}catch{
 // Provider errors can contain credential-bearing URLs: never log raw errors.
 console.error("수집 실패: 연결·승인·응답 형식을 확인하세요. 기존 검증 정보는 유지하며 신규 자료는 자동 공개하지 않습니다.");process.exitCode=1;
}
