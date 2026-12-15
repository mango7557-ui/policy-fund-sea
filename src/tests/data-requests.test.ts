import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {createDataRequest,readDataRequests,updateDataRequest} from '../server/data-requests';
import {dataRequestHttp} from '../server/data-request-http';
import {suggestDataRequests} from '../engines/data-requests';
import {addDocument} from '../server/document-store';
let dir:string;
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'bareun-requests-'));vi.stubEnv('BAREUN_DATA_DIR',dir);});
afterEach(()=>{vi.unstubAllEnvs();fs.rmSync(dir,{recursive:true,force:true});});
describe('상담 자료 요청',()=>{
  it('keeps private business documents as suggestions, never shared requests',()=>{
    const suggestions=suggestDataRequests('개인보증 계약서를 봐야 하나요?','확인이 필요해요.',false);
    expect(suggestions[0]).toMatchObject({kind:'business',key:'guarantee-document'});
    expect(()=>createDataRequest('guarantee-document','visitor')).toThrow();
    expect(readDataRequests().requests).toEqual([]);
    expect(suggestDataRequests('안녕하세요','반갑습니다.',false)).toEqual([]);
  });
  it('stores only catalog topics and deduplicates a visitor without saving chat or IP',()=>{
    createDataRequest('official-notice','203.0.113.42');createDataRequest('official-notice','203.0.113.42');createDataRequest('official-notice','203.0.113.43');
    const state=readDataRequests();expect(state.requests).toHaveLength(1);expect(state.requests[0].count).toBe(2);
    const raw=fs.readFileSync(path.join(dir,'data-requests.json'),'utf8');expect(raw).not.toContain('203.0.113.');
    expect(()=>createDataRequest('arbitrary private content','ip')).toThrow();
  });
  it('requires the latest approved document to close a request and detects stale writes',()=>{
    createDataRequest('official-notice','visitor');const state=readDataRequests(),id=state.requests[0].id;
    const doc=addDocument('공고.txt','안내','',Buffer.from('접수 기간 확인'));
    expect(()=>updateDataRequest({id,status:'fulfilled',note:'확인',documentId:doc.id,expectedRevision:state.revision},'master',[])).toThrow();
    const updated=updateDataRequest({id,status:'fulfilled',note:'최신 공고 연결',documentId:doc.id,expectedRevision:state.revision},'master',[doc.id]);
    expect(updated.requests[0]).toMatchObject({status:'fulfilled',documentId:doc.id});
    expect(()=>updateDataRequest({id,status:'open',note:'',expectedRevision:state.revision},'master',[])).toThrow();
  });
  it('does not expose the management queue and rejects arbitrary chat payloads and cross-origin writes',async()=>{
    const req=(body:unknown,origin='https://barunfund.kr')=>new NextRequest('https://chat.barunfund.kr/api/chat?resource=data-requests',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(body)});
    expect((await dataRequestHttp(req({key:'official-notice',message:'private'}))).status).toBe(400);
    expect((await dataRequestHttp(req({key:'official-notice'},'https://evil.example'))).status).toBe(403);
    const response=await dataRequestHttp(req({key:'official-notice'}));expect(response.status).toBe(201);expect(await response.json()).not.toHaveProperty('requests');
    expect((await dataRequestHttp(new NextRequest('https://chat.barunfund.kr/api/chat?resource=data-requests'))).status).toBe(405);
  });
  it('enforces a total public request ceiling even with changing addresses',()=>{
    for(let i=0;i<200;i++)createDataRequest('official-notice','visitor-'+i);
    expect(()=>createDataRequest('official-notice','visitor-over')).toThrow('한도');
    expect(readDataRequests().requests[0].count).toBe(200);
  },30000);
});
