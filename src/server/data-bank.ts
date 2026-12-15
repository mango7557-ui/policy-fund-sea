import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { StoredDocument } from "./document-store";
import { readDocument } from "./document-store";
import { containsSensitiveBankText, extractBankDocument, isSensitiveBankDocumentName } from "./document-extraction";
import {
  bankVersionLabel, compareBankVersionLabels, emptyBankSummary, normalizeBankTitle, summarizeBankChanges,
  type BankFamily, type BankSourceKind, type BankState, type BankVersion,
} from "../engines/data-bank";
export type { BankFamily, BankState, BankVersion } from "../engines/data-bank";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[a-f0-9]{64}$/;
const MAX_ORIGINAL = 32 * 1024 * 1024;
const MAX_TEXT = 2_000_000;
const MAX_JSON = 16_000_000;
const dataRoot = () => path.resolve(process.env.BAREUN_DATA_DIR || path.join(process.cwd(), ".data"));
const bankRoot = () => path.join(dataRoot(), "data-bank");
const stateFile = () => path.join(bankRoot(), "index.json");
const hash = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8");
const sensitiveName = isSensitiveBankDocumentName;
const containsCredential = containsSensitiveBankText;
const imageName = (name: string) => /\.(?:png|jpe?g|webp|gif|bmp|tiff?|svg|heic)$/i.test(name);

