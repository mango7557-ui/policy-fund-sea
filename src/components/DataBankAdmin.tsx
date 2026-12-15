"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download, FileText, RefreshCw, Upload } from "lucide-react";
import { BANK_EXTRACTION_LABELS, BANK_VERSION_LABELS, type BankState, type BankVersion } from "../engines/data-bank";
import type { StoredDocument } from "../server/document-store";

export type AdminDataRequest = <T>(action: string, payload?: Record<string, unknown>) => Promise<T>;
export type BankUploadProgress = { phase: "preparing" | "uploading" | "processing"; sent: number; total: number };
export type BankUploadResult = { document: StoredDocument; bank: BankState };
export const BANK_UPLOAD_ACCEPT = ".pdf,.docx,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tif,.tiff,.heic";
export const BANK_UPLOAD_LIMIT = 25 * 1024 * 1024;
export const bankDate = (value?: string) => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "확인 필요";

/** Shared transport for the source library and version bank. Nothing is saved in browser storage. */
export async function uploadBankDocument(request: AdminDataRequest, file: File,
  fields: { category: string; note: string; familyId?: string; allowConsultation: boolean },
  progress?: (value: BankUploadProgress) => void): Promise<BankUploadResult> {
  if (!file.size || file.size > BANK_UPLOAD_LIMIT) throw Error("비어 있지 않은 25MB 이하 파일을 선택해 주세요.");
  if (!globalThis.crypto?.subtle) throw Error("안전한 연결에서 파일을 등록할 수 있습니다. HTTPS 주소로 다시 접속해 주세요.");
  let uploadId: string | undefined;
  try {
    progress?.({ phase: "preparing", sent: 0, total: file.size });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(value => value.toString(16).padStart(2, "0")).join("");
    const begin = await request<{ uploadId: string; chunkSize: number }>("upload.begin", { name: file.name, size: file.size, sha256, ...fields });
    uploadId = begin.uploadId;
    if (!uploadId || !Number.isSafeInteger(begin.chunkSize) || begin.chunkSize < 1 || begin.chunkSize > 524288) throw Error("업로드 연결 정보를 확인하지 못했습니다. 다시 시도해 주세요.");
    for (let offset = 0, index = 0; offset < bytes.length; offset += begin.chunkSize, index++) {
      const chunk = bytes.subarray(offset, Math.min(offset + begin.chunkSize, bytes.length));
      let binary = "";
      for (let position = 0; position < chunk.length; position += 8192) binary += String.fromCharCode(...chunk.subarray(position, position + 8192));
      await request("upload.chunk", { uploadId, index, base64: btoa(binary) });
      progress?.({ phase: "uploading", sent: offset + chunk.length, total: file.size });
    }
    progress?.({ phase: "processing", sent: file.size, total: file.size });
    return await request<BankUploadResult>("upload.finish", { uploadId });
  } catch (error) {
    if (uploadId) { try { await request("upload.cancel", { uploadId }); } catch { /* Keep the original failure message. */ } }
    throw error;
  }
}

export function BankUploadStatus({ progress }: { progress: BankUploadProgress | null }) {
  if (!progress) return null;
  const label = progress.phase === "preparing" ? "파일을 준비하고 있습니다." : progress.phase === "processing" ? "전송을 마쳤습니다. 서버에서 본문과 이전 자료를 확인하고 있습니다." : "파일을 서버로 전송하고 있습니다.";
  return <div className="bank-upload-status"><p role="status">{label}</p><progress max={progress.total} value={progress.sent} aria-label="파일 전송 진행률"/><span>{Math.floor(progress.sent / progress.total * 100)}%</span></div>;
}

