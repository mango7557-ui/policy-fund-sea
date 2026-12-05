"use client";
import { useEffect, useState } from "react";
import type { TrainingEntry } from "../engines/training";
type Source = { id: string; name: string; sha256: string; blocks: number; pageCount: number | null; status: string; ocrPending: number[]; application?: {summary:string; application:string; remaining:string; evidence:string[]} };
type Result = { source: Source; total: number; page: number; blocks: { location: string; text: string; method: string; confidence?: number }[] };
export function ReferenceCorpus({ token, connected, onDraft }: { token: string; connected: boolean; onDraft: (entry: TrainingEntry) => void }) {
  const [sources, setSources] = useState<Source[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [id, setId] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setSources([]); setResult(null); setMissing([]); setId(""); setError("");
    if (!connected) return;
    const controller = new AbortController();
    fetch('/api/admin/references', { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal, cache:'no-store' }).then(async response => {
      const body = await response.json(); if (!response.ok) throw Error(body.error);
      if (!controller.signal.aborted) { setSources(body.documents); setMissing(body.missing); if (!body.available) setError('서버에 원본 색인을 설치해야 합니다.'); }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [token, connected]);
  useEffect(() => {
    setResult(null); if (!connected || !id) return;
    const controller = new AbortController(); setLoading(true); setError("");
    const timer = setTimeout(() => {
      fetch('/api/admin/references?' + new URLSearchParams({id,q:query,page:String(page)}), {headers:{Authorization:'Bearer '+token},signal:controller.signal,cache:'no-store'}).then(async response => {
        const body = await response.json(); if (!response.ok) throw Error(body.error);
        if (!controller.signal.aborted) setResult(body);
      }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id, query, page, token, connected]);
  return <section className="admin-panel"><h2>추가설계·업로드 원문 통합 검색</h2>
    <p>원문 전체를 출처 위치와 함께 찾습니다. 설계 요구사항은 실제 운영 완료나 최신 정책으로 자동 게시되지 않습니다.</p>
    {!connected ? <p>연결·백업에서 비공개 서버에 인증한 후 이용할 수 있습니다.</p> : <>
      <p>원본 {sources.length}개 · {sources.reduce((sum,s)=>sum+s.blocks,0).toLocaleString()}개 추출 단위</p>
      {missing.length > 0 && <p>원본 확인 필요: {missing.join(' · ')}</p>}
      <div className="admin-toolbar"><label>자료 선택<select value={id} onChange={e=>{setId(e.target.value);setPage(0);}}><option value="">자료를 선택해 주세요</option>{sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>원문 내용 검색<input maxLength={200} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} /></label></div>
      {loading && <p role="status">검색 중…</p>}{error && <p role="alert">{error}</p>}
      {result?.source.application && <dl>
        <dt>자료 내용</dt><dd>{result.source.application.summary}</dd>
        <dt>서비스에 반영한 부분</dt><dd>{result.source.application.application}</dd>
        <dt>확인할 부분</dt><dd>{result.source.application.remaining}</dd>
        <dt>구현 근거</dt><dd>{result.source.application.evidence.join(' · ')}</dd>
      </dl>}
      {result && <><p>{result.total}건 · SHA-256 {result.source.sha256} · {result.source.status === 'visually-reviewed' ? '이미지 검토' : result.source.ocrPending.length ? `문자인식 미완료 ${result.source.ocrPending.length}쪽` : '원문 색인'}</p>
        {result.blocks.map(b=><details key={b.location}><summary>{b.location} · {b.method === 'visual-review' ? '이미지 내용 요약' : b.method === 'ocr-unverified' ? '문자인식 결과 · 원본 대조 필요' : '원문 추출'}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{b.text}</pre>{b.method !== 'visual-review' && <button className="admin-secondary" onClick={()=>onDraft({id:crypto.randomUUID(),title:result.source.name+' · '+b.location,content:b.text.slice(0,6000),keywords:'',category:'정책자금',status:'draft',source:result.source.name+' / '+b.location+' / '+result.source.sha256,updatedAt:new Date().toISOString()})}>검토할 학습 초안으로 복사</button>}{b.text.length>6000 && <p>초안에는 앞 6,000자만 복사됩니다. 위 원문은 전체입니다.</p>}</details>)}
        <div className="admin-table-footer"><button disabled={!page || loading} onClick={()=>setPage(page-1)}>이전</button><span>{page+1} / {Math.max(1,Math.ceil(result.total/20))}</span><button disabled={(page+1)*20>=result.total || loading} onClick={()=>setPage(page+1)}>다음</button></div>
      </>}
    </>}
  </section>;
}
