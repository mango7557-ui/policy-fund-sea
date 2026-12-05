import {afterEach,expect,it,vi} from "vitest";
import {operationsReadiness} from "../server/operations-readiness";
afterEach(()=>vi.unstubAllEnvs());
it("never exposes keys or claims an enabled integration from credentials alone",()=>{
 for(const k of ["TOSS_CLIENT_KEY","TOSS_SECRET_KEY"])vi.stubEnv(k,"private-test-key");
 vi.stubEnv("BAREUN_PAYMENTS_ENABLED","false");
 const services=operationsReadiness();
 expect(services[0]).toMatchObject({configured:true,enabled:false});
 expect(JSON.stringify(services)).not.toContain("private-test-key");
 vi.stubEnv("TOSS_SECRET_KEY","");
 expect(operationsReadiness()[0].configured).toBe(false);
});
