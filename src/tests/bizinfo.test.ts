import { expect,it } from "vitest";
import { normalizeBizinfo,parseBizinfo } from "../../scripts/integrations/bizinfo.mjs";
import { providers } from "../../scripts/integrations/providers.mjs";
const row={seq:"fixture-1",title:"테스트 공고",author:"시험기관",link:"https://www.bizinfo.go.kr/example",reqstDt:"20261101 ~ 20261130",description:"<p>내용</p>",hashTags:"서울,금융"};
it("extracts dates without approving collected data",()=>{
 const result=normalizeBizinfo(row);expect(result.starts_on).toBe("2026-11-01");expect(result).not.toHaveProperty("status");expect(result.regions).toEqual(["서울"]);
 expect(normalizeBizinfo({...row,reqstDt:"예산 소진 시까지"}).ends_on).toBeNull();
});
it('supports the approved public data portal feed and hyphenated dates',()=>{
 const item={pblancId:'PBLN_123',pblancNm:'실제 형식 공고',jrsdInsttNm:'중소벤처기업부',pblancUrl:'https://www.bizinfo.go.kr/sii/siia/selectSIIA200Detail.do?pblancId=PBLN_123',reqstBeginEndDe:'2026-12-14 ~ 2027-01-27',hashtags:'금융, 서울',bsnsSumryCn:'공고 본문'};
 const wrap=(items:any,totalCount=1)=>({response:{header:{resultCode:'00'},body:{items,totalCount}}});
 const [n]=parseBizinfo(wrap({item:[item]}));
 expect(n.starts_on).toBe('2026-12-14');expect(n.ends_on).toBe('2027-01-27');expect(n.regions).toEqual(['서울']);
 expect(parseBizinfo(wrap({item}))).toHaveLength(1);
 expect(parseBizinfo(wrap('',0))).toEqual([]);
 expect(()=>parseBizinfo({response:{header:{resultCode:'30'},body:{items:'',totalCount:0}}})).toThrow();
 const a=normalizeBizinfo({...item,flpthNm:'https://www.bizinfo.go.kr/file?id=1&downloadToken=aaa'});
 const b=normalizeBizinfo({...item,flpthNm:'https://www.bizinfo.go.kr/file?id=1&downloadToken=bbb'});
 expect(a.source_fingerprint).toBe(b.source_fingerprint);
 const url=providers.bizinfo.url('a+b/c=',2);
 expect(url.origin+url.pathname).toBe('https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService');
 expect(url.searchParams.get('serviceKey')).toBe('a+b/c=');expect(url.searchParams.get('pageNo')).toBe('2');
});
it("rejects malformed or nonofficial feeds and detects modifications",()=>{
 expect(()=>parseBizinfo({error:"not authorized"})).toThrow();
 expect(()=>normalizeBizinfo({...row,link:"https://example.com"})).toThrow();
 expect(normalizeBizinfo({...row,description:"변경"}).source_fingerprint).not.toBe(normalizeBizinfo(row).source_fingerprint);
});
