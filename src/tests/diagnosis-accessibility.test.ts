import { describe, expect, it } from "vitest";
import { DIAGNOSIS_QUESTIONS, nextQuestion, freeDiagnosis, relevantDiagnosisQuestions, reviseAnswer, type Answers } from "../engines/document-advisor";
import { createConsultationReport, reportText } from "../engines/consultation-report";
import { assessRepresentativeRisk } from "../engines/representative-risk";

describe("고객 접근성과 선택적 책임 결과", () => {
  it("창업 준비 기업에 영업 이력과 과거 매출서류를 묻지 않는다", () => {
    const answers: Answers = { purpose: "working", entity: "prestartup" };
    expect(nextQuestion(answers)?.key).toBe("tax");
    expect(relevantDiagnosisQuestions(answers).some(q => ["operation", "finance", "documents"].includes(q.key))).toBe(false);
    expect(freeDiagnosis(answers).missing).not.toContain(DIAGNOSIS_QUESTIONS.find(q => q.key === "documents")!.text);
  });
  it("기업 유형을 수정하면 종전 운영 이력 답변을 재사용하지 않는다", () => {
    const updated = reviseAnswer({ entity: "corporation", operation: "active", finance: "normal", tax: "unknown" }, "entity", "prestartup");
    expect(updated.operation).toBeUndefined(); expect(updated.finance).toBeUndefined(); expect(updated.tax).toBe("unknown");
    expect(reviseAnswer(updated, "tax", "invalid")).toEqual(updated);
  });
  it("모름은 진단 진행을 허용하지만 누락 조건으로 유지한다", () => {
    const answers = Object.fromEntries(DIAGNOSIS_QUESTIONS.map(q => [q.key, "unknown"])) as Answers;
    expect(freeDiagnosis(answers).complete).toBe(true);
    expect(freeDiagnosis(answers).status).toBe("추가 확인");
    expect(freeDiagnosis(answers).missing.length).toBe(DIAGNOSIS_QUESTIONS.length);
  });
  it("책임 진단은 선택한 경우만 새 보고서 사본에 포함한다", () => {
    const risk = assessRepresentativeRisk({entityType:"UNKNOWN",asOfDate:"2026-12-15"});
    const plain = createConsultationReport({}, []);
    expect(plain.responsibilityRisk).toBeUndefined();
    const selected = createConsultationReport({}, [], risk);
    expect(selected.id).not.toBe(plain.id);
    expect(reportText(selected)).toContain("대표자 책임·경영위험 사전 확인");
    risk.findings.length = 0;
    expect(selected.responsibilityRisk?.findings.length).toBeGreaterThan(0);
  });
});
