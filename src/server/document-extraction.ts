import { inflateRawSync } from "node:zlib";
import { Worker } from "node:worker_threads";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type BankExtraction = {
  status: "ready" | "review" | "unsupported" | "failed";
  text: string;
  reason?: string;
  sourceKind: "document" | "spreadsheet" | "pdf" | "text" | "image" | "sensitive" | "unknown";
};
export const MAX_BANK_EXTRACTION_BYTES = 32 * 1024 * 1024;
export const MAX_BANK_EXTRACTION_TEXT = 500_000;
const MAX_XML_BYTES = 8 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2000;
const decoder = new TextDecoder("utf-8", { fatal: true });
const sensitiveName = /(?:비밀번호|인증키|암호키|접속정보|로그인정보|credentials?|password|private[_ -]?key|access[_ -]?token|api[_ -]?key|secret|(?:^|\.)env(?:\.|$))/i;
const sensitiveContent = /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{30,})\b|(?:api[_ -]?key|access[_ -]?token|client[_ -]?secret|password|비밀번호|인증키)\s*[=:]\s*["']?[^\s"'<>]{6,}|\bBearer\s+[A-Za-z0-9._-]{16,}|\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b|\b\d{6}-[1-8]\d{6}\b)/i;
export function containsSensitiveBankText(text: string): boolean { return sensitiveContent.test(text); }
export function isSensitiveBankDocumentName(name: string): boolean { return sensitiveName.test(name); }
class ReviewRequired extends Error {}
const review = (reason: string): never => { throw new ReviewRequired(reason); };

// The parser never writes archive paths to disk or follows relationships/URLs.
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Buffer): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
type ZipEntry = { start: number; compressed: number; expanded: number; method: number; crc: number };
function officeArchive(bytes: Buffer) {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) review("Office 원본 형식 또는 암호화를 확인해 주세요.");
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) { end = i; break; }
  }
  if (end < 0) review("Office 압축 구조가 완전하지 않습니다.");
  const count = bytes.readUInt16LE(end + 10);
  const directoryBytes = bytes.readUInt32LE(end + 12);
  const directoryStart = bytes.readUInt32LE(end + 16);
  if (bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || bytes.readUInt16LE(end + 8) !== count || count === 65535 || directoryStart === 0xffffffff || directoryBytes === 0xffffffff) review("분할 또는 ZIP64 Office 파일은 별도 검토가 필요합니다.");
  if (!count || count > MAX_ZIP_ENTRIES || directoryStart + directoryBytes !== end) review("Office 파일 수 또는 압축 구조 제한을 초과했습니다.");
  const entries = new Map<string, ZipEntry>();
  const ranges: [number, number][] = [];
  let cursor = directoryStart;
  let totalExpanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) review("Office 중앙 색인이 손상되었습니다.");
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const crc = bytes.readUInt32LE(cursor + 16);
    const compressed = bytes.readUInt32LE(cursor + 20);
    const expanded = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const start = bytes.readUInt32LE(cursor + 42);
    if (flags & (1 | 64 | 8192)) review("암호화된 Office 파일은 자동 통합하지 않습니다.");
    if (![0, 8].includes(method) || compressed === 0xffffffff || expanded === 0xffffffff || start === 0xffffffff || bytes.readUInt16LE(cursor + 34)) review("지원하지 않는 Office 압축 형식입니다.");
    if (cursor + 46 + nameLength + extraLength + commentLength > end || !nameLength) review("Office 파일 이름 정보가 손상되었습니다.");
    const encodedName = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = decoder.decode(encodedName);
    if (name.startsWith("/") || /[\\:\x00-\x1f]/.test(name) || name.split("/").some(part => part === "." || part === "..") || entries.has(name)) review("안전하지 않거나 중복된 Office 내부 경로입니다.");
    totalExpanded += expanded;
    if (totalExpanded > MAX_EXPANDED_BYTES || expanded > MAX_EXPANDED_BYTES || (expanded > 1024 * 1024 && expanded > Math.max(1, compressed) * 200)) review("압축 해제 크기 또는 압축률 제한을 초과했습니다.");
    if (start + 30 > directoryStart || bytes.readUInt32LE(start) !== 0x04034b50) review("Office 내부 파일 구조가 손상되었습니다.");
    const localNameLength = bytes.readUInt16LE(start + 26);
    const localExtraLength = bytes.readUInt16LE(start + 28);
    const dataStart = start + 30 + localNameLength + localExtraLength;
    if (bytes.readUInt16LE(start + 6) !== flags || bytes.readUInt16LE(start + 8) !== method || dataStart + compressed > directoryStart || !bytes.subarray(start + 30, start + 30 + localNameLength).equals(encodedName)) review("Office 내부 파일과 색인이 일치하지 않습니다.");
    if (!(flags & 8) && (bytes.readUInt32LE(start + 14) !== crc || bytes.readUInt32LE(start + 18) !== compressed || bytes.readUInt32LE(start + 22) !== expanded)) review("Office 내부 파일 크기 또는 체크섬이 일치하지 않습니다.");
    ranges.push([start, dataStart + compressed]);
    entries.set(name, { start: dataStart, compressed, expanded, method, crc });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor !== end) review("Office 파일 색인 길이가 일치하지 않습니다.");
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some((range, index) => index > 0 && range[0] < ranges[index - 1][1])) review("Office 내부 파일 영역이 겹칩니다.");
  if (!entries.has("[Content_Types].xml")) review("Office 콘텐츠 유형 정보가 없습니다.");
  const xml = (name: string) => {
    const entry = entries.get(name);
    if (!entry) return review("필수 Office 구성 파일이 없습니다.");
    if (entry.expanded > MAX_XML_BYTES) review("Office 문자 구성 파일이 너무 큽니다.");
    const compressed = bytes.subarray(entry.start, entry.start + entry.compressed);
    const expanded = entry.method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.min(MAX_XML_BYTES, entry.expanded + 1) });
    if (expanded.length !== entry.expanded || crc32(expanded) !== entry.crc) review("Office 문자 구성 파일의 무결성을 확인하지 못했습니다.");
    return decoder.decode(expanded);
  };
  return { names: [...entries.keys()], has: (name: string) => entries.has(name), xml };
}

