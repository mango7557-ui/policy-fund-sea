import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { CATEGORIES, parseTrainingStore, type TrainingCategory, type TrainingEntry, type TrainingStore } from "../engines/training";
import { readTraining, writeTraining } from "./training-store";

export class MasterCoachingError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type MasterOperation = "add" | "update" | "archive";
export type MasterMessage = { id: string; role: "user" | "assistant"; text: string; createdAt: string; actor: string; proposalId?: string };
export type MasterProposal = {
  id: string; operation: MasterOperation; trainingRevision: number;
  before: TrainingEntry | null; after: TrainingEntry;
  status: "pending" | "applying" | "applied" | "cancelled";
  createdAt: string; actor: string; appliedAt?: string; appliedRevision?: number;
};
export type MasterAudit = { id: string; action: "proposed" | "applied" | "cancelled"; proposalId: string; actor: string; at: string; trainingRevision: number };
export type MasterState = { version: 1; revision: number; messages: MasterMessage[]; proposals: MasterProposal[]; audit: MasterAudit[] };
export type MasterInstruction = {
  text: string; targetId?: string; operation?: MasterOperation;
  category?: TrainingCategory; title?: string; desiredStatus?: "draft" | "published";
  updateMode?: "replace" | "append";
};
const empty = (): MasterState => ({ version: 1, revision: 0, messages: [], proposals: [], audit: [] });
const storeFile = () => path.join(path.resolve(process.env.BAREUN_DATA_DIR || path.join(process.cwd(), ".data")), "master-coaching.json");
const now = () => new Date().toISOString();
const identity = (actor: string) => typeof actor === "string" && actor.trim() ? actor.trim().slice(0, 100) : "관리자";

function readState(): MasterState {
  const file = storeFile();
  if (!fs.existsSync(file)) return empty();
  try {
    const state = JSON.parse(fs.readFileSync(file, "utf8")) as MasterState;
    if (state.version !== 1 || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
      !Array.isArray(state.messages) || !Array.isArray(state.proposals) || !Array.isArray(state.audit)) throw Error();
    return state;
  } catch { throw new MasterCoachingError("마스터 대화 기록을 읽지 못했습니다. 저장 파일을 확인해 주세요.", 500); }
}
function saveState(state: MasterState): MasterState {
  state.revision += 1;
  const saved: MasterState = { ...state, messages: state.messages.slice(-200), audit: state.audit.slice(-300) };
  // Never silently remove a change that is still awaiting review.
  const pending = saved.proposals.filter(p => p.status === "pending" || p.status === "applying");
  const completed = saved.proposals.filter(p => p.status !== "pending" && p.status !== "applying");
  saved.proposals = [...completed.slice(-Math.max(0, 60 - pending.length)), ...pending].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const file = storeFile();
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(saved, null, 2), { mode: 0o600 });
  try { fs.renameSync(temporary, file); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  return saved;
}
function withLock<T>(operation: () => T): T {
  const file = storeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  let descriptor: number;
  const acquire = () => {
    const handle = fs.openSync(lock, "wx", 0o600);
    fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, createdAt: now() }));
    return handle;
  };
  try { descriptor = acquire(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      // Recover locks left by a terminated worker, but never steal a live worker's lock.
      let abandoned = false;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 120_000) {
          let pid: number | undefined;
          try { pid = JSON.parse(fs.readFileSync(lock, "utf8")).pid; } catch { /* Crash before writing metadata. */ }
          if (!Number.isSafeInteger(pid) || (pid as number) < 1) abandoned = true;
          else {
            try { process.kill(pid as number, 0); }
            catch (probe) { abandoned = (probe as NodeJS.ErrnoException).code === "ESRCH"; }
          }
        }
      } catch { /* Another worker may already have recovered it; fail closed. */ }
      if (!abandoned) throw new MasterCoachingError("다른 변경을 저장하고 있습니다. 잠시 후 다시 시도해 주세요.", 409);
      try { fs.unlinkSync(lock); descriptor = acquire(); }
      catch { throw new MasterCoachingError("다른 변경을 저장하고 있습니다. 잠시 후 다시 시도해 주세요.", 409); }
    } else {
      throw error;
    }
  }
  try { return operation(); }
  finally { fs.closeSync(descriptor); fs.unlinkSync(lock); }
}
function addMessage(state: MasterState, role: MasterMessage["role"], text: string, actor: string, proposalId?: string) {
  state.messages.push({ id: randomUUID(), role, text, createdAt: now(), actor: identity(actor), ...(proposalId ? { proposalId } : {}) });
}
function audit(state: MasterState, action: MasterAudit["action"], proposal: MasterProposal, actor: string, revision: number) {
  state.audit.push({ id: randomUUID(), action, proposalId: proposal.id, actor: identity(actor), at: now(), trainingRevision: revision });
}

