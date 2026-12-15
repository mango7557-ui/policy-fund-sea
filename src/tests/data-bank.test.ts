import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { addDocument, changeDocument, readDocument } from "../server/document-store";
import { changeBankVersion, ingestBankDocument, readDataBank, syncBankDocumentAvailability } from "../server/data-bank";
import { bankVersionLabel, compareBankVersionLabels, normalizeBankTitle, summarizeBankChanges } from "../engines/data-bank";
import { searchAcrossReferences } from "../server/reference-corpus";

let directory: string;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const read = (relative: string) => JSON.parse(fs.readFileSync(path.join(directory, relative), "utf8"));
const write = (relative: string, value: unknown) => { const target = path.join(directory, relative); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(value)); };
async function upload(name: string, text: string, options: Parameters<typeof ingestBankDocument>[2] = {}) {
  const bytes = Buffer.from(text);
  const document = addDocument(name, "설계", "", bytes);
  return { document, result: await ingestBankDocument(document, bytes, options, "test-admin") };
}
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "bareun-bank-"));
  vi.stubEnv("BAREUN_DATA_DIR", directory);
  write("reference-corpus/manifest.json", { version: 1, importedAt: "2026-12-01", documents: [{ id: "a".repeat(64), sha256: "a".repeat(64), name: "기존 별도 자료.txt", bytes: 10, blocks: 1, status: "extracted", ocrPending: [] }], missing: [] });
  write("reference-corpus/knowledge-policy.json", { version: 1, entries: [{ id: "a".repeat(64), enabled: true, kind: "guide", priority: 50 }] });
  write("reference-corpus/records/" + "a".repeat(64) + ".json", { document: { id: "a".repeat(64), sha256: "a".repeat(64) }, blocks: [{ location: "line:1", method: "text", text: "기존 별도 창업 안내 자료" }] });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(directory, { recursive: true, force: true }); });

describe("자료실 문서 묶음과 변경 요약", () => {
  it("버전·날짜·수정 접미사만 제거하여 문서 묶음을 정한다", () => {
    expect(normalizeBankTitle("기업_설계_v2.3_2026-12-15_(수정본).docx")).toBe("기업 설계");
    expect(normalizeBankTitle("2027년 지원금 가이드북.pdf")).toBe("2027년 지원금 가이드북");
    expect(normalizeBankTitle("기업 상세 설계서(2026.12.4).pdf")).toBe("기업 상세 설계서");
    expect(bankVersionLabel("기업_설계_v10.2.docx")).toBe("v10.2");
    expect(compareBankVersionLabels("v10.2", "v9.9")).toBe(1);
    expect(compareBankVersionLabels(undefined, "v9.9")).toBeNull();
  });
  it("같은 필드의 수정과 별도 추가·삭제를 구분하고 반복 행도 보존한다", () => {
    expect(summarizeBankChanges("지원대상: 소기업\n삭제 안내\n반복\n반복", "지원대상: 중소기업\n신규 안내\n반복")).toEqual({ added: ["신규 안내"], modified: [{ before: "지원대상: 소기업", after: "지원대상: 중소기업" }], removed: ["삭제 안내", "반복"], addedCount: 1, modifiedCount: 1, removedCount: 2 });
  });
});

