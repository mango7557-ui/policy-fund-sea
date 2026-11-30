import { createHash, timingSafeEqual } from 'node:crypto';
import { fetchJson, providers } from '../../scripts/integrations/providers.mjs';
export function authorized(header: string | null) {
  const key=process.env.ADMIN_ACCESS_TOKEN;
  const token=header?.match(/^Bearer (.+)$/)?.[1] || '';
  const hash=(s:string)=>createHash('sha256').update(s).digest();
  return !!key && timingSafeEqual(hash(key),hash(token));
}
export function integrationStatus() {
  return [
    {id:'bizinfo',name:'기업마당',key:'BIZINFO_API_KEY',flag:'BAREUN_BIZINFO_ENABLED'},
    {id:'kstartup',name:'K-Startup',key:'KSTARTUP_API_KEY',flag:'BAREUN_KSTARTUP_ENABLED'},
    {id:'nts',name:'국세청',key:'NTS_API_KEY',flag:'BAREUN_NTS_ENABLED'},
  ].map(p=>({id:p.id,name:p.name,configured:!!process.env[p.key],enabled:process.env[p.flag]==='true',state:!process.env[p.key]?'인증키 필요':process.env[p.flag]!=='true'?'사용 비활성':'설정됨 · 실제 조회 확인 필요'}));
}
export async function previewNotices(id:'bizinfo'|'kstartup') {
  const p=providers[id];
  if(!process.env[p.key] || process.env[p.enabled]!=='true') throw Error('NOT_CONFIGURED');
  const rows=p.parse(await fetchJson(p.url(process.env[p.key]!,1)));
  return {provider:id,checkedAt:new Date().toISOString(),count:rows.length,notices:rows.slice(0,10),saved:false};
}
export function businessNumber(value: unknown) {
  if(typeof value!=='string' || !/^\d{3}-?\d{2}-?\d{5}$/.test(value)) throw Error('INVALID_INPUT');
  return value.replaceAll('-','');
}
export async function businessStatus(number:string) {
  const key=process.env.NTS_API_KEY;
  if(!key || process.env.BAREUN_NTS_ENABLED!=='true') throw Error('NOT_CONFIGURED');
  const url=new URL('https://api.odcloud.kr/api/nts-businessman/v1/status');
  url.search=new URLSearchParams({serviceKey:key,returnType:'JSON'}).toString();
  const body=await fetchJson(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({b_no:[number]})});
  if(body.status_code!=='OK' || !Array.isArray(body.data) || body.data.length!==1 || body.data[0].b_no!==number) throw Error('INVALID_RESPONSE');
  const row=body.data[0];
  const safe=(v:unknown)=>typeof v==='string'?v.slice(0,200):'';
  return {provider:'국세청',checkedAt:new Date().toISOString(),businessNumber:number.slice(0,3)+'-**-*****',status:safe(row.b_stt),statusCode:safe(row.b_stt_cd),taxType:safe(row.tax_type),taxTypeCode:safe(row.tax_type_cd),closedOn:safe(row.end_dt),note:'사업자 상태 조회 결과입니다. 본인 확인·등록증 진위·자금 승인 여부를 증명하지 않습니다.'};
}
