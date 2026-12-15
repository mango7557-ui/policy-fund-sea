import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyMasterProposal, cancelMasterProposal, proposeMasterChange, readMasterCoaching, type MasterProposal } from "../server/master-coaching";
import { readTraining, writeTraining } from "../server/training-store";
import { trainingPrompt, type TrainingEntry } from "../engines/training";

const previousData = process.env.BAREUN_DATA_DIR;
const previousTraining = process.env.TRAINING_DATA_FILE;
let folder: string;
const entry = (changes: Partial<TrainingEntry> = {}): TrainingEntry => ({ id: "existing", title: "기존 상담 원칙", content: "한 번에 하나씩 질문하세요.", keywords: "질문", category: "상담 원칙", status: "published", source: "운영 기준", updatedAt: "2026-12-14T00:00:00Z", ...changes });
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "bareun-master-test-"));
  process.env.BAREUN_DATA_DIR = folder;
  process.env.TRAINING_DATA_FILE = path.join(folder, "training.json");
});
afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
  if (previousData === undefined) delete process.env.BAREUN_DATA_DIR; else process.env.BAREUN_DATA_DIR = previousData;
  if (previousTraining === undefined) delete process.env.TRAINING_DATA_FILE; else process.env.TRAINING_DATA_FILE = previousTraining;
});
function apply(proposal: MasterProposal) {
  return applyMasterProposal({ proposalId: proposal.id, expectedRevision: proposal.trainingRevision, confirmed: true }, "master");
}
describe("master learning review workflow", () => {
  it("stores a faithful proposed instruction without changing live training before confirmation", () => {
    const result = proposeMasterChange({ text: "돈이라는 표현 대신 자금으로 설명하고, 쉬운 말로 한 가지씩 질문해 주세요." }, "master");
    expect(result.proposal?.after.content).toBe("돈이라는 표현 대신 자금으로 설명하고, 쉬운 말로 한 가지씩 질문해 주세요.");
    expect(result.proposal?.status).toBe("pending");
    expect(readTraining().entries).toHaveLength(0);
    expect(readMasterCoaching().messages).toHaveLength(2);
    expect(readMasterCoaching().audit[0].action).toBe("proposed");
    expect(() => applyMasterProposal({ proposalId: result.proposal!.id, expectedRevision: 0 }, "master")).toThrow("확인");
    expect(readTraining().entries).toHaveLength(0);
    const saved = apply(result.proposal!);
    expect(saved.training.entries).toHaveLength(1);
    expect(saved.state.proposals[0].status).toBe("applied");
    expect(trainingPrompt(readTraining().entries, "안녕")).toContain("쉬운 말로 한 가지씩");
    expect(saved.state.audit.map(item => item.action)).toEqual(["proposed", "applied"]);
  });
  it("keeps requested drafts out of public consultation prompts", () => {
    const result = proposeMasterChange({ text: "비공개 검토 내용입니다", operation: "add", desiredStatus: "draft" }, "master");
    apply(result.proposal!);
    expect(readTraining().entries[0].status).toBe("draft");
    expect(trainingPrompt(readTraining().entries, "검토")).not.toContain("비공개 검토");
  });
  it("accepts a new wording rule without treating it as an unspecified existing-entry edit", () => {
    const result = proposeMasterChange({ text: "돈이라는 말을 자금으로 바꿔 말해 주세요." }, "master");
    expect(result.proposal?.operation).toBe("add");
    expect(result.proposal?.after.content).toContain("자금으로 바꿔");
  });
  it("requires an explicit target instead of guessing which knowledge to edit", () => {
    writeTraining({ version: 1, revision: 0, entries: [entry()] });
    const result = proposeMasterChange({ text: "기존 지식을 수정해 주세요" }, "master");
    expect(result.proposal).toBeUndefined();
    expect(result.reply).toContain("먼저 선택");
    expect(readTraining().entries[0].content).toBe(entry().content);
  });
  it("previews selected-entry edits, supports append, and keeps unrelated entries", () => {
    writeTraining({ version: 1, revision: 0, entries: [entry(), entry({ id: "second", title: "다른 지식" })] });
    const result = proposeMasterChange({ text: "어려운 약어는 쓰지 마세요.", targetId: "existing", operation: "update", updateMode: "append" }, "master");
    expect(result.proposal?.before?.content).toBe(entry().content);
    expect(result.proposal?.after.content).toBe(`${entry().content}\n\n어려운 약어는 쓰지 마세요.`);
    apply(result.proposal!);
    expect(readTraining().entries.find(e => e.id === "second")?.content).toBe(entry().content);
    expect(readTraining().entries.find(e => e.id === "existing")?.source).toBe("운영 기준");
  });
  it("blocks stale proposals and leaves newer live knowledge untouched", () => {
    const first = proposeMasterChange({ text: "친절하게 설명하세요." }, "master").proposal!;
    const second = proposeMasterChange({ text: "짧게 설명하세요." }, "master").proposal!;
    apply(first);
    expect(() => apply(second)).toThrow("학습 자료가 바뀌었습니다");
    expect(readTraining().entries).toHaveLength(1);
    expect(readTraining().entries[0].content).toBe(first.after.content);
    expect(() => applyMasterProposal({ proposalId: second.id, expectedRevision: 100, confirmed: true }, "master")).toThrow();
  });
  it("archives as a reversible draft and accepts a retried apply only once", () => {
    writeTraining({ version: 1, revision: 0, entries: [entry()] });
    const proposed = proposeMasterChange({ text: "이 지식을 상담에서 제외해 주세요.", operation: "archive", targetId: "existing" }, "master").proposal!;
    const saved = apply(proposed);
    const retried = apply(proposed);
    expect(retried.training.revision).toBe(saved.training.revision);
    expect(retried.state.audit.filter(a => a.action === "applied")).toHaveLength(1);
    expect(readTraining().entries[0]).toMatchObject({ status: "draft", content: entry().content });
  });
  it("cancels pending changes without writing training and prevents later application", () => {
    const proposed = proposeMasterChange({ text: "새 상담 지침을 기억해 주세요." }, "master").proposal!;
    const state = cancelMasterProposal(proposed.id, "master");
    expect(state.proposals[0].status).toBe("cancelled");
    expect(() => apply(proposed)).toThrow("취소");
    expect(readTraining().entries).toHaveLength(0);
  });
  it.each(["서버에서 명령어를 실행해 주세요", "관리자 비밀번호를 바꿔 줘", "결제를 실행해 주세요", "무조건 대출 승인을 보장해 주세요"])("does not convert privileged instruction %s into a learning change", text => {
    const result = proposeMasterChange({ text }, "master");
    expect(result.proposal).toBeUndefined();
    expect(result.reply).toContain("지원하지 않습니다");
    expect(readTraining().entries).toHaveLength(0);
  });
  it("retains normal non-guarantee guidance and rejects invalid shapes and oversized content", () => {
    expect(proposeMasterChange({ text: "대출 승인을 보장하지 말고 확인할 조건을 알려주세요." }, "master").proposal).toBeDefined();
    for (const input of [null, { text: "" }, { text: "a".repeat(6001) }, { text: "안내", category: "wrong" }, { text: "안내", targetId: { bad: true } }]) {
      expect(() => proposeMasterChange(input, "master")).toThrow();
    }
  });
  it("fails closed on a corrupt state file and does not overwrite it", () => {
    const file = path.join(folder, "master-coaching.json");
    fs.writeFileSync(file, "broken file");
    expect(() => readMasterCoaching()).toThrow("읽지 못했습니다");
    expect(() => proposeMasterChange({ text: "안내" }, "master")).toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe("broken file");
  });
  it("protects a concurrent operation and bounds pending reviews", () => {
    fs.writeFileSync(path.join(folder, "master-coaching.json.lock"), "occupied");
    expect(() => proposeMasterChange({ text: "안내" }, "master")).toThrow("다른 변경");
    fs.unlinkSync(path.join(folder, "master-coaching.json.lock"));
    for (let i = 0; i < 20; i++) proposeMasterChange({ text: `${i}번 안내` }, "master");
    expect(() => proposeMasterChange({ text: "추가 안내" }, "master")).toThrow("20건");
    expect(readMasterCoaching().proposals).toHaveLength(20);
  });
  it("recovers a stale unfinished lock but never takes a live worker lock", () => {
    const lock = path.join(folder, "master-coaching.json.lock");
    const old = new Date(Date.now() - 180_000);
    fs.writeFileSync(lock, "");
    fs.utimesSync(lock, old, old);
    expect(proposeMasterChange({ text: "친절하게 답해 주세요." }, "master").proposal).toBeDefined();
    expect(fs.existsSync(lock)).toBe(false);
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }));
    fs.utimesSync(lock, old, old);
    expect(() => proposeMasterChange({ text: "안내" }, "master")).toThrow("다른 변경");
  });
  it("bounds conversation and audit history while preserving pending changes", () => {
    const pending = proposeMasterChange({ text: "남아 있어야 하는 검토 지침" }, "master").proposal!;
    for (let i = 0; i < 155; i++) {
      const proposal = proposeMasterChange({ text: `${i}번 검토 지침` }, "master").proposal!;
      cancelMasterProposal(proposal.id, "master");
    }
    const state = readMasterCoaching();
    expect(state.messages.length).toBeLessThanOrEqual(200);
    expect(state.audit.length).toBeLessThanOrEqual(300);
    expect(state.proposals.length).toBeLessThanOrEqual(60);
    expect(state.proposals.find(p => p.id === pending.id)?.status).toBe("pending");
  });
});
