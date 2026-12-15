"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, Check, FileText, FolderOpen, LogOut, MessageSquare, Plus, Settings2, ShieldCheck, Upload } from "lucide-react";
import { usesPublicPages } from "../public-site.mjs";
import { CATEGORIES, EMPTY_TRAINING, parseTrainingStore, type TrainingEntry, type TrainingStore } from "../engines/training";
import type { StoredDocument } from "../server/document-store";
import { BriefingAdmin } from "./BriefingAdmin";
import { DataBankAdmin, BankUploadStatus, BANK_UPLOAD_ACCEPT, uploadBankDocument, type BankUploadProgress } from "./DataBankAdmin";
import { DataRequestPanel } from "./DataRequestPanel";

type Session = { token: string; username: string; expiresAt: string; role: "master" };
type CoachingMessage = { id: string; role: string; text: string; createdAt?: string; at?: string };
type CoachingProposal = { id: string; status: string; operation: string; before?: TrainingEntry | null; after?: TrainingEntry | null; expectedRevision?: number; baseRevision?: number; trainingRevision?: number; createdAt?: string };
type CoachingState = { revision: number; messages: CoachingMessage[]; proposals: CoachingProposal[]; audit: { id?: string; action?: string; actor?: string; at?: string; createdAt?: string; proposalId?: string }[] };
type Dashboard = { training: TrainingStore; documents: StoredDocument[]; trash: StoredDocument[]; coaching: CoachingState };
type Tab = "master" | "bank" | "requests" | "documents" | "knowledge" | "test" | "briefing" | "account";
const tabs = [
  { id: "master" as Tab, title: "마스터 대화", icon: MessageSquare },
  { id: "bank" as Tab, title: "통합 자료실", icon: FolderOpen },
  { id: "requests" as Tab, title: "상담 자료 요청", icon: MessageSquare },
  { id: "documents" as Tab, title: "원본 보관함", icon: FileText },
  { id: "knowledge" as Tab, title: "학습 지식", icon: BookOpen },
  { id: "test" as Tab, title: "답변 확인", icon: Check },
  { id: "briefing" as Tab, title: "경영 브리핑", icon: FileText },
  { id: "account" as Tab, title: "관리자 계정", icon: Settings2 },
];
const freshEntry = (): TrainingEntry => ({ id: crypto.randomUUID(), title: "", content: "", keywords: "", category: "상담 원칙", source: "관리자 등록", status: "draft", updatedAt: new Date().toISOString() });
const errorText = (error: unknown) => error instanceof Error ? error.message : "처리하지 못했습니다. 다시 시도해 주세요.";
const dateText = (date?: string) => date && Number.isFinite(Date.parse(date)) ? new Date(date).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const homeHref = () => usesPublicPages() ? "https://barunfund.kr/" : "/";