type XmlEvent = { type: "open" | "close" | "text"; name: string; attrs: Record<string, string>; text: string; stack: string[] };
function entities(text: string): string {
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/i.test(text)) review("지원하지 않는 XML 문자 참조입니다.");
  return text.replace(/&([^;\s<]{1,32});?/g, (whole: string, entity: string) => {
    if (!whole.endsWith(";")) return review("XML 문자 참조 형식을 확인해 주세요.");
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (named[entity]) return named[entity];
    const number = /^#x[0-9a-f]+$/i.test(entity) ? parseInt(entity.slice(2), 16) : /^#\d+$/.test(entity) ? Number(entity.slice(1)) : NaN;
    if (!Number.isInteger(number) || number < 1 || number > 0x10ffff || number >= 0xd800 && number <= 0xdfff) return review("지원하지 않는 XML 문자 참조입니다.");
    return String.fromCodePoint(number);
  });
}
function parseXml(xml: string, visit: (event: XmlEvent) => void) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) review("외부 엔터티가 포함된 XML은 자동 통합하지 않습니다.");
  const stack: string[] = [];
  let cursor = 0;
  let rootCount = 0;
  while (cursor < xml.length) {
    if (xml[cursor] !== "<") {
      const next = xml.indexOf("<", cursor);
      const text = entities(xml.slice(cursor, next < 0 ? xml.length : next));
      if (!stack.length && text.trim()) review("XML 바깥의 문자 데이터가 있습니다.");
      visit({ type: "text", name: stack.at(-1)?.split(":").pop() ?? "", attrs: {}, text, stack });
      cursor = next < 0 ? xml.length : next;
      continue;
    }
    if (xml.startsWith("<!--", cursor)) { const next = xml.indexOf("-->", cursor + 4); if (next < 0) review("XML 주석이 완전하지 않습니다."); cursor = next + 3; continue; }
    if (xml.startsWith("<?", cursor)) { const next = xml.indexOf("?>", cursor + 2); if (next < 0) review("XML 선언이 완전하지 않습니다."); cursor = next + 2; continue; }
    if (xml.startsWith("<![CDATA[", cursor)) { const next = xml.indexOf("]]>", cursor + 9); if (next < 0 || !stack.length) review("XML CDATA 구조를 확인해 주세요."); visit({ type: "text", name: stack.at(-1)!.split(":").pop()!, attrs: {}, text: xml.slice(cursor + 9, next), stack }); cursor = next + 3; continue; }
    let end = cursor + 1;
    let quote = "";
    for (; end < xml.length; end++) {
      const char = xml[end];
      if (quote) { if (char === quote) quote = ""; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
      else if (char === "<") review("XML 태그 구조를 확인해 주세요.");
    }
    if (end === xml.length) review("XML 태그가 완전하지 않습니다.");
    let tag = xml.slice(cursor + 1, end).trim();
    cursor = end + 1;
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim();
      if (stack.at(-1) !== name) review("XML 시작·종료 태그가 일치하지 않습니다.");
      visit({ type: "close", name: name.split(":").pop()!, attrs: {}, text: "", stack });
      stack.pop(); continue;
    }
    const empty = tag.endsWith("/");
    if (empty) tag = tag.slice(0, -1).trim();
    const nameMatch = /^([A-Za-z_][\w.:-]*)/.exec(tag);
    if (!nameMatch) review("지원하지 않는 XML 태그입니다.");
    const fullName = nameMatch![1];
    const attrs: Record<string, string> = Object.create(null);
    let attributes = tag.slice(fullName.length);
    while (attributes.trim()) {
      const match = /^\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attributes);
      if (!match || Object.hasOwn(attrs, match[1])) review("XML 속성 형식을 확인해 주세요.");
      attrs[match![1]] = entities(match![2] ?? match![3]);
      attributes = attributes.slice(match![0].length);
    }
    if (!stack.length && ++rootCount > 1) review("XML 루트가 중복되었습니다.");
    stack.push(fullName);
    if (stack.length > 128) review("XML 중첩 깊이 제한을 초과했습니다.");
    const name = fullName.split(":").pop()!;
    visit({ type: "open", name, attrs, text: "", stack });
    if (empty) { visit({ type: "close", name, attrs: {}, text: "", stack }); stack.pop(); }
  }
  if (stack.length || rootCount !== 1) review("XML 문서가 완전하지 않습니다.");
}

