"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDownRight, ArrowRight, Banknote, Bell, Building2, Check, CircleHelp, Coins,
  Factory, FileText, Gift, Headphones, Layers, Menu, Repeat2, ShieldCheck, Sparkles, X,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";

const links = [
  ["#consultation", "AI 자금진단"],
  ["#notices", "공고 찾기"],
  ["#how", "이용 방법"],
  ["#plans", "진단 서비스"],
  ["#cases", "상담 사례"],
  ["#success-cases", "성공 사례"],
  ["#partners", "파트너사"],
  ["#faq", "자주 묻는 질문"],
] as const;

const topics = [
  { label: "운영자금", detail: "인건비·원재료비", icon: Banknote, prompt: "운영자금이 필요해요. 어떤 조건부터 확인하면 될까요?" },
  { label: "시설자금", detail: "기계·시설 구입", icon: Factory, prompt: "기계나 설비를 마련할 시설자금을 알아보고 있어요." },
  { label: "대출 재정비", detail: "이자·상환 부담", icon: Repeat2, prompt: "기존 대출의 이자와 상환 부담을 줄일 방법을 알고 싶어요." },
  { label: "아직 고민 중", detail: "가능한 방향 찾기", icon: CircleHelp, prompt: "어떤 자금이 맞을지 아직 모르겠어요. 우리 기업의 상황부터 이야기하고 싶어요." },
] as const;

export function SiteHeader({ onStart }: { onStart: () => void }) {
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    const wide = window.matchMedia("(min-width: 1101px)");
    const closeOnDesktop = () => { if (wide.matches) setOpen(false); };
    wide.addEventListener("change", closeOnDesktop);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      wide.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <header className="bf-header" ref={header}>
      <div className="bf-header-inner">
        <a className="bf-logo" href="#diagnosis" aria-label="바른자금 홈" onClick={() => setOpen(false)}>
          <img src="./bareun-brand.webp" alt="바른자금 BAREUN FUND" width="600" height="200" />
        </a>
        <nav className="bf-desktop-nav" aria-label="주 메뉴">
          {links.map(([href, title]) => <a key={href} href={href}>{title}</a>)}
        </nav>
        <div className="bf-header-actions">
          <a className="bf-ebook-link" href="./ebook.html">경영지원 E-북</a>
          <ThemeToggle />
          <button className="bf-header-start" onClick={() => { setOpen(false); onStart(); }}>무료 진단 <ArrowRight size={15} aria-hidden="true" /></button>
          <button className="bf-menu-toggle" type="button" ref={toggle}
            aria-label={open ? "메뉴 닫기" : "메뉴 열기"} aria-expanded={open} aria-controls="bf-mobile-menu"
            onClick={() => setOpen(!open)}>{open ? <X size={21} /> : <Menu size={21} />}</button>
        </div>
      </div>
      <nav id="bf-mobile-menu" className="bf-mobile-nav" aria-label="모바일 주 메뉴" hidden={!open}>
        {links.map(([href, title]) => <a key={href} href={href} onClick={() => setOpen(false)}>{title}<ArrowRight size={15} aria-hidden="true" /></a>)}
      </nav>
    </header>
  );
}

