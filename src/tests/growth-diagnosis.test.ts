import { describe, expect, it } from "vitest";
import { assessGrowth } from "../engines/growth-diagnosis";
import { freeDiagnosis } from "../engines/document-advisor";
import { createConsultationReport } from "../engines/consultation-report";
import type { FundingPlan } from "../engines/funding-needs";
const plan: FundingPlan = { values:{facility:500,working:100,development:100,operating:50,debt:50,duplicate:0,internal:100,investment:100,own:100},business:'technology',stage:'시제품',evidence:'available',risk:'no',calculatedAt:'2026-11-30',growth:{ip:'등록·권리자·제품 연결 자료 있음'},repayment:{annualCashFlow:100,annualExistingPayment:80,annualNewPayment:50,requestedExternal:700} };
describe('v4.2 근거·상환 심화진단',()=>{
  it('일반 소상공인에게 기술심화 누락 항목을 강요하지 않는다',()=>{
    const r=assessGrowth('general',{conflict:'불일치 발견'});expect(r.enabled).toBe(false);expect(r.missing).toEqual([]);expect(r.status).not.toContain('보류');
  });
  it('특허가 있어도 점수나 기관등급을 만들지 않는다',()=>{
    const r=assessGrowth('technology',plan.growth);expect(r.confidence).toContain('증빙 대조 전');expect(r).not.toHaveProperty('score');expect(r.missing).toContain('시장·고객 수요 근거');
  });
  it('상환 부담과 과다조달을 감지하고 보고서의 일반 추천까지 보류한다',()=>{
    const r=freeDiagnosis({fundingPlan:plan});expect(r.branch?.hold).toBe(true);expect(r.branch?.routes).toEqual([]);expect(r.reasons.join()).toContain('희망 외부조달액');
    const report=createConsultationReport({fundingPlan:plan},[]);expect(report.fundingPlan?.assessment.cashSurplus).toBe(-30);
    report.fundingPlan!.growth!.ip='변경';expect(plan.growth!.ip).not.toBe('변경');
  });
  it('충돌한 자료와 잘못된 숫자로 정상 진단을 내지 않는다',()=>{
    expect(assessGrowth('technology',{conflict:'불일치 발견'}).status).toContain('보류');
    expect(()=>assessGrowth('general',{}, {...plan.repayment!,annualNewPayment:-1})).toThrow();
    expect(freeDiagnosis({fundingPlan:{...plan,values:{...plan.values,facility:NaN}}}).branch?.hold).toBe(true);
  });
  it('R&D 초기 적자는 구분하되 런웨이·체납 위험을 무시하지 않는다',()=>{
    const branch={businessType:'기술창업',recovery:'개발·R&D 투자에 따른 초기 적자'};
    expect(freeDiagnosis({finance:'weak',branch}).branch?.hold).toBe(false);
    expect(freeDiagnosis({finance:'weak',tax:'active',branch}).branch?.hold).toBe(true);
    expect(freeDiagnosis({finance:'weak',branch:{...branch,runway:'자금 소진 전 후속조달 필요'}}).branch?.hold).toBe(true);
  });
});
