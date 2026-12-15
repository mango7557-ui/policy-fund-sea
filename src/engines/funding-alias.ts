import { koreaDate, safeOfficialLink } from "./notices";

/** Supply official notices from the existing source/review pipeline, never model-invented products. */
export type FundingAliasNotice = {
  id: string;
  title: string;
  institution: string;
  source_url: string;
  summary: string;
  status: "pending" | "verified" | "closed" | "rejected";
  revision: number;
  verified_at: string | null;
  starts_on: string | null;
  ends_on: string | null;
};

export type FundingAliasCandidate = {
  id: string;
  officialName: string;
  institution: string;
  sourceUrl: string;
  checkedAt: string | null;
  revision: number;
  nameMatch: "exact" | "related";
  /** Date/source state only. OPEN never means eligibility, available budget, or approval. */
  availability: "OPEN" | "CLOSED" | "UPCOMING" | "SOURCE_UNKNOWN";
  requiresConfirmation: true;
  reason: string;
};

export type FundingAliasResult = {
  /** Original wording is retained for customer explanation, not as an official product name. */
  query: string;
  state: "EMPTY" | "EXACT_NAME" | "NEED_CONFIRMATION" | "NO_MATCH";
  message: string;
  clarificationQuestion: string | null;
  matchedTerms: string[];
  candidates: FundingAliasCandidate[];
};

export type FundingAliasOptions = {
  today?: string;
  maxCandidates?: number;
  /** A conservative search-display cutoff; the notice rule engine still owns source freshness. */
  maxVerificationAgeDays?: number;
};

// These are search hints, not a dictionary equating colloquial labels with official products.
const searchHints = [
  { labels: ["성장독려자금", "성장독려"], terms: ["성장", "사업확장", "스케일업"] },
  { labels: ["창업지원대출", "창업자금대출"], terms: ["창업"] },
  { labels: ["시설투자대출", "설비구입대출"], terms: ["시설", "설비"] },
  { labels: ["운전자금대출"], terms: ["운전", "경영안정"] },
] as const;

const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[^\p{L}\p{N}]/gu, "");
const genericWords = new Set(["자금", "대출", "지원", "지원금", "정책자금", "지원사업", "공고", "알려줘", "알려주세요", "궁금해요", "뭔가요", "무엇인가요", "있나요", "찾아주세요"]);

function dateValue(value: string | null): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}

function verificationDate(value: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dateValue(value) === null ? null : value;
  // Require a timezone for timestamps so browser/server locales cannot change freshness.
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || dateValue(value.slice(0, 10)) === null) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? koreaDate(date) : null;
}

function availability(notice: FundingAliasNotice, today: string, maxAge: number): FundingAliasCandidate["availability"] {
  if (notice.status === "closed") return "CLOSED";
  const verified = dateValue(verificationDate(notice.verified_at));
  const current = dateValue(today)!;
  if (notice.status !== "verified" || verified === null || verified > current) return "SOURCE_UNKNOWN";
  const start = dateValue(notice.starts_on);
  const end = dateValue(notice.ends_on);
  if ((notice.starts_on && start === null) || (notice.ends_on && end === null) || (start !== null && end !== null && start > end)) return "SOURCE_UNKNOWN";
  if (start === null && end === null) return "SOURCE_UNKNOWN";
  if (end !== null && end < current) return "CLOSED";
  if ((current - verified) / 86400000 > maxAge) return "SOURCE_UNKNOWN";
  if (start !== null && start > current) return "UPCOMING";
  return "OPEN";
}