export class DataBankError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function plainPath(file: string) {
  const root = dataRoot();
  const relative = path.relative(root, path.resolve(file));
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) throw new DataBankError(500, "자료실 저장 경로를 확인해 주세요.");
  let current = path.resolve(file);
  for (;;) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw new DataBankError(500, "연결된 자료실 경로는 사용할 수 없습니다.");
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
function readJson(file: string, fallback: unknown): unknown {
  plainPath(file);
  if (!fs.existsSync(file)) return fallback;
  if (!fs.statSync(file).isFile() || fs.statSync(file).size > MAX_JSON) throw new DataBankError(503, "자료실 색인 크기와 상태를 확인해 주세요.");
  try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); }
  catch { throw new DataBankError(503, "자료실 색인을 읽지 못했습니다. 기존 원본은 보존되어 있습니다."); }
}
function atomicWrite(file: string, content: Uint8Array) {
  plainPath(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), "." + randomUUID() + ".tmp");
  try {
    fs.writeFileSync(temporary, content, { flag: "wx", mode: 0o600 });
    const descriptor = fs.openSync(temporary, "r+");
    try { fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
    fs.renameSync(temporary, file);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function fileHash(file: string): string | null {
  plainPath(file);
  if (!fs.existsSync(file)) return null;
  if (fs.statSync(file).size > MAX_JSON) throw new DataBankError(503, "자료실 메타데이터 크기를 확인해 주세요.");
  return hash(fs.readFileSync(file));
}
function withBankLock<T>(operation: (retainLock: () => void) => T): T {
  const lock = path.join(dataRoot(), "documents/index.lock");
  plainPath(lock);
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  let descriptor: number;
  try { descriptor = fs.openSync(lock, "wx", 0o600); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new DataBankError(409, "자료를 반영하고 있습니다. 잠시 후 다시 시도해 주세요."); throw error; }
  let retain = false;
  try { return operation(() => { retain = true; }); }
  finally { fs.closeSync(descriptor); if (!retain) fs.unlinkSync(lock); }
}

export function readDataBank(): BankState {
  const value = readJson(stateFile(), { revision: 0, families: [], updatedAt: "" });
  if (!object(value) || !Number.isSafeInteger(value.revision) || (value.revision as number) < 0 || !Array.isArray(value.families) || value.families.length > 500 || typeof value.updatedAt !== "string") throw new DataBankError(503, "자료실 버전 색인을 확인해 주세요.");
  const familyIds = new Set<string>();
  const versionIds = new Set<string>();
  let versionCount = 0;
  for (const family of value.families) {
    if (!object(family) || typeof family.id !== "string" || !UUID.test(family.id) || familyIds.has(family.id) || typeof family.title !== "string" || !family.title.trim() || family.title.length > 240 || !Array.isArray(family.versions)) throw new DataBankError(503, "자료실 문서 묶음 정보를 확인해 주세요.");
    familyIds.add(family.id);
    let currents = 0;
    for (const version of family.versions) {
      if (!object(version) || typeof version.id !== "string" || !UUID.test(version.id) || versionIds.has(version.id) || typeof version.documentId !== "string" || !UUID.test(version.documentId) || typeof version.sha256 !== "string" || !SHA.test(version.sha256) || typeof version.name !== "string" || version.name.length > 200 || !["current", "superseded", "review", "archived"].includes(String(version.status)) || !["ready", "review", "unsupported", "failed"].includes(String(version.extraction)) || !["document", "spreadsheet", "pdf", "text", "image", "sensitive", "unknown"].includes(String(version.sourceKind)) || !object(version.summary) || typeof version.consultationEnabled !== "boolean" || !Number.isSafeInteger(version.textLength) || (version.textLength as number) < 0 || (version.textLength as number) > MAX_TEXT) throw new DataBankError(503, "자료실 이력 정보를 확인해 주세요.");
      versionIds.add(version.id);
      versionCount++;
      if (version.status === "current") { currents++; if (family.currentVersionId !== version.id || version.extraction !== "ready" || version.sourceKind === "image" || version.sourceKind === "sensitive") throw new DataBankError(503, "자료실 최신본 연결을 확인해 주세요."); }
    }
    if (currents > 1 || (family.currentVersionId !== undefined && currents !== 1)) throw new DataBankError(503, "자료실 최신본은 묶음별로 하나만 선택할 수 있습니다.");
  }
  if (versionCount > 2000) throw new DataBankError(503, "자료실 이력 저장 한도에 도달했습니다.");
  return value as unknown as BankState;
}

type BankText = { sha256: string; text: string; method: string; verification: string };
function textFor(version: BankVersion): BankText {
  const value = readJson(path.join(bankRoot(), "texts", version.sha256 + ".json"), null);
  if (!object(value) || value.sha256 !== version.sha256 || typeof value.text !== "string" || value.text.length > MAX_TEXT || typeof value.method !== "string" || typeof value.verification !== "string" || containsCredential(value.text)) throw new DataBankError(503, "해당 버전의 검증된 본문을 다시 확인해 주세요.");
  return value as BankText;
}

type Extraction = Awaited<ReturnType<typeof extractBankDocument>> & { method?: string; verification?: string; existingRecord?: Record<string, unknown>; preservedPolicyEnabled?: boolean };
function existingReference(document: StoredDocument, sha256: string): Extraction | null {
  const value = readJson(path.join(dataRoot(), "reference-corpus/records", sha256 + ".json"), null);
  if (!object(value) || !object(value.document) || value.document.id !== sha256 || value.document.sha256 !== sha256 || !Array.isArray(value.blocks) || value.blocks.length > 50000) return null;
  const blocks = value.blocks.filter((block): block is Record<string, unknown> => object(block) && typeof block.text === "string" && typeof block.location === "string" && typeof block.method === "string");
  if (blocks.length !== value.blocks.length) return null;
  const text = blocks.map(block => String(block.text)).join("\n").trim();
  if (containsCredential(text)) return { status: "review", text: "", sourceKind: "sensitive", reason: "민감정보가 포함될 수 있어 원본만 관리자 자료실에 보관합니다." };
  const pending = !Array.isArray(value.document.ocrPending) || value.document.ocrPending.length > 0 || String(value.document.status).includes("ocr-pending");
  if (!text || text.length > MAX_TEXT || pending) return null;
  const ocr = blocks.some(block => String(block.method).includes("ocr"));
  const policy = readJson(path.join(dataRoot(), "reference-corpus/knowledge-policy.json"), null);
  const entry = object(policy) && Array.isArray(policy.entries) ? policy.entries.find(row => object(row) && row.id === sha256) : undefined;
  const previouslyEnabled = object(entry) && entry.enabled === true && entry.supersededBy === undefined && ["design", "guide", "audit"].includes(String(entry.kind));
  return { status: "ready", text, sourceKind: /\.pdf$/i.test(document.name) ? "pdf" : /\.xlsx$/i.test(document.name) ? "spreadsheet" : "document", reason: ocr ? "기존 전체 OCR 추출을 유지했습니다. OCR 미검증 및 정책 최신성 별도 확인 상태도 유지합니다." : "같은 원본 해시의 기존 추출 기록을 유지했습니다.", method: ocr ? "ocr-unverified" : "preserved-reference", verification: typeof value.document.verification === "string" ? value.document.verification : "기존 추출 보존 · 내용 검증 및 최신성 별도 확인", existingRecord: value, preservedPolicyEnabled: previouslyEnabled };
}

type Write = { target: string; content: Buffer };
type Backup = { target: string; before: string | null; backup?: string; last?: string };
/** All writes are prepared and backed up under the shared document lock. */
function commit(writes: Write[], disablePolicy: Write, retainLock: () => void) {
  const unique = new Set(writes.map(write => write.target));
  if (unique.size !== writes.length || !unique.has(disablePolicy.target)) throw new DataBankError(500, "자료실 반영 목록을 확인해 주세요.");
  const run = path.join(bankRoot(), "transactions", randomUUID());
  const staged = path.join(run, "staged");
  const backups = path.join(run, "backup");
  const journalFile = path.join(run, "journal.json");
  plainPath(run);
  fs.mkdirSync(staged, { recursive: true });
  fs.mkdirSync(backups, { recursive: true });
  const changes: Backup[] = [];
  const journal: { state: string; changes: { target: string; before: string | null; after: string }[] } = { state: "prepared", changes: [] };
  const changed = new Set<string>();
  try {
    writes.forEach((write, index) => {
      if (write.content.length > MAX_JSON) throw new DataBankError(413, "자료실 추출·이력 용량 한도를 초과했습니다.");
      plainPath(write.target);
      const before = fileHash(write.target);
      const change: Backup = { target: write.target, before };
      if (before !== null) { change.backup = path.join(backups, `${index}.bin`); fs.copyFileSync(write.target, change.backup, fs.constants.COPYFILE_EXCL); if (fileHash(change.backup) !== before) throw new DataBankError(503, "자료실 백업 검증에 실패했습니다."); }
      changes.push(change);
      fs.writeFileSync(path.join(staged, `${index}.bin`), write.content, { flag: "wx", mode: 0o600 });
      journal.changes.push({ target: path.relative(dataRoot(), write.target).replaceAll("\\", "/"), before, after: hash(write.content) });
    });
    atomicWrite(journalFile, bytes(journal));
    const apply = (write: Write) => {
      const change = changes.find(item => item.target === write.target)!;
      const expected = change.last ?? change.before;
      if (fileHash(write.target) !== expected) throw new DataBankError(409, "반영 중 자료가 변경되었습니다. 다시 시도해 주세요.");
      atomicWrite(write.target, write.content);
      changed.add(write.target);
      change.last = hash(write.content);
      if (fileHash(write.target) !== change.last) throw new DataBankError(503, "자료실 반영 검증에 실패했습니다.");
    };
    // Search cannot observe mixed old/new sources while the latest index is replaced.
    apply(disablePolicy);
    for (const write of writes) apply(write);
    journal.state = "committed";
    atomicWrite(journalFile, bytes(journal));
    for (let i = 0; i < writes.length; i++) fs.unlinkSync(path.join(staged, `${i}.bin`));
    fs.rmdirSync(staged);
  } catch (error) {
    let failed = false;
    // Restore policy last, so a failed text/manifest rollback never republishes it.
    const restore = [...changes].reverse().filter(item => item.target !== disablePolicy.target);
    const policy = changes.find(item => item.target === disablePolicy.target);
    if (policy) restore.push(policy);
    for (const change of restore) {
      if (!changed.has(change.target)) continue;
      if (failed && change.target === disablePolicy.target) continue;
      try {
        if (fileHash(change.target) !== change.last) throw Error("changed");
        if (change.before === null) fs.unlinkSync(change.target);
        else { if (!change.backup || fileHash(change.backup) !== change.before) throw Error("backup"); atomicWrite(change.target, fs.readFileSync(change.backup)); }
      } catch { failed = true; }
    }
    journal.state = failed ? "recovery-required" : "rolled-back";
    try { atomicWrite(journalFile, bytes(journal)); } catch { failed = true; }
    if (failed) { retainLock(); throw new DataBankError(503, "자료실 복구 기록 확인이 필요합니다. 원본을 보존하고 쓰기를 일시 중단했습니다."); }
    throw error;
  }
}

function syncBank(bank: BankState, affected: BankFamily, actor: string, action: string, retainLock: () => void, incomingText?: { version: BankVersion; extracted: Extraction; preservePolicies?: boolean }) {
  const corpusRoot = path.join(dataRoot(), "reference-corpus");
  const manifestFile = path.join(corpusRoot, "manifest.json");
  const policyFile = path.join(corpusRoot, "knowledge-policy.json");
  const manifest = readJson(manifestFile, { version: 1, importedAt: "", documents: [], missing: [] });
  const policy = readJson(policyFile, { version: 1, entries: [] });
  if (!object(manifest) || !Array.isArray(manifest.documents) || manifest.documents.length > 500 || !object(policy) || !Array.isArray(policy.entries) || policy.entries.length > 1000) throw new DataBankError(503, "기존 지식 색인의 형식을 확인해 주세요.");
  for (const list of [manifest.documents, policy.entries]) {
    const seen = new Set<string>();
    for (const row of list) { if (!object(row) || typeof row.id !== "string" || !SHA.test(row.id) || seen.has(row.id)) throw new DataBankError(503, "기존 지식 색인의 식별자를 확인해 주세요."); seen.add(row.id); }
  }
  const managed = new Set(affected.versions.map(version => version.sha256));
  const current = affected.versions.find(version => version.id === affected.currentVersionId);
  const disabledEntries: Record<string, unknown>[] = (policy.entries as Record<string, unknown>[]).map(entry => managed.has(String(entry.id)) ? { ...entry, enabled: false } : { ...entry });
  const preservePolicies = incomingText?.preservePolicies === true || (incomingText !== undefined && incomingText.version.status !== "current") || (current !== undefined && ["archive", "original-trashed", "original-restored"].includes(action));
  const finalEntries: Record<string, unknown>[] = (preservePolicies ? policy.entries as Record<string, unknown>[] : disabledEntries).map(entry => ({ ...entry }));
  const writes: Write[] = [];
  if (incomingText) {
    const { version, extracted } = incomingText;
    const text = version.sourceKind === "sensitive" || version.sourceKind === "image" ? "" : extracted.text;
    writes.push({ target: path.join(bankRoot(), "texts", version.sha256 + ".json"), content: bytes({ sha256: version.sha256, text, method: extracted.method ?? "automatic-extraction", verification: extracted.verification ?? "자동 본문 추출 · 내용 검증 및 최신성 별도 확인" }) });
  }
  if (current) {
    let text: BankText;
    if (incomingText?.version.id === current.id) text = { sha256: current.sha256, text: incomingText.extracted.text, method: incomingText.extracted.method ?? "automatic-extraction", verification: incomingText.extracted.verification ?? "자동 본문 추출 · 내용 검증 및 최신성 별도 확인" };
    else text = textFor(current);
    if (!text.text.trim() || containsCredential(text.text) || current.sourceKind === "sensitive" || current.sourceKind === "image") throw new DataBankError(409, "민감자료·이미지 또는 검토되지 않은 본문은 최신 상담 자료로 지정할 수 없습니다.");
    const sourceKind = /설계|design/i.test((current.category ?? "") + " " + affected.title) ? "design" : /감사|검수|audit/i.test(current.category ?? "") ? "audit" : "guide";
    const source = { id: current.sha256, name: current.name, sha256: current.sha256, bytes: readDocument(current.documentId)?.info.size ?? 0, blocks: 0, pageCount: null, status: /ocr/i.test(text.method) ? "ocr-extracted-review-needed" : "bank-current-extracted", ocrPending: [], verification: text.verification, bankFamilyId: affected.id, bankVersionId: current.id, originalDocumentId: current.documentId };
    const blocks = text.text.split(/\n/).filter(line => line.trim()).flatMap((line, index) => {
      const chunks = [];
      for (let offset = 0; offset < line.length; offset += 8000) chunks.push({ location: `line:${index + 1}${offset ? `#part:${Math.floor(offset / 8000) + 1}` : ""}`, text: line.slice(offset, offset + 8000), method: text.method });
      return chunks;
    });
    source.blocks = blocks.length;
    const recordTarget = path.join(corpusRoot, "records", current.sha256 + ".json");
    const record = readJson(recordTarget, null);
    // Reconciliation preserves exact manually corrected/OCR blocks and their locations.
    const existingUsable = object(record) && object(record.document) && record.document.id === current.sha256 && record.document.sha256 === current.sha256 && Array.isArray(record.blocks) && record.blocks.length > 0;
    if (!existingUsable) writes.push({ target: recordTarget, content: bytes({ document: source, blocks }) });
    const sourceIndex = (manifest.documents as Record<string, unknown>[]).findIndex(item => item.id === current.sha256);
    if (sourceIndex < 0) manifest.documents.push(existingUsable ? { ...(record.document as Record<string, unknown>), bankFamilyId: affected.id, bankVersionId: current.id, originalDocumentId: current.documentId } : source);
    else (manifest.documents as Record<string, unknown>[])[sourceIndex] = { ...(manifest.documents as Record<string, unknown>[])[sourceIndex], bankFamilyId: affected.id, bankVersionId: current.id, originalDocumentId: current.documentId };
    const entryIndex = finalEntries.findIndex(entry => entry.id === current.sha256);
    const previousEntry = entryIndex >= 0 ? finalEntries[entryIndex] : undefined;
    const nextEntry: Record<string, unknown> = { id: current.sha256, enabled: current.consultationEnabled, kind: previousEntry?.kind ?? sourceKind, priority: previousEntry?.priority ?? 900, bankFamilyId: affected.id, bankVersionId: current.id };
    if (entryIndex < 0) finalEntries.push(nextEntry);
    else if (preservePolicies) finalEntries[entryIndex] = { ...finalEntries[entryIndex], bankFamilyId: affected.id, bankVersionId: current.id };
    else { finalEntries[entryIndex] = { ...finalEntries[entryIndex], ...nextEntry }; delete finalEntries[entryIndex].supersededBy; }
  }
  for (const version of affected.versions) {
    if (version.id === current?.id) continue;
    const entryIndex = finalEntries.findIndex(entry => entry.id === version.sha256);
    const previousEntry = entryIndex >= 0 ? finalEntries[entryIndex] : undefined;
    const excluded = version.sourceKind === "image" || version.sourceKind === "sensitive";
    const next = { id: version.sha256, enabled: false, kind: excluded ? version.sourceKind : previousEntry?.kind ?? "guide", priority: previousEntry?.priority ?? 0, bankFamilyId: affected.id, bankVersionId: version.id, ...(current ? { supersededBy: current.sha256 } : {}) };
    if (entryIndex < 0) finalEntries.push(next);
    else if (preservePolicies && !excluded && version.status !== "archived") finalEntries[entryIndex] = { ...finalEntries[entryIndex], bankFamilyId: affected.id, bankVersionId: version.id };
    else finalEntries[entryIndex] = { ...finalEntries[entryIndex], ...next };
  }
  if (manifest.documents.length > 500 || finalEntries.length > 1000) throw new DataBankError(413, "자료실 지식 색인 한도에 도달했습니다.");
  manifest.importedAt = bank.updatedAt;
  const auditFile = path.join(bankRoot(), "audit.json");
  const audit = readJson(auditFile, []);
  if (!Array.isArray(audit)) throw new DataBankError(503, "자료실 변경 기록을 확인해 주세요.");
  audit.push({ at: bank.updatedAt, actor, action, familyId: affected.id, currentVersionId: affected.currentVersionId ?? null, revision: bank.revision });
  writes.push({ target: manifestFile, content: bytes(manifest) }, { target: stateFile(), content: bytes(bank) }, { target: auditFile, content: bytes(audit.slice(-2000)) }, { target: policyFile, content: bytes({ ...policy, version: 1, updatedAt: bank.updatedAt, entries: finalEntries }) });
  commit(writes, { target: policyFile, content: bytes({ ...policy, version: 1, entries: disabledEntries }) }, retainLock);
}

function validateActor(actor: string) {
  if (typeof actor !== "string" || !actor.trim() || actor.length > 120 || /[\x00-\x1f]/.test(actor)) throw new DataBankError(400, "관리자 확인 정보가 필요합니다.");
}
export type IngestBankOptions = { familyId?: string; category?: string; allowConsultation?: boolean; preserveExistingReference?: boolean };
export async function ingestBankDocument(document: StoredDocument, inputBytes: Uint8Array, options: IngestBankOptions, actor: string): Promise<{ bank: BankState; familyId: string; versionId: string; duplicate: boolean }> {
  validateActor(actor);
  if (!document || !UUID.test(document.id) || typeof document.name !== "string" || document.name.length > 200 || /[\\/\x00-\x1f]/.test(document.name) || !(inputBytes instanceof Uint8Array) || inputBytes.byteLength < 1 || inputBytes.byteLength > MAX_ORIGINAL || inputBytes.byteLength !== document.size) throw new DataBankError(400, "보관한 원본 파일과 크기를 확인해 주세요.");
  if (!options || (options.familyId !== undefined && !UUID.test(options.familyId)) || (options.category !== undefined && (typeof options.category !== "string" || options.category.length > 100)) || (options.allowConsultation !== undefined && typeof options.allowConsultation !== "boolean") || (options.preserveExistingReference !== undefined && typeof options.preserveExistingReference !== "boolean")) throw new DataBankError(400, "자료실 등록 조건을 확인해 주세요.");
  const sha256 = hash(inputBytes);
  const originalPolicy = readJson(path.join(dataRoot(), "reference-corpus/knowledge-policy.json"), null);
  const originalPolicyEntry = object(originalPolicy) && Array.isArray(originalPolicy.entries) ? originalPolicy.entries.find(entry => object(entry) && entry.id === sha256) : undefined;
  const classifiedSensitive = object(originalPolicyEntry) && originalPolicyEntry.kind === "sensitive";
  let extracted: Extraction;
  if (classifiedSensitive || sensitiveName(document.name + " " + (options.category ?? document.category))) extracted = { status: "review", text: "", sourceKind: "sensitive", reason: "민감자료는 관리자 원본 보관만 제공하며 상담 검색에 사용하지 않습니다." };
  else if (imageName(document.name)) extracted = { status: "unsupported", text: "", sourceKind: "image", reason: "이미지는 관리자 원본으로 보관하며 상담 검색에 사용하지 않습니다." };
  else extracted = (options.preserveExistingReference ? existingReference(document, sha256) : null) ?? await extractBankDocument(document.name, inputBytes);
  if (extracted.text.length > MAX_TEXT) extracted = { status: "review", text: "", sourceKind: extracted.sourceKind, reason: "본문 길이가 자동 통합 한도를 초과해 원본 검토가 필요합니다." };
  if (containsCredential(extracted.text)) extracted = { status: "review", text: "", sourceKind: "sensitive", reason: "민감정보가 포함될 수 있어 원본만 관리자 자료실에 보관합니다." };
  if (extracted.status === "ready" && !extracted.text.trim()) extracted = { ...extracted, status: "review", reason: "자동 통합할 본문을 확인하지 못했습니다." };
  return withBankLock(retainLock => {
    const stored = readDocument(document.id);
    if (!stored || stored.info.name !== document.name || stored.info.size !== document.size || hash(stored.bytes) !== sha256) throw new DataBankError(409, "보관된 원본이 변경되었거나 휴지통으로 이동했습니다. 자료를 다시 불러와 주세요.");
    const bank = readDataBank();
    for (const family of bank.families) {
      const duplicate = family.versions.find(version => version.sha256 === sha256);
      if (duplicate) return { bank, familyId: family.id, versionId: duplicate.id, duplicate: true };
    }
    if (bank.families.flatMap(family => family.versions).length >= 2000) throw new DataBankError(413, "자료실 버전 저장 한도에 도달했습니다.");
    const title = normalizeBankTitle(document.name);
    let family = options.familyId ? bank.families.find(item => item.id === options.familyId) : bank.families.find(item => item.title.normalize("NFKC").toLocaleLowerCase("ko-KR") === title.toLocaleLowerCase("ko-KR"));
    if (options.familyId && !family) throw new DataBankError(404, "선택한 문서 묶음을 찾을 수 없습니다.");
    if (!family) {
      if (bank.families.length >= 500) throw new DataBankError(413, "자료실 문서 묶음 한도에 도달했습니다.");
      family = { id: randomUUID(), title, versions: [] };
      bank.families.push(family);
    }
    const current = family.versions.find(version => version.id === family.currentVersionId);
    const versionLabel = bankVersionLabel(document.name);
    const comparison = compareBankVersionLabels(versionLabel, current?.versionLabel);
    const uploadedAt = typeof document.createdAt === "string" && Number.isFinite(Date.parse(document.createdAt)) ? document.createdAt : new Date().toISOString();
    const older = comparison === -1 || ((comparison === null || comparison === 0) && current !== undefined && Date.parse(uploadedAt) < Date.parse(current.uploadedAt));
    const safe = extracted.status === "ready" && extracted.sourceKind !== "sensitive" && extracted.sourceKind !== "image";
    const activate = safe && !older;
    const version: BankVersion = {
      id: randomUUID(), documentId: document.id, name: document.name, sha256, uploadedAt, status: activate ? "current" : "review", extraction: extracted.status,
      ...(extracted.reason ? { reason: extracted.reason } : {}), ...(older ? { reason: "표시된 버전 또는 원본 등록 시점이 현재 최신본보다 이전이라 자동 교체하지 않았습니다. 원본과 변경 내역은 보관했습니다." } : {}),
      summary: safe ? summarizeBankChanges(current ? textFor(current).text : "", extracted.text) : emptyBankSummary(), ...(versionLabel ? { versionLabel } : {}), textLength: extracted.text.length,
      sourceKind: extracted.sourceKind as BankSourceKind, consultationEnabled: options.allowConsultation !== false && safe && extracted.preservedPolicyEnabled !== false, category: options.category ?? document.category, documentAvailable: true,
    };
    if (activate) { if (current) current.status = "superseded"; family.currentVersionId = version.id; }
    family.versions.push(version);
    bank.revision++;
    bank.updatedAt = new Date().toISOString();
    syncBank(bank, family, actor, "upload", retainLock, { version, extracted, preservePolicies: options.preserveExistingReference === true });
    return { bank, familyId: family.id, versionId: version.id, duplicate: false };
  });
}

export function changeBankVersion(input: { familyId: string; versionId: string; operation: "activate" | "archive"; expectedRevision: number; allowConsultation?: boolean }, actor: string): BankState {
  validateActor(actor);
  if (!input || !UUID.test(input.familyId) || !UUID.test(input.versionId) || !["activate", "archive"].includes(input.operation) || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || (input.allowConsultation !== undefined && typeof input.allowConsultation !== "boolean")) throw new DataBankError(400, "자료실 변경 조건을 확인해 주세요.");
  return withBankLock(retainLock => {
    const bank = readDataBank();
    if (bank.revision !== input.expectedRevision) throw new DataBankError(409, "자료실이 변경되었습니다. 최신 목록을 불러온 후 다시 시도해 주세요.");
    const family = bank.families.find(item => item.id === input.familyId);
    const version = family?.versions.find(item => item.id === input.versionId);
    if (!family || !version) throw new DataBankError(404, "해당 문서 버전을 찾을 수 없습니다.");
    if (input.operation === "activate") {
      if (version.extraction !== "ready" || version.sourceKind === "image" || version.sourceKind === "sensitive") throw new DataBankError(409, "본문 추출이 완료된 문서만 최신본으로 지정할 수 있습니다. 민감자료와 이미지는 제외됩니다.");
      const stored = readDocument(version.documentId);
      if (!stored || hash(stored.bytes) !== version.sha256) throw new DataBankError(409, "원본 파일이 없거나 휴지통에 있습니다. 원본 상태를 먼저 확인해 주세요.");
      textFor(version);
      family.versions.forEach(item => { if (item.status === "current") item.status = "superseded"; });
      version.status = "current";
      version.consultationEnabled = input.allowConsultation !== false;
      family.currentVersionId = version.id;
    } else {
      version.status = "archived";
      if (family.currentVersionId === version.id) delete family.currentVersionId;
    }
    bank.revision++;
    bank.updatedAt = new Date().toISOString();
    syncBank(bank, family, actor, input.operation, retainLock);
    return bank;
  });
}

/** Trash/restore affects discovery immediately; restoring bytes never selects an old latest version. */
export function syncBankDocumentAvailability(documentId: string, active: boolean, actor: string): BankState {
  validateActor(actor);
  if (!UUID.test(documentId) || typeof active !== "boolean") throw new DataBankError(400, "원본 자료 상태를 확인해 주세요.");
  return withBankLock(retainLock => {
    const bank = readDataBank();
    const affected = bank.families.filter(family => family.versions.some(version => version.documentId === documentId));
    if (!affected.length) return bank;
    // Hash deduplication assigns an original to exactly one family.
    if (affected.length !== 1) throw new DataBankError(503, "원본의 자료실 연결을 확인해 주세요.");
    const family = affected[0];
    for (const version of family.versions.filter(item => item.documentId === documentId)) {
      version.documentAvailable = active;
      if (!active) { version.status = "archived"; if (family.currentVersionId === version.id) delete family.currentVersionId; }
    }
    bank.revision++;
    bank.updatedAt = new Date().toISOString();
    syncBank(bank, family, actor, active ? "original-restored" : "original-trashed", retainLock);
    return bank;
  });
}
