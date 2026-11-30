import type { CompanyProfile } from './company-profile';
export function registrationCandidates(text:string):CompanyProfile {
  const normalized=text.replace(/\r/g,'');
  const result:CompanyProfile={};
  const number=normalized.match(/(?:등록\s*번호|사업자\s*등록\s*번호)\s*[:：]?\s*(\d{3}\s*-\s*\d{2}\s*-\s*\d{5})/);
  if(number)result.registrationNo=number[1].replace(/\s/g,'');
  const title=normalized.match(/(?:상\s*호|법\s*인\s*명)\s*(?:\([^\n)]*\))?\s*[:：]\s*([^\n]+)/);
  if(title)result.tradeName=title[1].trim().slice(0,120);
  const opened=normalized.match(/개\s*업\s*(?:연\s*월\s*일|일)\s*[:：]?\s*(\d{4})\s*[년.-]\s*(\d{1,2})\s*[월.-]\s*(\d{1,2})/);
  if(opened){const iso=`${opened[1]}-${opened[2].padStart(2,'0')}-${opened[3].padStart(2,'0')}`;const date=new Date(iso+'T00:00:00Z');if(Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso)result.opened=iso;}
  if(/간이\s*과세/.test(text))result.vat='간이과세';
  else if(/일반\s*과세/.test(text))result.vat='일반과세';
  else if(/면세\s*사업자/.test(text))result.vat='면세';
  return result;
}
export function confirmedRegistration(candidates:CompanyProfile,confirmed:boolean):CompanyProfile {
  if(!confirmed)throw Error('원본 대조 확인이 필요합니다.');
  const keys=['registrationNo','tradeName','opened','vat'];
  return Object.fromEntries(Object.entries(candidates).filter(([k,v])=>keys.includes(k)&&typeof v==='string'&&v.trim()).map(([k,v])=>[k,v!.trim().slice(0,120)]));
}