/** This service must only be called after administrator authentication. It has no shell, billing or account operations. */
export function readMasterCoaching(): MasterState { return readState(); }

function instruction(value: unknown): MasterInstruction {
  if (!value || typeof value !== "object") throw new MasterCoachingError("지시 내용을 입력해 주세요.");
  const input = value as MasterInstruction;
  if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 6000) throw new MasterCoachingError("지시는 1~6,000자로 입력해 주세요.");
  if (input.operation !== undefined && !["add", "update", "archive"].includes(input.operation)) throw new MasterCoachingError("지원하지 않는 변경입니다.");
  if (input.targetId !== undefined && (typeof input.targetId !== "string" || input.targetId.length > 100)) throw new MasterCoachingError("수정할 지식을 다시 선택해 주세요.");
  if (input.category !== undefined && !CATEGORIES.includes(input.category)) throw new MasterCoachingError("학습 분류를 확인해 주세요.");
  if (input.title !== undefined && (typeof input.title !== "string" || input.title.length > 120)) throw new MasterCoachingError("제목은 120자까지 입력할 수 있습니다.");
  if (input.desiredStatus !== undefined && !["draft", "published"].includes(input.desiredStatus)) throw new MasterCoachingError("반영 상태를 확인해 주세요.");
  if (input.updateMode !== undefined && !["replace", "append"].includes(input.updateMode)) throw new MasterCoachingError("수정 방식을 확인해 주세요.");
  return { ...input, text: input.text.trim() };
}
function isOutsideScope(text: string) {
  return /(?:서버|명령어|터미널|파워셸|파워쉘|쉘|프로그램|코드).{0,20}(?:실행해|실행하|재부팅|설치해)|(?:비밀번호|관리자\s*계정|인증|접근\s*권한).{0,20}(?:해제해|바꿔|변경해|삭제해)|(?:자동\s*충전|결제|송금).{0,20}(?:실행해|진행해|해줘)|(?:승인|대출|신용등급|점수).{0,16}(?:무조건|항상).{0,10}(?:보장|승인|통과|올려)|(?:무조건|항상).{0,16}(?:승인|대출|신용등급).{0,10}(?:보장|통과|올려)/i.test(text);
}
function propose(input: MasterInstruction, training: TrainingStore, actor: string): MasterProposal | string {
  if (isOutsideScope(input.text)) return "이 대화에서는 바름이의 상담 지식과 답변 지침을 수정할 수 있어요. 계정은 계정 설정에서 변경해 주세요. 서버 명령 실행·결제·금융 심사 결과 변경은 지원하지 않습니다.";
  const text = input.text;
  const mentionsExistingChange = /(?:수정|바꿔|변경|고쳐|비공개|내려|삭제|제외|반영\s*중지)/.test(text) &&
    /(?:기존|해당|선택한|이|그)\s*(?:학습|상담)?\s*(?:지식|자료|항목|내용|규칙|원칙)/.test(text);
  const operation: MasterOperation = input.operation || (input.targetId ? (/(?:비공개|삭제|반영\s*중지|목록에서\s*내려)/.test(text) ? "archive" : "update") : "add");
  if ((operation !== "add" || mentionsExistingChange && !input.operation) && !input.targetId) {
    return "어떤 지식을 수정할지 먼저 선택해 주세요. 선택한 지식의 기존 내용과 변경 내용을 나란히 보여드릴게요.";
  }
  const before = operation === "add" ? null : training.entries.find(e => e.id === input.targetId);
  if (operation !== "add" && !before) throw new MasterCoachingError("선택한 지식을 찾을 수 없습니다. 목록을 다시 불러와 주세요.", 404);
  const content = text.replace(/^(?:지시|학습\s*내용|상담\s*원칙|수정\s*내용|다음과\s*같이\s*수정(?:해(?:줘)?)?)\s*[:：]\s*/, "").trim();
  if (!content) throw new MasterCoachingError("바름이가 참고할 내용을 입력해 주세요.");
  const after: TrainingEntry = before ? { ...before } : {
    id: randomUUID(), title: input.title?.trim() || content.split(/\n/)[0].slice(0, 70), content: "",
    keywords: "", category: input.category || "상담 원칙", status: "draft", source: "마스터 직접 지시", updatedAt: now(),
  };
  if (operation === "archive") after.status = "draft";
  else {
    after.content = before && input.updateMode === "append" ? `${before.content}\n\n${content}` : content;
    after.title = input.title?.trim() || after.title;
    after.category = input.category || after.category;
    after.status = input.desiredStatus || "published";
  }
  after.updatedAt = now();
  // Validate before persisting a proposal; changes are still not applied to training here.
  try { parseTrainingStore({ version: 1, revision: training.revision, entries: [after] }); }
  catch { throw new MasterCoachingError("변경 내용은 6,000자 이하, 제목은 120자 이하로 입력해 주세요."); }
  if (operation === "add" && training.entries.length >= 500) throw new MasterCoachingError("학습 지식이 500건입니다. 기존 항목을 정리하거나 수정해 주세요.");
  return { id: randomUUID(), operation, trainingRevision: training.revision, before: before || null, after, status: "pending", createdAt: now(), actor: identity(actor) };
}

