/** Private, resumable migration; never prints names, excerpts, credentials or raw document bytes. */
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { documentInventory, readDocument } from "../src/server/document-store";
import { ingestBankDocument, readDataBank } from "../src/server/data-bank";

export type BankMigrationResult = {
  mode: "dry-run" | "applied";
  sourceDocuments: number;
  integrated: number;
  skippedExisting: number;
  skippedDuplicate: number;
  skippedTrash: number;
  failed: number;
  current: number;
  currentEnabled: number;
  review: number;
  archived: number;
  superseded: number;
  revision: number;
};
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function plainPath(file: string) {
  let current = path.resolve(file);
  for (;;) { if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw Error("UNSAFE_MIGRATION_PATH"); const parent = path.dirname(current); if (parent === current) break; current = parent; }
}
function validateDirectory(dataDir: string) {
  plainPath(dataDir);
  if (!path.isAbsolute(dataDir) || !fs.existsSync(path.join(dataDir, "documents/index.json"))) throw Error("EXISTING_DOCUMENT_STORE_REQUIRED");
  if (/(?:^|[\\/])(?:public|dist|\.next|\.git)(?:[\\/]|$)/i.test(dataDir)) throw Error("PRIVATE_DATA_DIRECTORY_REQUIRED");
}
function saveResult(dataDir: string, result: BankMigrationResult) {
  const directory = path.join(dataDir, "data-bank");
  plainPath(directory);
  fs.mkdirSync(directory, { recursive: true });
  const target = path.join(directory, "migration-result.json");
  const temporary = path.join(directory, randomUUID() + ".tmp");
  try { fs.writeFileSync(temporary, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 }); fs.renameSync(temporary, target); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}

export async function integrateDataBank(options: { dataDir: string; apply?: boolean; actor?: string }): Promise<BankMigrationResult> {
  const dataDir = path.resolve(options.dataDir);
  validateDirectory(dataDir);
  const previousDataDir = process.env.BAREUN_DATA_DIR;
  process.env.BAREUN_DATA_DIR = dataDir;
  try {
    const inventory = documentInventory();
    if (inventory.documents.length > 1000) throw Error("MIGRATION_DOCUMENT_COUNT_LIMIT");
    const initialBank = readDataBank();
    const known = new Set(initialBank.families.flatMap(family => family.versions.map(version => version.sha256)));
    const seen = new Set<string>();
    const policyPath = path.join(dataDir, "reference-corpus/knowledge-policy.json");
    plainPath(policyPath);
    let entries: Record<string, unknown>[] = [];
    if (fs.existsSync(policyPath)) {
      if (fs.statSync(policyPath).size > 2_000_000) throw Error("INVALID_KNOWLEDGE_POLICY");
      const policy: unknown = JSON.parse(fs.readFileSync(policyPath, "utf8").replace(/^\uFEFF/, ""));
      if (!object(policy) || !Array.isArray(policy.entries) || policy.entries.length > 1000 || !policy.entries.every(object)) throw Error("INVALID_KNOWLEDGE_POLICY");
      entries = policy.entries;
    }
    const result: BankMigrationResult = { mode: options.apply ? "applied" : "dry-run", sourceDocuments: inventory.documents.length, integrated: 0, skippedExisting: 0, skippedDuplicate: 0, skippedTrash: inventory.trash.length, failed: 0, current: 0, currentEnabled: 0, review: 0, archived: 0, superseded: 0, revision: initialBank.revision };
    for (const document of [...inventory.documents].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
      try {
        const original = readDocument(document.id);
        if (!original || original.bytes.byteLength !== document.size) { result.failed++; continue; }
        const id = sha(original.bytes);
        if (known.has(id)) { result.skippedExisting++; continue; }
        if (seen.has(id)) { result.skippedDuplicate++; continue; }
        seen.add(id);
        if (!options.apply) { result.integrated++; continue; }
        const policy = entries.find(entry => entry.id === id);
        const enabled = policy?.enabled === true && policy.supersededBy === undefined && ["design", "guide", "audit"].includes(String(policy.kind));
        const next = await ingestBankDocument(document, original.bytes, { category: document.category, allowConsultation: enabled, preserveExistingReference: true }, options.actor ?? "data-bank-migration");
        if (next.duplicate) result.skippedDuplicate++; else result.integrated++;
        known.add(id);
      } catch (error) {
        const status = object(error) ? error.status : undefined;
        if (status === 409 || status === 503) throw Error("MIGRATION_PAUSED_RETRY_AFTER_STORE_REVIEW");
        result.failed++;
      }
    }
    const bank = readDataBank();
    result.revision = bank.revision;
    for (const version of bank.families.flatMap(family => family.versions)) {
      if (version.status === "current") { result.current++; if (version.consultationEnabled) result.currentEnabled++; }
      else if (version.status === "review") result.review++;
      else if (version.status === "archived") result.archived++;
      else result.superseded++;
    }
    if (options.apply) saveResult(dataDir, result);
    return result;
  } finally {
    if (previousDataDir === undefined) delete process.env.BAREUN_DATA_DIR;
    else process.env.BAREUN_DATA_DIR = previousDataDir;
  }
}

export async function migrationMain(args: string[]) {
  let dataDir: string | undefined;
  let actor: string | undefined;
  let apply = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--data-dir" && args[i + 1]) dataDir = args[++i];
    else if (args[i] === "--actor" && args[i + 1]) actor = args[++i];
    else if (args[i] === "--apply") apply = true;
    else throw Error("INVALID_MIGRATION_ARGUMENT");
  }
  if (!dataDir) throw Error("DATA_DIRECTORY_REQUIRED");
  return integrateDataBank({ dataDir, apply, actor });
}
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  migrationMain(process.argv.slice(2)).then(result => { console.log(JSON.stringify(result)); if (result.failed > 0) process.exitCode = 2; })
    .catch(error => { console.error(JSON.stringify({ error: error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "MIGRATION_FAILED_CHECK_PRIVATE_STORE" })); process.exitCode = 1; });
}
