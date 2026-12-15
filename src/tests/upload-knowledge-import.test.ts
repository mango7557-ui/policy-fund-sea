import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { addDocument, changeDocument, documentInventory } from "../server/document-store";

const require = createRequire(import.meta.url);
const { importBundle } = require("../../scripts/import-upload-knowledge.cjs") as {
  importBundle(options: { bundle: string; dataDir: string; expectedManifestSha256?: string; apply?: boolean; testMode?: boolean; beforeLock?: () => void; failAfterWrites?: number }): {
    mode: string; manifestSha256: string; addedDocuments: number; existingActive: number; skippedTrash: number; addedReferences: number; backup: string | null;
  };
};
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file: string, data: unknown) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); };
let root: string;
let bundle: string;
let dataDir: string;
let oldDocuments: { id: string; name: string; category: string; note: string; size: number; createdAt: string; deletedAt?: string; revision?: string }[];
function attachment(name: string, text: string, kind = "guide", enabled = true) {
  const bytes = Buffer.from(text);
  const sha256 = hash(bytes);
  const relative = `originals/${sha256}${path.extname(name).toLowerCase()}`;
  fs.mkdirSync(path.join(bundle, "originals"), { recursive: true });
  fs.writeFileSync(path.join(bundle, relative), bytes);
  const record = { document: { id: sha256, sha256, bytes: bytes.length, name, blocks: 1, pageCount: null, status: "extracted", ocrPending: [], verification: "가상 검증 자료" }, blocks: [{ text, location: "paragraph:1", method: "ooxml" }] };
  const recordPath = `records/${sha256}.json`;
  write(path.join(bundle, recordPath), record);
  const recordBytes = fs.readFileSync(path.join(bundle, recordPath));
  return { name, path: relative, sha256, bytes: bytes.length, category: "원본 자료", note: "가상 테스트 자료", recordPath, recordSha256: hash(recordBytes), recordBytes: recordBytes.length, knowledge: { enabled, kind, priority: 50 } };
}
function prepare(documents: ReturnType<typeof attachment>[]) {
  write(path.join(bundle, "bundle.json"), { version: 1, documents });
  return hash(fs.readFileSync(path.join(bundle, "bundle.json")));
}
function run(expectedManifestSha256: string, extra: Partial<Parameters<typeof importBundle>[0]> = {}) {
  return importBundle({ bundle, dataDir, expectedManifestSha256, apply: true, testMode: true, ...extra });
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "bareun-upload-import-"));
  bundle = path.join(root, "bundle");
  dataDir = path.join(root, "store", ".data");
  fs.mkdirSync(bundle, { recursive: true });
  fs.mkdirSync(path.join(dataDir, "documents"), { recursive: true });
  oldDocuments = Array.from({ length: 14 }, (_, i) => {
    const bytes = Buffer.from(`existing original ${i}`);
    const item = { id: randomUUID(), name: `기존-${i}.pdf`, category: "기존 자료", note: `원래 메모 ${i}`, size: bytes.length, createdAt: "2026-11-01T00:00:00.000Z", revision: randomUUID(), ...(i === 13 ? { deletedAt: "2026-12-01T00:00:00.000Z" } : {}) };
    fs.writeFileSync(path.join(dataDir, "documents", item.id + ".bin"), bytes);
    return item;
  });
  write(path.join(dataDir, "documents/index.json"), oldDocuments);
  write(path.join(dataDir, "reference-corpus/manifest.json"), { version: 1, importedAt: "2026-12-05", documents: Array.from({ length: 40 }, (_, i) => ({ id: hash(`preserved source ${i}`), name: `기존원본-${i}.docx`, application: { remaining: "기존 검토 상태" } })), missing: ["추가자료.pdf"] });
  write(path.join(dataDir, "reference-corpus/knowledge-policy.json"), { version: 1, entries: [{ id: hash("old-policy"), enabled: false, kind: "audit", priority: 1 }] });
  write(path.join(dataDir, "training.json"), { version: 1, revision: 7, entries: [] });
  vi.stubEnv("BAREUN_DATA_DIR", dataDir);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

