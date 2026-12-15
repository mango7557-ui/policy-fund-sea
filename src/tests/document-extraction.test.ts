import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { extractBankDocument, MAX_BANK_EXTRACTION_BYTES, MAX_BANK_EXTRACTION_TEXT } from "../server/document-extraction";

function crc32(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let i = 0; i < 8; i++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return (value ^ 0xffffffff) >>> 0;
}
function zip(files: Record<string, string | Buffer>, flags = 0) {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const compressed = deflateRawSync(raw);
    const encodedName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(encodedName.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(flags, 8); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(raw), 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(encodedName.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, encodedName, compressed); directory.push(central, encodedName);
    offset += local.length + encodedName.length + compressed.length;
  }
  const centralBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(directory.length / 2, 8); end.writeUInt16LE(directory.length / 2, 10); end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}
function docx(body: string, extra: Record<string, string | Buffer> = {}) {
  return zip({ "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>', "word/document.xml": `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`, ...extra });
}
function xlsx(sheet: string, extra: Record<string, string> = {}) {
  return zip({
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    "xl/workbook.xml": '<workbook xmlns:r="relationships"><sheets><sheet name="정책자료" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheet}</sheetData></worksheet>`, ...extra,
  });
}
function pdf(pages: string[]) {
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const pageIds: number[] = [];
  for (const text of pages) {
    const pageId = objects.length + 1;
    const streamId = pageId + 1;
    pageIds.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`);
    const stream = `BT /F1 12 Tf 50 700 Td (${text.replace(/[\\()]/g, value => "\\" + value)}) Tj ET`;
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  let output = "%PDF-1.7\n";
  const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(output)); output += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("");
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}

describe("local document extraction", () => {
  it("extracts complete UTF-8 and BOM UTF-16 text without modifying bytes", async () => {
    const bytes = Buffer.from("# 정책자료\r\n대출과 보증을 분리합니다.");
    const copy = Buffer.from(bytes);
    expect(await extractBankDocument("안내.md", bytes)).toMatchObject({ status: "ready", sourceKind: "text", text: "# 정책자료\n대출과 보증을 분리합니다." });
    expect(bytes).toEqual(copy);
    expect(await extractBankDocument("안내.txt", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("한국어 자료", "utf16le")]))).toMatchObject({ status: "ready", text: "한국어 자료" });
    expect(await extractBankDocument("안내.csv", Buffer.from('항목,금액\n운전자금,1000'))).toMatchObject({ status: "ready", text: '항목,금액\n운전자금,1000' });
  });
  it("quarantines sensitive filenames and credential-like extracted content without returning it", async () => {
    expect(await extractBankDocument("api-key.txt", Buffer.from("synthetic"))).toMatchObject({ status: "review", sourceKind: "sensitive", text: "" });
    expect(await extractBankDocument("안내.txt", Buffer.from("password=synthetic-placeholder"))).toMatchObject({ status: "review", sourceKind: "sensitive", text: "" });
    expect(await extractBankDocument("안내.txt", Buffer.from("Authorization: Bearer synthetic-placeholder-value"))).toMatchObject({ status: "review", sourceKind: "sensitive", text: "" });
    expect(await extractBankDocument("안내.docx", docx("<w:p><w:r><w:t>access_token=synthetic-placeholder</w:t></w:r></w:p>"))).toMatchObject({ status: "review", sourceKind: "sensitive", text: "" });
  });
  it("preserves DOCX paragraph, table, header, footer and XML entities", async () => {
    const bytes = docx('<w:p><w:r><w:t>국세 &amp; 지방세 &#xAC80;&#xD1A0;</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>항목</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>금액</w:t></w:r></w:p></w:tc></w:tr></w:tbl>', {
      "word/header1.xml": '<w:hdr xmlns:w="word"><w:p><w:r><w:t>머리말</w:t></w:r></w:p></w:hdr>',
      "word/footer1.xml": '<w:ftr xmlns:w="word"><w:p><w:r><w:t>꼬리말</w:t></w:r></w:p></w:ftr>',
    });
    const result = await extractBankDocument("검토.docx", bytes);
    expect(result.status).toBe("ready");
    for (const text of ["국세 & 지방세 검토", "항목", "금액", "머리말", "꼬리말"]) expect(result.text).toContain(text);
  });
  it("marks drawings and tracked changes as incomplete instead of promoting them", async () => {
    for (const body of ['<w:p><w:r><w:t>본문</w:t><w:drawing/></w:r></w:p>', '<w:p><w:ins><w:r><w:t>변경된 내용</w:t></w:r></w:ins></w:p>']) {
      expect((await extractBankDocument("검토.docx", docx(body))).status).toBe("review");
    }
  });
  it("rejects encrypted archives, excessive expansion and malformed XML", async () => {
    expect((await extractBankDocument("암호문서.docx", zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": "<document/>" }, 1))).status).toBe("review");
    expect((await extractBankDocument("압축문서.docx", docx("<w:p><w:r><w:t>" + "x".repeat(2 * 1024 * 1024) + "</w:t></w:r></w:p>"))).status).toBe("review");
    expect((await extractBankDocument("손상.docx", docx("<w:p><w:r><w:t>끝 없음"))).status).toBe("review");
    expect((await extractBankDocument("문자참조.docx", docx("<w:p><w:r><w:t>본문 & 누락</w:t></w:r></w:p>"))).status).toBe("review");
    const external = zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": '<!DOCTYPE root [<!ENTITY probe SYSTEM "file:///private">]><root><t>&probe;</t></root>' });
    expect(await extractBankDocument("외부참조.docx", external)).toMatchObject({ status: "review", text: "" });
  });
  it("checks archive paths, checksums and truncation", async () => {
    expect((await extractBankDocument("경로.docx", docx("<w:p/>", { "../outside": "x" }))).status).toBe("review");
    const bytes = docx("<w:p><w:r><w:t>본문 원본</w:t></w:r></w:p>");
    expect((await extractBankDocument("일부.docx", bytes.subarray(0, bytes.length - 10))).status).toBe("review");
    const corrupted = Buffer.from(bytes);
    const mainName = Buffer.from("word/document.xml");
    const mainStart = corrupted.indexOf(mainName) - 30;
    corrupted.writeUInt32LE(1, mainStart + 14);
    expect((await extractBankDocument("손상.docx", corrupted)).status).toBe("review");
  });
  it("extracts XLSX named sheets, blank column positions, shared strings and inline values", async () => {
    const bytes = xlsx('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>지원금</t></is></c><c r="E1"><v>1000</v></c></row>', { "xl/sharedStrings.xml": "<sst><si><t>정책자료</t></si></sst>" });
    const result = await extractBankDocument("자료.xlsx", bytes);
    expect(result).toMatchObject({ status: "ready", sourceKind: "spreadsheet" });
    expect(result.text).toContain("[시트: 정책자료]");
    expect(result.text).toContain("A1: 정책자료\nC1: 지원금\nE1: 1000");
    expect(result.text).not.toContain("B1:");
  });
  it("does not silently evaluate formulas or format numeric date values", async () => {
    const result = await extractBankDocument("검토.xlsx", xlsx('<row><c r="A1" s="1"><v>45600</v></c><c r="B1"><f>A1+1</f></c></row>'));
    expect(result.status).toBe("review");
    expect(result.text).toContain("A1: 45600");
    expect(result.text).toContain("B1: 수식 =A1+1; 저장값 미확인");
  });
  it("holds missing spreadsheet references and external relationships", async () => {
    const missing = xlsx('<row><c r="A1" t="s"><v>7</v></c></row>', { "xl/sharedStrings.xml": "<sst><si><t>하나</t></si></sst>" });
    expect((await extractBankDocument("불일치.xlsx", missing)).status).toBe("review");
    const external = xlsx('<row><c r="A1"><v>1</v></c></row>', { "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="https://example.invalid/sheet.xml" TargetMode="External"/></Relationships>' });
    expect(await extractBankDocument("외부시트.xlsx", external)).toMatchObject({ status: "review", text: "" });
  });
  it("extracts every text PDF page in a bounded local worker", async () => {
    const bytes = pdf(["First page contains complete text.", "Second page contains the final instructions."]);
    const original = Buffer.from(bytes);
    const result = await extractBankDocument("전체안내.pdf", bytes);
    expect(result.reason).toBeUndefined();
    expect(result).toMatchObject({ status: "ready", sourceKind: "pdf" });
    expect(result.text).toContain("First page contains complete text.");
    expect(result.text).toContain("Second page contains the final instructions.");
    expect(result.text).toContain("[PDF 2쪽]");
    expect(bytes).toEqual(original);
  }, 15_000);
  it("holds empty/scanned, encrypted and truncated PDFs without marking them ready", async () => {
    expect((await extractBankDocument("검토.pdf", pdf(["First page is text.", ""]))).status).toBe("review");
    expect(await extractBankDocument("암호화.pdf", Buffer.from("%PDF-1.7\n/Encrypt 8 0 R\n%%EOF"))).toMatchObject({ status: "review", text: "" });
    const original = pdf(["Complete original text"]);
    expect((await extractBankDocument("일부.pdf", original.subarray(0, original.length - 8))).status).toBe("review");
  }, 15_000);
  it("blocks credential-like PDF text after extraction", async () => {
    expect(await extractBankDocument("안내.pdf", pdf(["password=synthetic-placeholder-for-testing"])) ).toMatchObject({ status: "review", sourceKind: "sensitive", text: "" });
  }, 15_000);
  it("never uses images, unknown files, binary text or clipped text as complete sources", async () => {
    expect(await extractBankDocument("화면.png", Buffer.from("image bytes"))).toMatchObject({ status: "unsupported", sourceKind: "image", text: "" });
    expect(await extractBankDocument("원본.bin", Buffer.from("unknown bytes"))).toMatchObject({ status: "unsupported", text: "" });
    expect(await extractBankDocument("잘못된.txt", Buffer.from([0xff, 0xfe, 0x01]))).toMatchObject({ status: "review", text: "" });
    expect((await extractBankDocument("빈.txt", new Uint8Array())).status).toBe("review");
    expect((await extractBankDocument("대형.txt", new Uint8Array(MAX_BANK_EXTRACTION_BYTES + 1))).status).toBe("review");
    const clipped = await extractBankDocument("긴.txt", Buffer.from("가".repeat(MAX_BANK_EXTRACTION_TEXT + 1)));
    expect(clipped.status).toBe("review");
    expect(clipped.text).toHaveLength(MAX_BANK_EXTRACTION_TEXT);
  });
});