function finalize(text: string, sourceKind: BankExtraction["sourceKind"], warnings: string[] = []): BankExtraction {
  if (containsSensitiveBankText(text)) return { status: "review", text: "", sourceKind: "sensitive", reason: "민감정보로 보이는 항목이 있어 상담 검색에서 제외했습니다. 관리자가 원본을 확인해 주세요." };
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!text) warnings.push("추출 가능한 문자가 없어 원본 확인이 필요합니다.");
  if (text.length > MAX_BANK_EXTRACTION_TEXT) { text = text.slice(0, MAX_BANK_EXTRACTION_TEXT); warnings.push("문자량 제한으로 일부만 추출했습니다."); }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) return { status: "review", text: "", sourceKind, reason: "문자 인코딩 또는 바이너리 내용을 확인해 주세요." };
  return { status: warnings.length ? "review" : "ready", text, sourceKind, ...(warnings.length ? { reason: [...new Set(warnings)].join(" ") } : {}) };
}
function extractDocx(bytes: Buffer): BankExtraction {
  const archive = officeArchive(bytes);
  if (!archive.has("word/document.xml")) review("DOCX 본문을 찾지 못했습니다.");
  const warnings: string[] = [];
  const pieces: string[] = [];
  let length = 0;
  const append = (text: string) => { length += text.length; if (length > MAX_EXPANDED_BYTES) review("추출 문자량 제한을 초과했습니다."); pieces.push(text); };
  for (const part of archive.names.filter(name => /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name))) {
    parseXml(archive.xml(part), event => {
      if (event.type === "text" && event.name === "t") append(event.text);
      if (event.type === "open" && ["tab", "br", "cr"].includes(event.name)) append(event.name === "tab" ? "\t" : "\n");
      if (event.type === "close" && ["p", "tr", "tc"].includes(event.name)) append(event.name === "tc" ? "\t" : "\n");
      if (event.type === "open" && ["drawing", "pict", "object", "altChunk", "oMath", "ins", "del", "moveFrom", "moveTo"].includes(event.name)) warnings.push("그림·수식·삽입 개체 또는 변경 이력은 원본 대조가 필요합니다.");
    });
    append("\n");
  }
  if (archive.names.some(name => /^(?:word\/(?:media|embeddings)\/)|vbaProject\.bin$/i.test(name))) warnings.push("그림·첨부 개체는 자동 문자 추출에 포함되지 않습니다.");
  return finalize(pieces.join(""), "document", warnings);
}
function extractXlsx(bytes: Buffer): BankExtraction {
  const archive = officeArchive(bytes);
  if (!archive.has("xl/workbook.xml") || !archive.has("xl/_rels/workbook.xml.rels")) review("XLSX 통합문서 구성을 확인해 주세요.");
  const warnings: string[] = [];
  const relationships = new Map<string, string>();
  parseXml(archive.xml("xl/_rels/workbook.xml.rels"), event => {
    if (event.type !== "open" || event.name !== "Relationship") return;
    if (event.attrs.TargetMode === "External") { warnings.push("외부 연결 데이터는 자동으로 가져오지 않았습니다."); return; }
    const target = event.attrs.Target ?? "";
    if (target.includes("..") || target.includes("\\") || target.includes(":")) review("안전하지 않은 통합문서 참조입니다.");
    relationships.set(event.attrs.Id, target.startsWith("/") ? target.slice(1) : "xl/" + target);
  });
  const sheets: { name: string; part: string }[] = [];
  parseXml(archive.xml("xl/workbook.xml"), event => {
    if (event.type !== "open" || event.name !== "sheet") return;
    const relation = Object.entries(event.attrs).find(([key]) => key === "r:id" || key.endsWith(":id"))?.[1];
    const part = relation ? relationships.get(relation) : undefined;
    if (!part || !/^xl\/worksheets\/[^/]+\.xml$/.test(part) || !archive.has(part)) review("일부 시트의 본문을 확인하지 못했습니다.");
    sheets.push({ name: event.attrs.name ?? "시트", part: part! });
  });
  if (!sheets.length || sheets.length > 200) review("시트 수 또는 구조를 확인해 주세요.");
  const shared: string[] = [];
  if (archive.has("xl/sharedStrings.xml")) {
    let text = "";
    parseXml(archive.xml("xl/sharedStrings.xml"), event => {
      if (event.type === "open" && event.name === "si") text = "";
      if (event.type === "text" && event.name === "t" && !event.stack.some(name => name.split(":").pop() === "rPh")) text += event.text;
      if (event.type === "close" && event.name === "si") shared.push(text);
      if (shared.length > 100000) review("공유 문자열 수 제한을 초과했습니다.");
    });
  }
  const output: string[] = [];
  let cells = 0;
  for (const sheet of sheets) {
    output.push(`[시트: ${sheet.name}]`);
    let cell: { address: string; type: string; value: string; inline: string; formula: string; styled: boolean } | undefined;
    parseXml(archive.xml(sheet.part), event => {
      if (event.type === "open" && event.name === "c") {
        if (cell || !/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(event.attrs.r ?? "")) review("셀 좌표 또는 중첩을 확인해 주세요.");
        cell = { address: event.attrs.r, type: event.attrs.t ?? "n", value: "", inline: "", formula: "", styled: !!event.attrs.s && event.attrs.s !== "0" };
      }
      if (cell && event.type === "text") {
        if (event.name === "v") cell.value += event.text;
        if (event.name === "t") cell.inline += event.text;
        if (event.name === "f") cell.formula += event.text;
      }
      if (event.type === "open" && event.name === "drawing") warnings.push("차트·그림은 자동 문자 추출에 포함되지 않습니다.");
      if (event.type !== "close" || event.name !== "c" || !cell) return;
      let value = cell.type === "inlineStr" ? cell.inline : cell.value;
      if (cell.type === "s") {
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) >= shared.length) review("공유 문자열 참조가 일치하지 않습니다.");
        value = shared[Number(value)];
      }
      if (!["n", "s", "inlineStr", "b", "str", "e", "d"].includes(cell.type)) warnings.push("일부 셀 유형은 원본 대조가 필요합니다.");
      if (cell.styled && cell.type === "n") warnings.push("숫자는 저장된 원시값입니다. 날짜·금액 등 표시 형식을 원본과 대조해 주세요.");
      if (cell.formula) { value = `수식 =${cell.formula}; 저장값 ${value || "미확인"}`; if (!cell.value) warnings.push("일부 수식 결과가 저장되지 않아 검토가 필요합니다."); }
      if (cell.type === "e") warnings.push("오류 값이 있는 셀을 원본에서 확인해 주세요.");
      output.push(`${cell.address}: ${value}`);
      cell = undefined;
      if (++cells > 100000) review("셀 수 제한을 초과했습니다.");
    });
    if (cell) review("셀 데이터가 완전하지 않습니다.");
  }
  if (archive.names.some(name => /^xl\/(?:media|embeddings|externalLinks|charts)\//.test(name))) warnings.push("그림·차트·외부 연결은 별도 확인이 필요합니다.");
  return finalize(output.join("\n"), "spreadsheet", warnings);
}

// A separate, memory-bounded Node worker makes the deadline enforceable even
// when malformed PDF content monopolizes a parser's event loop. No user code is
// interpolated into this fixed worker program; only bytes and local tool paths
// are sent as structured workerData. PDF scripts and remote resources never run.
const PDF_WORKER = String.raw`
const {parentPort,workerData}=require('node:worker_threads');
globalThis.fetch=async()=>{throw new Error('REMOTE_FETCH_DISABLED');};
(async()=>{
 const pdfjs=await import(workerData.moduleUrl);
 const task=pdfjs.getDocument({data:new Uint8Array(workerData.bytes),verbosity:0,
  stopAtErrors:true,isEvalSupported:false,enableXfa:false,disableFontFace:true,
  useSystemFonts:false,useWorkerFetch:false,useWasm:false,disableRange:true,
  disableStream:true,disableAutoFetch:true,isOffscreenCanvasSupported:false,
  isImageDecoderSupported:false,maxImageSize:12000000,
  cMapUrl:workerData.cMapUrl,cMapPacked:true,standardFontDataUrl:workerData.fontUrl});
 try{
  const pdf=await task.promise;
  if(!Number.isSafeInteger(pdf.numPages)||pdf.numPages<1||pdf.numPages>500)throw new Error('PAGE_LIMIT');
  const warnings=[];const parts=[];let length=0;
  const imageOps=new Set(Object.entries(pdfjs.OPS).filter(([name])=>/paint.*Image/.test(name)).map(([,value])=>value));
  const fields=await pdf.getFieldObjects();if(fields&&Object.keys(fields).length)warnings.push('FORMS');
  for(let i=1;i<=pdf.numPages;i++){
   const page=await pdf.getPage(i);
   const content=await page.getTextContent();
   if(content.items.length>100000)throw new Error('CONTENT_LIMIT');
   let text='',y;
   for(const item of content.items){
    if(typeof item.str!=='string')continue;
    const nextY=item.transform?.[5];
    if(y!==undefined&&nextY!==undefined&&Math.abs(nextY-y)>3)text+='\n';
    text+=item.str+(item.hasEOL?'\n':' ');y=nextY;
   }
   if(text.replace(/\s/g,'').length<10)warnings.push('SCAN_OR_EMPTY');
   if(/\ufffd/.test(text))warnings.push('FONT_MAPPING');
   const annotations=await page.getAnnotations({intent:'any'});
   if(annotations.some(item=>item.subtype!=='Link'))warnings.push('ANNOTATIONS');
   const operators=await page.getOperatorList();
   if(operators.fnArray.length>200000)throw new Error('CONTENT_LIMIT');
   if(operators.fnArray.some(op=>imageOps.has(op)))warnings.push('IMAGES');
   parts.push('[PDF '+i+'쪽]\n'+text.trim());length+=text.length;
   page.cleanup();
   if(length>workerData.maxText){warnings.push('TEXT_LIMIT');break;}
  }
  parentPort.postMessage({text:parts.join('\n\n'),warnings:[...new Set(warnings)]});
 }catch(error){parentPort.postMessage({error:error?.name==='PasswordException'?'PASSWORD':/^(PAGE_LIMIT|CONTENT_LIMIT)$/.test(error?.message)?error.message:'PARSE_FAILED'});}
 finally{await task.destroy().catch(()=>{});}
})().catch(()=>parentPort.postMessage({error:'PARSER_UNAVAILABLE'}));
`;
async function extractPdf(bytes: Buffer): Promise<BankExtraction> {
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) return { status: "review", text: "", sourceKind: "pdf", reason: "PDF 파일 서명을 확인하지 못했습니다." };
  if (/\/Encrypt\b/.test(bytes.toString("latin1"))) return { status: "review", text: "", sourceKind: "pdf", reason: "암호화된 PDF는 자동 통합하지 않습니다. 관리자가 접근 가능한 원본을 확인해 주세요." };
  if (!/%%EOF\s*$/.test(bytes.subarray(Math.max(0, bytes.length - 1024)).toString("latin1"))) return { status: "review", text: "", sourceKind: "pdf", reason: "PDF 끝맺음이 없어 원본 전체가 전송되었는지 확인이 필요합니다." };
  // The Windows launcher keeps cwd at the site, whose locked dependency is installed here.
  // Resolve a fixed local file, so Next.js does not rewrite ESM loading inside the worker.
  const moduleFile = path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs");
  if (!existsSync(moduleFile)) return { status: "review", text: "", sourceKind: "pdf", reason: "서버 PDF 문자 추출 도구를 불러오지 못했습니다. 원본을 보존하고 검토를 기다립니다." };
  const packageRoot = path.resolve(path.dirname(moduleFile), "../..");
  return new Promise(resolve => {
    const worker = new Worker(PDF_WORKER, { eval: true, workerData: { moduleUrl: pathToFileURL(moduleFile).href, bytes: new Uint8Array(bytes), maxText: MAX_BANK_EXTRACTION_TEXT, cMapUrl: path.join(packageRoot, "cmaps").replaceAll("\\", "/") + "/", fontUrl: path.join(packageRoot, "standard_fonts").replaceAll("\\", "/") + "/" }, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 }, stdout: true, stderr: true });
    // Parser diagnostics may include document strings. Never forward them to logs.
    worker.stdout?.resume(); worker.stderr?.resume();
    let settled = false;
    const finish = (result: BankExtraction) => { if (settled) return; settled = true; clearTimeout(timer); void worker.terminate(); resolve(result); };
    const held = (reason: string): BankExtraction => ({ status: "review", text: "", sourceKind: "pdf", reason });
    const timer = setTimeout(() => finish(held("PDF 처리 시간 제한에 도달했습니다. 기존 최신본을 유지하고 원본 검토를 기다립니다.")), 30_000);
    worker.on("message", (message: { text?: string; warnings?: string[]; error?: string }) => {
      if (message.error) return finish(held(message.error === "PASSWORD" ? "암호화된 PDF는 자동 통합하지 않습니다." : message.error === "PAGE_LIMIT" || message.error === "CONTENT_LIMIT" ? "PDF 페이지 또는 내용량 제한으로 전체 추출을 확인하지 못했습니다." : "PDF 전체 문자 추출을 완료하지 못했습니다. 원본 검토가 필요합니다."));
      if (typeof message.text !== "string" || !Array.isArray(message.warnings)) return finish(held("PDF 추출 결과 형식을 확인하지 못했습니다."));
      const warnings: Record<string, string> = { FORMS: "입력 양식의 값은 원본 대조가 필요합니다.", ANNOTATIONS: "주석·양식 내용은 원본 대조가 필요합니다.", SCAN_OR_EMPTY: "문자가 적거나 스캔으로 보이는 페이지가 있어 전체 원본 검토가 필요합니다.", FONT_MAPPING: "일부 글꼴 문자를 정확히 해석하지 못했습니다.", IMAGES: "그림 내용은 문자 추출에 포함되지 않아 원본 대조가 필요합니다.", TEXT_LIMIT: "문자량 제한으로 일부 페이지만 추출했습니다." };
      finish(finalize(message.text, "pdf", message.warnings.map(key => warnings[key] ?? "일부 PDF 내용은 원본 대조가 필요합니다.")));
    });
    worker.on("error", () => finish(held("PDF 처리 자원 또는 파일 구조를 확인하지 못했습니다. 원본을 보존했습니다.")));
    worker.on("exit", () => { if (!settled) finish(held("PDF 처리가 완료되기 전에 종료되었습니다.")); });
  });
}

