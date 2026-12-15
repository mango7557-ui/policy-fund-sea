"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { bankDate, type AdminDataRequest } from "./DataBankAdmin";
import type { BankState } from "../engines/data-bank";

type RequestStatus = "open" | "in_progress" | "fulfilled" | "dismissed";
type ServiceDataRequest = { id: string; title: string; reason: string; kind: "business" | "service"; status: RequestStatus; createdAt: string; updatedAt: string; count: number; note?: string; documentId?: string };
type RequestInventory = { requests: ServiceDataRequest[]; revision: number };
const states: Record<RequestStatus, string> = { open: "새 요청", in_progress: "확인 중", fulfilled: "자료 연결 완료", dismissed: "종료" };

export function DataRequestPanel({ request, documents, refreshKey = 0, onChanged }: {
  request: AdminDataRequest; documents: { id: string; name: string }[]; refreshKey?: number; onChanged?: () => void | Promise<void>;
}) {
  const [inventory, setInventory] = useState<RequestInventory | null>(null);
  const [activeDocumentIds, setActiveDocumentIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<RequestStatus | "all">("open");
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const requestRef = useRef(request); requestRef.current = request;
  useEffect(() => { let active = true; setLoading(true); setError(""); setActiveDocumentIds([]);
    Promise.all([requestRef.current<RequestInventory>("request.list"), requestRef.current<{ bank: BankState }>("bank.list")]).then(([result, { bank }]) => { if (active) { setInventory(result); setActiveDocumentIds(currentDocumentIds(bank)); } })
      .catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "자료 요청을 불러오지 못했습니다."); })
      .finally(() => { if (active) setLoading(false); }); return () => { active = false; };
  }, [refreshKey]);
  async function run(work: () => Promise<void>) { if (busy) return; setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (failure) { setError(failure instanceof Error ? failure.message : "저장하지 못했습니다. 새로고침 후 다시 확인해 주세요."); } finally { setBusy(false); }
  }
  const requests = (inventory?.requests ?? []).filter(item => item.kind === "service");
  const visible = requests.filter(item => filter === "all" || item.status === filter);
  const activeDocuments = documents.filter(document => activeDocumentIds.includes(document.id));
  return <section className="ma-panel data-request-panel"><div className="ma-section-heading"><div><h2>상담 자료 요청 관리</h2><p>상담에서 요청된 공고 원문과 안내 자료를 확인하고, 준비한 자료를 연결하세요.</p></div><button disabled={busy || loading} onClick={() => void run(async () => { const [result, { bank }] = await Promise.all([request<RequestInventory>("request.list"), request<{ bank: BankState }>("bank.list")]); setInventory(result); setActiveDocumentIds(currentDocumentIds(bank)); setNotice("최신 자료 요청을 불러왔습니다."); })}><RefreshCw size={17} aria-hidden="true"/>새로고침</button></div>
    {error && <p className="ma-alert error" role="alert">{error}</p>}{notice && <p className="ma-alert" role="status">{notice}</p>}
    <div className="request-filters" role="group" aria-label="자료 요청 상태">{(["open", "in_progress", "fulfilled", "dismissed", "all"] as const).map(status => <button key={status} type="button" aria-pressed={filter === status} onClick={() => setFilter(status)}>{status === "all" ? "전체" : states[status]} <span>{status === "all" ? requests.length : requests.filter(item => item.status === status).length}</span></button>)}</div>
    {loading && !inventory ? <p role="status" className="bank-empty">자료 요청을 불러오고 있습니다.</p> : !visible.length ? <p className="bank-empty">이 상태의 자료 요청이 없습니다.</p> : <div className="request-list">{visible.map(item => <RequestCard key={item.id + ":" + item.updatedAt} item={item} documents={activeDocuments} linkedName={documents.find(document => document.id === item.documentId)?.name} busy={busy || loading} onSave={(status, note, documentId) => run(async () => {
      if (!inventory) return;
      const result = await request<RequestInventory>("request.update", { id: item.id, status, note, documentId: documentId || undefined, expectedRevision: inventory.revision });
      setInventory(result); setNotice("요청 처리 내용을 저장했습니다."); await onChanged?.();
    })}/>)}</div>}
  </section>;
}

function currentDocumentIds(bank: BankState) { return bank.families.flatMap(family => family.versions.filter(version => version.id === family.currentVersionId && version.status === "current" && version.consultationEnabled).map(version => version.documentId)); }

function RequestCard({ item, documents, linkedName, busy, onSave }: { item: ServiceDataRequest; documents: { id: string; name: string }[]; linkedName?: string; busy: boolean; onSave: (status: RequestStatus, note: string, documentId: string) => Promise<void> }) {
  const [status, setStatus] = useState(item.status), [documentId, setDocumentId] = useState(item.documentId ?? "");
  const linkedUnavailable = Boolean(item.documentId && !documents.some(document => document.id === item.documentId));
  return <article className="request-card"><div className="request-card-heading"><h3>{item.title}</h3><span className={"bank-state request-state-" + item.status}>{states[item.status]}</span></div>
    <p className="request-reason">{item.reason}</p><p className="ma-muted">요청 {item.count}회 · 처음 {bankDate(item.createdAt)} · 최근 {bankDate(item.updatedAt)}</p>
    <form onSubmit={event => { event.preventDefault(); const values = new FormData(event.currentTarget); void onSave(status, String(values.get("note") || ""), documentId); }}><fieldset disabled={busy}>
      <div className="ma-form-grid"><label>처리 상태<select value={status} onChange={event => setStatus(event.target.value as RequestStatus)}>{Object.entries(states).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
        <label>연결할 원본 자료{status === "fulfilled" ? " · 필수" : " · 선택"}<select value={documentId} required={status === "fulfilled"} onChange={event => setDocumentId(event.target.value)}><option value="">자료를 선택해 주세요</option>{linkedUnavailable && <option value={item.documentId} disabled>{linkedName || "이전에 연결한 자료"} · 현재 상담 반영 안 됨</option>}{documents.map(document => <option value={document.id} key={document.id}>{document.name}</option>)}</select><span>상담에 반영 중인 최신 자료를 선택하세요.</span></label></div>
      {linkedUnavailable && <p className="bank-reason">이전에 연결한 자료는 현재 상담에 반영되지 않습니다. 완료 상태로 저장하려면 상담에 반영 중인 최신 자료를 다시 선택해 주세요.</p>}
      <label>처리 메모<textarea name="note" rows={3} maxLength={1000} defaultValue={item.note || ""} placeholder="확인한 내용과 다음 조치를 적어 주세요."/></label>
      {status === "fulfilled" && !documents.length && <p className="bank-reason">상담에 반영 중인 최신 자료가 없습니다. 통합 자료실에서 자료를 먼저 등록하고 반영 상태를 확인해 주세요.</p>}
      <button className="ma-primary" type="submit" disabled={status === "fulfilled" && !documents.some(document => document.id === documentId)}>{busy ? "저장 중…" : "처리 내용 저장"}</button>
    </fieldset></form>
  </article>;
}
