const fs=require('node:fs'),path=require('node:path');
const {createWorker}=require('../.data/ocr-tools/node_modules/tesseract.js');
async function main(){
 const base=path.resolve('.data/reference-corpus');
 const manifest=JSON.parse(fs.readFileSync(path.join(base,'manifest.json'),'utf8'));
 const worker=await createWorker('kor+eng',1,{cachePath:path.resolve('.data/ocr-tools')});
 for(const doc of manifest.documents.filter(d=>d.ocrPending.length)){
  const recordPath=path.join(base,'records',doc.id+'.json'); const record=JSON.parse(fs.readFileSync(recordPath,'utf8'));
  for(const page of [...doc.ocrPending]){
   const files=fs.readdirSync(path.join(base,'ocr-images')).filter(f=>f === `${doc.id}-${page}-render.png`);
   if(!files.length)throw Error('Missing rendered page: '+doc.name+' page '+page);
   let text='',confidence=100;
   for(const f of files){const result=await worker.recognize(path.join(base,'ocr-images',f)); text+=result.data.text+'\n';confidence=Math.min(confidence,result.data.confidence);}
   if(text.trim()){
    record.blocks=record.blocks.filter(b=>b.location!==`page:${page}`);
    record.blocks.push({location:`page:${page}`,text,method:'ocr-unverified',confidence});
    record.blocks.sort((a,b)=>Number(a.location.split(':')[1])-Number(b.location.split(':')[1]));
    doc.ocrPending=doc.ocrPending.filter(n=>n!==page); doc.blocks=record.blocks.length;
    doc.status=doc.ocrPending.length?'ocr-pending':'ocr-extracted-review-needed';
    record.document=doc;fs.writeFileSync(recordPath,JSON.stringify(record,null,2));fs.writeFileSync(path.join(base,'manifest.json'),JSON.stringify(manifest,null,2));
   }
   console.log('OCR page '+page+' / '+doc.pageCount+' confidence '+confidence);
  }
 }
 await worker.terminate();
}
main().catch(e=>{console.error(e.message);process.exitCode=1});

