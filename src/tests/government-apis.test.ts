import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { parseKstartup, normalizeKstartup } from '../../scripts/integrations/kstartup.mjs';
import { providers } from '../../scripts/integrations/providers.mjs';
import { businessStatus, businessNumber, integrationStatus } from '../server/government-apis';
import { GET, POST } from '../app/api/admin/integrations/route';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
const row={pbanc_sn:'12345',biz_pbanc_nm:'시험 공고',sprv_inst:'시험 기관',pbanc_rcpt_bgng_dt:'20261101',pbanc_rcpt_end_dt:'20261130',rcrt_prgs_yn:'Y',support_ctnt:'지원 내용',detl_pg_url:'https://untrusted.example/'};
it('normalizes official announcements and detects closing without publishing',()=>{
  const n=normalizeKstartup(row);expect(n.source_key).toBe('kstartup:12345');expect(n.starts_on).toBe('2026-11-01');expect(n.source_url).toContain('www.k-startup.go.kr/');expect(n).not.toHaveProperty('status');
  expect(normalizeKstartup({...row,rcrt_prgs_yn:'N'}).source_fingerprint).not.toBe(n.source_fingerprint);
  expect(normalizeKstartup({...row,pbanc_rcpt_end_dt:'20260230'}).ends_on).toBeNull();
  expect(()=>parseKstartup({data:[row],currentCount:0})).toThrow();expect(()=>parseKstartup({error:'unauthorized'})).toThrow();
});
it('encodes service keys once and uses the current official endpoint',()=>{
  const url=providers.kstartup.url('a+b/c=',2,'N');expect(url.pathname).toBe('/B552735/kisedKstartupService02/getAnnouncementInformation02');expect(url.searchParams.get('serviceKey')).toBe('a+b/c=');expect(url.searchParams.get('cond[rcrt_prgs_yn::EQ]')).toBe('N');
});
it('does not disclose keys or claim readiness without credentials',()=>{
  vi.stubEnv('NTS_API_KEY','private-key');vi.stubEnv('BAREUN_NTS_ENABLED','false');
  const status=integrationStatus();expect(JSON.stringify(status)).not.toContain('private-key');expect(status.find(p=>p.id==='nts')?.enabled).toBe(false);
});
it('requires admin authorization and explicit transmission consent',async()=>{
  vi.stubEnv('ADMIN_ACCESS_TOKEN','test-admin');const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  expect((await GET(new NextRequest('http://localhost/api/admin/integrations'))).status).toBe(401);
  const req=new NextRequest('http://localhost/api/admin/integrations',{method:'POST',headers:{authorization:'Bearer test-admin'},body:JSON.stringify({provider:'nts',businessNumber:'1234567890'})});
  expect((await POST(req)).status).toBe(400);expect(fetcher).not.toHaveBeenCalled();
});
it('posts business numbers privately, masks output and rejects mismatched responses',async()=>{
  vi.stubEnv('NTS_API_KEY','private-key');vi.stubEnv('BAREUN_NTS_ENABLED','true');
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({status_code:'OK',data:[{b_no:'1234567890',b_stt:'계속사업자',b_stt_cd:'01',tax_type:'일반과세자'}]})));vi.stubGlobal('fetch',fetcher);
  const result=await businessStatus(businessNumber('123-45-67890'));expect(result.statusCode).toBe('01');expect(JSON.stringify(result)).not.toContain('1234567890');
  expect(fetcher.mock.calls[0][1].method).toBe('POST');expect(fetcher.mock.calls[0][1].body).toBe('{"b_no":["1234567890"]}');
  fetcher.mockResolvedValue(new Response(JSON.stringify({status_code:'OK',data:[{b_no:'9999999999'}]})));await expect(businessStatus('1234567890')).rejects.toThrow();
  expect(()=>businessNumber('1234')).toThrow();
});
