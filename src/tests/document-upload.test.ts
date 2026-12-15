import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { adminRequest } from "../server/admin-http";
import { beginDocumentUpload, addDocumentChunk, finishDocumentUpload, cancelDocumentUpload } from "../server/document-upload";
import { addDocument, documentInventory, readDocument } from "../server/document-store";
import { readDataBank } from "../server/data-bank";
import { searchAcrossReferences } from "../server/reference-corpus";

const CHUNK = 512 * 1024;
const MAX = 25 * 1024 * 1024;
const owner = "test-upload-owner";
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
let directory: string;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "bareun-upload-test-"));
  vi.stubEnv("BAREUN_DATA_DIR", directory);
  vi.stubEnv("ADMIN_ACCESS_TOKEN", "test-upload-bootstrap-only");
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
});

function begin(bytes: Buffer, overrides: Record<string, unknown> = {}, session = owner) {
  return beginDocumentUpload({ name: "상담검증.txt", size: bytes.length, sha256: sha(bytes), category: "상담 자료", note: "검증용 원본", ...overrides }, session);
}
const chunk = (uploadId: string, bytes: Buffer, index = 0, session = owner) => addDocumentChunk({ uploadId, index, base64: bytes.toString("base64") }, session);
const finish = (uploadId: string, session = owner) => finishDocumentUpload({ uploadId }, session, "test-admin");
const call = (body: Record<string, unknown>) => adminRequest(new NextRequest("http://localhost/api/chat?resource=admin", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}));
async function login() {
  const response = await call({ action: "setup", bootstrapToken: "test-upload-bootstrap-only", username: "master", password: "Test-password-123!" });
  expect(response.status).toBe(200); return (await response.json()).token as string;
}

describe("관리자 분할 업로드 인증과 원본 통합", () => {
  it("모든 단계에서 관리자 인증을 요구하고 다른 유효 세션의 조각·완료·취소를 거절한다", async () => {
    for (const action of ["upload.begin", "upload.chunk", "upload.finish", "upload.cancel"]) {
      expect((await call({ action })).status).toBe(401);
    }
    const session = await login();
    const second = await call({ action: "login", username: "master", password: "Test-password-123!" });
    const otherSession = (await second.json()).token;
    const bytes = Buffer.from("세션 소유권 검증 원본입니다.");
    const started = await call({ action: "upload.begin", session, name: "권한검증.txt", size: bytes.length, sha256: sha(bytes), category: "상담 자료", note: "" });
    expect(started.status).toBe(201);
    const { uploadId, chunkSize } = await started.json(); expect(chunkSize).toBe(CHUNK);
    for (const action of ["upload.chunk", "upload.finish", "upload.cancel"]) {
      expect((await call({ action, session: otherSession, uploadId, index: 0, base64: bytes.toString("base64") })).status).toBe(403);
    }
    const meta = fs.readFileSync(path.join(directory, "uploads", uploadId, "meta.json"), "utf8");
    expect(meta).not.toContain(session);
    expect((await call({ action: "upload.chunk", session, uploadId, index: 0, base64: bytes.toString("base64") })).status).toBe(200);
    expect((await call({ action: "upload.cancel", session, uploadId })).status).toBe(200);
    expect(fs.existsSync(path.join(directory, "uploads", uploadId))).toBe(false);
    expect(documentInventory().documents).toHaveLength(0);
  });

  it("실제 TXT 완료 요청이 원본을 보관하고 기본 설정으로 다음 상담 검색에 반영한다", async () => {
    const session = await login();
    const bytes = Buffer.from("분할검증 표식의 안내명은 새벽나침반입니다.");
    const started = await call({ action: "upload.begin", session, name: "상담안내_v1.txt", size: bytes.length, sha256: sha(bytes), category: "상담 자료", note: "" });
    const { uploadId } = await started.json();
    expect((await call({ action: "upload.chunk", session, uploadId, index: 0, base64: bytes.toString("base64") })).status).toBe(200);
    const completed = await call({ action: "upload.finish", session, uploadId });
    expect(completed.status).toBe(201);
    const result = await completed.json();
    expect(result.bank.families[0].versions[0]).toMatchObject({ documentId: result.document.id, sha256: sha(bytes), status: "current", extraction: "ready", consultationEnabled: true });
    expect(readDocument(result.document.id)?.bytes).toEqual(bytes);
    expect(searchAcrossReferences("분할검증 안내명").some(hit => hit.text.includes("새벽나침반"))).toBe(true);
    expect(fs.existsSync(path.join(directory, "uploads", uploadId))).toBe(false);
    expect((await call({ action: "upload.finish", session, uploadId })).status).toBe(404);
    expect(documentInventory().documents).toHaveLength(1);
  }, 20000);

  it("상담 반영 제외 선택은 원본과 최신 이력을 보존하면서 검색에서 제외한다", async () => {
    const bytes = Buffer.from("비공개검증 표식의 안내명은 조용한별빛입니다.");
    const { uploadId } = begin(bytes, { allowConsultation: false });
    await chunk(uploadId, bytes);
    const result = await finish(uploadId);
    expect(result.bank.families[0].versions[0]).toMatchObject({ status: "current", extraction: "ready", consultationEnabled: false });
    expect(readDocument(result.document.id)?.bytes).toEqual(bytes);
    expect(searchAcrossReferences("비공개검증 안내명")).toHaveLength(0);
  }, 20000);

  it("같은 문서 묶음 지정은 기존 원본을 남기고 새 버전을 최신으로 통합한다", async () => {
    const first = Buffer.from("기존 통합 안내 자료입니다.");
    const firstUpload = begin(first, { name: "최초자료_v1.txt" }); await chunk(firstUpload.uploadId, first);
    const previous = await finish(firstUpload.uploadId);
    const next = Buffer.from("새로운 통합 안내 자료입니다.");
    const nextUpload = begin(next, { name: "새이름_v2.txt", familyId: previous.familyId }); await chunk(nextUpload.uploadId, next);
    const latest = await finish(nextUpload.uploadId);
    expect(latest.bank.families).toHaveLength(1);
    expect(latest.bank.families[0].currentVersionId).toBe(latest.versionId);
    expect(latest.bank.families[0].versions.map(version => version.status)).toEqual(["superseded", "current"]);
    expect(readDocument(previous.document.id)?.bytes).toEqual(first);
  }, 20000);
});

