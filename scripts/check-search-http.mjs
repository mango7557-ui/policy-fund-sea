const paths=['https://barunfund.kr/','http://barunfund.kr/','https://www.barunfund.kr/','https://mango7557-ui.github.io/policy-fund-sea/','https://barunfund.kr/robots.txt','https://barunfund.kr/sitemap.xml','https://barunfund.kr/bareun-share.jpg','https://barunfund.kr/aeo-missing-page-check'];
const results=await Promise.all(paths.map(async url=>{
 try {
  const r=await fetch(url,{signal:AbortSignal.timeout(20000)});
  const type=r.headers.get('content-type');
  const body=type?.includes('image/')?'':await r.text();
  return {url,status:r.status,finalUrl:r.url,type,robots:r.headers.get('x-robots-tag'),canonical:body.match(/rel="canonical" href="([^"]+)"/)?.[1],ogUrl:body.match(/property="og:url" content="([^"]+)"/)?.[1],schema:(body.match(/application\/ld\+json/g)||[]).length,...(/robots.txt|sitemap.xml/.test(url)?{body:body.slice(0,800)}:{})};
 }catch(e){return {url,error:e.message};}
}));
console.log(JSON.stringify({checkedAt:new Date().toISOString(),results},null,2));