describe("private original and knowledge migration", () => {
  it("defaults to a verified dry run with no files or index changes", () => {
    const item = attachment("추가자료.pdf", "new source");
    const manifest = prepare([item]);
    const before = fs.readFileSync(path.join(dataDir, "documents/index.json"));
    const result = run(manifest, { apply: false });
    expect(result).toMatchObject({ mode: "dry-run", addedDocuments: 1, addedReferences: 1, backup: null });
    expect(fs.readFileSync(path.join(dataDir, "documents/index.json"))).toEqual(before);
    expect(fs.existsSync(path.join(dataDir, "imports"))).toBe(false);
  });

  it("preserves all 14 administrator records, 40 references, old policies and training", () => {
    const item = attachment("추가자료.pdf", "new source");
    const originalTraining = fs.readFileSync(path.join(dataDir, "training.json"));
    const result = run(prepare([item]));
    const index = read(path.join(dataDir, "documents/index.json"));
    expect(index).toHaveLength(15);
    expect(index.slice(1)).toEqual(oldDocuments);
    expect(fs.readFileSync(path.join(dataDir, "documents", index[0].id + ".bin"))).toEqual(Buffer.from("new source"));
    expect(index[0].sha256).toBe(item.sha256);
    const manifest = read(path.join(dataDir, "reference-corpus/manifest.json"));
    expect(manifest.documents).toHaveLength(41);
    expect(manifest.documents[0].application.remaining).toBe("기존 검토 상태");
    expect(manifest.missing).toEqual([]);
    expect(read(path.join(dataDir, "reference-corpus/knowledge-policy.json")).entries).toHaveLength(2);
    expect(fs.readFileSync(path.join(dataDir, "training.json"))).toEqual(originalTraining);
    expect(read(path.join(result.backup!, "journal.json")).state).toBe("committed");
    expect(fs.existsSync(path.join(dataDir, "documents/index.lock"))).toBe(false);
  });

  it("deduplicates exact active bytes, never restores trash and can be repeated", () => {
    const active = attachment("다른이름.pdf", "existing original 0");
    const trash = attachment("휴지통자료.pdf", "existing original 13");
    const manifest = prepare([active, trash]);
    const first = run(manifest);
    expect(first).toMatchObject({ addedDocuments: 0, existingActive: 1, skippedTrash: 1 });
    const index = read(path.join(dataDir, "documents/index.json"));
    expect(index).toEqual(oldDocuments);
    expect(run(manifest)).toMatchObject({ addedDocuments: 0, existingActive: 1, skippedTrash: 1 });
    expect(read(path.join(dataDir, "documents/index.json"))).toEqual(oldDocuments);
    expect(read(path.join(dataDir, "reference-corpus/manifest.json")).documents).toHaveLength(41);
    expect(read(path.join(dataDir, "reference-corpus/knowledge-policy.json")).entries.some((entry: { id: string }) => entry.id === trash.sha256)).toBe(false);
  });

  it("forces images and sensitive attachments out of counseling and stores no sensitive text record", () => {
    const image = attachment("설정화면.png", "synthetic image bytes", "guide", true);
    const sensitive = attachment("관리자보관.txt", "synthetic-private-test-content", "sensitive", true);
    run(prepare([image, sensitive]));
    const policy = read(path.join(dataDir, "reference-corpus/knowledge-policy.json"));
    expect(policy.entries.find((entry: { id: string }) => entry.id === image.sha256)).toMatchObject({ kind: "image", enabled: false });
    expect(policy.entries.find((entry: { id: string }) => entry.id === sensitive.sha256)).toMatchObject({ kind: "sensitive", enabled: false });
    expect(read(path.join(dataDir, "reference-corpus/records", sensitive.sha256 + ".json")).blocks).toEqual([]);
    expect(fs.readFileSync(path.join(dataDir, "reference-corpus/originals", sensitive.sha256 + ".txt"), "utf8")).toBe("synthetic-private-test-content");
  });

  it("preserves manual OCR work bound to the same original bytes", () => {
    const item = attachment("추가자료.pdf", "unchanged original");
    const recordFile = path.join(dataDir, "reference-corpus/records", item.sha256 + ".json");
    const existingRecord = { document: { id: item.sha256, sha256: item.sha256, bytes: item.bytes, name: item.name, blocks: 1 }, blocks: [{ text: "human corrected OCR", location: "page:1", method: "human-reviewed" }] };
    write(recordFile, existingRecord);
    run(prepare([item]));
    expect(read(recordFile)).toEqual(existingRecord);
  });

  it("rejects manifest mismatch, corrupt originals and record identity before staging", () => {
    const item = attachment("추가자료.pdf", "new source");
    const manifest = prepare([item]);
    expect(() => run("a".repeat(64))).toThrow("MANIFEST_SHA256_MISMATCH");
    expect(() => run(manifest, { expectedManifestSha256: undefined })).toThrow("EXPECTED_MANIFEST_SHA256_REQUIRED");
    fs.writeFileSync(path.join(bundle, item.path), "bad source");
    expect(() => run(manifest)).toThrow("SHA256_MISMATCH");
    expect(fs.existsSync(path.join(dataDir, "imports"))).toBe(false);
    fs.writeFileSync(path.join(bundle, item.path), "new source");
    const recordFile = path.join(bundle, item.recordPath);
    const record = read(recordFile); record.document.id = "a".repeat(64); write(recordFile, record);
    const changed = { ...item, recordBytes: fs.statSync(recordFile).size, recordSha256: hash(fs.readFileSync(recordFile)) };
    expect(() => run(prepare([changed]))).toThrow("RECORD_IDENTITY_MISMATCH");
    expect(fs.existsSync(path.join(dataDir, "imports"))).toBe(false);
  });

  it("rejects traversal, link targets, duplicate source IDs and size/count overflows", () => {
    const item = attachment("추가자료.pdf", "new source");
    expect(() => run(prepare([{ ...item, path: "originals/../../private.pdf" }]))).toThrow("INVALID_ORIGINAL_PATH");
    expect(() => run(prepare([item, item]))).toThrow("INVALID_OR_DUPLICATE_SOURCE_HASH");
    expect(() => run(prepare([{ ...item, bytes: 32 * 1024 * 1024 + 1 }]))).toThrow("ORIGINAL_SIZE_LIMIT");
    expect(() => run(prepare(Array.from({ length: 101 }, () => item)))).toThrow("INVALID_BUNDLE_MANIFEST");
    // The managed Windows sandbox disallows creating junctions. Supply the
    // lstat result of one to exercise the same refusal at the filesystem boundary.
    const originalLstat = fs.lstatSync;
    vi.spyOn(fs, "lstatSync").mockImplementation(((target: fs.PathLike, options?: unknown) => {
      const stat = originalLstat(target, options as undefined);
      if (String(target) === path.join(bundle, "originals")) stat.isSymbolicLink = () => true;
      return stat;
    }) as typeof fs.lstatSync);
    expect(() => run(prepare([item]))).toThrow("LINK_OR_JUNCTION_REFUSED");
  });

  it("shares the document lock with uploads and edits, while reads remain available", () => {
    const item = attachment("추가자료.pdf", "new source");
    const lock = path.join(dataDir, "documents/index.lock");
    fs.writeFileSync(lock, "");
    expect(() => addDocument("추가.txt", "원본", "", Buffer.from("new"))).toThrow("잠시 후 다시 시도");
    expect(() => changeDocument(oldDocuments[0].id, oldDocuments[0].revision!, "trash")).toThrow("잠시 후 다시 시도");
    expect(documentInventory().documents).toHaveLength(13);
    expect(() => run(prepare([item]))).toThrow("DOCUMENT_STORE_BUSY_RETRY");
    expect(fs.existsSync(lock)).toBe(true);
    expect(read(path.join(dataDir, "documents/index.json"))).toEqual(oldDocuments);
  });

  it("detects changes between staging and acquiring the lock without losing the new edit", () => {
    const item = attachment("추가자료.pdf", "new source");
    const manifest = prepare([item]);
    expect(() => run(manifest, { beforeLock: () => {
      const concurrent = { ...oldDocuments[0], note: "concurrent administrator edit" };
      write(path.join(dataDir, "documents/index.json"), [concurrent, ...oldDocuments.slice(1)]);
    } })).toThrow("STORE_CHANGED_RETRY");
    expect(read(path.join(dataDir, "documents/index.json"))[0].note).toBe("concurrent administrator edit");
    expect(fs.existsSync(path.join(dataDir, "documents/index.lock"))).toBe(false);
  });

  it("rolls back binary, corpus and policy/index writes after a partial commit failure", () => {
    const item = attachment("추가자료.pdf", "new source");
    const paths = ["documents/index.json", "reference-corpus/manifest.json", "reference-corpus/knowledge-policy.json", "training.json"];
    const before = paths.map(file => fs.readFileSync(path.join(dataDir, file)));
    expect(() => run(prepare([item]), { failAfterWrites: 5 })).toThrow("TEST_INJECTED_COMMIT_FAILURE");
    paths.forEach((file, i) => expect(fs.readFileSync(path.join(dataDir, file))).toEqual(before[i]));
    expect(fs.readdirSync(path.join(dataDir, "documents")).filter(name => name.endsWith(".bin"))).toHaveLength(14);
    expect(fs.existsSync(path.join(dataDir, "reference-corpus/records", item.sha256 + ".json"))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, "documents/index.lock"))).toBe(false);
    const runDir = path.join(dataDir, "imports", fs.readdirSync(path.join(dataDir, "imports"))[0]);
    expect(read(path.join(runDir, "journal.json")).state).toBe("rolled-back");
  });

  it("does not import orphan records that the reviewed bundle does not name", () => {
    const item = attachment("추가자료.pdf", "new source");
    const orphan = attachment("목록밖자료.pdf", "unapproved extra source");
    run(prepare([item]));
    expect(read(path.join(dataDir, "reference-corpus/manifest.json")).documents.some((entry: { id: string }) => entry.id === orphan.sha256)).toBe(false);
  });
});
