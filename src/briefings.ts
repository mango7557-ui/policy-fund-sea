export type Briefing = { title: string; src: string; body: string; date: string };
export function parseBriefings(value: unknown): Briefing[] {
 if (!Array.isArray(value) || value.length > 200) throw Error('브리핑은 최대 200개까지 불러올 수 있어요.');
 return value.map(item => {
  if (!item || typeof item !== 'object') throw Error('자료 형식을 확인해 주세요.');
  const {title, src = '', body = '', date = ''} = item;
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || typeof body !== 'string' || body.length > 100000 || typeof src !== 'string' || src.length > 12*1024*1024 || typeof date !== 'string') throw Error('제목·본문·사진 형식을 확인해 주세요.');
  if (src && !/^(?:\.\/(?!\/)[^\s]+|https:\/\/[^\s]+|data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/.test(src)) throw Error('사진 주소를 확인해 주세요.');
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date)) throw Error('날짜를 확인해 주세요.');
  return {title:title.trim(),src,body,date};
 });
}
export function findBriefings(cards: Briefing[], query: string) {
 const needle=query.trim().toLocaleLowerCase('ko');
 return cards.map((card,index)=>({card,index})).filter(({card})=>`${card.title} ${card.body} ${card.date}`.toLocaleLowerCase('ko').includes(needle)).sort((a,b)=>b.card.date.localeCompare(a.card.date)||a.index-b.index);
}
export const koreaToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