describe("분할 업로드 순서와 무결성", () => {
  it("512KiB 실제 조각을 순서대로 받고 동일 재전송은 허용하되 다른 중복은 거부한다", async () => {
    const bytes = Buffer.alloc(CHUNK + 3, 65);
    const { uploadId } = begin(bytes, { name: "큰원본.png" });
    await expect(chunk(uploadId, bytes.subarray(CHUNK), 1)).rejects.toMatchObject({ status: 409 });
    expect(await chunk(uploadId, bytes.subarray(0, CHUNK))).toEqual({ received: 1 });
    expect(await chunk(uploadId, bytes.subarray(0, CHUNK))).toEqual({ received: 1 });
    await expect(chunk(uploadId, Buffer.alloc(CHUNK, 66))).rejects.toMatchObject({ status: 409 });
    expect(await chunk(uploadId, bytes.subarray(CHUNK), 1)).toEqual({ received: 2 });
    const result = await finish(uploadId);
    expect(readDocument(result.document.id)?.bytes).toEqual(bytes);
    expect(result.bank.families[0].versions[0]).toMatchObject({ sourceKind: "image", status: "review", consultationEnabled: false });
  }, 20000);

  it("잘못된 조각 형식·크기·번호와 미완료 finalize는 원본을 만들지 않는다", async () => {
    const bytes = Buffer.alloc(CHUNK + 3, 65), { uploadId } = begin(bytes);
    for (const input of [
      { index: -1, base64: "YQ==" }, { index: 0.5, base64: "YQ==" }, { index: 2, base64: "YQ==" },
      { index: 0, base64: "###" }, { index: 0, base64: "" }, { index: 0, base64: "YQ==" },
    ]) await expect(addDocumentChunk({ uploadId, ...input }, owner)).rejects.toMatchObject({ status: 400 });
    await expect(finish(uploadId)).rejects.toMatchObject({ status: 409 });
    expect(documentInventory().documents).toHaveLength(0);
    await cancelDocumentUpload(uploadId, owner);
  });

  it("선언 SHA와 실제 원본이 다르면 완료와 검색 반영을 거부한다", async () => {
    const bytes = Buffer.from("검증할 원본"), { uploadId } = begin(bytes, { sha256: "a".repeat(64) });
    await chunk(uploadId, bytes);
    await expect(finish(uploadId)).rejects.toMatchObject({ status: 400 });
    expect(documentInventory().documents).toHaveLength(0);
    expect(readDataBank().families).toHaveLength(0);
    expect(fs.existsSync(path.join(directory, "uploads", uploadId, "upload.lock"))).toBe(false);
    await cancelDocumentUpload(uploadId, owner);
  });

  it("자료실 쓰기 실패 후 재시도해도 원본 중복 없이 완료한다", async () => {
    const bytes = Buffer.from("재시도검증 원본 안내입니다."), { uploadId } = begin(bytes);
    await chunk(uploadId, bytes);
    const rename = fs.renameSync;
    let failed = false;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (!failed && String(to) === path.join(directory, "data-bank", "index.json")) { failed = true; throw new Error("test-bank-write-failure"); }
      return rename(from, to);
    });
    await expect(finish(uploadId)).rejects.toThrow("test-bank-write-failure");
    expect(documentInventory().documents).toHaveLength(1);
    expect(readDataBank().families).toHaveLength(0);
    spy.mockRestore();
    const result = await finish(uploadId);
    expect(documentInventory().documents).toHaveLength(1);
    expect(result.bank.families[0].versions).toHaveLength(1);
    expect(readDocument(result.document.id)?.bytes).toEqual(bytes);
  }, 20000);
});

