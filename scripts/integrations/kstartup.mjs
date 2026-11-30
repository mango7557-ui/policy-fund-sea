import { createHash } from 'node:crypto';
const plain = (value, max = 2000) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
function date(value) {
  const s = String(value ?? '').replaceAll('-', '');
  if (!/^\d{8}$/.test(s)) return null;
  const iso = `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`;
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === iso ? iso : null;
}
export function normalizeKstartup(item) {
  if (!item || typeof item !== 'object') throw Error('Invalid record');
  const id = plain(item.pbanc_sn, 100), title = plain(item.biz_pbanc_nm, 300);
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || !title) throw Error('Missing notice identity');
  // Always link to the official notice, not the arbitrary application URL in the feed.
  const source_url = `https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?pbancSn=${encodeURIComponent(id)}&schM=view`;
  const institution = plain(item.sprv_inst || item.pbanc_ntrp_nm || '창업진흥원', 150);
  const summary = [item.biz_pbanc_ctnt, item.support_ctnt, `신청대상: ${plain(item.aply_trgt_ctnt)}`, `창업기간: ${plain(item.biz_enyy)}`, `지원분야: ${plain(item.supt_biz_clsfc)}`, `지역: ${plain(item.supt_regin)}`, `모집진행: ${plain(item.rcrt_prgs_yn)}`].map(v=>plain(v,2500)).filter(Boolean).join('\n').slice(0,8500);
  const starts_on = date(item.pbanc_rcpt_bgng_dt), ends_on = date(item.pbanc_rcpt_end_dt);
  const source_fingerprint = createHash('sha256').update(JSON.stringify(item, Object.keys(item).sort())).digest('hex');
  return {source_key:`kstartup:${id}`,title,institution,source_url,summary,starts_on,ends_on,regions:[],sectors:[],source_fingerprint};
}
export function parseKstartup(body) {
  if (!body || !Array.isArray(body.data) || !Number.isInteger(body.currentCount) || body.currentCount !== body.data.length) throw Error('Unexpected K-Startup response');
  return body.data.map(normalizeKstartup);
}
