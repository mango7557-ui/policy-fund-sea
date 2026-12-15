import { describe, expect, it } from "vitest";
import { resolveFundingAlias, type FundingAliasNotice } from "../engines/funding-alias";

const today = "2026-12-15";
const notice = (changes: Partial<FundingAliasNotice> = {}): FundingAliasNotice => ({
  id: "growth", title: "시험 기업 성장 지원 공고", institution: "시험기관", source_url: "https://example.go.kr/notices/growth",
  summary: "사업확장과 시설 투자 목적의 시험 공고", status: "verified", revision: 1,
  verified_at: "2026-12-15T09:00:00+09:00", starts_on: "2026-12-01", ends_on: "2026-12-31", ...changes,
});
const resolve = (query: string, rows: FundingAliasNotice[] = [notice()]) => resolveFundingAlias(query, rows, { today });

describe("unofficial funding name clarification", () => {
  it("keeps the original colloquial phrase separate from official notice names", () => {
    const result = resolve("성장독려자금이 뭔가요?");
    expect(result.state).toBe("NEED_CONFIRMATION");
    expect(result.query).toBe("성장독려자금이 뭔가요?");
    expect(result.message).toContain("공식 공고를 확인하지 못했습니다");
    expect(result.clarificationQuestion).toContain("공식 공고 링크");
    expect(result.candidates[0]).toMatchObject({ officialName: "시험 기업 성장 지원 공고", nameMatch: "related", requiresConfirmation: true });
    expect(result.candidates[0].reason).toContain("같은 상품인지");
  });

  it("returns multiple relevant notices without assigning a single official identity", () => {
    const result = resolve("성장독려자금", [notice(), notice({ id: "scale", title: "시험 스케일업 사업", summary: "" }), notice({ id: "other", title: "시험 수출 사업", summary: "" })]);
    expect(result.candidates.map(row => row.id).sort()).toEqual(["growth", "scale"]);
    expect(result.candidates.every(row => row.nameMatch === "related" && row.requiresConfirmation)).toBe(true);
    expect(result.matchedTerms).toEqual(expect.arrayContaining(["성장", "스케일업"]));
  });

  it("cannot turn a known colloquial label into a confirmed official identity", () => {
    expect(resolve("성장독려자금", [notice({ title: "성장독려자금" })]).state).toBe("NEED_CONFIRMATION");
  });

  it("recognizes exact normalized titles but still requires source and eligibility checks", () => {
    const result = resolve("시험 기업 성장 지원 공고!");
    expect(result.state).toBe("EXACT_NAME");
    expect(result.candidates[0]).toMatchObject({ nameMatch: "exact", requiresConfirmation: true, availability: "OPEN" });
    expect(result.message).toContain("확정한 결과는 아닙니다");
    expect(result.candidates[0]).not.toHaveProperty("eligibility");
    expect(result.candidates[0]).not.toHaveProperty("rate");
    expect(result.candidates[0]).not.toHaveProperty("limit");
    expect(result.candidates[0]).not.toHaveProperty("score");
  });

  it("handles empty, unknown and generic queries without inventing a product", () => {
    expect(resolve("  !  ")).toMatchObject({ state: "EMPTY", candidates: [], clarificationQuestion: null });
    for (const query of ["없는상품이름", "자금 알려주세요"]) {
      expect(resolve(query)).toMatchObject({ state: "NO_MATCH", candidates: [] });
    }
  });

  it("excludes rejected notices and unsafe links", () => {
    const rows = [notice({ id: "rejected", status: "rejected" }), notice({ id: "http", source_url: "http://example.go.kr" }), notice({ id: "script", source_url: "javascript:alert(1)" }), notice({ id: "credentials", source_url: "https://user:password@example.go.kr" })];
    expect(resolve("성장독려자금", rows).candidates).toEqual([]);
  });

  it("uses the latest revision even when it removes or closes an earlier candidate", () => {
    expect(resolve("성장독려자금", [notice(), notice({ revision: 2, status: "closed" })]).candidates).toHaveLength(1);
    expect(resolve("성장독려자금", [notice({ revision: 2, status: "closed" }), notice()]).candidates[0]).toMatchObject({ revision: 2, availability: "CLOSED" });
    expect(resolve("성장독려자금", [notice(), notice({ revision: 2, status: "rejected" })]).candidates).toEqual([]);
  });

  it("never presents stale, missing, invalid or future verification as current", () => {
    for (const verified_at of [null, "2026-12-01", "2026-12-16", "2026-02-30", "2026-12-15T09:00:00", "not-a-date"]) {
      expect(resolve("성장독려자금", [notice({ verified_at })]).candidates[0].availability).toBe("SOURCE_UNKNOWN");
    }
    expect(resolve("성장독려자금", [notice({ status: "pending" })]).candidates[0].availability).toBe("SOURCE_UNKNOWN");
    expect(resolve("성장독려자금", [notice({ starts_on: null, ends_on: null })]).candidates[0].availability).toBe("SOURCE_UNKNOWN");
  });

  it("holds conflicting records at the same revision regardless of input order", () => {
    const current = notice();
    const conflict = notice({ status: "closed" });
    for (const rows of [[current, conflict], [conflict, current]]) {
      expect(resolve("성장독려자금", rows).candidates[0].availability).toBe("SOURCE_UNKNOWN");
    }
    expect(resolve("성장독려자금", [current, notice({ status: "rejected" })]).candidates).toEqual([]);
    expect(resolve("성장독려자금", [current, conflict, notice({ revision: 2 })]).candidates[0].availability).toBe("OPEN");
  });

  it("separates expired and future application windows", () => {
    expect(resolve("성장독려자금", [notice({ ends_on: "2026-12-14" })]).candidates[0].availability).toBe("CLOSED");
    expect(resolve("성장독려자금", [notice({ starts_on: "2026-12-16" })]).candidates[0].availability).toBe("UPCOMING");
    expect(resolve("성장독려자금", [notice({ ends_on: "2026-02-30" })]).candidates[0].availability).toBe("SOURCE_UNKNOWN");
    expect(resolve("성장독려자금", [notice({ starts_on: "2027-01-01" })]).candidates[0].availability).toBe("SOURCE_UNKNOWN");
  });

  it("uses Korean dates consistently when the source timestamp is UTC", () => {
    expect(resolveFundingAlias("성장독려자금", [notice({ verified_at: "2026-12-14T16:00:00Z" })], { today, maxVerificationAgeDays: 0 }).candidates[0].availability).toBe("OPEN");
  });

  it("does not mutate caller notices or expose their unreviewed summary as advice", () => {
    const row = Object.freeze(notice({ summary: "성장 지원. 연 1% 승인 보장이라고 입력된 미검증 텍스트" }));
    const rows = Object.freeze([row]);
    const before = JSON.stringify(rows);
    const result = resolveFundingAlias("성장독려자금", rows, { today });
    expect(JSON.stringify(rows)).toBe(before);
    expect(JSON.stringify(result)).not.toContain("승인 보장");
    expect(JSON.stringify(result)).not.toContain("연 1%");
  });

  it("bounds candidates and rejects invalid dates/settings", () => {
    expect(resolveFundingAlias("성장독려자금", [notice(), notice({ id: "second" })], { today, maxCandidates: 1 }).candidates).toHaveLength(1);
    for (const options of [{ today: "2026-02-30" }, { today, maxCandidates: 0 }, { today, maxCandidates: 21 }, { today, maxVerificationAgeDays: -1 }]) {
      expect(() => resolveFundingAlias("성장독려자금", [notice()], options)).toThrow();
    }
  });
});
