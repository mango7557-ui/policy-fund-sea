import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { addDocument, changeDocument } from "../server/document-store";
import { integrateDataBank } from "../../scripts/integrate-data-bank";

let directory: string;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
beforeEach(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), "bareun-bank-migration-")); vi.stubEnv("BAREUN_DATA_DIR", directory); });
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(directory, { recursive: true, force: true }); });
describe("기존 원본의 재개 가능한 자료실 통합", { timeout: 30_000 }, () => {
  it("dry-run은 원본을 읽기만 하고 적용 후 재실행은 동일 해시를 건너뛴다", async () => {
    const text = "기존 소상공인 상담 참고 자료입니다.";
    addDocument("기존문서.txt", "원본", "", Buffer.from(text));
    const trash = addDocument("휴지통.txt", "원본", "", Buffer.from("trashed"));
    changeDocument(trash.id, trash.id, "trash");
    fs.mkdirSync(path.join(directory, "reference-corpus"));
    fs.writeFileSync(path.join(directory, "reference-corpus/knowledge-policy.json"), JSON.stringify({ version: 1, entries: [{ id: sha(text), enabled: true, kind: "audit", priority: 1000 }] }));
    const indexBefore = fs.readFileSync(path.join(directory, "documents/index.json"));
    expect(await integrateDataBank({ dataDir: directory })).toMatchObject({ mode: "dry-run", sourceDocuments: 1, integrated: 1, skippedTrash: 1, revision: 0 });
    expect(fs.existsSync(path.join(directory, "data-bank"))).toBe(false);
    const first = await integrateDataBank({ dataDir: directory, apply: true });
    expect(first).toMatchObject({ integrated: 1, current: 1, currentEnabled: 1, failed: 0 });
    const second = await integrateDataBank({ dataDir: directory, apply: true });
    expect(second).toMatchObject({ integrated: 0, skippedExisting: 1, revision: first.revision });
    expect(fs.readFileSync(path.join(directory, "documents/index.json"))).toEqual(indexBefore);
    const policy = JSON.parse(fs.readFileSync(path.join(directory, "reference-corpus/knowledge-policy.json"), "utf8"));
    expect(policy.entries[0]).toMatchObject({ kind: "audit", priority: 1000, enabled: true });
    expect(JSON.parse(fs.readFileSync(path.join(directory, "data-bank/migration-result.json"), "utf8"))).toEqual(second);
    expect(JSON.stringify(second)).not.toContain("기존문서");
  });
});