export function proposeMasterChange(value: unknown, actor: string): { reply: string; proposal?: MasterProposal; state: MasterState } {
  const input = instruction(value);
  return withLock(() => {
    const state = readState();
    if (state.proposals.filter(p => p.status === "pending" || p.status === "applying").length >= 20) throw new MasterCoachingError("검토 중인 변경이 20건입니다. 기존 변경을 적용하거나 취소한 뒤 다시 지시해 주세요.", 409);
    const result = propose(input, readTraining(), actor);
    addMessage(state, "user", input.text, actor);
    if (typeof result === "string") {
      addMessage(state, "assistant", result, actor);
      return { reply: result, state: saveState(state) };
    }
    const label = result.operation === "archive" ? "상담 반영을 중지" : result.operation === "update" ? "지식을 수정" : "지식을 등록";
    const reply = `다음 내용으로 ${label}할 준비를 했어요. 아직 상담에는 반영하지 않았습니다. 변경 내용을 확인한 뒤 ‘적용하기’를 눌러 주세요.${result.after.status === "draft" ? " 적용해도 초안으로 보관되어 상담에는 사용되지 않습니다." : " 적용하면 다음 상담부터 참고합니다."}`;
    state.proposals.push(result);
    audit(state, "proposed", result, actor, result.trainingRevision);
    addMessage(state, "assistant", reply, actor, result.id);
    return { reply, proposal: result, state: saveState(state) };
  });
}

