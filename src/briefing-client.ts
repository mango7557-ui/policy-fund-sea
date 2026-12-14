import {usesPublicPages} from './public-site.mjs';
export function briefingEndpoint(admin=false){return `${usesPublicPages()?'https://chat.barunfund.kr':''}/api/chat?resource=briefings${admin?'&admin=1':''}`;}
