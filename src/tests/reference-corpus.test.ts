import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { GET } from '../app/api/admin/references/route';
let directory:string;
const id='a'.repeat(64);
const request=(query='',token='test-reference')=>new NextRequest('http://localhost/api/admin/references'+query,{headers:{Authorization:'Bearer '+token}});
describe('비공개 원문 통합 검색',()=>{
  beforeEach(()=>{
    directory=fs.mkdtempSync(path.join(os.tmpdir(),'bareun-reference-'));
    vi.stubEnv('BAREUN_DATA_DIR',directory);vi.stubEnv('ADMIN_ACCESS_TOKEN','test-reference');
    const root=path.join(directory,'reference-corpus');fs.mkdirSync(path.join(root,'records'),{recursive:true});
    fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify({importedAt:'2026-11-30',missing:[],documents:[{id,name:'설계.docx',sha256:id,blocks:25,origins:['PRIVATE-PATH'],ocrPending:[]}]}));
    fs.writeFileSync(path.join(root,'records',id+'.json'),JSON.stringify({blocks:Array.from({length:25},(_,i)=>({location:'paragraph:'+i,text:'자료 충돌 '+i,method:'ooxml'}))}));
  });
  afterEach(()=>{vi.unstubAllEnvs();fs.rmSync(directory,{recursive:true,force:true});});
  it('관리자 키 없이는 목록과 본문을 모두 차단한다',async()=>{
    expect((await GET(request('','wrong'))).status).toBe(401);expect((await GET(request('?id='+id,'wrong'))).status).toBe(401);
  });
  it('원본 경로를 노출하지 않고 검색·페이지 이동으로 전체를 조회한다',async()=>{
    const inventory=await GET(request());expect(await inventory.text()).not.toContain('PRIVATE-PATH');
    const r=await GET(request('?id='+id+'&q='+encodeURIComponent('자료 충돌')+'&page=1'));const body=await r.json();expect(body.total).toBe(25);expect(body.blocks).toHaveLength(5);expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('경로 이탈과 비정상 페이지 값을 거부한다',async()=>{
    expect((await GET(request('?id=../../private'))).status).toBe(404);expect((await GET(request('?id='+id+'&page=NaN'))).status).toBe(400);
  });
});
