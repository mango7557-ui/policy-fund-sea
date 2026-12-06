import {expect,it} from "vitest";
import {NextRequest} from "next/server";
import {POST} from "../app/api/chat/route";
import {automaticScoreVersion} from "../engines/score-input";
import {extendedVersion} from "../engines/extended-input";
it("serves deterministic scoring through the existing chat API without a language model call",async()=>{
 const input={version:automaticScoreVersion,profile:"general",asOf:"2026-12-06",financialDate:"",currentDate:"",evidence:"Synthetic verification",numbers:{},facts:{},states:{},dates:{}};
 const r=await POST(new NextRequest("http://localhost/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"calculate_score",input})}));
 expect(r.status).toBe(200);expect(r.headers.get("cache-control")).toBe("no-store");expect((await r.json()).result).toMatchObject({version:automaticScoreVersion,available:0,complete:false,stage:null});
 const invalid=await POST(new NextRequest("http://localhost/api/chat",{method:"POST",body:JSON.stringify({kind:"calculate_score",input:{}})}));expect(invalid.status).toBe(400);
});
it('routes extended assessment without an LLM and rejects oversized bodies',async()=>{
 const base={version:automaticScoreVersion,profile:'startup',asOf:'2026-12-06',financialDate:'',currentDate:'2026-12-06',evidence:'Synthetic only',numbers:{cash:12000000},facts:{},states:{tax:'clear',arrears:'clear',business:'active'},dates:{}};
 const r=await POST(new NextRequest('http://localhost/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'extended_assessment',input:{version:extendedVersion,companyReference:'DEMO-001',base,specialFacts:{},institutions:{},documents:[],monthlyIn:0,monthlyOut:1000000}})}));
 expect(r.status).toBe(200);expect(r.headers.get('cache-control')).toBe('no-store');const data=await r.json();expect(data.result.institutions).toHaveLength(10);expect(data.result.special.available).toBe(20);expect(data.result.stage).toBeNull();
 const tooLarge=await POST(new NextRequest('http://localhost/api/chat',{method:'POST',body:JSON.stringify({message:'x'.repeat(200000)})}));expect(tooLarge.status).toBe(413);
 const invalid=await POST(new NextRequest('http://localhost/api/chat',{method:'POST',body:JSON.stringify({kind:'extended_assessment',input:{}})}));expect(invalid.status).toBe(400);
});
