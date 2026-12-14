import { parseBizinfo } from './bizinfo.mjs';
import { parseKstartup } from './kstartup.mjs';
export const providers = {
  bizinfo: {key:'BIZINFO_API_KEY', enabled:'BAREUN_BIZINFO_ENABLED', parse:parseBizinfo,
    url(key,page) { const u=new URL('https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService');u.search=new URLSearchParams({serviceKey:key,dataType:'json',numOfRows:'100',pageNo:String(page)}).toString();return u; }},
  kstartup: {key:'KSTARTUP_API_KEY', enabled:'BAREUN_KSTARTUP_ENABLED', parse:parseKstartup,
    url(key,page,phase='Y') { const u=new URL('https://apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02');u.search=new URLSearchParams({serviceKey:key,page:String(page),perPage:'100',returnType:'json','cond[rcrt_prgs_yn::EQ]':phase}).toString();return u; }}
};
// Decoded keys only: URLSearchParams performs encoding once.
export async function fetchJson(url, options = {}) {
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok || !response.body)throw Error('Provider unavailable');
  const reader=response.body.getReader();let size=0;const chunks=[];
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5_000_000){await reader.cancel();throw Error('Response limit');}chunks.push(value);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
