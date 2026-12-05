export const scoreDomains=[
 {key:"growth",name:"성장성",weight:15},{key:"profit",name:"수익성",weight:12},
 {key:"stability",name:"재무안정성",weight:15},{key:"cash",name:"유동성·현금흐름",weight:12},
 {key:"employment",name:"고용·사업규모",weight:10},{key:"tax",name:"세무신뢰성",weight:10},
 {key:"borrowing",name:"금융부담·차입여력",weight:12},{key:"technology",name:"기술·인증·기업역량",weight:7},
 {key:"fit",name:"자금조달 적합성",weight:7},
] as const;
export type ScoreInput={points:Partial<Record<typeof scoreDomains[number]["key"],number>>;evidence:string;asOf:string};
export function calculateBarunScore(input:ScoreInput,hold:boolean){
 if(!input.evidence.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(input.asOf)||!Number.isFinite(Date.parse(input.asOf))||new Date(input.asOf).toISOString().slice(0,10)!==input.asOf)throw Error("검토 근거와 자료 기준일을 입력하세요.");
 let points=0,available=0;
 for(const d of scoreDomains){
  const value=input.points[d.key];if(value===undefined)continue;
  if(!Number.isFinite(value)||value<0||value>d.weight)throw Error(d.name+" 점수 범위를 확인하세요.");
  points+=value;available+=d.weight;
 }
 return {version:"v9.0-page85",points:Math.round(points*100)/100,available,complete:available===100,hold,
  status:hold?"제한요인·전문가 확인 우선":available===100?"입력 영역점수 합산":"자료 보완 필요",
  note:"v9.0의 영역 배점에 따라 입력 점수를 합산했습니다. 세부 환산기준과 근거자료 검증이 필요하며 신용등급·승인확률로 사용하지 않습니다."};
}
