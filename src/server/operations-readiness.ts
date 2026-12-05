export function operationsReadiness(){
 const services=[
  {id:"payment",name:"결제·환불",keys:["TOSS_CLIENT_KEY","TOSS_SECRET_KEY"],flag:"BAREUN_PAYMENTS_ENABLED"},
  {id:"message",name:"문자·알림톡",keys:["MESSAGE_PROVIDER","MESSAGE_API_KEY","MESSAGE_SENDER_ID"],flag:"BAREUN_MESSAGES_ENABLED"},
 ];
 return services.map(s=>({id:s.id,name:s.name,configured:s.keys.every(key=>Boolean(process.env[key]?.trim())),enabled:process.env[s.flag]==="true",
  state:s.keys.some(key=>!process.env[key]?.trim())?"계약·인증 설정 필요":process.env[s.flag]!=="true"?"설정 보관 · 사용 비활성":"설정 있음 · 공급자별 연동 및 운영시험 필요"}));
}
