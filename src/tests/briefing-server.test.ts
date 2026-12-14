import {beforeEach,afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {NextRequest} from 'next/server';
import {briefingRequest} from '../server/briefing-http';
let root:string;const old=process.env.BAREUN_DATA_DIR,oldKey=process.env.ADMIN_ACCESS_TOKEN;
const url='https://chat.barunfund.kr/api/chat?resource=briefings';
function req(method='GET',data?:unknown,token='test-key',admin=false){return new NextRequest(url+(admin?'&admin=1':''),{method,headers:{origin:'https://barunfund.kr',authorization:'Bearer '+token,'content-type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});}
beforeEach(()=>{root=fs.mkdtempSync(path.join(os.tmpdir(),'bareun-briefing-'));process.env.BAREUN_DATA_DIR=root;process.env.ADMIN_ACCESS_TOKEN='test-key';});
afterEach(()=>{fs.rmSync(root,{recursive:true,force:true});if(old===undefined)delete process.env.BAREUN_DATA_DIR;else process.env.BAREUN_DATA_DIR=old;if(oldKey===undefined)delete process.env.ADMIN_ACCESS_TOKEN;else process.env.ADMIN_ACCESS_TOKEN=oldKey;});
describe('persistent briefing publication',()=>{
 it('rejects anonymous writes, admin reads and untrusted origins',async()=>{expect((await briefingRequest(req('POST',{},''))).status).toBe(401);expect((await briefingRequest(req('GET',undefined,'',true))).status).toBe(401);expect((await briefingRequest(new NextRequest(url,{headers:{origin:'https://evil.example'}}))).status).toBe(403);});
 it('publishes, reads from disk, prevents lost updates and unpublishes',async()=>{
  const initial=await (await briefingRequest(req())).json();
  const res=await briefingRequest(req('POST',{revision:initial.revision,card:{title:'검증용 경영 브리핑',date:'2026-12-14',src:'',body:'테스트 자료',published:true}}));expect(res.status).toBe(200);const saved=await res.json();const card=saved.cards[0];expect(fs.existsSync(path.join(root,'briefings','index.json'))).toBe(true);
  const publicRead=await (await briefingRequest(req())).json();expect(publicRead.cards.find((v:{id:string})=>v.id===card.id)?.body).toBe('테스트 자료');
  expect((await briefingRequest(req('POST',{revision:0,card}))).status).toBe(409);
  expect((await briefingRequest(req('POST',{revision:saved.revision,card:{...card,published:false}}))).status).toBe(200);
  expect((await (await briefingRequest(req())).json()).cards.some((v:{id:string})=>v.id===card.id)).toBe(false);
  expect((await (await briefingRequest(req('GET',undefined,'test-key',true))).json()).cards.some((v:{id:string})=>v.id===card.id)).toBe(true);
  expect(fs.existsSync(path.join(root,'briefings','backup-1.json'))).toBe(true);
 });
 it('supports authenticated JSON requests through the existing public proxy',async()=>{const request=new NextRequest(url,{method:'POST',headers:{origin:'https://barunfund.kr','content-type':'application/json'},body:JSON.stringify({adminToken:'test-key',action:'list'})});const r=await briefingRequest(request);expect(r.status).toBe(200);expect((await r.json()).source).toBe('server');});
 it('rejects invalid and oversized images without altering stored data',async()=>{const initial=await (await briefingRequest(req())).json();const response=await briefingRequest(req('POST',{revision:0,card:{title:'x',date:'2026-12-14',body:'test',src:'data:image/png;base64,aGVsbG8=',published:true}}));expect(response.status).toBe(400);expect((await (await briefingRequest(req())).json()).revision).toBe(initial.revision);});
});