// Real fsync/rollback tests need headroom on shared Windows disks during builds.
describe("통합 자료실 서버", { timeout: 30_000 }, () => {
  it("새 정상본을 자동 통합하고 이전 버전·원본·별도 기존 자료를 보존한다", async () => {
    const first = await upload("창업설계_v1.0.txt", "지원대상: 소기업\n이전만의 고유문구");
    const second = await upload("창업설계_v2.0.txt", "지원대상: 중소기업\n최신 창업 추가안내");
    expect(second.result.familyId).toBe(first.result.familyId);
    const family = second.result.bank.families[0];
    expect(family.versions.map(version => version.status)).toEqual(["superseded", "current"]);
    expect(family.currentVersionId).toBe(second.result.versionId);
    expect(family.versions[1].summary).toMatchObject({ addedCount: 1, modifiedCount: 1, removedCount: 1 });
    expect(readDocument(first.document.id)?.bytes.toString()).toContain("이전만의 고유문구");
    expect(searchAcrossReferences("이전만의 고유문구").some(hit => hit.source.id === family.versions[0].sha256)).toBe(false);
    expect(searchAcrossReferences("최신 창업 추가안내").some(hit => hit.source.id === family.versions[1].sha256)).toBe(true);
    expect(read("reference-corpus/manifest.json").documents.some((entry: { id: string }) => entry.id === "a".repeat(64))).toBe(true);
    expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === "a".repeat(64)).enabled).toBe(true);
  });

  it("낮은 semantic 버전은 늦게 등록해도 최신본을 덮지 않는다", async () => {
    const first = await upload("운영설계_v2.0.txt", "최신 운영자금 기준입니다.");
    const older = await upload("운영설계_v1.9.txt", "이전 운영자금 기준입니다.");
    expect(older.result.bank.families[0].currentVersionId).toBe(first.result.versionId);
    expect(older.result.bank.families[0].versions[1]).toMatchObject({ status: "review", extraction: "ready" });
    expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === hash("이전 운영자금 기준입니다.")).enabled).toBe(false);
  });

  it("같은 SHA 원본은 다시 등록해도 버전과 revision을 늘리지 않는다", async () => {
    const first = await upload("동일자료_v1.txt", "동일한 기업 지원 자료입니다.");
    const again = await upload("다른이름.txt", "동일한 기업 지원 자료입니다.");
    expect(again.result).toMatchObject({ duplicate: true, familyId: first.result.familyId, versionId: first.result.versionId });
    expect(again.result.bank.revision).toBe(first.result.bank.revision);
    expect(again.result.bank.families).toHaveLength(1);
    expect(again.result.bank.families[0].versions).toHaveLength(1);
    expect(readDocument(again.document.id)).not.toBeNull();
  });

  it("지원되지 않는 새 파일은 검토 이력으로 남기며 정상 최신본을 유지한다", async () => {
    const first = await upload("기업설계_v1.txt", "기업 지원금 최신 정상 안내입니다.");
    const next = await upload("기업설계_v2.hwp", "unsupported original bytes", { familyId: first.result.familyId });
    expect(next.result.bank.families[0].currentVersionId).toBe(first.result.versionId);
    expect(next.result.bank.families[0].versions[1].status).toBe("review");
    expect(next.result.bank.families[0].versions[1].summary.addedCount).toBe(0);
    expect(readDocument(next.document.id)?.bytes.toString()).toBe("unsupported original bytes");
  });

  it("이미지·민감자료는 검색·변경요약에서 제외하고 원본을 보관한다", async () => {
    const sensitive = await upload("관리자_비밀번호.txt", "PASSWORD=synthetic-test-secret-only", { allowConsultation: true });
    const image = await upload("화면.png", "not an actual image", { allowConsultation: true });
    for (const result of [sensitive.result, image.result]) {
      const version = result.bank.families.find(family => family.id === result.familyId)!.versions[0];
      expect(version.status).toBe("review");
      expect(version.consultationEnabled).toBe(false);
      expect(version.textLength).toBe(0);
      expect(version.summary).toEqual({ added: [], modified: [], removed: [], addedCount: 0, modifiedCount: 0, removedCount: 0 });
      expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === version.sha256).enabled).toBe(false);
    }
    expect(JSON.stringify(readDataBank())).not.toContain("synthetic-test-secret-only");
    expect(readDocument(sensitive.document.id)).not.toBeNull();
  });

  it("명시한 다른 문서 묶음에 통합하고 오래된 revision 변경은 거부한다", async () => {
    const first = await upload("기존문서.txt", "대상: 기업\n기존 정책 자료");
    const next = await upload("전혀다른파일명.txt", "대상: 소상공인\n변경 정책 자료", { familyId: first.result.familyId, allowConsultation: false });
    expect(next.result.bank.families).toHaveLength(1);
    expect(next.result.bank.families[0].versions[1].consultationEnabled).toBe(false);
    expect(() => changeBankVersion({ familyId: first.result.familyId, versionId: first.result.versionId, operation: "activate", expectedRevision: first.result.bank.revision }, "test-admin")).toThrow("자료실이 변경");
    const restored = changeBankVersion({ familyId: first.result.familyId, versionId: first.result.versionId, operation: "activate", expectedRevision: next.result.bank.revision }, "test-admin");
    expect(restored.families[0].currentVersionId).toBe(first.result.versionId);
    expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === hash("대상: 기업\n기존 정책 자료")).supersededBy).toBeUndefined();
  });

  it("원본 휴지통은 검색을 중단하고 복원해도 자동 최신본을 선택하지 않는다", async () => {
    const { document, result } = await upload("소상공인설계.txt", "소상공인 운영자금 상담자료입니다.");
    const trashed = changeDocument(document.id, document.id, "trash");
    const bank = syncBankDocumentAvailability(document.id, false, "test-admin");
    expect(bank.families[0].currentVersionId).toBeUndefined();
    expect(searchAcrossReferences("소상공인 운영자금 상담자료").some(hit => hit.source.id === hash("소상공인 운영자금 상담자료입니다."))).toBe(false);
    changeDocument(document.id, trashed.revision!, "restore");
    const restored = syncBankDocumentAvailability(document.id, true, "test-admin");
    expect(restored.families[0].currentVersionId).toBeUndefined();
    expect(restored.families[0].versions[0]).toMatchObject({ documentAvailable: true, status: "archived" });
    expect(changeBankVersion({ familyId: result.familyId, versionId: result.versionId, operation: "activate", expectedRevision: restored.revision }, "test-admin").families[0].currentVersionId).toBe(result.versionId);
  });

  it("본문미완료·민감 버전은 수동 최신본 지정도 거부한다", async () => {
    const { result } = await upload("민감인증키.txt", "sensitive source");
    expect(() => changeBankVersion({ familyId: result.familyId, versionId: result.versionId, operation: "activate", expectedRevision: result.bank.revision }, "test-admin")).toThrow("본문 추출이 완료");
  });

  it("검증한 원본과 저장 바이트가 다르면 등록하지 않는다", async () => {
    const original = Buffer.from("original document");
    const document = addDocument("test.txt", "설계", "", original);
    fs.writeFileSync(path.join(directory, "documents", document.id + ".bin"), "modified document");
    await expect(ingestBankDocument(document, original, {}, "test-admin")).rejects.toThrow("보관된 원본이 변경");
    expect(readDataBank().revision).toBe(0);
  });

  it("중간쓰기 실패에서 상태와 검색정책을 복구하고 원본은 유지한다", async () => {
    const first = await upload("복구설계_v1.txt", "복구 이전의 정상 기업 자료입니다.");
    const bankBefore = fs.readFileSync(path.join(directory, "data-bank/index.json"));
    const policyBefore = fs.readFileSync(path.join(directory, "reference-corpus/knowledge-policy.json"));
    const rename = fs.renameSync;
    let failed = false;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (!failed && String(to) === path.join(directory, "data-bank/index.json")) { failed = true; throw new Error("synthetic write failure"); }
      return rename(from, to);
    });
    await expect(upload("복구설계_v2.txt", "복구 실패 확인용 새 기업 자료입니다.")).rejects.toThrow("synthetic write failure");
    expect(fs.readFileSync(path.join(directory, "data-bank/index.json"))).toEqual(bankBefore);
    expect(fs.readFileSync(path.join(directory, "reference-corpus/knowledge-policy.json"))).toEqual(policyBefore);
    expect(readDataBank().families[0].currentVersionId).toBe(first.result.versionId);
    expect(readDocument(first.document.id)).not.toBeNull();
    expect(fs.existsSync(path.join(directory, "documents/index.lock"))).toBe(false);
  });

  it("기존 전체 OCR 위치와 미검증 상태·비활성 정책을 그대로 유지한다", async () => {
    const raw = "synthetic PDF original bytes";
    const id = hash(raw);
    const document = addDocument("설계_v9.pdf", "설계", "", Buffer.from(raw));
    const originalRecord = { document: { id, sha256: id, name: document.name, bytes: Buffer.byteLength(raw), blocks: 1, ocrPending: [], status: "ocr-extracted-review-needed", verification: "OCR 미검증" }, blocks: [{ location: "page:700", text: "자료실 전체 OCR 원문 기록 보존", method: "ocr-unverified" }] };
    write(`reference-corpus/records/${id}.json`, originalRecord);
    const policy = read("reference-corpus/knowledge-policy.json"); policy.entries.push({ id, enabled: false, kind: "audit", priority: 1000, supersededBy: "a".repeat(64) }); write("reference-corpus/knowledge-policy.json", policy);
    const result = await ingestBankDocument(document, Buffer.from(raw), { preserveExistingReference: true }, "test-admin");
    expect(result.bank.families[0].versions[0]).toMatchObject({ extraction: "ready", consultationEnabled: false });
    expect(read(`reference-corpus/records/${id}.json`)).toEqual(originalRecord);
    expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === id)).toMatchObject({ enabled: false, kind: "audit", priority: 1000, supersededBy: "a".repeat(64) });
    const activated = changeBankVersion({ familyId: result.familyId, versionId: result.versionId, operation: "activate", expectedRevision: result.bank.revision }, "test-admin");
    expect(activated.families[0].versions[0].consultationEnabled).toBe(true);
    const activatedPolicy = read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === id);
    expect(activatedPolicy).toMatchObject({ enabled: true, kind: "audit", priority: 1000 });
    expect(activatedPolicy.supersededBy).toBeUndefined();
  });

  it("기존 OCR도 공용 민감 검사로 주민번호·토큰을 차단한다", async () => {
    const raw = "synthetic preserved original";
    const id = hash(raw);
    const document = addDocument("보관문서.pdf", "설계", "", Buffer.from(raw));
    write(`reference-corpus/records/${id}.json`, { document: { id, sha256: id, blocks: 1, ocrPending: [], status: "ocr-extracted-review-needed" }, blocks: [{ location: "page:1", text: "가상 검증값 900101-1234567", method: "ocr-unverified" }] });
    const policy = read("reference-corpus/knowledge-policy.json"); policy.entries.push({ id, enabled: true, kind: "guide", priority: 50 }); write("reference-corpus/knowledge-policy.json", policy);
    const result = await ingestBankDocument(document, Buffer.from(raw), { preserveExistingReference: true, allowConsultation: true }, "test-admin");
    expect(result.bank.families[0].versions[0]).toMatchObject({ status: "review", sourceKind: "sensitive", consultationEnabled: false, textLength: 0 });
    expect(JSON.stringify(result.bank)).not.toContain("900101-1234567");
    expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === id).enabled).toBe(false);
  });

  it("기존 민감 이미지 분류를 일반 이미지로 낮추지 않는다", async () => {
    const raw = "synthetic classified screenshot";
    const id = hash(raw);
    const document = addDocument("일반파일명.png", "원본", "", Buffer.from(raw));
    const policy = read("reference-corpus/knowledge-policy.json"); policy.entries.push({ id, enabled: false, kind: "sensitive", priority: 23 }); write("reference-corpus/knowledge-policy.json", policy);
    const result = await ingestBankDocument(document, Buffer.from(raw), { preserveExistingReference: true }, "test-admin");
    expect(result.bank.families[0].versions[0]).toMatchObject({ sourceKind: "sensitive", consultationEnabled: false });
    expect(read("reference-corpus/knowledge-policy.json").entries.find((entry: { id: string }) => entry.id === id)).toMatchObject({ kind: "sensitive", priority: 23, enabled: false });
  });
});