export async function extractBankDocument(name: string, input: Uint8Array): Promise<BankExtraction> {
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  const sourceKind: BankExtraction["sourceKind"] = extension === "docx" ? "document" : extension === "xlsx" ? "spreadsheet" : extension === "pdf" ? "pdf" : ["txt", "md", "csv"].includes(extension) ? "text" : /^(png|jpe?g|webp|gif|bmp|tiff?|svg)$/.test(extension) ? "image" : "unknown";
  if (isSensitiveBankDocumentName(name)) return { status: "review", text: "", sourceKind: "sensitive", reason: "민감자료로 분류되는 파일명입니다. 원본을 관리자 전용으로 보관하고 상담 검색에서 제외합니다." };
  if (!input.byteLength || input.byteLength > MAX_BANK_EXTRACTION_BYTES) return { status: "review", text: "", sourceKind, reason: "비어 있지 않은 32MiB 이하 원본이 필요합니다." };
  if (sourceKind === "image") return { status: "unsupported", text: "", sourceKind, reason: "사진은 원본으로 보관합니다. 자동 OCR 및 상담 검색 대상에 포함하지 않습니다." };
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  try {
    if (sourceKind === "text") {
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
      return finalize(new TextDecoder(encoding, { fatal: true }).decode(bytes), sourceKind);
    }
    if (extension === "docx") return extractDocx(bytes);
    if (extension === "xlsx") return extractXlsx(bytes);
    if (extension === "pdf") return await extractPdf(bytes);
    return { status: "unsupported", text: "", sourceKind, reason: "이 형식은 원본 보관만 지원합니다." };
  } catch (error) {
    return { status: "review", text: "", sourceKind, reason: error instanceof ReviewRequired ? error.message : "파일 구조·문자 인코딩·압축 무결성을 확인하지 못했습니다. 원본 검토가 필요합니다." };
  }
}