export function FundingEntry({ onStart, onTopic, busy }: {
  onStart: () => void;
  onTopic: (prompt: string) => void;
  busy: boolean;
}) {
  const [selected, setSelected] = useState(0);
  return (
    <div className="bf-entry">
      <div className="bf-tide" aria-hidden="true" />
      <div className="bf-entry-inner">
        <div className="bf-intro">
          <p className="bf-audience">중소기업 · 소상공인 자금 상담</p>
          <h1>바른 정보로 찾는,<br />우리 기업의 자금 기회</h1>
          <p className="bf-intro-copy">정책자금·지원금·환급금·보증지원 중 어디부터 알아볼까요?<br />바름이와 함께 우리 기업의 조건과 준비할 자료를 살펴보세요.</p>
          <div className="bf-intro-actions">
            <button type="button" onClick={onStart}>직접 질문하기 <ArrowRight size={18} aria-hidden="true" /></button>
            <a href="#funding-services">자금 분야 둘러보기 <ArrowDownRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
        <form className="bf-intake" onSubmit={(event) => { event.preventDefault(); if (!busy) onTopic(topics[selected].prompt); }}>
          <div className="bf-consultant"><img src="./jeongchaegi.svg" width="44" height="44" alt="" /><div><strong>바름이</strong><small>무료 AI 자금 상담</small></div></div>
          <fieldset>
            <legend>어떤 자금이 필요하세요?</legend>
            <div className="bf-topic-grid">
              {topics.map(({ label, detail, icon: Icon }, index) => (
                <label className="bf-topic" key={label}>
                  <input type="radio" name="funding-topic" value={label} checked={index === selected} onChange={() => setSelected(index)} />
                  <span className="bf-topic-face">
                    <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
                    <span className="bf-topic-text"><strong>{label}</strong><small>{detail}</small></span>
                    <span className="bf-topic-check"><Check size={9} strokeWidth={3.5} aria-hidden="true" /></span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <button className="bf-topic-submit" type="submit" disabled={busy}>
            {busy ? "상담 답변을 작성하고 있어요" : "이 주제로 상담 시작"} <ArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
      </div>
      <div className="bf-credentials">
        <p><strong>프라임경영기술(주)</strong><span>중소벤처기업부 등록 중소기업상담회사 제2022-651호</span></p>
      </div>
    </div>
  );
}

const fundingServices = [
  { title: "정책자금", icon: Coins, description: "인건비·재료비 같은 운영비와 설비 투자에 쓸 자금의 용도를 정리하세요.", action: "자금 용도 살펴보기", href: "#funding-heading" },
  { title: "지원금", icon: Gift, description: "고용, 사업화, 연구개발 등 관심 있는 지원사업의 대상과 접수 기간을 확인하세요.", action: "검증된 공고 찾기", href: "#notices" },
  { title: "환급금", icon: Repeat2, description: "국세 환급은 홈택스에서 본인 인증 후 환급 대상과 처리 현황을 확인하세요.", action: "홈택스로 이동", href: "https://www.hometax.go.kr/" },
  { title: "보증지원", icon: ShieldCheck, description: "보증을 알아볼 때 확인할 요건과 준비할 서류를 바름이에게 물어보세요.", action: "보증 상담 시작", prompt: "보증지원을 알아보고 있어요. 먼저 확인할 요건과 준비할 서류가 무엇인가요?" },
] as const;

const strengths = [
  { title: "AI 맞춤진단", icon: Sparkles, detail: "바름이가 자금 용도를 듣고, 바른자금 진단 기준으로 살펴본 이유를 설명해요." },
  { title: "통합검색", icon: Layers, detail: "운영자가 원문을 확인한 공고를 지역과 업종으로 좁혀 볼 수 있어요." },
  { title: "기업 맞춤형 안내", icon: Building2, detail: "기업 형태와 성장 단계, 입력한 매출과 사업장 상황을 진단에 반영해요." },
  { title: "신청 일정과 알림", icon: Bell, detail: "공고에서 접수 마감일을 확인하고 회원 보관함에 일정을 기록해요. 자동 알림은 준비 중이에요." },
  { title: "쉬운 보고서", icon: FileText, detail: "상담 내용을 바탕으로 자금 방향과 준비할 자료를 한눈에 확인해요." },
  { title: "전문가 상담 연결", icon: Headphones, detail: "실행 지원이 필요하면 파트너의 상담 범위와 비용을 확인하고 보고서 공유에 동의할 수 있어요." },
] as const;

export function FundingOverview({ onAsk, busy }: { onAsk: (prompt: string) => void; busy: boolean }) {
  return <>
    <section className="brand-services section-shell" id="funding-services" aria-labelledby="brand-services-title">
      <div className="section-heading">
        <h2 id="brand-services-title">어떤 자금을 찾고 계세요?</h2>
        <p>자금의 종류에 따라 확인할 조건과 신청 경로가 달라요.</p>
      </div>
      <div className="brand-services-grid bf-services">
        {fundingServices.map(service => <article key={service.title}>
          <service.icon size={26} aria-hidden="true" />
          <h3>{service.title}</h3>
          <p>{service.description}</p>
          {"href" in service
            ? <a href={service.href}>{service.action} <ArrowRight size={15} aria-hidden="true" /></a>
            : <button type="button" disabled={busy} onClick={() => onAsk(service.prompt)}>{service.action} <ArrowRight size={15} aria-hidden="true" /></button>}
        </article>)}
      </div>
    </section>
    <section className="how-section section-shell bf-strengths" id="how" aria-labelledby="bf-how-heading">
      <div className="section-heading">
        <h2 id="bf-how-heading">바른자금 이용 방법</h2>
        <p>기업정보를 입력하면 검토할 자금과 준비 순서를 함께 살펴봐요.<br />필요할 때 보고서를 보관하거나 전문가 상담을 신청할 수 있어요.</p>
        <a className="bf-poster-link" href="./bareun-service-guide.webp">서비스 안내 이미지 보기 <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
      <div className="bf-strength-grid">
        {strengths.map(({ title, icon: Icon, detail }) => <article key={title}>
          <Icon size={24} aria-hidden="true" />
          <h3>{title}</h3>
          <p>{detail}</p>
        </article>)}
      </div>
    </section>
  </>;
}
