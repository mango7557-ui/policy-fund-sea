import {expect,it} from "vitest";
import {NextRequest} from "next/server";
import {POST} from "../app/api/chat/route";
import {automaticScoreVersion} from "../engines/score-input";
it("serves deterministic scoring through the existing chat API without a language model call",async()=>{
 const input={version:automaticScoreVersion,profile:"general",asOf:"2026-12-06",financialDate:"",currentDate:"",evidence:"Synthetic verification",numbers:{},facts:{},states:{},dates:{}};
 const r=await POST(new NextRequest("http://localhost/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind:"calculate_score",input})}));
 expect(r.status).toBe(200);expect(r.headers.get("cache-control")).toBe("no-store");expect((await r.json()).result).toMatchObject({version:automaticScoreVersion,available:0,complete:false,stage:null});
 const invalid=await POST(new NextRequest("http://localhost/api/chat",{method:"POST",body:JSON.stringify({kind:"calculate_score",input:{}})}));expect(invalid.status).toBe(400);
});
