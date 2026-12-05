import { expect, it } from "vitest";
import { createConsultationReport, reportText } from "../engines/consultation-report";
it("creates an immutable snapshot including risks and missing data", () => {
  const answers = { branch: { businessType: "농업·농식품", recovery: "자본잠식·복합위험" } };
  const messages = [{ role: "user" as const, text: "시설자금이 필요합니다", time: "오후 1시" }];
  const report = createConsultationReport(answers, messages);
  answers.branch.businessType = "일반기업";
  messages[0].text = "변경됨";
  expect(report.branchInputs.businessType).toBe("농업·농식품");
  expect(report.diagnosis.branch?.routes).toEqual([]);
  expect(report.messages[0].text).toBe("시설자금이 필요합니다");
  expect(reportText(report)).toContain("전문가");
  expect(report.id).toMatch(/^[a-f0-9-]{36}$/);
});

it("renders the eight BarunPort sections using the company's own inputs in the snapshot and export", () => {
  const answers = { purpose: "facility", profile: { tradeName: "테스트 사업장", sector: "제조", employees: "5", fundingRequest: "7,500", fundingDate: "장비 납품 전" } };
  const report = createConsultationReport(answers, []);
  answers.profile.fundingRequest = "1";
  expect(report.barunPort.sections).toHaveLength(9);
  expect(report.barunPort.sections[1].rows).toHaveLength(9);
  expect(report.barunPort.sections[3].rows).toHaveLength(10);
  expect(report.barunPort.highlights).toContainEqual({label:"필요자금", value:"7,500만원"});
  const text = reportText(report);
  expect(text).toContain("임직원 · 5명");
  expect(text).toContain("장비 납품 전");
  expect(text).toContain("시설 견적서");
  expect(text).toContain("8. 최종 의견");
});

it("keeps missing evidence and held routes explicit and supports earlier saved reports", () => {
  const empty = createConsultationReport({}, []);
  expect(empty.barunPort.highlights[1].value).toBe("미입력");
  expect(empty.barunPort.highlights[2].value).toContain("어디에 쓸지");
  expect(reportText(empty)).not.toMatch(/A테크|84점|A-|3억원/);
  const held = createConsultationReport({ tax:"active" }, []);
  expect(held.barunPort.sections[3].rows!.every(r => r.value.startsWith("검토 보류"))).toBe(true);
  expect(reportText({...empty, barunPort:undefined, title:"기업 자금조달 사전 상담 보고서"})).toContain("진단 요약");
});
