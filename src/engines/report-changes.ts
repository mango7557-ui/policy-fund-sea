import type { ConsultationReport } from './consultation-report';
export type ReportChange={label:string;before:string;after:string;note:string};
export function compareReports(before:ConsultationReport,after:ConsultationReport):ReportChange[]{
  const a=before.profile,b=after.profile;
  if(!a?.companyId || !a.siteId || a.companyId!==b?.companyId || a.siteId!==b.siteId || before.createdAt>=after.createdAt)return [];
  const changes:ReportChange[]=[];
  for(const [key,label] of [['sales','매출'],['debt','차입 잔액'],['guarantee','보증 잔액']] as const){
    const oldValue=a[key]||'',newValue=b[key]||'';
    if(oldValue===newValue)continue;
    const oldNumber=Number(oldValue.replaceAll(',','')),newNumber=Number(newValue.replaceAll(',',''));
    const comparable=!!a.period&&a.period===b.period&&oldValue!==''&&newValue!==''&&Number.isFinite(oldNumber)&&Number.isFinite(newNumber);
    changes.push({label,before:oldValue?oldValue+'만원':'미입력',after:newValue?newValue+'만원':'미입력',note:comparable?`같은 기준기간의 입력 수정 · 차이 ${(newNumber-oldNumber).toLocaleString('ko-KR')}만원`:'기준기간 또는 입력 자료가 달라 증가·감소로 단정하지 않습니다.'});
  }
  if(before.diagnosis.status!==after.diagnosis.status)changes.push({label:'내부 사전진단',before:before.diagnosis.status,after:after.diagnosis.status,note:'공식 신용등급 변동이 아닙니다. 변경된 입력과 규칙을 확인해 주세요.'});
  const oldVersion=before.trace?.rulesVersion,newVersion=after.trace?.rulesVersion;
  if(oldVersion!==newVersion)changes.push({label:'진단 규칙 버전',before:oldVersion||'기록 없음',after:newVersion||'기록 없음',note:'규칙 변경이 진단 결과에 영향을 줄 수 있습니다.'});
  return changes;
}