describe("25MB 원본 경계와 업로드 정리", () => {
  it("25MiB까지 등록할 수 있고 빈 파일·초과 크기·위험한 경로·비허용 확장자를 거부한다", async () => {
    const bytes = Buffer.from("x");
    for (const overrides of [{ size: 0 }, { size: MAX + 1 }, { size: 1.5 }, { name: "../자료.txt" }, { name: "C:\\자료.txt" }, { name: "자료.html" }, { sha256: "bad-hash" }]) {
      expect(() => begin(bytes, overrides)).toThrow();
    }
    const { uploadId } = begin(bytes, { size: MAX });
    await cancelDocumentUpload(uploadId, owner);
    const large = Buffer.alloc(MAX, 71);
    large[0] = 10; large[MAX - 1] = 255;
    const document = addDocument("25MB원본.pdf", "원본 자료", "", large);
    expect(document.size).toBe(MAX);
    expect(sha(readDocument(document.id)!.bytes)).toBe(sha(large));
    expect(() => addDocument("초과.pdf", "원본 자료", "", Buffer.alloc(MAX + 1))).toThrow("25MB");
    expect(documentInventory().documents).toHaveLength(1);
  });

  it("동시 미완료 세 개 제한에서 취소하면 다음 업로드가 가능하다", async () => {
    const uploads = Array.from({ length: 3 }, () => begin(Buffer.from("미완료 원본")));
    expect(() => begin(Buffer.from("네 번째 원본"))).toThrow("세 개");
    await cancelDocumentUpload(uploads[0].uploadId, owner);
    expect(() => begin(Buffer.from("다음 원본"))).not.toThrow();
    expect(fs.readdirSync(path.join(directory, "uploads"))).toHaveLength(3);
  });

  it("만료된 미완료 업로드가 새 업로드 한도를 영구 점유하지 않는다", () => {
    const uploads = Array.from({ length: 3 }, () => begin(Buffer.from("만료될 원본")));
    for (const { uploadId } of uploads) {
      const file = path.join(directory, "uploads", uploadId, "meta.json");
      const meta = JSON.parse(fs.readFileSync(file, "utf8"));
      meta.createdAt = Date.now() - 2 * 60 * 60 * 1000 - 1;
      fs.writeFileSync(file, JSON.stringify(meta));
      fs.writeFileSync(path.join(path.dirname(file), "0.part"), "만료된 전송 조각");
    }
    expect(() => begin(Buffer.from("새 업로드 원본"))).not.toThrow();
    for (const { uploadId } of uploads) {
      expect(fs.readFileSync(path.join(directory, "uploads", "expired", uploadId, "0.part"), "utf8")).toBe("만료된 전송 조각");
    }
  });

  it("만료 시각이어도 처리 중인 업로드의 잠금과 조각은 이동하지 않는다", () => {
    const { uploadId } = begin(Buffer.from("처리 중 원본"));
    const folder = path.join(directory, "uploads", uploadId), file = path.join(folder, "meta.json");
    const meta = JSON.parse(fs.readFileSync(file, "utf8")); meta.createdAt = Date.now() - 2 * 60 * 60 * 1000 - 1;
    fs.writeFileSync(file, JSON.stringify(meta));
    fs.writeFileSync(path.join(folder, "upload.lock"), "processing");
    fs.writeFileSync(path.join(folder, "0.part"), "처리 중 조각");
    begin(Buffer.from("다음 원본"));
    expect(fs.existsSync(path.join(folder, "upload.lock"))).toBe(true);
    expect(fs.readFileSync(path.join(folder, "0.part"), "utf8")).toBe("처리 중 조각");
    expect(fs.existsSync(path.join(directory, "uploads", "expired", uploadId))).toBe(false);
  });
});
