import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {NextRequest} from 'next/server';
import {adminRequest} from '../server/admin-http';
import {trainingPrompt} from '../engines/training';
import {readTraining} from '../server/training-store';
let dir='';const previous={data:process.env.BAREUN_DATA_DIR,training:process.env.TRAINING_DATA_FILE,key:process.env.ADMIN_ACCESS_TOKEN};
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'bareun-admin-http-'));process.env.BAREUN_DATA_DIR=dir;process.env.TRAINING_DATA_FILE=path.join(dir,'training.json');process.env.ADMIN_ACCESS_TOKEN='test-bootstrap-secret-only';});
afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});for(const [key,value] of Object.entries({BAREUN_DATA_DIR:previous.data,TRAINING_DATA_FILE:previous.training,ADMIN_ACCESS_TOKEN:previous.key})){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
const call=(body:unknown,origin='https://barunfund.kr')=>adminRequest(new NextRequest('https://chat.barunfund.kr/api/chat?resource=admin',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
async function login(){const r=await call({action:'setup',bootstrapToken:'test-bootstrap-secret-only',username:'master',password:'Test-password-123!'});expect(r.status).toBe(200);return (await r.json()).token as string;}
describe('master administrator HTTP workflow',()=>{
 it('exposes only initialization state and the deployed administrator version',async()=>{
   const response=await call({action:'status'});
   expect(await response.json()).toEqual({initialized:false,version:'20261215.3',dataBankVersion:'20261215.1'});
 });
 it('rejects unauthorized reads and cross-origin writes before disclosure',async()=>{
   expect((await call({action:'dashboard.list'})).status).toBe(401);
   expect((await call({action:'setup'},'https://evil.example')).status).toBe(403);
 });
 it('registers, logs in, saves original documents and applies a reviewed instruction to shared training',async()=>{
   const session=await login();
   const uploaded=await call({action:'document.upload',session,name:'guide.txt',category:'학습 자료',note:'테스트',base64:Buffer.from('한 번에 한 가지씩 질문합니다.').toString('base64')});
   expect(uploaded.status).toBe(201);const doc=(await uploaded.json()).document;
   const download=await call({action:'document.download',session,id:doc.id});expect(Buffer.from((await download.json()).base64,'base64').toString()).toContain('한 가지씩');
   const proposed=await call({action:'master.propose',session,text:'쉬운 말로 한 번에 한 가지씩 물어보세요.',operation:'add',category:'상담 원칙',title:'쉬운 상담',desiredStatus:'published'});
   expect(proposed.status).toBe(200);const proposal=await proposed.json();expect(readTraining().entries).toHaveLength(0);
   const applied=await call({action:'master.apply',session,proposalId:proposal.proposal.id,expectedRevision:proposal.proposal.trainingRevision,confirmed:true});
   expect(applied.status).toBe(200);expect(trainingPrompt(readTraining().entries,'운영자금')).toContain('한 가지씩');
   expect((await call({action:'master.apply',session,proposalId:proposal.proposal.id,expectedRevision:proposal.proposal.trainingRevision,confirmed:true})).status).toBe(200);
   expect(readTraining().revision).toBe(1);
   await call({action:'logout',session});expect((await call({action:'dashboard.list',session})).status).toBe(401);
 });
 it('enforces file type and request size limits and rejects stale training writes',async()=>{
   const session=await login();
   expect((await call({action:'document.upload',session,name:'payload.html',base64:Buffer.from('<script>x</script>').toString('base64')})).status).toBe(400);
   expect((await call({action:'document.upload',session,name:'huge.txt',base64:'a'.repeat(1_000_000)})).status).toBe(413);
   expect((await call({action:'training.save',session,training:{version:1,revision:99,entries:[]}})).status).toBe(409);
 });
});