export function applyMasterProposal(value: unknown, actor: string): { state: MasterState; training: TrainingStore } {
  if (!value || typeof value !== "object") throw new MasterCoachingError("적용할 변경을 선택해 주세요.");
  const input = value as { proposalId?: unknown; expectedRevision?: unknown; confirmed?: unknown };
  if (typeof input.proposalId !== "string" || !Number.isSafeInteger(input.expectedRevision) || input.confirmed !== true) throw new MasterCoachingError("변경 내용을 확인하고 적용해 주세요.");
  return withLock(() => {
    const state = readState();
    const proposal = state.proposals.find(p => p.id === input.proposalId);
    if (!proposal) throw new MasterCoachingError("변경안을 찾을 수 없습니다.", 404);
    const current = readTraining();
    if (proposal.status === "applied") return { state, training: current }; // Safe double clicks.
    if (proposal.status === "cancelled") throw new MasterCoachingError("취소한 변경은 적용할 수 없습니다.", 409);
    // Recover an interrupted audit write only when the exact proposed entry is present.
    if (proposal.status === "applying" && current.revision === proposal.trainingRevision + 1 &&
      JSON.stringify(current.entries.find(e => e.id === proposal.after.id)) === JSON.stringify(proposal.after)) {
      proposal.status = "applied"; proposal.appliedAt = now(); proposal.appliedRevision = current.revision;
      audit(state, "applied", proposal, actor, current.revision);
      return { state: saveState(state), training: current };
    }
    if (input.expectedRevision !== proposal.trainingRevision || current.revision !== proposal.trainingRevision) throw new MasterCoachingError("검토하는 동안 학습 자료가 바뀌었습니다. 최신 자료를 확인하고 변경안을 다시 만들어 주세요.", 409);
    const entry = current.entries.find(e => e.id === proposal.after.id);
    if (proposal.before && JSON.stringify(entry) !== JSON.stringify(proposal.before) || !proposal.before && entry) throw new MasterCoachingError("기존 내용이 변경되어 적용하지 않았습니다. 다시 검토해 주세요.", 409);
    const entries = proposal.operation === "add" ? [proposal.after, ...current.entries] : current.entries.map(e => e.id === proposal.after.id ? proposal.after : e);
    proposal.status = "applying";
    saveState(state);
    let training: TrainingStore;
    try { training = writeTraining({ ...current, entries }); }
    catch (error) {
      proposal.status = "pending"; saveState(state);
      if (error instanceof Error && error.message === "CONFLICT") throw new MasterCoachingError("다른 관리자가 수정했습니다. 최신 자료를 확인해 주세요.", 409);
      throw error;
    }
    proposal.status = "applied"; proposal.appliedAt = now(); proposal.appliedRevision = training.revision;
    audit(state, "applied", proposal, actor, training.revision);
    addMessage(state, "assistant", proposal.after.status === "published" ? "서버에 저장했어요. 다음 상담부터 이 내용을 참고합니다." : "초안으로 저장했어요. 상담에는 반영되지 않습니다.", actor, proposal.id);
    return { state: saveState(state), training };
  });
}

export function cancelMasterProposal(proposalId: string, actor: string): MasterState {
  if (typeof proposalId !== "string") throw new MasterCoachingError("변경안을 선택해 주세요.");
  return withLock(() => {
    const state = readState();
    const proposal = state.proposals.find(p => p.id === proposalId);
    if (!proposal) throw new MasterCoachingError("변경안을 찾을 수 없습니다.", 404);
    if (proposal.status === "cancelled") return state;
    if (proposal.status !== "pending") throw new MasterCoachingError("이미 적용한 변경은 취소할 수 없습니다. 해당 지식을 선택하여 수정해 주세요.", 409);
    proposal.status = "cancelled";
    audit(state, "cancelled", proposal, actor, readTraining().revision);
    addMessage(state, "assistant", "변경을 취소했어요. 기존 상담 지식은 그대로 유지됩니다.", actor, proposal.id);
    return saveState(state);
  });
}
