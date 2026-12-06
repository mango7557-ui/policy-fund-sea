import {parseEvidence} from "../engines/evidence-verification";
import type {EvidenceDocument} from "../engines/extended-input";
import type {Worker} from "tesseract.js";
const encode=(s:string)=>'"'+s.replace(/"/g,'""')+'"';
export async function readEvidenceFile(file:File,progress:(message:string)=>void):Promise<EvidenceDocument>{
 if(file.size<1||file.size>10_000_000)throw Error('10MB 이하 파일을 선택해 주세요.');
 const ext=file.name.split('.').pop()?.toLowerCase();if(!['txt','csv','pdf','png','jpg','jpeg','webp'].includes(ext||''))throw Error('TXT·CSV·PDF·PNG·JPG·WebP를 선택해 주세요.');
 const bytes=await file.arrayBuffer();const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 let text='',method:EvidenceDocument['method']='text',coverage='all';let worker:Worker|undefined;const confidences:number[]=[];const warnings:string[]=[];
 const recognize=async(image:File|HTMLCanvasElement)=>{
  if(!worker){
   progress('문자 인식 도구·언어 파일 준비 중 · 원본은 기기 안에서 처리합니다.');
   const {createWorker}=await import('tesseract.js');let expired=false;let setupTimer:ReturnType<typeof setTimeout>|undefined;
   const setup=createWorker('kor+eng',1,{logger:m=>{if(m.status==='recognizing text')progress(`문자 판독 ${Math.round(m.progress*100)}%`);}}).then(async ready=>{if(expired){await ready.terminate();throw Error('문자 인식 준비가 취소되었습니다.');}return ready;});
   try{worker=await Promise.race([setup,new Promise<never>((_,reject)=>{setupTimer=setTimeout(()=>{expired=true;reject(Error('문자 인식 도구를 준비하지 못했습니다. 연결을 확인하거나 텍스트 PDF·CSV를 사용해 주세요.'));},60000);})]);}finally{clearTimeout(setupTimer);}
  }
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{const result=await Promise.race([worker.recognize(image),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{void worker?.terminate();reject(Error('문자 인식 시간이 초과됐습니다. 선명한 파일이나 CSV를 사용해 주세요.'));},60000);})]);confidences.push(result.data.confidence);return result.data.text;}finally{clearTimeout(timer);}
 };
 try{
  if(ext==='txt'||ext==='csv')text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  else if(ext==='pdf'){
   progress('PDF의 문자·페이지를 확인하고 있어요.');
   const moduleUrl=new URL('./pdf/pdf.mjs',window.location.href).href;
   const pdfjs=await import(/* webpackIgnore: true */moduleUrl);
   pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf/pdf.worker.mjs',window.location.href).href;
   const task=pdfjs.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false,maxImageSize:12000000});
   const document=await task.promise;
   try{const pages=Math.min(document.numPages,10);if(pages<document.numPages)coverage=`1-${pages}/${document.numPages}쪽`;
    for(let j=1;j<=pages;j++){
     progress(`PDF ${j}/${pages}쪽 판독 중`);const page=await document.getPage(j);const content=await page.getTextContent();
     let pageText='',y:number|undefined;
     for(const item of content.items){if(typeof item.str!=='string')continue;const nextY=item.transform?.[5];if(y!==undefined&&nextY!==undefined&&Math.abs(nextY-y)>3)pageText+='\n';pageText+=item.str+(item.hasEOL?'\n':' ');y=nextY;}
     if(pageText.trim().length<30){
      if(j>3){warnings.push(`${j}쪽 이후 스캔은 자동 OCR 범위를 초과합니다.`);coverage='스캔 일부 미판독';continue;}
      method='ocr';const viewport=page.getViewport({scale:1.8});if(viewport.width*viewport.height>12000000)throw Error('PDF 페이지가 너무 큽니다.');
      const canvas=documentCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));try{await page.render({canvasContext:canvas.getContext('2d'),canvas,viewport}).promise;pageText=await recognize(canvas);}finally{canvas.width=0;canvas.height=0;}
     }
     text+=`\n# PDF ${j}쪽\n${pageText}\n`;page.cleanup();if(text.length>150000){coverage='문자량 제한으로 일부 미판독';break;}
    }
   }finally{await task.destroy();}
   if(method!=='ocr')method='pdf';
  }else{
   method='ocr';const image=await createImageBitmap(file);try{if(image.width*image.height>12000000)throw Error('1,200만 화소 이하 사진을 사용해 주세요.');}finally{image.close();}
   text=await recognize(file);
  }
 }finally{await worker?.terminate().catch(()=>{});}
 const parsed=parseEvidence(text);warnings.push(...parsed.issues);
 // Only recognized numeric rows and their company/date/unit are submitted.
 // Unrelated text, signatures, personal identifiers and the original bytes stay on this device.
 const scales:Record<string,number>={원:1,KRW:1,천원:1000,백만원:1000000,명:1,개월:1};
 const safe=parsed.rows.map(r=>[r.company,r.field,String(r.value/(scales[r.unit]||1)),r.unit,r.date].map(encode).join(',')).join('\n');
 if(!parsed.rows.length)warnings.push('기업식별·기준일·단위가 있는 정형 수치를 찾지 못했습니다. 원본 대조 또는 CSV 양식이 필요합니다.');
 const lines=safe.split('\n');let clipped='';for(const line of lines){if(clipped.length+line.length+1>20000){coverage='판독 수치 일부만 전송';break;}clipped+=(clipped?'\n':'')+line;}
 return {name:file.name,sha256,method,text:clipped,coverage,...(confidences.length?{confidence:confidences.reduce((s,x)=>s+x,0)/confidences.length}:{}),extractionWarnings:[...new Set(warnings)].slice(0,30).map(w=>w.slice(0,300))};
}
function documentCanvas(width:number,height:number){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas;}