export default function MasterAdmin() {
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [tab, setTab] = useState<Tab>("master");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dataRefresh, setDataRefresh] = useState(0);
  const [uploadProgress, setUploadProgress] = useState<BankUploadProgress | null>(null);
  const [editor, setEditor] = useState<TrainingEntry | null>(null);
  const [query, setQuery] = useState("");
  const [showTrash, setShowTrash] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [operation, setOperation] = useState<"add" | "update" | "archive">("add");
  const [targetId, setTargetId] = useState("");
  const [instructionTitle, setInstructionTitle] = useState("");
  const [instructionCategory, setInstructionCategory] = useState<TrainingEntry["category"]>("상담 원칙");
  const [testQuestion, setTestQuestion] = useState("");
  const [testResult, setTestResult] = useState("");
  const [testSource, setTestSource] = useState("");
  const [testHistory, setTestHistory] = useState<{ role: "user" | "assistant"; text: string }[]>([]);
  const editorRef = useRef<HTMLDialogElement>(null);
  const endpoint = `${usesPublicPages() ? "https://chat.barunfund.kr" : ""}/api/chat?resource=admin`;

  async function request<T>(action: string, payload: Record<string, unknown> = {}, auth = session?.token): Promise<T> {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, action, session: auth }), cache: "no-store", signal: AbortSignal.timeout(action === "upload.finish" ? 90000 : 25000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      if (response.status === 401 && auth) { setSession(null); setDashboard(null); }
      throw new Error(action === "status" ? "관리자 서버에 연결하지 못했습니다. 설치를 마친 뒤 ‘연결 다시 확인’을 눌러 주세요." : data?.error || "관리자 서버에 연결하지 못했습니다. 서버 설치 상태를 확인해 주세요.");
    }
    return data as T;
  }
  async function load(auth = session?.token) {
    const data = await request<Dashboard>("dashboard.list", {}, auth);
    setDashboard({ ...data, training: parseTrainingStore(data.training) });
    setDataRefresh(value => value + 1);
  }
  async function checkStatus() {
    const data = await request<{ initialized: boolean }>("status");
    if (typeof data.initialized !== "boolean") throw new Error("관리자 서버 업데이트가 필요합니다. 설치를 마친 뒤 다시 연결해 주세요.");
    return data.initialized;
  }
  async function perform(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await task(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  useEffect(() => {
    let current = true;
    checkStatus().then(value => { if (current) setInitialized(value); }).catch(e => { if (current) setError(errorText(e)); });
    return () => { current = false; };
  }, []);
  useEffect(() => { if (editor) editorRef.current?.showModal(); else editorRef.current?.close(); }, [!!editor]);
  useEffect(() => {
    if (!session) return;
    const duration = Date.parse(session.expiresAt) - Date.now();
    const timer = window.setTimeout(() => { setSession(null); setDashboard(null); setError("관리자 로그인 시간이 끝났습니다. 다시 로그인해 주세요."); }, Math.max(0, duration));
    return () => window.clearTimeout(timer);
  }, [session]);

  async function authenticate(form: HTMLFormElement) {
    const values = new FormData(form);
    const password = String(values.get("password") || "");
    if (!initialized && password !== values.get("confirm")) throw new Error("비밀번호 확인이 일치하지 않습니다.");
    const next = await request<Session>(initialized ? "login" : "setup", { username: String(values.get("username") || ""), password, bootstrapToken: String(values.get("bootstrapToken") || "") });
    form.reset(); setSession(next); setInitialized(true); await load(next.token);
  }
  async function saveEntries(entries: TrainingEntry[]) {
    if (!dashboard) return;
    if (editor?.category === "상담 원칙" && editor.content.length > 700) throw new Error("상담 원칙은 700자 이내로 정리해 주세요. 긴 참고 자료는 다른 분류에 나누어 등록할 수 있습니다.");
    const data = await request<{ training: TrainingStore }>("training.save", { training: { ...dashboard.training, entries } });
    setDashboard(current => current ? { ...current, training: parseTrainingStore(data.training) } : current);
    setNotice("서버에 저장했습니다. 게시된 내용은 다음 상담부터 참고합니다.");
  }
  async function upload(form: HTMLFormElement) {
    const values = new FormData(form), file = values.get("file");
    if (!(file instanceof File)) throw new Error("등록할 자료 파일을 선택해 주세요.");
    try {
      await uploadBankDocument(request, file, { category: String(values.get("category") || "기타"), note: String(values.get("note") || ""), allowConsultation: values.get("allowConsultation") === "on" }, setUploadProgress);
      await load(); form.reset();
      setNotice("원본과 자료실 기록을 보관했습니다. 통합 자료실에서 최신본과 상담 반영 상태를 확인해 주세요.");
    } finally { setUploadProgress(null); }
  }
  async function download(document: StoredDocument) {
    const data = await request<{ name: string; base64: string }>("document.download", { id: document.id });
    const bytes = Uint8Array.from(atob(data.base64), char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes]));
    const anchor = window.document.createElement("a"); anchor.href = url; anchor.download = data.name; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function changeDocument(document: StoredDocument, operation: "trash" | "restore") {
    await request("document.change", { id: document.id, revision: document.revision || document.id, operation }); await load();
    setNotice(operation === "trash" ? "자료를 휴지통으로 옮겼습니다. 필요하면 복원할 수 있습니다." : "자료를 복원했습니다.");
  }
  async function propose() {
    if (operation !== "add" && !targetId) throw new Error("수정할 학습 지식을 선택해 주세요.");
    if (instructionCategory === "상담 원칙" && instruction.length > 700) throw new Error("상담 원칙은 700자 이내로 정리해 주세요.");
    const data = await request<{ state: CoachingState }>("master.propose", { text: instruction, operation, targetId: targetId || undefined, title: instructionTitle || undefined, category: instructionCategory, desiredStatus: "published" });
    setDashboard(current => current ? { ...current, coaching: data.state } : current); setInstruction(""); setNotice("변경안을 만들었습니다. 적용할 내용을 확인해 주세요.");
  }
  async function applyProposal(proposal: CoachingProposal) {
    const data = await request<{ state: CoachingState; training: TrainingStore }>("master.apply", { proposalId: proposal.id, expectedRevision: proposal.expectedRevision ?? proposal.baseRevision ?? proposal.trainingRevision ?? dashboard?.training.revision, confirmed: true });
    setDashboard(current => current ? { ...current, coaching: data.state, training: parseTrainingStore(data.training) } : current); setNotice("마스터 지시를 서버에 적용했습니다. 다음 상담부터 반영됩니다.");
  }
  async function cancelProposal(id: string) {
    const data = await request<{ state: CoachingState }>("master.cancel", { proposalId: id }); setDashboard(current => current ? { ...current, coaching: data.state } : current); setNotice("변경안을 취소했습니다.");
  }
  async function runTest() {
    const response = await fetch(`${usesPublicPages() ? "https://chat.barunfund.kr" : ""}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: testQuestion, history: testHistory, answers: {}, stream: false }), signal: AbortSignal.timeout(65000) });
    const data = await response.json(); if (!response.ok || typeof data.text !== "string") throw new Error(data.error || "상담 답변을 받지 못했습니다.");
    setTestResult(data.text); setTestSource(data.source || "상담 답변"); setTestHistory(history => [...history, { role: "user", text: testQuestion }, { role: "assistant", text: data.text }].slice(-8) as typeof history);
  }

  if (!session) return <main className="master-admin ma-login"><a className="ma-home-link" href={homeHref()}><ArrowLeft size={16} /> 홈페이지로</a><section className="ma-login-card"><div className="ma-brand"><ShieldCheck size={28} /><span>바른자금 <small>관리자</small></span></div><p className="ma-eyebrow">바름이를 더 좋은 상담 파트너로</p><h1>{initialized === false ? "관리자 계정 만들기" : "관리자 로그인"}</h1><p>{initialized === false ? "처음 한 번 서버의 등록 확인 코드로 관리자임을 확인한 뒤, 사용할 아이디와 비밀번호를 정해 주세요." : "자료, 상담 지침, 브리핑을 한곳에서 관리하세요."}</p>{error && <p className="ma-alert error" role="alert">{error}</p>}{initialized === null ? <div className="ma-loading"><p role="status">관리자 서버 연결 상태를 확인합니다.</p>{error && <button className="ma-primary" onClick={() => void perform(async () => { setInitialized(await checkStatus()); })}>연결 다시 확인</button>}</div> : <form onSubmit={event => { event.preventDefault(); const form = event.currentTarget; void perform(() => authenticate(form)); }}><fieldset disabled={busy}>{initialized === false && <label>최초 등록 확인 코드<input type="password" name="bootstrapToken" autoComplete="off" required /><span>서버의 D:\bareunfund\site\.data\admin\setup-code.txt에서 확인해 붙여넣으세요. 최초 등록 후에는 아이디와 비밀번호로 로그인합니다.</span></label>}<label>아이디<input name="username" autoComplete="username" minLength={3} maxLength={64} pattern="[A-Za-z0-9._@-]+" placeholder="영문·숫자 3자 이상" required /></label><label>비밀번호<input name="password" type="password" autoComplete={initialized ? "current-password" : "new-password"} minLength={initialized ? undefined : 12} maxLength={128} required />{!initialized && <span>12자 이상으로 설정해 주세요.</span>}</label>{!initialized && <label>비밀번호 확인<input name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>}<button className="ma-primary" type="submit">{busy ? "확인 중…" : initialized ? "로그인" : "관리자 계정 만들기"}</button></fieldset></form>}<p className="ma-muted">로그인은 최대 2시간 유지됩니다. 새로고침하거나 창을 닫으면 다시 로그인해 주세요.</p></section></main>;

  const training = dashboard?.training || EMPTY_TRAINING;
  const entries = training.entries.filter(entry => `${entry.title} ${entry.content} ${entry.keywords}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const proposals = dashboard?.coaching.proposals.filter(proposal => proposal.status === "pending") || [];
  return <div className="master-admin ma-shell"><a className="skip-link" href="#master-content">본문으로 바로가기</a><aside className="ma-sidebar"><a className="ma-brand" href={homeHref()}><ShieldCheck size={26} /><span>바른자금 <small>관리자</small></span></a><div className="ma-profile"><strong>{session.username}</strong><span>마스터 · 서버 저장소</span></div><nav aria-label="관리자 메뉴">{tabs.map(item => <button key={item.id} className={tab === item.id ? "selected" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => { setTab(item.id); setError(""); setNotice(""); }}><item.icon size={18} />{item.title}</button>)}</nav><a className="ma-home-link" href={homeHref()}><ArrowLeft size={16} /> 홈페이지로</a><button className="ma-logout" disabled={busy} onClick={() => void perform(async () => { await request("logout"); setSession(null); setDashboard(null); setEditor(null); setTestHistory([]); setTestResult(""); })}><LogOut size={17} /> 로그아웃</button></aside><main className="ma-content" id="master-content"><header className="ma-heading"><div><p className="ma-eyebrow">바른자금 관리 공간</p><h1>{tabs.find(item => item.id === tab)?.title}</h1></div><button disabled={busy} className="ma-secondary" onClick={() => void perform(async () => { await load(); setNotice("서버의 최신 자료를 불러왔습니다."); })}>서버 자료 새로고침</button></header>{error && <p className="ma-alert error" role="alert">{error}</p>}{notice && <p className="ma-alert" role="status">{notice}</p>}{!dashboard ? <div className="ma-panel"><p role="status">관리자 자료를 불러오는 중입니다.</p><button disabled={busy} onClick={() => void perform(() => load())}>다시 불러오기</button></div> : <>
      <div className="ma-summary"><span>보관 자료 <strong>{dashboard.documents.length}</strong></span><span>상담 반영 지침 <strong>{training.entries.filter(entry => entry.status === "published").length}</strong></span><span>확인할 변경안 <strong>{proposals.length}</strong></span></div>
      {tab === "master" && <div className="ma-master-grid"><section className="ma-panel"><h2>바름이에게 기준을 알려주세요</h2><p>마스터의 지시를 기록하고 변경안으로 정리합니다. 내용을 확인하고 적용하면 다음 상담부터 참고합니다.</p><div className="ma-message-list" aria-label="마스터 지시 기록">{dashboard.coaching.messages.length ? dashboard.coaching.messages.slice(-30).map((message, index) => <article key={message.id || index} className={`ma-message ${message.role === "user" || message.role === "master" ? "master" : "assistant"}`}><strong>{message.role === "user" || message.role === "master" ? "마스터" : "바름이 관리 도우미"}</strong><p>{message.text}</p><small>{dateText(message.createdAt || message.at)}</small></article>) : <div className="ma-empty"><MessageSquare size={28} /><h3>첫 지시를 남겨 보세요.</h3><p>예: 어려운 약어 대신 쉬운 우리말을 쓰고, 한 번에 한 가지만 질문해.</p></div>}</div><form onSubmit={event => { event.preventDefault(); void perform(propose); }}><fieldset disabled={busy}><div className="ma-form-grid"><label>할 일<select value={operation} onChange={event => { setOperation(event.target.value as typeof operation); setTargetId(""); }}><option value="add">새 기준 추가</option><option value="update">기존 기준 수정</option><option value="archive">상담 반영 중단</option></select></label><label>분류<select value={instructionCategory} onChange={event => setInstructionCategory(event.target.value as TrainingEntry["category"])}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label></div>{operation !== "add" && <label>변경할 지식<select value={targetId} onChange={event => { setTargetId(event.target.value); const item = training.entries.find(entry => entry.id === event.target.value); if (item) { setInstructionTitle(item.title); setInstructionCategory(item.category); } }} required><option value="">선택해 주세요</option>{training.entries.map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select></label>}<label>제목 <span>선택</span><input value={instructionTitle} maxLength={120} onChange={event => setInstructionTitle(event.target.value)} placeholder="예: 쉬운 말로 하나씩 질문하기" /></label><label>마스터 지시<textarea value={instruction} onChange={event => setInstruction(event.target.value)} rows={4} maxLength={instructionCategory === "상담 원칙" ? 700 : 6000} required placeholder={operation === "update" ? "기존 내용 대신 적용할 전체 내용을 적어 주세요." : "예: 같은 질문은 반복하지 말고, 이미 말한 답변을 기억해."} /></label><button className="ma-primary" disabled={busy || !instruction.trim()}>{busy ? "처리 중…" : "지시 보내고 변경안 보기"}</button></fieldset></form><p className="ma-muted">이 대화는 지시 기록과 적용을 위한 관리 기능입니다. 일반적인 질문은 ‘답변 확인’에서 바름이에게 물어보세요.</p></section><aside className="ma-proposals"><section className="ma-panel"><h2>적용 전 확인</h2><p>마스터 지시는 변경안을 확인하고 적용하면 상담에 반영됩니다. 자료실에 올린 최신 자료는 설정에 따라 자동으로 참고합니다.</p>{proposals.length ? proposals.map(proposal => <article className="ma-proposal" key={proposal.id}><span className="ma-tag">{proposal.operation === "archive" ? "반영 중단" : proposal.operation === "update" ? "수정" : "추가"}</span><h3>{proposal.after?.title || proposal.before?.title || "학습 기준 변경"}</h3>{proposal.before && <details><summary>변경 전 내용</summary><p>{proposal.before.content}</p></details>}<h4>적용할 내용</h4><p>{proposal.after?.content || "이 지식을 상담에서 참고하지 않도록 보관합니다."}</p><p className="ma-muted">{proposal.after?.status === "draft" ? "초안으로 보관 · 상담에 미반영" : "다음 상담부터 반영"}</p><div className="ma-actions"><button className="ma-primary" disabled={busy} onClick={() => void perform(() => applyProposal(proposal))}>확인하고 적용</button><button className="ma-secondary" disabled={busy} onClick={() => void perform(() => cancelProposal(proposal.id))}>취소</button></div></article>) : <p className="ma-empty-small">확인을 기다리는 변경안이 없습니다.</p>}</section><section className="ma-panel"><h2>적용 기록</h2>{dashboard.coaching.audit.length ? <ul className="ma-audit">{dashboard.coaching.audit.slice(-10).reverse().map((event, index) => <li key={event.id || index}><strong>{event.action === "applied" || event.action === "apply" ? "변경안 적용" : event.action === "cancelled" || event.action === "cancel" ? "변경안 취소" : "관리 내용 변경"}</strong><span>{event.actor} · {dateText(event.createdAt || event.at)}</span></li>)}</ul> : <p className="ma-muted">변경을 적용하면 이곳에 기록됩니다.</p>}</section></aside></div>}
      {tab === "bank" && <DataBankAdmin request={request} refreshKey={dataRefresh} onChanged={() => { void load().catch(failure => setError(errorText(failure))); }} />}
      {tab === "requests" && <DataRequestPanel request={request} documents={dashboard.documents} refreshKey={dataRefresh} onChanged={() => { void load().catch(failure => setError(errorText(failure))); }} />}
      {tab === "documents" && <><section className="ma-panel"><h2>새 원본 등록</h2><p>원본을 안전하게 보관하고 읽을 수 있는 본문은 통합 자료실에 연결합니다.</p><form onSubmit={event => { event.preventDefault(); const form = event.currentTarget; void perform(() => upload(form)); }}><fieldset disabled={busy}><div className="ma-form-grid"><label>자료 파일 · 최대 25MB<input type="file" name="file" accept={BANK_UPLOAD_ACCEPT} required /></label><label>분류<input name="category" maxLength={100} placeholder="예: 정책자금 안내" /></label></div><label>자료 설명<textarea name="note" rows={3} maxLength={4000} placeholder="자료 출처와 바뀐 내용을 적어 주세요." /></label><label className="bank-checkbox"><input type="checkbox" name="allowConsultation" defaultChecked/><span>읽을 수 있는 최신 본문을 상담에 자동 반영</span></label><p className="ma-muted">민감한 자료나 읽기에 실패한 자료는 검토 필요 상태로 보관합니다.</p><button className="ma-primary"><Upload size={17} /> 서버에 자료 등록</button></fieldset></form><BankUploadStatus progress={uploadProgress}/><p className="ma-muted">기존 자료의 수정본이라면 통합 자료실에서 자료 묶음을 선택해 등록할 수 있습니다.</p><button type="button" disabled={busy} onClick={() => setTab("bank")}>통합 자료실에서 등록</button></section><section className="ma-panel"><div className="ma-section-heading"><h2>{showTrash ? "휴지통" : "보관된 원본"}</h2><button className="ma-secondary" onClick={() => setShowTrash(!showTrash)}>{showTrash ? "보관함 보기" : `휴지통 ${dashboard.trash.length}건`}</button></div><div className="ma-document-list">{(showTrash ? dashboard.trash : dashboard.documents).map(document => <article key={document.id}><FileText size={24} /><div><h3>{document.name}</h3><p>{document.category} · {Math.ceil(document.size / 1024)}KB · {dateText(document.createdAt)}</p>{document.note && <p>{document.note}</p>}</div><div className="ma-actions">{!showTrash && <><button disabled={busy} onClick={() => void perform(() => download(document))}>원본 받기</button><button disabled={busy} onClick={() => { setEditor({ ...freshEntry(), title: document.name.slice(0,120), source: document.name, category: "상담 원칙" }); }}>추가 지침 작성</button></>}<button disabled={busy} onClick={() => void perform(() => changeDocument(document, showTrash ? "restore" : "trash"))}>{showTrash ? "복원" : "휴지통으로"}</button></div></article>)}{!(showTrash ? dashboard.trash : dashboard.documents).length && <p className="ma-empty-small">등록된 자료가 없습니다.</p>}</div></section></>}
      {tab === "knowledge" && <section className="ma-panel"><div className="ma-section-heading"><div><h2>바름이가 참고할 학습 지식</h2><p>게시된 지식만 상담에 반영됩니다. 수정 내용은 서버에 저장합니다.</p></div><button className="ma-primary" onClick={() => setEditor(freshEntry())}><Plus size={17} /> 지식 등록</button></div><label>지식 검색<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="제목·내용·키워드" /></label><div className="ma-knowledge-list">{entries.map(entry => <article key={entry.id}><div><span className="ma-tag">{entry.category}</span><h3>{entry.title}</h3><p>{entry.content.slice(0, 180)}{entry.content.length > 180 ? "…" : ""}</p><small>{entry.source || "출처 미등록"}</small></div><div className="ma-actions"><span className={`ma-state ${entry.status}`}>{entry.status === "published" ? "상담에 반영 중" : "초안"}</span><button disabled={busy} onClick={() => setEditor({ ...entry })}>수정</button><button disabled={busy} onClick={() => void perform(() => saveEntries(training.entries.map(item => item.id === entry.id ? { ...item, status: item.status === "published" ? "draft" : "published", updatedAt: new Date().toISOString() } : item)))}>{entry.status === "published" ? "반영 중단" : "상담에 반영"}</button><button disabled={busy} onClick={() => { setTargetId(entry.id); setOperation("update"); setInstructionTitle(entry.title); setInstructionCategory(entry.category); setInstruction(entry.content); setTab("master"); }}>대화로 수정</button></div></article>)}{!entries.length && <p className="ma-empty-small">등록된 지식이 없거나 검색 결과가 없습니다.</p>}</div><p className="ma-muted">서버 저장 버전 {training.revision} · 상담 원칙은 최근 수정한 게시 항목 8개, 항목당 앞 700자까지 전달됩니다. 자료는 질문에 맞춰 찾아 참고합니다. 인공지능 모델 자체를 재훈련하는 방식은 아닙니다.</p></section>}
      {tab === "test" && <section className="ma-panel ma-test"><h2>실제 상담으로 확인하기</h2><p>저장한 지식이 반영되는지 대표님의 입장에서 질문해 보세요. 실제 상담 사용량과 월 예산에 포함됩니다.</p><form onSubmit={event => { event.preventDefault(); void perform(runTest); }}><label>확인할 질문<textarea rows={4} maxLength={1500} value={testQuestion} onChange={event => setTestQuestion(event.target.value)} required placeholder="예: 운영자금 신청 전에 무엇을 준비해야 하나요?" /></label><div className="ma-actions"><button className="ma-primary" disabled={busy || !testQuestion.trim()}>{busy ? "답변 확인 중…" : "바름이에게 질문"}</button><button type="button" disabled={busy} onClick={() => { setTestHistory([]); setTestResult(""); setTestSource(""); }}>테스트 대화 초기화</button></div></form>{testResult && <article className="ma-test-result" aria-live="polite"><strong>바름이 답변</strong><small>{testSource}</small><p>{testResult}</p></article>}</section>}
      {tab === "briefing" && <BriefingAdmin adminSession={session.token} />}
      {tab === "account" && <section className="ma-panel ma-account"><ShieldCheck size={28} /><h2>관리자 아이디·비밀번호 변경</h2><p>현재 비밀번호를 확인한 뒤 변경합니다. 변경하면 다른 기기의 기존 로그인도 모두 해제됩니다.</p><form onSubmit={event => { event.preventDefault(); const form = event.currentTarget; void perform(async () => { const values = new FormData(form); if (values.get("password") !== values.get("confirm")) throw new Error("새 비밀번호 확인이 일치하지 않습니다."); const next = await request<Session>("account", { currentPassword: values.get("currentPassword"), username: values.get("username"), password: values.get("password") }); setSession(next); form.reset(); setNotice("관리자 계정을 변경했습니다. 다른 기기의 로그인은 해제되었습니다."); }); }}><fieldset disabled={busy}><label>현재 비밀번호<input type="password" name="currentPassword" autoComplete="current-password" required /></label><label>변경할 아이디<input name="username" defaultValue={session.username} autoComplete="username" minLength={3} maxLength={64} pattern="[A-Za-z0-9._@-]+" required /></label><label>새 비밀번호<input type="password" name="password" autoComplete="new-password" minLength={12} maxLength={128} required /><span>12자 이상으로 설정해 주세요.</span></label><label>새 비밀번호 확인<input type="password" name="confirm" autoComplete="new-password" minLength={12} maxLength={128} required /></label><button className="ma-primary">계정 정보 변경</button></fieldset></form></section>}
    </>}<footer className="ma-footer">바른자금 · 관리자 전용 공간 · 로그인 만료 {dateText(session.expiresAt)}</footer></main>
    <dialog className="ma-editor" ref={editorRef} aria-labelledby="ma-editor-title" onCancel={event => { if (busy) event.preventDefault(); else setEditor(null); }} onClose={() => setEditor(null)}>{editor && <form onSubmit={event => { event.preventDefault(); void perform(async () => { const next = { ...editor, updatedAt: new Date().toISOString() }; const exists = training.entries.some(entry => entry.id === next.id); await saveEntries(exists ? training.entries.map(entry => entry.id === next.id ? next : entry) : [next, ...training.entries]); setEditor(null); }); }}><div className="ma-section-heading"><h2 id="ma-editor-title">학습 지식 편집</h2><button type="button" disabled={busy} onClick={() => setEditor(null)} aria-label="학습 지식 편집 닫기">닫기</button></div>{error && <p role="alert" className="ma-alert error">{error}</p>}<fieldset disabled={busy}><label>제목<input value={editor.title} maxLength={120} onChange={event => setEditor({ ...editor, title: event.target.value })} required /></label><div className="ma-form-grid"><label>분류<select value={editor.category} onChange={event => setEditor({ ...editor, category: event.target.value as TrainingEntry["category"] })}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label><label>상담 반영<select value={editor.status} onChange={event => setEditor({ ...editor, status: event.target.value as TrainingEntry["status"] })}><option value="draft">초안으로 보관</option><option value="published">상담에 반영</option></select></label></div><label>학습 내용 · {editor.content.length.toLocaleString()} / {editor.category === "상담 원칙" ? "700" : "6,000"}자<textarea value={editor.content} rows={10} maxLength={editor.category === "상담 원칙" ? 700 : 6000} required onChange={event => setEditor({ ...editor, content: event.target.value })} /></label><label>검색 키워드<input value={editor.keywords} maxLength={500} onChange={event => setEditor({ ...editor, keywords: event.target.value })} placeholder="예: 운영자금, 서류, 신청" /></label><label>출처<input value={editor.source} maxLength={500} onChange={event => setEditor({ ...editor, source: event.target.value })} placeholder="자료명 또는 공식 공고 주소" /></label><button className="ma-primary">{editor.status === "published" ? "서버에 저장하고 상담에 반영" : "서버에 초안 저장"}</button></fieldset></form>}</dialog>
  </div>;
}
