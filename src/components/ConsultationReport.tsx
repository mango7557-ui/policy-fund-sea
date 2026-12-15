"use client";
import { MemberReports } from "./MemberReports";
import { useEffect, useRef, useState } from "react";
import { Answers } from "../engines/document-advisor";
import { createConsultationReport, ConsultationReport as Report, ReportMessage, reportText } from "../engines/consultation-report";
import { growthFields } from "../engines/growth-diagnosis";
import { fieldsFor } from "../engines/business-branches";
import { outcomeStates, redesignFunding, type FundingOutcome } from "../engines/funding-outcome";
import {compareFunding} from "../engines/funding-combinations";
import {FundingStrategyEditor} from "./FundingStrategyEditor";
import {BarunScoreEditor} from "./BarunScoreEditor";
import {calculateBarunScore} from "../engines/barun-score";
import {AutomaticScoreEditor,AutomaticScoreSummary} from "./AutomaticScoreEditor";
import {ExtendedAssessmentEditor,ExtendedAssessmentSummary} from "./ExtendedAssessmentEditor";
import type { RepresentativeRiskAssessment } from "../engines/representative-risk";

export function ConsultationReport({ answers, messages, busy, onRecheck, responsibilityRisk }: { answers: Answers; messages: ReportMessage[]; busy: boolean; onRecheck: (report: Report) => void; responsibilityRisk?: RepresentativeRiskAssessment }) {
  const [report, setReport] = useState<Report | null>(null);
  const recommendationHold=Boolean(report&&(report.diagnosis.structure||report.diagnosis.status==="현재 곤란"||report.automaticScore?.result.hold||report.extendedAssessment?.result.gates.length));
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (report) dialog.current?.showModal(); }, [report]);
  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([reportText(report)], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "바른자금-상담보고서-" + report.createdAt.slice(0, 10) + ".txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <>
    <button className="save-button" type="button" disabled={busy || (!messages.some(m => m.role === "user") && !Object.keys(answers).length && !responsibilityRisk)} onClick={() => setReport(createConsultationReport(answers, messages, responsibilityRisk))}>
      상담 보고서 자동 생성
    </button>
    <MemberReports report={report} onOpen={setReport} />
    <dialog className="consultation-report-dialog" ref={dialog} onClose={() => setReport(null)} aria-labelledby="consultation-report-title">
      {report && <>
        <MemberReports report={report} onOpen={setReport} /><div className="report-actions"><button type="button" disabled={busy} onClick={() => { if (window.confirm("지금 열린 상담을 마치고 이 보고서의 기업·사업장 정보로 새 진단을 시작할까요?")) { dialog.current?.close(); onRecheck(report); } }}>이 기업 다시 진단</button><button type="button" onClick={() => window.print()}>인쇄 · PDF 저장</button><button type="button" onClick={download}>보고서 내려받기</button><button type="button" onClick={() => dialog.current?.close()}>닫기</button></div>
        <article>
          <AutomaticScoreEditor key={"auto-"+report.id} initial={report.automaticScore} onSave={automaticScore=>setReport({...report,lineageId:report.lineageId||report.id,id:crypto.randomUUID(),createdAt:new Date().toISOString(),automaticScore})}/>
          {report.automaticScore&&<AutomaticScoreSummary assessment={report.automaticScore}/>}
          <ExtendedAssessmentEditor key={"extended-"+report.id} base={report.automaticScore} initial={report.extendedAssessment} company={report.profile?.tradeName} onSave={extendedAssessment=>setReport({...report,lineageId:report.lineageId||report.id,id:crypto.randomUUID(),createdAt:new Date().toISOString(),extendedAssessment})}/>
          {report.extendedAssessment&&<ExtendedAssessmentSummary assessment={report.extendedAssessment}/>}
          <BarunScoreEditor key={"score-"+report.id} initial={report.score} hold={report.diagnosis.structure||report.diagnosis.status==="현재 곤란"} onSave={score=>setReport({...report,lineageId:report.lineageId||report.id,id:crypto.randomUUID(),createdAt:new Date().toISOString(),score})}/>
          {report.score&&<section><h3>바른포트 입력 영역점수</h3><p>{calculateBarunScore(report.score,report.diagnosis.structure||report.diagnosis.status==="현재 곤란").points}점 / 확인 영역 배점 {calculateBarunScore(report.score,false).available}점 · 전체 100점 기준</p><p>{calculateBarunScore(report.score,report.diagnosis.structure||report.diagnosis.status==="현재 곤란").status}</p><p>{report.score.evidence} · 자료 기준일 {report.score.asOf}</p><p>{calculateBarunScore(report.score,false).note}</p></section>}
          <FundingStrategyEditor key={report.id} initial={report.strategy} blocked={recommendationHold} onSave={strategy=>setReport({...report,lineageId:report.lineageId||report.id,id:crypto.randomUUID(),createdAt:new Date().toISOString(),strategy})}/>
          {report.strategy&&!recommendationHold&&<section><h3>입력 후보별 자금 비교</h3>{compareFunding(report.strategy).map((r,i)=><div key={i}><h4>비교안 {i+1}</h4><p>{r.allocations.map(a=>a.institution+" "+a.amount.toLocaleString("ko-KR",{maximumFractionDigits:2})+"만원").join(" + ")}</p><p>부족액 {r.gap.toFixed(2)}만원 · 보수적 총비용 {r.cost.toFixed(2)}만원 · 초기 월 상환부담 {r.monthly.toFixed(2)}만원</p></div>)}{!compareFunding(report.strategy).length&&<p>검토 가능한 후보가 없습니다. 예산·접수상태·상환여력을 다시 확인하세요.</p>}<p>계산에 사용한 입력 후보의 조건입니다.</p><ul>{report.strategy.candidates.map(c=><li key={c.id}>{c.institution} · {c.source} · {c.checkedOn} · {c.available?"비교 포함":"비교 제외"}</li>)}</ul></section>}
          <details className="report-actions"><summary>신청 결과 기록 · 대안 재점검</summary><form key={report.id} onSubmit={e=>{
            e.preventDefault();
            const f=new FormData(e.currentTarget);
            const outcome:FundingOutcome={id:crypto.randomUUID(),state:String(f.get("state")) as FundingOutcome["state"],institution:String(f.get("institution")),target:Number(f.get("target")),approved:Number(f.get("approved")),reason:String(f.get("reason")),satisfaction:String(f.get("satisfaction")),recordedAt:new Date().toISOString()};
            redesignFunding(outcome);
            setReport({...report,lineageId:report.lineageId||report.id,id:crypto.randomUUID(),createdAt:new Date().toISOString(),outcome});
          }}>
            <label>진행 상태<select name="state" defaultValue={report.outcome?.state}>{outcomeStates.map(s=><option key={s}>{s}</option>)}</select></label>
            <label>기관<input name="institution" maxLength={100} required defaultValue={report.outcome?.institution}/></label>
            <label>목표금액 (만원)<input type="number" name="target" min="0" max="1000000000" required defaultValue={report.outcome?.target}/></label>
            <label>이번 기관 승인액 (만원)<input type="number" name="approved" min="0" max="1000000000" required defaultValue={report.outcome?.approved??0}/></label>
            <label>기관 안내 사유·요청자료<input name="reason" maxLength={1000} defaultValue={report.outcome?.reason}/></label>
            <label>서비스 만족도<select name="satisfaction" defaultValue={report.outcome?.satisfaction||"미응답"}>{["미응답","만족","보통","불만"].map(s=><option key={s}>{s}</option>)}</select></label>
            <p>결과를 반영한 새 보고서 사본을 만듭니다. 회원 보관함의 ‘현재 보고서 보관’으로 저장하세요.</p><button type="submit">결과 반영하고 부족액 계산</button>
          </form></details>
          {report.outcome && <section><h3>기관 진행 결과</h3><p>{report.outcome.institution} · {report.outcome.state}</p><p>목표 {report.outcome.target.toLocaleString()}만원 · 확인 승인액 {redesignFunding(report.outcome).confirmed.toLocaleString()}만원 · 부족액 {redesignFunding(report.outcome).gap.toLocaleString()}만원</p><p>{redesignFunding(report.outcome).action}</p><p>사유 · {report.outcome.reason||"미입력"} / 만족도 · {report.outcome.satisfaction}</p>{redesignFunding(report.outcome).expertReview&&<p>전문가 후속 확인이 필요합니다.</p>}<p>이 계산은 이번 기관의 입력 결과만 반영합니다. 다른 확정자금과 상환부담을 함께 확인하세요.</p></section>}
          <p>{report.barunPort ? "바른자금 · BARUN PORT" : "바른자금 · 사전 상담 보고서"}</p>
          <h2 id="consultation-report-title">{report.title}</h2>
          <p>{new Date(report.createdAt).toLocaleString("ko-KR")}</p>
          <p>{report.disclaimer}</p>
          {report.responsibilityRisk && <section><h3>대표자 책임·경영위험 사전 확인</h3><p>{report.responsibilityRisk.disclaimer}</p><p>기준일 {report.responsibilityRisk.assessedAt} · {report.responsibilityRisk.statusLabel} · 규칙 {report.responsibilityRisk.ruleVersion}</p>
            {report.responsibilityRisk.taxAssessments.map(tax => <section key={tax.taxId}><h4>{tax.jurisdiction === "NATIONAL" ? "국세" : "지방세"} · 입력 조건의 간편 계산</h4><p>해당 세목 기준일: {tax.legalReferenceDate || "자료 확인 필요"}</p><dl><dt>입력 그룹 지분비율</dt><dd>{tax.shareRatioPct === null ? "계산 보류" : `${tax.shareRatioPct}%`}</dd><dt>법인재산 충당 후 부족액</dt><dd>{tax.shortfallKrw === null ? "자료 확인 필요" : `${tax.shortfallKrw.toLocaleString("ko-KR")}원`}</dd><dt>조건부 추정 납세한도</dt><dd>{tax.estimatedLimitKrw === null ? "자료 확인 필요" : `${tax.estimatedLimitKrw.toLocaleString("ko-KR")}원`}</dd></dl><p>지분 요건과 개인책임 확정은 다르며, 실질 요건과 증빙 확인이 필요합니다.</p></section>)}
            <ul>{report.responsibilityRisk.findings.map((item, index) => <li key={item.ruleId + index}><strong>{item.title}</strong> · {item.detail}<p>다음 확인: {item.action}</p></li>)}</ul>{report.responsibilityRisk.hasUnresolvedItems && <p>미확인 항목이 남아 있습니다. 책임 확정이나 면책 결과가 아닙니다.</p>}<details><summary>책임 진단의 공식 근거</summary><ul>{report.responsibilityRisk.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a><p>{source.note}</p></li>)}</ul></details></section>}
          {report.barunPort ? <>
            <dl className="barunport-highlights">{report.barunPort.highlights.map(r => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>
            {report.barunPort.sections.map((s, i) => <section className="barunport-section" key={s.title}>
              <h3>{i + 1}. {s.title}</h3>
              {s.text && <p>{s.text}</p>}
              {s.rows && <dl>{s.rows.map(r => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>}
              {s.items && <ul>{s.items.map(item => <li key={item}>{item}</li>)}</ul>}
            </section>)}
          </> : <>
            <h3>진단 요약</h3><strong>{report.diagnosis.status}</strong><p>{report.diagnosis.direction}</p>
            <h3>판단 근거</h3><ul>{report.diagnosis.reasons.map(r => <li key={r}>{r}</li>)}</ul>
          </>}
          <h3>확인한 기업정보</h3>
          {report.facts.length ? <dl>{report.facts.map(f => <div key={f.question}><dt>{f.question}</dt><dd>{f.answer}</dd></div>)}</dl> : <p>아직 확인된 기본 진단 항목이 없습니다.</p>}
          {Object.keys(report.branchInputs || {}).length > 0 && <dl>{fieldsFor(report.branchInputs).filter(f => report.branchInputs[f.key]).map(f => <div key={f.key}><dt>{f.label}</dt><dd>{report.branchInputs[f.key]}</dd></div>)}</dl>}
          {!report.barunPort && <><h3>추가로 확인할 사항</h3><ul>{[...report.diagnosis.missing, ...(report.diagnosis.branch?.missing || [])].map((r, i) => <li key={i}>{r}</li>)}</ul>
          <h3>다음 행동</h3><p>{report.diagnosis.action}</p></>}
          {report.fundingPlan&&<section><h3>3년 자금수요 계획</h3><p>총 수요 {report.fundingPlan.result.total.toLocaleString("ko-KR")}만원 · 내부·확정 자금 {report.fundingPlan.result.available.toLocaleString("ko-KR")}만원 · 외부조달 필요액 {report.fundingPlan.result.external.toLocaleString("ko-KR")}만원</p><p>고객의 계획값으로 계산한 수요이며 실제 승인 한도가 아닙니다. 계산일 {report.fundingPlan.calculatedAt.slice(0,10)}</p><p>사업화 단계 · {report.fundingPlan.stage||"미입력"} / 증빙 · {report.fundingPlan.evidence==="available"?"보유한다고 입력함 · 검증 필요":"자료 확인 필요"}</p></section>}
          {report.fundingPlan?.assessment && <section><h3>성장·사업화 및 상환계획</h3><p>{report.fundingPlan.assessment.status} · {report.fundingPlan.assessment.confidence}</p><dl>{growthFields.filter(f=>report.fundingPlan?.growth?.[f.key]).map(f=><div key={f.key}><dt>{f.label}</dt><dd>{report.fundingPlan!.growth![f.key]}</dd></div>)}</dl>{report.fundingPlan.assessment.warnings.map(w=><p key={w}>{w}</p>)}{report.fundingPlan.assessment.cashSurplus!==null && <p>연간 상환 후 현금흐름: {report.fundingPlan.assessment.cashSurplus.toLocaleString('ko-KR')}만원</p>}<p>추가 확인: {report.fundingPlan.assessment.missing.join(' · ') || '입력 항목 외에 증빙 대조가 필요합니다.'}</p><p>{report.fundingPlan.assessment.note}</p></section>}
          {report.diagnosis.branch && <><ul>{report.diagnosis.branch.routes.map(r => <li key={r}>{r}</li>)}</ul><p>{report.diagnosis.branch.notice}</p></>}
          <h3>상담 기록</h3>{report.messages.map((m,i) => <section key={i}><strong>{m.role === "user" ? "대표님" : "바름이"} · {m.time}</strong><p>{m.text}</p>{m.source && <small>출처 · {m.source}</small>}</section>)}
          <p>자료 기준 · {report.diagnosis.referenceDate} / {report.diagnosis.source}</p>
          {report.trace&&<p>진단 규칙 · {report.trace.rulesVersion} / {report.trace.evidenceStatus} / 생성 당시 검토 · {report.trace.expertStatus}. 이후 검토 결과는 회원 보관함에서 별도로 확인합니다.</p>}
        </article>
      </>}
    </dialog>
  </>;
}

