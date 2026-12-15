/** Shared administrator data-bank contracts. Original bytes stay in the private server store. */
export type BankSourceKind = "document" | "spreadsheet" | "pdf" | "text" | "image" | "sensitive" | "unknown";
export type BankVersionStatus = "current" | "superseded" | "review" | "archived";
export type BankExtractionStatus = "ready" | "review" | "unsupported" | "failed";
export interface BankSummary {
  added: string[];
  modified: { before: string; after: string }[];
  removed: string[];
  addedCount: number;
  modifiedCount: number;
  removedCount: number;
}
export interface BankVersion {
  id: string;
  documentId: string;
  name: string;
  sha256: string;
  uploadedAt: string;
  status: BankVersionStatus;
  extraction: BankExtractionStatus;
  reason?: string;
  summary: BankSummary;
  versionLabel?: string;
  textLength: number;
  sourceKind: BankSourceKind;
  consultationEnabled: boolean;
  category?: string;
  documentAvailable?: boolean;
}
export interface BankFamily {
  id: string;
  title: string;
  currentVersionId?: string;
  versions: BankVersion[];
}
export interface BankState { revision: number; families: BankFamily[]; updatedAt: string }

export const BANK_VERSION_LABELS: Record<BankVersionStatus, string> = {
  current: "최신 통합본", superseded: "이전 버전", review: "검토 필요", archived: "보관",
};
export const BANK_EXTRACTION_LABELS: Record<BankExtractionStatus, string> = {
  ready: "본문 추출 완료", review: "본문 검토 필요", unsupported: "원본 보관", failed: "추출 실패",
};

/** Strip only known trailing version/date/revision labels, keeping substantive title words. */
export function normalizeBankTitle(name: string): string {
  let title = name.normalize("NFKC").replace(/\.[a-z0-9]{1,10}$/i, "").trim();
  const suffixes = [
    /[\s_\-]*[([]?\s*(?:v(?:er(?:sion)?)?\.?|버전)\s*\d+(?:\.\d+){0,3}\s*[)\]]?$/i,
    /[\s_\-]*[([]?\s*20\d{2}[.\-_년/]\s*\d{1,2}[.\-_월/]\s*\d{1,2}[.일]?\s*[)\]]?$/,
    /[\s_\-]*[([]?\s*20\d{6}\s*[)\]]?$/,
    /[\s_\-]*[([]?\s*(?:수정(?:본|안)?|개정(?:본|안)?|최종(?:본|안)?|업데이트|revised|updated|final)\s*[)\]]?$/i,
  ];
  for (let attempts = 0; attempts < 12; attempts++) {
    const previous = title;
    for (const suffix of suffixes) title = title.replace(suffix, "").trim();
    if (!title || previous === title) { title ||= previous; break; }
  }
  return title.replace(/[_\s]+/g, " ").replace(/\s*-\s*$/, "").trim() || "이름 없는 자료";
}

export function bankVersionLabel(name: string): string | undefined {
  const match = name.normalize("NFKC").match(/(?:^|[\s_([\-])(?:v(?:er(?:sion)?)?\.?|버전)\s*(\d+(?:\.\d+){0,3})(?=$|[\s_)\].\-])/i);
  return match ? `v${match[1]}` : undefined;
}

/** Returns negative only when both labels are known and the incoming version is lower. */
export function compareBankVersionLabels(incoming?: string, current?: string): number | null {
  if (!incoming || !current) return null;
  const left = incoming.replace(/^v/i, "").split(".").map(Number);
  const right = current.replace(/^v/i, "").split(".").map(Number);
  if ([...left, ...right].some(part => !Number.isSafeInteger(part) || part < 0)) return null;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if ((left[i] ?? 0) !== (right[i] ?? 0)) return (left[i] ?? 0) > (right[i] ?? 0) ? 1 : -1;
  }
  return 0;
}

export const emptyBankSummary = (): BankSummary => ({ added: [], modified: [], removed: [], addedCount: 0, modifiedCount: 0, removedCount: 0 });

/** A bounded textual change summary, not an AI judgment or a legal interpretation. */
export function summarizeBankChanges(previous: string, incoming: string): BankSummary {
  const lines = (value: string) => value.split(/\r?\n/).map(line => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
  const before = lines(previous);
  const after = lines(incoming);
  const oldCounts = new Map<string, number>();
  const newCounts = new Map<string, number>();
  before.forEach(line => oldCounts.set(line, (oldCounts.get(line) ?? 0) + 1));
  after.forEach(line => newCounts.set(line, (newCounts.get(line) ?? 0) + 1));
  const removed: string[] = [];
  const added: string[] = [];
  for (const line of before) { const count = newCounts.get(line) ?? 0; if (count) newCounts.set(line, count - 1); else removed.push(line); }
  for (const line of after) { const count = oldCounts.get(line) ?? 0; if (count) oldCounts.set(line, count - 1); else added.push(line); }
  // Pair only lines with the same explicit field/heading prefix. Unrelated
  // removed/added paragraphs remain separate rather than inventing a modification.
  const key = (line: string) => line.match(/^([^:：\t]{2,80})[:：\t]\s*/)?.[1].trim().toLocaleLowerCase("ko-KR");
  const modified: { before: string; after: string }[] = [];
  const usedAdded = new Set<number>();
  const addedByKey = new Map<string, { indices: number[]; next: number }>();
  added.forEach((line, index) => { const prefix = key(line); if (!prefix) return; const entry = addedByKey.get(prefix) ?? { indices: [], next: 0 }; entry.indices.push(index); addedByKey.set(prefix, entry); });
  const unpairedRemoved: string[] = [];
  for (const old of removed) {
    const prefix = key(old);
    const candidates = prefix ? addedByKey.get(prefix) : undefined;
    const match = candidates && candidates.next < candidates.indices.length ? candidates.indices[candidates.next++] : -1;
    if (match >= 0) { usedAdded.add(match); modified.push({ before: old, after: added[match] }); }
    else unpairedRemoved.push(old);
  }
  const unpairedAdded = added.filter((_, index) => !usedAdded.has(index));
  const excerpt = (line: string) => line.length > 280 ? line.slice(0, 277) + "…" : line;
  return {
    added: unpairedAdded.slice(0, 8).map(excerpt), modified: modified.slice(0, 8).map(pair => ({ before: excerpt(pair.before), after: excerpt(pair.after) })), removed: unpairedRemoved.slice(0, 8).map(excerpt),
    addedCount: unpairedAdded.length, modifiedCount: modified.length, removedCount: unpairedRemoved.length,
  };
}