/** Find clarification candidates only. This function never calculates eligibility, rates, or limits. */
export function resolveFundingAlias(
  query: string,
  notices: readonly FundingAliasNotice[],
  options: FundingAliasOptions = {},
): FundingAliasResult {
  const today = options.today ?? koreaDate();
  const maxAge = options.maxVerificationAgeDays ?? 1;
  const limit = options.maxCandidates ?? 5;
  if (dateValue(today) === null || !Number.isFinite(maxAge) || maxAge < 0 || !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new Error("공고 확인 기준일과 후보 검색 설정을 확인해 주세요.");
  }

  const normalized = normalize(query);
  const empty: FundingAliasResult = { query, state: "EMPTY", message: "찾으시는 자금 이름이나 목적을 입력해 주세요.", clarificationQuestion: null, matchedTerms: [], candidates: [] };
  if (!normalized) return empty;

  const hints = searchHints.filter(hint => hint.labels.some(label => normalized.includes(normalize(label))));
  const words = query.normalize("NFKC").split(/[^\p{L}\p{N}]+/u).map(normalize)
    .filter(word => word.length >= 2 && !genericWords.has(word));
  const terms = [...new Set(hints.length ? hints.flatMap(hint => [...hint.terms]) : words)];
  const candidates: (FundingAliasCandidate & { score: number })[] = [];
  const matchedTerms = new Set<string>();

  // A newer revision must supersede an old open record, including rejected/closed revisions.
  const latest = new Map<string, FundingAliasNotice>();
  const conflicts = new Set<string>();
  const rejected = new Set<string>();
  const signature = (notice: FundingAliasNotice) => JSON.stringify([
    notice.title, notice.institution, notice.source_url, notice.summary, notice.status,
    notice.verified_at, notice.starts_on, notice.ends_on,
  ]);
  for (const notice of notices) {
    const prior = latest.get(notice.id);
    if (!prior || notice.revision > prior.revision) {
      latest.set(notice.id, notice); conflicts.delete(notice.id); rejected.delete(notice.id);
      if (notice.status === "rejected") rejected.add(notice.id);
    } else if (notice.revision === prior.revision) {
      if (signature(notice) !== signature(prior)) conflicts.add(notice.id);
      if (notice.status === "rejected") rejected.add(notice.id);
    }
  }
  for (const notice of latest.values()) {
    const sourceUrl = safeOfficialLink(notice.source_url);
    if (!notice.id.trim() || !notice.title.trim() || !notice.institution.trim() || !sourceUrl || rejected.has(notice.id)) continue;
    const title = normalize(notice.title);
    const summary = normalize(notice.summary);
    // A recognized colloquial expression can never confirm an official identity by itself.
    const exact = hints.length === 0 && title === normalized;
    const titleTerms = terms.filter(term => title.includes(term));
    const summaryTerms = terms.filter(term => summary.includes(term));
    const found = [...new Set([...titleTerms, ...summaryTerms])];
    if (!exact && found.length === 0) continue;
    found.forEach(term => matchedTerms.add(term));
    candidates.push({
      id: notice.id, officialName: notice.title, institution: notice.institution,
      sourceUrl, checkedAt: verificationDate(notice.verified_at) ? notice.verified_at : null, revision: notice.revision,
      nameMatch: exact ? "exact" : "related", availability: conflicts.has(notice.id) ? "SOURCE_UNKNOWN" : availability(notice, today, maxAge),
      requiresConfirmation: true,
      reason: exact ? "공고 제목과 이름이 일치합니다. 최신 접수 상태와 기업별 조건은 별도로 확인해야 합니다."
        : "검색한 표현과 관련된 목적의 공고 후보입니다. 같은 상품인지와 기업별 조건은 확인되지 않았습니다.",
      score: exact ? 1000 : titleTerms.length * 10 + summaryTerms.length,
    });
  }
  const selected = candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit)
    .map(({ score: _score, ...candidate }) => candidate);
  const exact = selected.some(candidate => candidate.nameMatch === "exact");
  return {
    query,
    state: !selected.length ? "NO_MATCH" : exact ? "EXACT_NAME" : "NEED_CONFIRMATION",
    message: !selected.length ? "해당 명칭의 공식 공고를 확인하지 못했습니다. 자금 목적이나 원문을 확인해 주세요."
      : exact ? "공고 제목이 일치하는 후보를 찾았습니다. 신청 가능 여부와 금액을 확정한 결과는 아닙니다."
        : "해당 명칭과 일치하는 공식 공고를 확인하지 못했습니다. 유사한 목적의 지원사업 후보를 안내합니다.",
    clarificationQuestion: exact ? "이 공고를 찾으셨나요? 현재 접수 상태와 업종·업력 등 신청 조건을 확인해 주세요."
      : "찾으시는 자금의 용도와 안내받은 기관 또는 공식 공고 링크를 알려주시겠어요?",
    matchedTerms: [...matchedTerms], candidates: selected,
  };
}