async function downloadOriginal(request: AdminDataRequest, documentId: string) {
  const result = await request<{ name: string; base64: string }>("document.download", { id: documentId });
  const bytes = Uint8Array.from(atob(result.base64), character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = result.name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function VersionChanges({ version }: { version: BankVersion }) {
  const changes = version.summary;
  return <section className="bank-changes" aria-label="이전 자료와 달라진 내용"><h3>수정·추가 내역</h3>
    <div className="bank-change-counts"><span>추가 <strong>{changes.addedCount.toLocaleString()}</strong></span><span>수정 <strong>{changes.modifiedCount.toLocaleString()}</strong></span><span>제외 <strong>{changes.removedCount.toLocaleString()}</strong></span></div>
    <p className="ma-muted">이전 자료와 비교한 본문 변화입니다. 표기된 내용은 원문에서 함께 확인해 주세요.</p>
    {!changes.addedCount && !changes.modifiedCount && !changes.removedCount && <p className="bank-empty">비교할 변경 내역이 없습니다.</p>}
    {!!changes.modified.length && <details open><summary>수정된 내용 · {changes.modified.length}개 표시</summary><ol>{changes.modified.map((change, index) => <li key={index}><div className="bank-diff-before"><strong>이전</strong><p>{change.before}</p></div><div className="bank-diff-after"><strong>변경</strong><p>{change.after}</p></div></li>)}</ol></details>}
    {!!changes.added.length && <details><summary>추가된 내용 · {changes.added.length}개 표시</summary><ul>{changes.added.map((text, index) => <li key={index}><p>{text}</p></li>)}</ul></details>}
    {!!changes.removed.length && <details><summary>제외된 내용 · {changes.removed.length}개 표시</summary><ul>{changes.removed.map((text, index) => <li key={index}><p>{text}</p></li>)}</ul></details>}
  </section>;
}

export function DataBankAdmin({ request, refreshKey = 0, onChanged }: { request: AdminDataRequest; refreshKey?: number; onChanged?: () => void | Promise<void> }) {
  const id = useId();
  const [bank, setBank] = useState<BankState | null>(null);
  const [familyId, setFamilyId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [uploadFamily, setUploadFamily] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(""), [error, setError] = useState("");
  const [progress, setProgress] = useState<BankUploadProgress | null>(null);
  const requestRef = useRef(request); requestRef.current = request;
  useEffect(() => {
    let active = true; setLoading(true); setError("");
    requestRef.current<{ bank: BankState }>("bank.list").then(result => { if (active) setBank(result.bank); })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "통합 자료실을 불러오지 못했습니다."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);
  async function refresh() { const result = await request<{ bank: BankState }>("bank.list"); setBank(result.bank); }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (failure) { setError(failure instanceof Error ? failure.message : "처리하지 못했습니다. 새로고침 후 다시 확인해 주세요."); }
    finally { setBusy(false); setProgress(null); }
  }
  const families = bank?.families ?? [];
  const visible = families.filter(family => `${family.title} ${family.versions.map(version => version.name).join(" ")}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const family = visible.find(item => item.id === familyId) ?? visible[0];
  const versions = [...(family?.versions ?? [])].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  const selected = versions.find(version => version.id === versionId) ?? versions.find(version => version.id === family?.currentVersionId) ?? versions[0];
  const reviews = families.reduce((sum, item) => sum + item.versions.filter(version => version.status === "review").length, 0);
  async function change(operation: "activate" | "archive") {
    if (!bank || !family || !selected) return;
    const result = await request<{ bank: BankState }>("bank.change", { familyId: family.id, versionId: selected.id, operation, expectedRevision: bank.revision });
    setBank(result.bank); setNotice(operation === "activate" ? "선택한 버전을 최신 기준으로 지정하고 상담 참고에도 반영했습니다." : "선택한 버전을 보관했습니다. 상담 반영 상태를 확인해 주세요.");
    await onChanged?.();
  }
  return <div className="data-bank-admin">
    <section className="ma-panel"><div className="ma-section-heading"><div><h2>최신 자료를 한곳에서</h2><p>같은 주제의 자료를 묶고, 최신본과 이전본의 변경 내용을 확인합니다.</p></div><button disabled={busy || loading} onClick={() => void run(async () => { await refresh(); setNotice("최신 자료실을 불러왔습니다."); })}><RefreshCw size={17} aria-hidden="true"/>새로고침</button></div>
      <div className="bank-overview"><span>자료 묶음 <strong>{families.length}</strong></span><span>최신본 <strong>{families.filter(item => item.currentVersionId).length}</strong></span><span>검토 필요 <strong>{reviews}</strong></span></div>
      <details className="bank-upload-box"><summary><Upload size={18} aria-hidden="true"/>새 자료·수정본 등록</summary><p>수정본은 기존 자료 묶음을 선택해 등록하세요. 원본과 이전 버전은 함께 보관합니다.</p>
        <form onSubmit={event => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); const file = values.get("file"); if (!(file instanceof File)) return;
          void run(async () => { const result = await uploadBankDocument(request, file, { category: String(values.get("category") || "자료실"), note: String(values.get("note") || ""), familyId: uploadFamily || undefined, allowConsultation: values.get("allowConsultation") === "on" }, setProgress);
            setBank(result.bank); const target = result.bank.families.find(item => item.versions.some(version => version.documentId === result.document.id)); if (target) { setFamilyId(target.id); setVersionId(target.versions.find(version => version.documentId === result.document.id)?.id || ""); }
            form.reset(); setUploadFamily(""); setNotice("자료를 보관했습니다. 아래에서 최신본과 상담 반영 상태를 확인해 주세요."); await onChanged?.(); }); }}>
          <fieldset disabled={busy}><div className="ma-form-grid"><label>자료 파일 · 최대 25MB<input type="file" name="file" accept={BANK_UPLOAD_ACCEPT} required/></label><label>자료 묶음<select value={uploadFamily} onChange={event => setUploadFamily(event.target.value)}><option value="">파일명에 맞춰 자동 분류</option>{families.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label></div>
            <label>분류<input name="category" maxLength={100} placeholder="예: 정책자금 안내"/></label><label>자료 설명<textarea name="note" rows={3} maxLength={4000} placeholder="출처와 바뀐 내용을 간단히 적어 주세요."/></label>
            <label className="bank-checkbox"><input type="checkbox" name="allowConsultation" defaultChecked/><span>읽을 수 있는 최신 본문을 상담에 자동 반영</span></label><p className="ma-muted">민감한 자료나 읽기에 실패한 자료는 검토 필요 상태로 보관합니다.</p>
            <button className="ma-primary" type="submit"><Upload size={17} aria-hidden="true"/>{busy ? "처리 중…" : "자료 등록"}</button></fieldset>
        </form><BankUploadStatus progress={progress}/>
      </details>
    </section>
    {error && <p className="ma-alert error" role="alert">{error}</p>}{notice && <p className="ma-alert" role="status">{notice}</p>}
    {loading && !bank ? <p className="ma-panel" role="status">통합 자료실을 불러오고 있습니다.</p> : <section className="ma-panel"><label htmlFor={id + "-search"}>자료 찾기<input id={id + "-search"} type="search" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} placeholder="자료명이나 파일명"/></label>
      {!visible.length ? <div className="bank-empty"><FolderEmpty/><p>{query ? "검색한 자료가 없습니다." : "아직 통합 자료실에 등록된 자료가 없습니다. 새 자료를 등록해 주세요."}</p></div> : <div className="bank-browser">
        <nav className="bank-family-list" aria-label="자료 묶음">{visible.map(item => <button type="button" key={item.id} aria-pressed={family?.id === item.id} className={family?.id === item.id ? "selected" : ""} onClick={() => { setFamilyId(item.id); setVersionId(""); }}><strong>{item.title}</strong><span>{item.versions.length}개 버전 · {item.currentVersionId ? "최신본 있음" : "최신본 확인 필요"}</span></button>)}</nav>
        <div className="bank-version-detail">{family && <><h2>{family.title}</h2><label>확인할 버전<select value={selected?.id || ""} onChange={event => setVersionId(event.target.value)}>{versions.map(version => <option key={version.id} value={version.id}>{BANK_VERSION_LABELS[version.status]} · {version.versionLabel || version.name} · {bankDate(version.uploadedAt)}</option>)}</select></label></>}
          {selected && <><div className="bank-version-tags"><span className={"bank-state bank-state-" + selected.status}>{BANK_VERSION_LABELS[selected.status]}</span><span>{BANK_EXTRACTION_LABELS[selected.extraction]}</span><span>{selected.status === "current" && selected.consultationEnabled && selected.documentAvailable !== false ? "상담 참고 중" : "상담 반영 안 함"}</span></div>
            <h3 className="bank-file-name">{selected.name}</h3><p className="ma-muted">등록 {bankDate(selected.uploadedAt)} · 본문 {selected.textLength.toLocaleString()}자</p>
            {selected.reason && <p className="bank-reason">{selected.reason}</p>}
            <div className="ma-actions bank-version-actions"><button disabled={busy} onClick={() => void run(() => downloadOriginal(request, selected.documentId))}><Download size={16} aria-hidden="true"/>원본 받기</button>
              {(selected.status !== "current" || !selected.consultationEnabled) && <button className="ma-primary" disabled={busy || selected.extraction !== "ready" || selected.sourceKind === "image" || selected.sourceKind === "sensitive"} onClick={() => void run(() => change("activate"))}>{selected.status === "current" ? "상담에 반영" : "최신 기준으로 지정"}</button>}
              {selected.status !== "archived" && <button disabled={busy} onClick={() => void run(() => change("archive"))}>이 버전 보관</button>}</div>
            {(selected.status !== "current" || !selected.consultationEnabled) && <p className="ma-muted">최신 기준으로 지정하면 상담 참고에도 반영합니다. 본문을 읽을 수 있는 안전한 자료만 지정할 수 있습니다.</p>}
            <VersionChanges version={selected}/><details className="bank-source-info"><summary>자료 확인 정보</summary><p>원본 확인번호 · {selected.sha256}</p><p>자료실 갱신 · {bankDate(bank?.updatedAt)}</p></details>
          </>}
        </div>
      </div>}
    </section>}
  </div>;
}

function FolderEmpty() { return <FileText size={28} aria-hidden="true"/>; }
