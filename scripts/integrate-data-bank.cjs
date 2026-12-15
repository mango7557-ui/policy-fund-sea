"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// scripts/integrate-data-bank.ts
var integrate_data_bank_exports = {};
__export(integrate_data_bank_exports, {
  integrateDataBank: () => integrateDataBank,
  migrationMain: () => migrationMain
});
module.exports = __toCommonJS(integrate_data_bank_exports);
var import_node_fs4 = __toESM(require("node:fs"));
var import_node_path4 = __toESM(require("node:path"));
var import_node_crypto2 = require("node:crypto");

// src/server/document-store.ts
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
var root = () => import_node_path.default.resolve(process.env.BAREUN_DATA_DIR || import_node_path.default.join(process.cwd(), ".data"), "documents");
var indexPath = () => import_node_path.default.join(root(), "index.json");
var validId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function records() {
  if (!import_node_fs.default.existsSync(indexPath())) return [];
  const result = JSON.parse(import_node_fs.default.readFileSync(indexPath(), "utf8"));
  if (!Array.isArray(result)) throw new Error("Invalid document index");
  return result;
}
function documentInventory() {
  const items = records();
  return { documents: items.filter((item) => !item.deletedAt), trash: items.filter((item) => item.deletedAt) };
}
function readDocument(id) {
  if (!validId.test(id)) return null;
  const info = records().find((item) => item.id === id && !item.deletedAt);
  return info ? { info, bytes: import_node_fs.default.readFileSync(import_node_path.default.join(root(), id + ".bin")) } : null;
}

// src/server/data-bank.ts
var import_node_fs3 = __toESM(require("node:fs"));
var import_node_path3 = __toESM(require("node:path"));
var import_node_crypto = require("node:crypto");

// src/server/document-extraction.ts
var import_node_zlib = require("node:zlib");
var import_node_worker_threads = require("node:worker_threads");
var import_node_fs2 = require("node:fs");
var import_node_path2 = __toESM(require("node:path"));
var import_node_url = require("node:url");
var MAX_BANK_EXTRACTION_BYTES = 32 * 1024 * 1024;
var MAX_BANK_EXTRACTION_TEXT = 5e5;
var MAX_XML_BYTES = 8 * 1024 * 1024;
var MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
var MAX_ZIP_ENTRIES = 2e3;
var decoder = new TextDecoder("utf-8", { fatal: true });
var sensitiveName = /(?:비밀번호|인증키|암호키|접속정보|로그인정보|credentials?|password|private[_ -]?key|access[_ -]?token|api[_ -]?key|secret|(?:^|\.)env(?:\.|$))/i;
var sensitiveContent = /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{30,})\b|(?:api[_ -]?key|access[_ -]?token|client[_ -]?secret|password|비밀번호|인증키)\s*[=:]\s*["']?[^\s"'<>]{6,}|\bBearer\s+[A-Za-z0-9._-]{16,}|\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b|\b\d{6}-[1-8]\d{6}\b)/i;
function containsSensitiveBankText(text) {
  return sensitiveContent.test(text);
}
function isSensitiveBankDocumentName(name) {
  return sensitiveName.test(name);
}
var ReviewRequired = class extends Error {
};
var review = (reason) => {
  throw new ReviewRequired(reason);
};
var crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 3988292384 ^ value >>> 1 : value >>> 1;
  return value >>> 0;
});
function crc32(bytes2) {
  let value = 4294967295;
  for (const byte of bytes2) value = crcTable[(value ^ byte) & 255] ^ value >>> 8;
  return (value ^ 4294967295) >>> 0;
}
function officeArchive(bytes2) {
  if (bytes2.length < 22 || bytes2.readUInt32LE(0) !== 67324752) review("Office \uC6D0\uBCF8 \uD615\uC2DD \uB610\uB294 \uC554\uD638\uD654\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  let end = -1;
  for (let i = bytes2.length - 22; i >= Math.max(0, bytes2.length - 65557); i--) {
    if (bytes2.readUInt32LE(i) === 101010256 && i + 22 + bytes2.readUInt16LE(i + 20) === bytes2.length) {
      end = i;
      break;
    }
  }
  if (end < 0) review("Office \uC555\uCD95 \uAD6C\uC870\uAC00 \uC644\uC804\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  const count = bytes2.readUInt16LE(end + 10);
  const directoryBytes = bytes2.readUInt32LE(end + 12);
  const directoryStart = bytes2.readUInt32LE(end + 16);
  if (bytes2.readUInt16LE(end + 4) || bytes2.readUInt16LE(end + 6) || bytes2.readUInt16LE(end + 8) !== count || count === 65535 || directoryStart === 4294967295 || directoryBytes === 4294967295) review("\uBD84\uD560 \uB610\uB294 ZIP64 Office \uD30C\uC77C\uC740 \uBCC4\uB3C4 \uAC80\uD1A0\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.");
  if (!count || count > MAX_ZIP_ENTRIES || directoryStart + directoryBytes !== end) review("Office \uD30C\uC77C \uC218 \uB610\uB294 \uC555\uCD95 \uAD6C\uC870 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
  const entries = /* @__PURE__ */ new Map();
  const ranges = [];
  let cursor = directoryStart;
  let totalExpanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || bytes2.readUInt32LE(cursor) !== 33639248) review("Office \uC911\uC559 \uC0C9\uC778\uC774 \uC190\uC0C1\uB418\uC5C8\uC2B5\uB2C8\uB2E4.");
    const flags = bytes2.readUInt16LE(cursor + 8);
    const method = bytes2.readUInt16LE(cursor + 10);
    const crc = bytes2.readUInt32LE(cursor + 16);
    const compressed = bytes2.readUInt32LE(cursor + 20);
    const expanded = bytes2.readUInt32LE(cursor + 24);
    const nameLength = bytes2.readUInt16LE(cursor + 28);
    const extraLength = bytes2.readUInt16LE(cursor + 30);
    const commentLength = bytes2.readUInt16LE(cursor + 32);
    const start = bytes2.readUInt32LE(cursor + 42);
    if (flags & (1 | 64 | 8192)) review("\uC554\uD638\uD654\uB41C Office \uD30C\uC77C\uC740 \uC790\uB3D9 \uD1B5\uD569\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    if (![0, 8].includes(method) || compressed === 4294967295 || expanded === 4294967295 || start === 4294967295 || bytes2.readUInt16LE(cursor + 34)) review("\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 Office \uC555\uCD95 \uD615\uC2DD\uC785\uB2C8\uB2E4.");
    if (cursor + 46 + nameLength + extraLength + commentLength > end || !nameLength) review("Office \uD30C\uC77C \uC774\uB984 \uC815\uBCF4\uAC00 \uC190\uC0C1\uB418\uC5C8\uC2B5\uB2C8\uB2E4.");
    const encodedName = bytes2.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = decoder.decode(encodedName);
    if (name.startsWith("/") || /[\\:\x00-\x1f]/.test(name) || name.split("/").some((part) => part === "." || part === "..") || entries.has(name)) review("\uC548\uC804\uD558\uC9C0 \uC54A\uAC70\uB098 \uC911\uBCF5\uB41C Office \uB0B4\uBD80 \uACBD\uB85C\uC785\uB2C8\uB2E4.");
    totalExpanded += expanded;
    if (totalExpanded > MAX_EXPANDED_BYTES || expanded > MAX_EXPANDED_BYTES || expanded > 1024 * 1024 && expanded > Math.max(1, compressed) * 200) review("\uC555\uCD95 \uD574\uC81C \uD06C\uAE30 \uB610\uB294 \uC555\uCD95\uB960 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
    if (start + 30 > directoryStart || bytes2.readUInt32LE(start) !== 67324752) review("Office \uB0B4\uBD80 \uD30C\uC77C \uAD6C\uC870\uAC00 \uC190\uC0C1\uB418\uC5C8\uC2B5\uB2C8\uB2E4.");
    const localNameLength = bytes2.readUInt16LE(start + 26);
    const localExtraLength = bytes2.readUInt16LE(start + 28);
    const dataStart = start + 30 + localNameLength + localExtraLength;
    if (bytes2.readUInt16LE(start + 6) !== flags || bytes2.readUInt16LE(start + 8) !== method || dataStart + compressed > directoryStart || !bytes2.subarray(start + 30, start + 30 + localNameLength).equals(encodedName)) review("Office \uB0B4\uBD80 \uD30C\uC77C\uACFC \uC0C9\uC778\uC774 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    if (!(flags & 8) && (bytes2.readUInt32LE(start + 14) !== crc || bytes2.readUInt32LE(start + 18) !== compressed || bytes2.readUInt32LE(start + 22) !== expanded)) review("Office \uB0B4\uBD80 \uD30C\uC77C \uD06C\uAE30 \uB610\uB294 \uCCB4\uD06C\uC12C\uC774 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    ranges.push([start, dataStart + compressed]);
    entries.set(name, { start: dataStart, compressed, expanded, method, crc });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor !== end) review("Office \uD30C\uC77C \uC0C9\uC778 \uAE38\uC774\uAC00 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some((range, index) => index > 0 && range[0] < ranges[index - 1][1])) review("Office \uB0B4\uBD80 \uD30C\uC77C \uC601\uC5ED\uC774 \uACB9\uCE69\uB2C8\uB2E4.");
  if (!entries.has("[Content_Types].xml")) review("Office \uCF58\uD150\uCE20 \uC720\uD615 \uC815\uBCF4\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.");
  const xml = (name) => {
    const entry = entries.get(name);
    if (!entry) return review("\uD544\uC218 Office \uAD6C\uC131 \uD30C\uC77C\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
    if (entry.expanded > MAX_XML_BYTES) review("Office \uBB38\uC790 \uAD6C\uC131 \uD30C\uC77C\uC774 \uB108\uBB34 \uD07D\uB2C8\uB2E4.");
    const compressed = bytes2.subarray(entry.start, entry.start + entry.compressed);
    const expanded = entry.method === 0 ? compressed : (0, import_node_zlib.inflateRawSync)(compressed, { maxOutputLength: Math.min(MAX_XML_BYTES, entry.expanded + 1) });
    if (expanded.length !== entry.expanded || crc32(expanded) !== entry.crc) review("Office \uBB38\uC790 \uAD6C\uC131 \uD30C\uC77C\uC758 \uBB34\uACB0\uC131\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
    return decoder.decode(expanded);
  };
  return { names: [...entries.keys()], has: (name) => entries.has(name), xml };
}
function entities(text) {
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/i.test(text)) review("\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 XML \uBB38\uC790 \uCC38\uC870\uC785\uB2C8\uB2E4.");
  return text.replace(/&([^;\s<]{1,32});?/g, (whole, entity) => {
    if (!whole.endsWith(";")) return review("XML \uBB38\uC790 \uCC38\uC870 \uD615\uC2DD\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (named[entity]) return named[entity];
    const number = /^#x[0-9a-f]+$/i.test(entity) ? parseInt(entity.slice(2), 16) : /^#\d+$/.test(entity) ? Number(entity.slice(1)) : NaN;
    if (!Number.isInteger(number) || number < 1 || number > 1114111 || number >= 55296 && number <= 57343) return review("\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 XML \uBB38\uC790 \uCC38\uC870\uC785\uB2C8\uB2E4.");
    return String.fromCodePoint(number);
  });
}
function parseXml(xml, visit) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) review("\uC678\uBD80 \uC5D4\uD130\uD2F0\uAC00 \uD3EC\uD568\uB41C XML\uC740 \uC790\uB3D9 \uD1B5\uD569\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  const stack = [];
  let cursor = 0;
  let rootCount = 0;
  while (cursor < xml.length) {
    if (xml[cursor] !== "<") {
      const next = xml.indexOf("<", cursor);
      const text = entities(xml.slice(cursor, next < 0 ? xml.length : next));
      if (!stack.length && text.trim()) review("XML \uBC14\uAE65\uC758 \uBB38\uC790 \uB370\uC774\uD130\uAC00 \uC788\uC2B5\uB2C8\uB2E4.");
      visit({ type: "text", name: stack.at(-1)?.split(":").pop() ?? "", attrs: {}, text, stack });
      cursor = next < 0 ? xml.length : next;
      continue;
    }
    if (xml.startsWith("<!--", cursor)) {
      const next = xml.indexOf("-->", cursor + 4);
      if (next < 0) review("XML \uC8FC\uC11D\uC774 \uC644\uC804\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
      cursor = next + 3;
      continue;
    }
    if (xml.startsWith("<?", cursor)) {
      const next = xml.indexOf("?>", cursor + 2);
      if (next < 0) review("XML \uC120\uC5B8\uC774 \uC644\uC804\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
      cursor = next + 2;
      continue;
    }
    if (xml.startsWith("<![CDATA[", cursor)) {
      const next = xml.indexOf("]]>", cursor + 9);
      if (next < 0 || !stack.length) review("XML CDATA \uAD6C\uC870\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      visit({ type: "text", name: stack.at(-1).split(":").pop(), attrs: {}, text: xml.slice(cursor + 9, next), stack });
      cursor = next + 3;
      continue;
    }
    let end = cursor + 1;
    let quote = "";
    for (; end < xml.length; end++) {
      const char = xml[end];
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
      else if (char === "<") review("XML \uD0DC\uADF8 \uAD6C\uC870\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    }
    if (end === xml.length) review("XML \uD0DC\uADF8\uAC00 \uC644\uC804\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    let tag = xml.slice(cursor + 1, end).trim();
    cursor = end + 1;
    if (tag.startsWith("/")) {
      const name2 = tag.slice(1).trim();
      if (stack.at(-1) !== name2) review("XML \uC2DC\uC791\xB7\uC885\uB8CC \uD0DC\uADF8\uAC00 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
      visit({ type: "close", name: name2.split(":").pop(), attrs: {}, text: "", stack });
      stack.pop();
      continue;
    }
    const empty = tag.endsWith("/");
    if (empty) tag = tag.slice(0, -1).trim();
    const nameMatch = /^([A-Za-z_][\w.:-]*)/.exec(tag);
    if (!nameMatch) review("\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 XML \uD0DC\uADF8\uC785\uB2C8\uB2E4.");
    const fullName = nameMatch[1];
    const attrs = /* @__PURE__ */ Object.create(null);
    let attributes = tag.slice(fullName.length);
    while (attributes.trim()) {
      const match = /^\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attributes);
      if (!match || Object.hasOwn(attrs, match[1])) review("XML \uC18D\uC131 \uD615\uC2DD\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      attrs[match[1]] = entities(match[2] ?? match[3]);
      attributes = attributes.slice(match[0].length);
    }
    if (!stack.length && ++rootCount > 1) review("XML \uB8E8\uD2B8\uAC00 \uC911\uBCF5\uB418\uC5C8\uC2B5\uB2C8\uB2E4.");
    stack.push(fullName);
    if (stack.length > 128) review("XML \uC911\uCCA9 \uAE4A\uC774 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
    const name = fullName.split(":").pop();
    visit({ type: "open", name, attrs, text: "", stack });
    if (empty) {
      visit({ type: "close", name, attrs: {}, text: "", stack });
      stack.pop();
    }
  }
  if (stack.length || rootCount !== 1) review("XML \uBB38\uC11C\uAC00 \uC644\uC804\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
}
function finalize(text, sourceKind, warnings = []) {
  if (containsSensitiveBankText(text)) return { status: "review", text: "", sourceKind: "sensitive", reason: "\uBBFC\uAC10\uC815\uBCF4\uB85C \uBCF4\uC774\uB294 \uD56D\uBAA9\uC774 \uC788\uC5B4 \uC0C1\uB2F4 \uAC80\uC0C9\uC5D0\uC11C \uC81C\uC678\uD588\uC2B5\uB2C8\uB2E4. \uAD00\uB9AC\uC790\uAC00 \uC6D0\uBCF8\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694." };
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!text) warnings.push("\uCD94\uCD9C \uAC00\uB2A5\uD55C \uBB38\uC790\uAC00 \uC5C6\uC5B4 \uC6D0\uBCF8 \uD655\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.");
  if (text.length > MAX_BANK_EXTRACTION_TEXT) {
    text = text.slice(0, MAX_BANK_EXTRACTION_TEXT);
    warnings.push("\uBB38\uC790\uB7C9 \uC81C\uD55C\uC73C\uB85C \uC77C\uBD80\uB9CC \uCD94\uCD9C\uD588\uC2B5\uB2C8\uB2E4.");
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) return { status: "review", text: "", sourceKind, reason: "\uBB38\uC790 \uC778\uCF54\uB529 \uB610\uB294 \uBC14\uC774\uB108\uB9AC \uB0B4\uC6A9\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694." };
  return { status: warnings.length ? "review" : "ready", text, sourceKind, ...warnings.length ? { reason: [...new Set(warnings)].join(" ") } : {} };
}
function extractDocx(bytes2) {
  const archive = officeArchive(bytes2);
  if (!archive.has("word/document.xml")) review("DOCX \uBCF8\uBB38\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
  const warnings = [];
  const pieces = [];
  let length = 0;
  const append = (text) => {
    length += text.length;
    if (length > MAX_EXPANDED_BYTES) review("\uCD94\uCD9C \uBB38\uC790\uB7C9 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
    pieces.push(text);
  };
  for (const part of archive.names.filter((name) => /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name))) {
    parseXml(archive.xml(part), (event) => {
      if (event.type === "text" && event.name === "t") append(event.text);
      if (event.type === "open" && ["tab", "br", "cr"].includes(event.name)) append(event.name === "tab" ? "	" : "\n");
      if (event.type === "close" && ["p", "tr", "tc"].includes(event.name)) append(event.name === "tc" ? "	" : "\n");
      if (event.type === "open" && ["drawing", "pict", "object", "altChunk", "oMath", "ins", "del", "moveFrom", "moveTo"].includes(event.name)) warnings.push("\uADF8\uB9BC\xB7\uC218\uC2DD\xB7\uC0BD\uC785 \uAC1C\uCCB4 \uB610\uB294 \uBCC0\uACBD \uC774\uB825\uC740 \uC6D0\uBCF8 \uB300\uC870\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.");
    });
    append("\n");
  }
  if (archive.names.some((name) => /^(?:word\/(?:media|embeddings)\/)|vbaProject\.bin$/i.test(name))) warnings.push("\uADF8\uB9BC\xB7\uCCA8\uBD80 \uAC1C\uCCB4\uB294 \uC790\uB3D9 \uBB38\uC790 \uCD94\uCD9C\uC5D0 \uD3EC\uD568\uB418\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  return finalize(pieces.join(""), "document", warnings);
}
function extractXlsx(bytes2) {
  const archive = officeArchive(bytes2);
  if (!archive.has("xl/workbook.xml") || !archive.has("xl/_rels/workbook.xml.rels")) review("XLSX \uD1B5\uD569\uBB38\uC11C \uAD6C\uC131\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  const warnings = [];
  const relationships = /* @__PURE__ */ new Map();
  parseXml(archive.xml("xl/_rels/workbook.xml.rels"), (event) => {
    if (event.type !== "open" || event.name !== "Relationship") return;
    if (event.attrs.TargetMode === "External") {
      warnings.push("\uC678\uBD80 \uC5F0\uACB0 \uB370\uC774\uD130\uB294 \uC790\uB3D9\uC73C\uB85C \uAC00\uC838\uC624\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4.");
      return;
    }
    const target = event.attrs.Target ?? "";
    if (target.includes("..") || target.includes("\\") || target.includes(":")) review("\uC548\uC804\uD558\uC9C0 \uC54A\uC740 \uD1B5\uD569\uBB38\uC11C \uCC38\uC870\uC785\uB2C8\uB2E4.");
    relationships.set(event.attrs.Id, target.startsWith("/") ? target.slice(1) : "xl/" + target);
  });
  const sheets = [];
  parseXml(archive.xml("xl/workbook.xml"), (event) => {
    if (event.type !== "open" || event.name !== "sheet") return;
    const relation = Object.entries(event.attrs).find(([key]) => key === "r:id" || key.endsWith(":id"))?.[1];
    const part = relation ? relationships.get(relation) : void 0;
    if (!part || !/^xl\/worksheets\/[^/]+\.xml$/.test(part) || !archive.has(part)) review("\uC77C\uBD80 \uC2DC\uD2B8\uC758 \uBCF8\uBB38\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
    sheets.push({ name: event.attrs.name ?? "\uC2DC\uD2B8", part });
  });
  if (!sheets.length || sheets.length > 200) review("\uC2DC\uD2B8 \uC218 \uB610\uB294 \uAD6C\uC870\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  const shared = [];
  if (archive.has("xl/sharedStrings.xml")) {
    let text = "";
    parseXml(archive.xml("xl/sharedStrings.xml"), (event) => {
      if (event.type === "open" && event.name === "si") text = "";
      if (event.type === "text" && event.name === "t" && !event.stack.some((name) => name.split(":").pop() === "rPh")) text += event.text;
      if (event.type === "close" && event.name === "si") shared.push(text);
      if (shared.length > 1e5) review("\uACF5\uC720 \uBB38\uC790\uC5F4 \uC218 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
    });
  }
  const output = [];
  let cells = 0;
  for (const sheet of sheets) {
    output.push(`[\uC2DC\uD2B8: ${sheet.name}]`);
    let cell;
    parseXml(archive.xml(sheet.part), (event) => {
      if (event.type === "open" && event.name === "c") {
        if (cell || !/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(event.attrs.r ?? "")) review("\uC140 \uC88C\uD45C \uB610\uB294 \uC911\uCCA9\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
        cell = { address: event.attrs.r, type: event.attrs.t ?? "n", value: "", inline: "", formula: "", styled: !!event.attrs.s && event.attrs.s !== "0" };
      }
      if (cell && event.type === "text") {
        if (event.name === "v") cell.value += event.text;
        if (event.name === "t") cell.inline += event.text;
        if (event.name === "f") cell.formula += event.text;
      }
      if (event.type === "open" && event.name === "drawing") warnings.push("\uCC28\uD2B8\xB7\uADF8\uB9BC\uC740 \uC790\uB3D9 \uBB38\uC790 \uCD94\uCD9C\uC5D0 \uD3EC\uD568\uB418\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
      if (event.type !== "close" || event.name !== "c" || !cell) return;
      let value = cell.type === "inlineStr" ? cell.inline : cell.value;
      if (cell.type === "s") {
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) >= shared.length) review("\uACF5\uC720 \uBB38\uC790\uC5F4 \uCC38\uC870\uAC00 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
        value = shared[Number(value)];
      }
      if (!["n", "s", "inlineStr", "b", "str", "e", "d"].includes(cell.type)) warnings.push("\uC77C\uBD80 \uC140 \uC720\uD615\uC740 \uC6D0\uBCF8 \uB300\uC870\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.");
      if (cell.styled && cell.type === "n") warnings.push("\uC22B\uC790\uB294 \uC800\uC7A5\uB41C \uC6D0\uC2DC\uAC12\uC785\uB2C8\uB2E4. \uB0A0\uC9DC\xB7\uAE08\uC561 \uB4F1 \uD45C\uC2DC \uD615\uC2DD\uC744 \uC6D0\uBCF8\uACFC \uB300\uC870\uD574 \uC8FC\uC138\uC694.");
      if (cell.formula) {
        value = `\uC218\uC2DD =${cell.formula}; \uC800\uC7A5\uAC12 ${value || "\uBBF8\uD655\uC778"}`;
        if (!cell.value) warnings.push("\uC77C\uBD80 \uC218\uC2DD \uACB0\uACFC\uAC00 \uC800\uC7A5\uB418\uC9C0 \uC54A\uC544 \uAC80\uD1A0\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.");
      }
      if (cell.type === "e") warnings.push("\uC624\uB958 \uAC12\uC774 \uC788\uB294 \uC140\uC744 \uC6D0\uBCF8\uC5D0\uC11C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      output.push(`${cell.address}: ${value}`);
      cell = void 0;
      if (++cells > 1e5) review("\uC140 \uC218 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
    });
    if (cell) review("\uC140 \uB370\uC774\uD130\uAC00 \uC644\uC804\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  }
  if (archive.names.some((name) => /^xl\/(?:media|embeddings|externalLinks|charts)\//.test(name))) warnings.push("\uADF8\uB9BC\xB7\uCC28\uD2B8\xB7\uC678\uBD80 \uC5F0\uACB0\uC740 \uBCC4\uB3C4 \uD655\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.");
  return finalize(output.join("\n"), "spreadsheet", warnings);
}
var PDF_WORKER = String.raw`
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
async function extractPdf(bytes2) {
  if (!bytes2.subarray(0, 1024).includes(Buffer.from("%PDF-"))) return { status: "review", text: "", sourceKind: "pdf", reason: "PDF \uD30C\uC77C \uC11C\uBA85\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4." };
  if (/\/Encrypt\b/.test(bytes2.toString("latin1"))) return { status: "review", text: "", sourceKind: "pdf", reason: "\uC554\uD638\uD654\uB41C PDF\uB294 \uC790\uB3D9 \uD1B5\uD569\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4. \uAD00\uB9AC\uC790\uAC00 \uC811\uADFC \uAC00\uB2A5\uD55C \uC6D0\uBCF8\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694." };
  if (!/%%EOF\s*$/.test(bytes2.subarray(Math.max(0, bytes2.length - 1024)).toString("latin1"))) return { status: "review", text: "", sourceKind: "pdf", reason: "PDF \uB05D\uB9FA\uC74C\uC774 \uC5C6\uC5B4 \uC6D0\uBCF8 \uC804\uCCB4\uAC00 \uC804\uC1A1\uB418\uC5C8\uB294\uC9C0 \uD655\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4." };
  const moduleFile = import_node_path2.default.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs");
  if (!(0, import_node_fs2.existsSync)(moduleFile)) return { status: "review", text: "", sourceKind: "pdf", reason: "\uC11C\uBC84 PDF \uBB38\uC790 \uCD94\uCD9C \uB3C4\uAD6C\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC6D0\uBCF8\uC744 \uBCF4\uC874\uD558\uACE0 \uAC80\uD1A0\uB97C \uAE30\uB2E4\uB9BD\uB2C8\uB2E4." };
  const packageRoot = import_node_path2.default.resolve(import_node_path2.default.dirname(moduleFile), "../..");
  return new Promise((resolve) => {
    const worker = new import_node_worker_threads.Worker(PDF_WORKER, { eval: true, workerData: { moduleUrl: (0, import_node_url.pathToFileURL)(moduleFile).href, bytes: new Uint8Array(bytes2), maxText: MAX_BANK_EXTRACTION_TEXT, cMapUrl: import_node_path2.default.join(packageRoot, "cmaps").replaceAll("\\", "/") + "/", fontUrl: import_node_path2.default.join(packageRoot, "standard_fonts").replaceAll("\\", "/") + "/" }, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 }, stdout: true, stderr: true });
    worker.stdout?.resume();
    worker.stderr?.resume();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
    };
    const held = (reason) => ({ status: "review", text: "", sourceKind: "pdf", reason });
    const timer = setTimeout(() => finish(held("PDF \uCC98\uB9AC \uC2DC\uAC04 \uC81C\uD55C\uC5D0 \uB3C4\uB2EC\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uCD5C\uC2E0\uBCF8\uC744 \uC720\uC9C0\uD558\uACE0 \uC6D0\uBCF8 \uAC80\uD1A0\uB97C \uAE30\uB2E4\uB9BD\uB2C8\uB2E4.")), 3e4);
    worker.on("message", (message) => {
      if (message.error) return finish(held(message.error === "PASSWORD" ? "\uC554\uD638\uD654\uB41C PDF\uB294 \uC790\uB3D9 \uD1B5\uD569\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4." : message.error === "PAGE_LIMIT" || message.error === "CONTENT_LIMIT" ? "PDF \uD398\uC774\uC9C0 \uB610\uB294 \uB0B4\uC6A9\uB7C9 \uC81C\uD55C\uC73C\uB85C \uC804\uCCB4 \uCD94\uCD9C\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4." : "PDF \uC804\uCCB4 \uBB38\uC790 \uCD94\uCD9C\uC744 \uC644\uB8CC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC6D0\uBCF8 \uAC80\uD1A0\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4."));
      if (typeof message.text !== "string" || !Array.isArray(message.warnings)) return finish(held("PDF \uCD94\uCD9C \uACB0\uACFC \uD615\uC2DD\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4."));
      const warnings = { FORMS: "\uC785\uB825 \uC591\uC2DD\uC758 \uAC12\uC740 \uC6D0\uBCF8 \uB300\uC870\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.", ANNOTATIONS: "\uC8FC\uC11D\xB7\uC591\uC2DD \uB0B4\uC6A9\uC740 \uC6D0\uBCF8 \uB300\uC870\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.", SCAN_OR_EMPTY: "\uBB38\uC790\uAC00 \uC801\uAC70\uB098 \uC2A4\uCE94\uC73C\uB85C \uBCF4\uC774\uB294 \uD398\uC774\uC9C0\uAC00 \uC788\uC5B4 \uC804\uCCB4 \uC6D0\uBCF8 \uAC80\uD1A0\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.", FONT_MAPPING: "\uC77C\uBD80 \uAE00\uAF34 \uBB38\uC790\uB97C \uC815\uD655\uD788 \uD574\uC11D\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.", IMAGES: "\uADF8\uB9BC \uB0B4\uC6A9\uC740 \uBB38\uC790 \uCD94\uCD9C\uC5D0 \uD3EC\uD568\uB418\uC9C0 \uC54A\uC544 \uC6D0\uBCF8 \uB300\uC870\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.", TEXT_LIMIT: "\uBB38\uC790\uB7C9 \uC81C\uD55C\uC73C\uB85C \uC77C\uBD80 \uD398\uC774\uC9C0\uB9CC \uCD94\uCD9C\uD588\uC2B5\uB2C8\uB2E4." };
      finish(finalize(message.text, "pdf", message.warnings.map((key) => warnings[key] ?? "\uC77C\uBD80 PDF \uB0B4\uC6A9\uC740 \uC6D0\uBCF8 \uB300\uC870\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.")));
    });
    worker.on("error", () => finish(held("PDF \uCC98\uB9AC \uC790\uC6D0 \uB610\uB294 \uD30C\uC77C \uAD6C\uC870\uB97C \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC6D0\uBCF8\uC744 \uBCF4\uC874\uD588\uC2B5\uB2C8\uB2E4.")));
    worker.on("exit", () => {
      if (!settled) finish(held("PDF \uCC98\uB9AC\uAC00 \uC644\uB8CC\uB418\uAE30 \uC804\uC5D0 \uC885\uB8CC\uB418\uC5C8\uC2B5\uB2C8\uB2E4."));
    });
  });
}
async function extractBankDocument(name, input) {
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  const sourceKind = extension === "docx" ? "document" : extension === "xlsx" ? "spreadsheet" : extension === "pdf" ? "pdf" : ["txt", "md", "csv"].includes(extension) ? "text" : /^(png|jpe?g|webp|gif|bmp|tiff?|svg)$/.test(extension) ? "image" : "unknown";
  if (isSensitiveBankDocumentName(name)) return { status: "review", text: "", sourceKind: "sensitive", reason: "\uBBFC\uAC10\uC790\uB8CC\uB85C \uBD84\uB958\uB418\uB294 \uD30C\uC77C\uBA85\uC785\uB2C8\uB2E4. \uC6D0\uBCF8\uC744 \uAD00\uB9AC\uC790 \uC804\uC6A9\uC73C\uB85C \uBCF4\uAD00\uD558\uACE0 \uC0C1\uB2F4 \uAC80\uC0C9\uC5D0\uC11C \uC81C\uC678\uD569\uB2C8\uB2E4." };
  if (!input.byteLength || input.byteLength > MAX_BANK_EXTRACTION_BYTES) return { status: "review", text: "", sourceKind, reason: "\uBE44\uC5B4 \uC788\uC9C0 \uC54A\uC740 32MiB \uC774\uD558 \uC6D0\uBCF8\uC774 \uD544\uC694\uD569\uB2C8\uB2E4." };
  if (sourceKind === "image") return { status: "unsupported", text: "", sourceKind, reason: "\uC0AC\uC9C4\uC740 \uC6D0\uBCF8\uC73C\uB85C \uBCF4\uAD00\uD569\uB2C8\uB2E4. \uC790\uB3D9 OCR \uBC0F \uC0C1\uB2F4 \uAC80\uC0C9 \uB300\uC0C1\uC5D0 \uD3EC\uD568\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4." };
  const bytes2 = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  try {
    if (sourceKind === "text") {
      const encoding = bytes2[0] === 255 && bytes2[1] === 254 ? "utf-16le" : bytes2[0] === 254 && bytes2[1] === 255 ? "utf-16be" : "utf-8";
      return finalize(new TextDecoder(encoding, { fatal: true }).decode(bytes2), sourceKind);
    }
    if (extension === "docx") return extractDocx(bytes2);
    if (extension === "xlsx") return extractXlsx(bytes2);
    if (extension === "pdf") return await extractPdf(bytes2);
    return { status: "unsupported", text: "", sourceKind, reason: "\uC774 \uD615\uC2DD\uC740 \uC6D0\uBCF8 \uBCF4\uAD00\uB9CC \uC9C0\uC6D0\uD569\uB2C8\uB2E4." };
  } catch (error) {
    return { status: "review", text: "", sourceKind, reason: error instanceof ReviewRequired ? error.message : "\uD30C\uC77C \uAD6C\uC870\xB7\uBB38\uC790 \uC778\uCF54\uB529\xB7\uC555\uCD95 \uBB34\uACB0\uC131\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC6D0\uBCF8 \uAC80\uD1A0\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4." };
  }
}

// src/engines/data-bank.ts
function normalizeBankTitle(name) {
  let title = name.normalize("NFKC").replace(/\.[a-z0-9]{1,10}$/i, "").trim();
  const suffixes = [
    /[\s_\-]*[([]?\s*(?:v(?:er(?:sion)?)?\.?|버전)\s*\d+(?:\.\d+){0,3}\s*[)\]]?$/i,
    /[\s_\-]*[([]?\s*20\d{2}[.\-_년/]\s*\d{1,2}[.\-_월/]\s*\d{1,2}[.일]?\s*[)\]]?$/,
    /[\s_\-]*[([]?\s*20\d{6}\s*[)\]]?$/,
    /[\s_\-]*[([]?\s*(?:수정(?:본|안)?|개정(?:본|안)?|최종(?:본|안)?|업데이트|revised|updated|final)\s*[)\]]?$/i
  ];
  for (let attempts = 0; attempts < 12; attempts++) {
    const previous = title;
    for (const suffix of suffixes) title = title.replace(suffix, "").trim();
    if (!title || previous === title) {
      title ||= previous;
      break;
    }
  }
  return title.replace(/[_\s]+/g, " ").replace(/\s*-\s*$/, "").trim() || "\uC774\uB984 \uC5C6\uB294 \uC790\uB8CC";
}
function bankVersionLabel(name) {
  const match = name.normalize("NFKC").match(/(?:^|[\s_([\-])(?:v(?:er(?:sion)?)?\.?|버전)\s*(\d+(?:\.\d+){0,3})(?=$|[\s_)\].\-])/i);
  return match ? `v${match[1]}` : void 0;
}
function compareBankVersionLabels(incoming, current) {
  if (!incoming || !current) return null;
  const left = incoming.replace(/^v/i, "").split(".").map(Number);
  const right = current.replace(/^v/i, "").split(".").map(Number);
  if ([...left, ...right].some((part) => !Number.isSafeInteger(part) || part < 0)) return null;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if ((left[i] ?? 0) !== (right[i] ?? 0)) return (left[i] ?? 0) > (right[i] ?? 0) ? 1 : -1;
  }
  return 0;
}
var emptyBankSummary = () => ({ added: [], modified: [], removed: [], addedCount: 0, modifiedCount: 0, removedCount: 0 });
function summarizeBankChanges(previous, incoming) {
  const lines = (value) => value.split(/\r?\n/).map((line) => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
  const before = lines(previous);
  const after = lines(incoming);
  const oldCounts = /* @__PURE__ */ new Map();
  const newCounts = /* @__PURE__ */ new Map();
  before.forEach((line) => oldCounts.set(line, (oldCounts.get(line) ?? 0) + 1));
  after.forEach((line) => newCounts.set(line, (newCounts.get(line) ?? 0) + 1));
  const removed = [];
  const added = [];
  for (const line of before) {
    const count = newCounts.get(line) ?? 0;
    if (count) newCounts.set(line, count - 1);
    else removed.push(line);
  }
  for (const line of after) {
    const count = oldCounts.get(line) ?? 0;
    if (count) oldCounts.set(line, count - 1);
    else added.push(line);
  }
  const key = (line) => line.match(/^([^:：\t]{2,80})[:：\t]\s*/)?.[1].trim().toLocaleLowerCase("ko-KR");
  const modified = [];
  const usedAdded = /* @__PURE__ */ new Set();
  const addedByKey = /* @__PURE__ */ new Map();
  added.forEach((line, index) => {
    const prefix = key(line);
    if (!prefix) return;
    const entry = addedByKey.get(prefix) ?? { indices: [], next: 0 };
    entry.indices.push(index);
    addedByKey.set(prefix, entry);
  });
  const unpairedRemoved = [];
  for (const old of removed) {
    const prefix = key(old);
    const candidates = prefix ? addedByKey.get(prefix) : void 0;
    const match = candidates && candidates.next < candidates.indices.length ? candidates.indices[candidates.next++] : -1;
    if (match >= 0) {
      usedAdded.add(match);
      modified.push({ before: old, after: added[match] });
    } else unpairedRemoved.push(old);
  }
  const unpairedAdded = added.filter((_, index) => !usedAdded.has(index));
  const excerpt = (line) => line.length > 280 ? line.slice(0, 277) + "\u2026" : line;
  return {
    added: unpairedAdded.slice(0, 8).map(excerpt),
    modified: modified.slice(0, 8).map((pair) => ({ before: excerpt(pair.before), after: excerpt(pair.after) })),
    removed: unpairedRemoved.slice(0, 8).map(excerpt),
    addedCount: unpairedAdded.length,
    modifiedCount: modified.length,
    removedCount: unpairedRemoved.length
  };
}

// src/server/data-bank.ts
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
var SHA = /^[a-f0-9]{64}$/;
var MAX_ORIGINAL = 32 * 1024 * 1024;
var MAX_TEXT = 2e6;
var MAX_JSON = 16e6;
var dataRoot = () => import_node_path3.default.resolve(process.env.BAREUN_DATA_DIR || import_node_path3.default.join(process.cwd(), ".data"));
var bankRoot = () => import_node_path3.default.join(dataRoot(), "data-bank");
var stateFile = () => import_node_path3.default.join(bankRoot(), "index.json");
var hash = (value) => (0, import_node_crypto.createHash)("sha256").update(value).digest("hex");
var object = (value) => !!value && typeof value === "object" && !Array.isArray(value);
var bytes = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8");
var sensitiveName2 = isSensitiveBankDocumentName;
var containsCredential = containsSensitiveBankText;
var imageName = (name) => /\.(?:png|jpe?g|webp|gif|bmp|tiff?|svg|heic)$/i.test(name);
var DataBankError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
function plainPath(file) {
  const root2 = dataRoot();
  const relative = import_node_path3.default.relative(root2, import_node_path3.default.resolve(file));
  if (relative === ".." || relative.startsWith(".." + import_node_path3.default.sep) || import_node_path3.default.isAbsolute(relative)) throw new DataBankError(500, "\uC790\uB8CC\uC2E4 \uC800\uC7A5 \uACBD\uB85C\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  let current = import_node_path3.default.resolve(file);
  for (; ; ) {
    if (import_node_fs3.default.existsSync(current) && import_node_fs3.default.lstatSync(current).isSymbolicLink()) throw new DataBankError(500, "\uC5F0\uACB0\uB41C \uC790\uB8CC\uC2E4 \uACBD\uB85C\uB294 \uC0AC\uC6A9\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    const parent = import_node_path3.default.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
function readJson(file, fallback) {
  plainPath(file);
  if (!import_node_fs3.default.existsSync(file)) return fallback;
  if (!import_node_fs3.default.statSync(file).isFile() || import_node_fs3.default.statSync(file).size > MAX_JSON) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uC0C9\uC778 \uD06C\uAE30\uC640 \uC0C1\uD0DC\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  try {
    return JSON.parse(import_node_fs3.default.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uC0C9\uC778\uC744 \uC77D\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uC6D0\uBCF8\uC740 \uBCF4\uC874\uB418\uC5B4 \uC788\uC2B5\uB2C8\uB2E4.");
  }
}
function atomicWrite(file, content) {
  plainPath(file);
  import_node_fs3.default.mkdirSync(import_node_path3.default.dirname(file), { recursive: true });
  const temporary = import_node_path3.default.join(import_node_path3.default.dirname(file), "." + (0, import_node_crypto.randomUUID)() + ".tmp");
  try {
    import_node_fs3.default.writeFileSync(temporary, content, { flag: "wx", mode: 384 });
    const descriptor = import_node_fs3.default.openSync(temporary, "r+");
    try {
      import_node_fs3.default.fsyncSync(descriptor);
    } finally {
      import_node_fs3.default.closeSync(descriptor);
    }
    import_node_fs3.default.renameSync(temporary, file);
  } finally {
    if (import_node_fs3.default.existsSync(temporary)) import_node_fs3.default.unlinkSync(temporary);
  }
}
function fileHash(file) {
  plainPath(file);
  if (!import_node_fs3.default.existsSync(file)) return null;
  if (import_node_fs3.default.statSync(file).size > MAX_JSON) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBA54\uD0C0\uB370\uC774\uD130 \uD06C\uAE30\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  return hash(import_node_fs3.default.readFileSync(file));
}
function withBankLock(operation) {
  const lock = import_node_path3.default.join(dataRoot(), "documents/index.lock");
  plainPath(lock);
  import_node_fs3.default.mkdirSync(import_node_path3.default.dirname(lock), { recursive: true });
  let descriptor;
  try {
    descriptor = import_node_fs3.default.openSync(lock, "wx", 384);
  } catch (error) {
    if (error.code === "EEXIST") throw new DataBankError(409, "\uC790\uB8CC\uB97C \uBC18\uC601\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4. \uC7A0\uC2DC \uD6C4 \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.");
    throw error;
  }
  let retain = false;
  try {
    return operation(() => {
      retain = true;
    });
  } finally {
    import_node_fs3.default.closeSync(descriptor);
    if (!retain) import_node_fs3.default.unlinkSync(lock);
  }
}
function readDataBank() {
  const value = readJson(stateFile(), { revision: 0, families: [], updatedAt: "" });
  if (!object(value) || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Array.isArray(value.families) || value.families.length > 500 || typeof value.updatedAt !== "string") throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBC84\uC804 \uC0C9\uC778\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  const familyIds = /* @__PURE__ */ new Set();
  const versionIds = /* @__PURE__ */ new Set();
  let versionCount = 0;
  for (const family of value.families) {
    if (!object(family) || typeof family.id !== "string" || !UUID.test(family.id) || familyIds.has(family.id) || typeof family.title !== "string" || !family.title.trim() || family.title.length > 240 || !Array.isArray(family.versions)) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBB38\uC11C \uBB36\uC74C \uC815\uBCF4\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
    familyIds.add(family.id);
    let currents = 0;
    for (const version of family.versions) {
      if (!object(version) || typeof version.id !== "string" || !UUID.test(version.id) || versionIds.has(version.id) || typeof version.documentId !== "string" || !UUID.test(version.documentId) || typeof version.sha256 !== "string" || !SHA.test(version.sha256) || typeof version.name !== "string" || version.name.length > 200 || !["current", "superseded", "review", "archived"].includes(String(version.status)) || !["ready", "review", "unsupported", "failed"].includes(String(version.extraction)) || !["document", "spreadsheet", "pdf", "text", "image", "sensitive", "unknown"].includes(String(version.sourceKind)) || !object(version.summary) || typeof version.consultationEnabled !== "boolean" || !Number.isSafeInteger(version.textLength) || version.textLength < 0 || version.textLength > MAX_TEXT) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uC774\uB825 \uC815\uBCF4\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      versionIds.add(version.id);
      versionCount++;
      if (version.status === "current") {
        currents++;
        if (family.currentVersionId !== version.id || version.extraction !== "ready" || version.sourceKind === "image" || version.sourceKind === "sensitive") throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uCD5C\uC2E0\uBCF8 \uC5F0\uACB0\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      }
    }
    if (currents > 1 || family.currentVersionId !== void 0 && currents !== 1) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uCD5C\uC2E0\uBCF8\uC740 \uBB36\uC74C\uBCC4\uB85C \uD558\uB098\uB9CC \uC120\uD0DD\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
  }
  if (versionCount > 2e3) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uC774\uB825 \uC800\uC7A5 \uD55C\uB3C4\uC5D0 \uB3C4\uB2EC\uD588\uC2B5\uB2C8\uB2E4.");
  return value;
}
function textFor(version) {
  const value = readJson(import_node_path3.default.join(bankRoot(), "texts", version.sha256 + ".json"), null);
  if (!object(value) || value.sha256 !== version.sha256 || typeof value.text !== "string" || value.text.length > MAX_TEXT || typeof value.method !== "string" || typeof value.verification !== "string" || containsCredential(value.text)) throw new DataBankError(503, "\uD574\uB2F9 \uBC84\uC804\uC758 \uAC80\uC99D\uB41C \uBCF8\uBB38\uC744 \uB2E4\uC2DC \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  return value;
}
function existingReference(document, sha256) {
  const value = readJson(import_node_path3.default.join(dataRoot(), "reference-corpus/records", sha256 + ".json"), null);
  if (!object(value) || !object(value.document) || value.document.id !== sha256 || value.document.sha256 !== sha256 || !Array.isArray(value.blocks) || value.blocks.length > 5e4) return null;
  const blocks = value.blocks.filter((block) => object(block) && typeof block.text === "string" && typeof block.location === "string" && typeof block.method === "string");
  if (blocks.length !== value.blocks.length) return null;
  const text = blocks.map((block) => String(block.text)).join("\n").trim();
  if (containsCredential(text)) return { status: "review", text: "", sourceKind: "sensitive", reason: "\uBBFC\uAC10\uC815\uBCF4\uAC00 \uD3EC\uD568\uB420 \uC218 \uC788\uC5B4 \uC6D0\uBCF8\uB9CC \uAD00\uB9AC\uC790 \uC790\uB8CC\uC2E4\uC5D0 \uBCF4\uAD00\uD569\uB2C8\uB2E4." };
  const pending = !Array.isArray(value.document.ocrPending) || value.document.ocrPending.length > 0 || String(value.document.status).includes("ocr-pending");
  if (!text || text.length > MAX_TEXT || pending) return null;
  const ocr = blocks.some((block) => String(block.method).includes("ocr"));
  const policy = readJson(import_node_path3.default.join(dataRoot(), "reference-corpus/knowledge-policy.json"), null);
  const entry = object(policy) && Array.isArray(policy.entries) ? policy.entries.find((row) => object(row) && row.id === sha256) : void 0;
  const previouslyEnabled = object(entry) && entry.enabled === true && entry.supersededBy === void 0 && ["design", "guide", "audit"].includes(String(entry.kind));
  return { status: "ready", text, sourceKind: /\.pdf$/i.test(document.name) ? "pdf" : /\.xlsx$/i.test(document.name) ? "spreadsheet" : "document", reason: ocr ? "\uAE30\uC874 \uC804\uCCB4 OCR \uCD94\uCD9C\uC744 \uC720\uC9C0\uD588\uC2B5\uB2C8\uB2E4. OCR \uBBF8\uAC80\uC99D \uBC0F \uC815\uCC45 \uCD5C\uC2E0\uC131 \uBCC4\uB3C4 \uD655\uC778 \uC0C1\uD0DC\uB3C4 \uC720\uC9C0\uD569\uB2C8\uB2E4." : "\uAC19\uC740 \uC6D0\uBCF8 \uD574\uC2DC\uC758 \uAE30\uC874 \uCD94\uCD9C \uAE30\uB85D\uC744 \uC720\uC9C0\uD588\uC2B5\uB2C8\uB2E4.", method: ocr ? "ocr-unverified" : "preserved-reference", verification: typeof value.document.verification === "string" ? value.document.verification : "\uAE30\uC874 \uCD94\uCD9C \uBCF4\uC874 \xB7 \uB0B4\uC6A9 \uAC80\uC99D \uBC0F \uCD5C\uC2E0\uC131 \uBCC4\uB3C4 \uD655\uC778", existingRecord: value, preservedPolicyEnabled: previouslyEnabled };
}
function commit(writes, disablePolicy, retainLock) {
  const unique = new Set(writes.map((write) => write.target));
  if (unique.size !== writes.length || !unique.has(disablePolicy.target)) throw new DataBankError(500, "\uC790\uB8CC\uC2E4 \uBC18\uC601 \uBAA9\uB85D\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  const run = import_node_path3.default.join(bankRoot(), "transactions", (0, import_node_crypto.randomUUID)());
  const staged = import_node_path3.default.join(run, "staged");
  const backups = import_node_path3.default.join(run, "backup");
  const journalFile = import_node_path3.default.join(run, "journal.json");
  plainPath(run);
  import_node_fs3.default.mkdirSync(staged, { recursive: true });
  import_node_fs3.default.mkdirSync(backups, { recursive: true });
  const changes = [];
  const journal = { state: "prepared", changes: [] };
  const changed = /* @__PURE__ */ new Set();
  try {
    writes.forEach((write, index) => {
      if (write.content.length > MAX_JSON) throw new DataBankError(413, "\uC790\uB8CC\uC2E4 \uCD94\uCD9C\xB7\uC774\uB825 \uC6A9\uB7C9 \uD55C\uB3C4\uB97C \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
      plainPath(write.target);
      const before = fileHash(write.target);
      const change = { target: write.target, before };
      if (before !== null) {
        change.backup = import_node_path3.default.join(backups, `${index}.bin`);
        import_node_fs3.default.copyFileSync(write.target, change.backup, import_node_fs3.default.constants.COPYFILE_EXCL);
        if (fileHash(change.backup) !== before) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBC31\uC5C5 \uAC80\uC99D\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
      }
      changes.push(change);
      import_node_fs3.default.writeFileSync(import_node_path3.default.join(staged, `${index}.bin`), write.content, { flag: "wx", mode: 384 });
      journal.changes.push({ target: import_node_path3.default.relative(dataRoot(), write.target).replaceAll("\\", "/"), before, after: hash(write.content) });
    });
    atomicWrite(journalFile, bytes(journal));
    const apply = (write) => {
      const change = changes.find((item) => item.target === write.target);
      const expected = change.last ?? change.before;
      if (fileHash(write.target) !== expected) throw new DataBankError(409, "\uBC18\uC601 \uC911 \uC790\uB8CC\uAC00 \uBCC0\uACBD\uB418\uC5C8\uC2B5\uB2C8\uB2E4. \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.");
      atomicWrite(write.target, write.content);
      changed.add(write.target);
      change.last = hash(write.content);
      if (fileHash(write.target) !== change.last) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBC18\uC601 \uAC80\uC99D\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
    };
    apply(disablePolicy);
    for (const write of writes) apply(write);
    journal.state = "committed";
    atomicWrite(journalFile, bytes(journal));
    for (let i = 0; i < writes.length; i++) import_node_fs3.default.unlinkSync(import_node_path3.default.join(staged, `${i}.bin`));
    import_node_fs3.default.rmdirSync(staged);
  } catch (error) {
    let failed = false;
    const restore = [...changes].reverse().filter((item) => item.target !== disablePolicy.target);
    const policy = changes.find((item) => item.target === disablePolicy.target);
    if (policy) restore.push(policy);
    for (const change of restore) {
      if (!changed.has(change.target)) continue;
      if (failed && change.target === disablePolicy.target) continue;
      try {
        if (fileHash(change.target) !== change.last) throw Error("changed");
        if (change.before === null) import_node_fs3.default.unlinkSync(change.target);
        else {
          if (!change.backup || fileHash(change.backup) !== change.before) throw Error("backup");
          atomicWrite(change.target, import_node_fs3.default.readFileSync(change.backup));
        }
      } catch {
        failed = true;
      }
    }
    journal.state = failed ? "recovery-required" : "rolled-back";
    try {
      atomicWrite(journalFile, bytes(journal));
    } catch {
      failed = true;
    }
    if (failed) {
      retainLock();
      throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBCF5\uAD6C \uAE30\uB85D \uD655\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4. \uC6D0\uBCF8\uC744 \uBCF4\uC874\uD558\uACE0 \uC4F0\uAE30\uB97C \uC77C\uC2DC \uC911\uB2E8\uD588\uC2B5\uB2C8\uB2E4.");
    }
    throw error;
  }
}
function syncBank(bank, affected, actor, action, retainLock, incomingText) {
  const corpusRoot = import_node_path3.default.join(dataRoot(), "reference-corpus");
  const manifestFile = import_node_path3.default.join(corpusRoot, "manifest.json");
  const policyFile = import_node_path3.default.join(corpusRoot, "knowledge-policy.json");
  const manifest = readJson(manifestFile, { version: 1, importedAt: "", documents: [], missing: [] });
  const policy = readJson(policyFile, { version: 1, entries: [] });
  if (!object(manifest) || !Array.isArray(manifest.documents) || manifest.documents.length > 500 || !object(policy) || !Array.isArray(policy.entries) || policy.entries.length > 1e3) throw new DataBankError(503, "\uAE30\uC874 \uC9C0\uC2DD \uC0C9\uC778\uC758 \uD615\uC2DD\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  for (const list of [manifest.documents, policy.entries]) {
    const seen = /* @__PURE__ */ new Set();
    for (const row of list) {
      if (!object(row) || typeof row.id !== "string" || !SHA.test(row.id) || seen.has(row.id)) throw new DataBankError(503, "\uAE30\uC874 \uC9C0\uC2DD \uC0C9\uC778\uC758 \uC2DD\uBCC4\uC790\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
      seen.add(row.id);
    }
  }
  const managed = new Set(affected.versions.map((version) => version.sha256));
  const current = affected.versions.find((version) => version.id === affected.currentVersionId);
  const disabledEntries = policy.entries.map((entry) => managed.has(String(entry.id)) ? { ...entry, enabled: false } : { ...entry });
  const preservePolicies = incomingText?.preservePolicies === true || incomingText !== void 0 && incomingText.version.status !== "current" || current !== void 0 && ["archive", "original-trashed", "original-restored"].includes(action);
  const finalEntries = (preservePolicies ? policy.entries : disabledEntries).map((entry) => ({ ...entry }));
  const writes = [];
  if (incomingText) {
    const { version, extracted } = incomingText;
    const text = version.sourceKind === "sensitive" || version.sourceKind === "image" ? "" : extracted.text;
    writes.push({ target: import_node_path3.default.join(bankRoot(), "texts", version.sha256 + ".json"), content: bytes({ sha256: version.sha256, text, method: extracted.method ?? "automatic-extraction", verification: extracted.verification ?? "\uC790\uB3D9 \uBCF8\uBB38 \uCD94\uCD9C \xB7 \uB0B4\uC6A9 \uAC80\uC99D \uBC0F \uCD5C\uC2E0\uC131 \uBCC4\uB3C4 \uD655\uC778" }) });
  }
  if (current) {
    let text;
    if (incomingText?.version.id === current.id) text = { sha256: current.sha256, text: incomingText.extracted.text, method: incomingText.extracted.method ?? "automatic-extraction", verification: incomingText.extracted.verification ?? "\uC790\uB3D9 \uBCF8\uBB38 \uCD94\uCD9C \xB7 \uB0B4\uC6A9 \uAC80\uC99D \uBC0F \uCD5C\uC2E0\uC131 \uBCC4\uB3C4 \uD655\uC778" };
    else text = textFor(current);
    if (!text.text.trim() || containsCredential(text.text) || current.sourceKind === "sensitive" || current.sourceKind === "image") throw new DataBankError(409, "\uBBFC\uAC10\uC790\uB8CC\xB7\uC774\uBBF8\uC9C0 \uB610\uB294 \uAC80\uD1A0\uB418\uC9C0 \uC54A\uC740 \uBCF8\uBB38\uC740 \uCD5C\uC2E0 \uC0C1\uB2F4 \uC790\uB8CC\uB85C \uC9C0\uC815\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    const sourceKind = /설계|design/i.test((current.category ?? "") + " " + affected.title) ? "design" : /감사|검수|audit/i.test(current.category ?? "") ? "audit" : "guide";
    const source = { id: current.sha256, name: current.name, sha256: current.sha256, bytes: readDocument(current.documentId)?.info.size ?? 0, blocks: 0, pageCount: null, status: /ocr/i.test(text.method) ? "ocr-extracted-review-needed" : "bank-current-extracted", ocrPending: [], verification: text.verification, bankFamilyId: affected.id, bankVersionId: current.id, originalDocumentId: current.documentId };
    const blocks = text.text.split(/\n/).filter((line) => line.trim()).flatMap((line, index) => {
      const chunks = [];
      for (let offset = 0; offset < line.length; offset += 8e3) chunks.push({ location: `line:${index + 1}${offset ? `#part:${Math.floor(offset / 8e3) + 1}` : ""}`, text: line.slice(offset, offset + 8e3), method: text.method });
      return chunks;
    });
    source.blocks = blocks.length;
    const recordTarget = import_node_path3.default.join(corpusRoot, "records", current.sha256 + ".json");
    const record = readJson(recordTarget, null);
    const existingUsable = object(record) && object(record.document) && record.document.id === current.sha256 && record.document.sha256 === current.sha256 && Array.isArray(record.blocks) && record.blocks.length > 0;
    if (!existingUsable) writes.push({ target: recordTarget, content: bytes({ document: source, blocks }) });
    const sourceIndex = manifest.documents.findIndex((item) => item.id === current.sha256);
    if (sourceIndex < 0) manifest.documents.push(existingUsable ? { ...record.document, bankFamilyId: affected.id, bankVersionId: current.id, originalDocumentId: current.documentId } : source);
    else manifest.documents[sourceIndex] = { ...manifest.documents[sourceIndex], bankFamilyId: affected.id, bankVersionId: current.id, originalDocumentId: current.documentId };
    const entryIndex = finalEntries.findIndex((entry) => entry.id === current.sha256);
    const previousEntry = entryIndex >= 0 ? finalEntries[entryIndex] : void 0;
    const nextEntry = { id: current.sha256, enabled: current.consultationEnabled, kind: previousEntry?.kind ?? sourceKind, priority: previousEntry?.priority ?? 900, bankFamilyId: affected.id, bankVersionId: current.id };
    if (entryIndex < 0) finalEntries.push(nextEntry);
    else if (preservePolicies) finalEntries[entryIndex] = { ...finalEntries[entryIndex], bankFamilyId: affected.id, bankVersionId: current.id };
    else {
      finalEntries[entryIndex] = { ...finalEntries[entryIndex], ...nextEntry };
      delete finalEntries[entryIndex].supersededBy;
    }
  }
  for (const version of affected.versions) {
    if (version.id === current?.id) continue;
    const entryIndex = finalEntries.findIndex((entry) => entry.id === version.sha256);
    const previousEntry = entryIndex >= 0 ? finalEntries[entryIndex] : void 0;
    const excluded = version.sourceKind === "image" || version.sourceKind === "sensitive";
    const next = { id: version.sha256, enabled: false, kind: excluded ? version.sourceKind : previousEntry?.kind ?? "guide", priority: previousEntry?.priority ?? 0, bankFamilyId: affected.id, bankVersionId: version.id, ...current ? { supersededBy: current.sha256 } : {} };
    if (entryIndex < 0) finalEntries.push(next);
    else if (preservePolicies && !excluded && version.status !== "archived") finalEntries[entryIndex] = { ...finalEntries[entryIndex], bankFamilyId: affected.id, bankVersionId: version.id };
    else finalEntries[entryIndex] = { ...finalEntries[entryIndex], ...next };
  }
  if (manifest.documents.length > 500 || finalEntries.length > 1e3) throw new DataBankError(413, "\uC790\uB8CC\uC2E4 \uC9C0\uC2DD \uC0C9\uC778 \uD55C\uB3C4\uC5D0 \uB3C4\uB2EC\uD588\uC2B5\uB2C8\uB2E4.");
  manifest.importedAt = bank.updatedAt;
  const auditFile = import_node_path3.default.join(bankRoot(), "audit.json");
  const audit = readJson(auditFile, []);
  if (!Array.isArray(audit)) throw new DataBankError(503, "\uC790\uB8CC\uC2E4 \uBCC0\uACBD \uAE30\uB85D\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  audit.push({ at: bank.updatedAt, actor, action, familyId: affected.id, currentVersionId: affected.currentVersionId ?? null, revision: bank.revision });
  writes.push({ target: manifestFile, content: bytes(manifest) }, { target: stateFile(), content: bytes(bank) }, { target: auditFile, content: bytes(audit.slice(-2e3)) }, { target: policyFile, content: bytes({ ...policy, version: 1, updatedAt: bank.updatedAt, entries: finalEntries }) });
  commit(writes, { target: policyFile, content: bytes({ ...policy, version: 1, entries: disabledEntries }) }, retainLock);
}
function validateActor(actor) {
  if (typeof actor !== "string" || !actor.trim() || actor.length > 120 || /[\x00-\x1f]/.test(actor)) throw new DataBankError(400, "\uAD00\uB9AC\uC790 \uD655\uC778 \uC815\uBCF4\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.");
}
async function ingestBankDocument(document, inputBytes, options, actor) {
  validateActor(actor);
  if (!document || !UUID.test(document.id) || typeof document.name !== "string" || document.name.length > 200 || /[\\/\x00-\x1f]/.test(document.name) || !(inputBytes instanceof Uint8Array) || inputBytes.byteLength < 1 || inputBytes.byteLength > MAX_ORIGINAL || inputBytes.byteLength !== document.size) throw new DataBankError(400, "\uBCF4\uAD00\uD55C \uC6D0\uBCF8 \uD30C\uC77C\uACFC \uD06C\uAE30\uB97C \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  if (!options || options.familyId !== void 0 && !UUID.test(options.familyId) || options.category !== void 0 && (typeof options.category !== "string" || options.category.length > 100) || options.allowConsultation !== void 0 && typeof options.allowConsultation !== "boolean" || options.preserveExistingReference !== void 0 && typeof options.preserveExistingReference !== "boolean") throw new DataBankError(400, "\uC790\uB8CC\uC2E4 \uB4F1\uB85D \uC870\uAC74\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
  const sha256 = hash(inputBytes);
  const originalPolicy = readJson(import_node_path3.default.join(dataRoot(), "reference-corpus/knowledge-policy.json"), null);
  const originalPolicyEntry = object(originalPolicy) && Array.isArray(originalPolicy.entries) ? originalPolicy.entries.find((entry) => object(entry) && entry.id === sha256) : void 0;
  const classifiedSensitive = object(originalPolicyEntry) && originalPolicyEntry.kind === "sensitive";
  let extracted;
  if (classifiedSensitive || sensitiveName2(document.name + " " + (options.category ?? document.category))) extracted = { status: "review", text: "", sourceKind: "sensitive", reason: "\uBBFC\uAC10\uC790\uB8CC\uB294 \uAD00\uB9AC\uC790 \uC6D0\uBCF8 \uBCF4\uAD00\uB9CC \uC81C\uACF5\uD558\uBA70 \uC0C1\uB2F4 \uAC80\uC0C9\uC5D0 \uC0AC\uC6A9\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4." };
  else if (imageName(document.name)) extracted = { status: "unsupported", text: "", sourceKind: "image", reason: "\uC774\uBBF8\uC9C0\uB294 \uAD00\uB9AC\uC790 \uC6D0\uBCF8\uC73C\uB85C \uBCF4\uAD00\uD558\uBA70 \uC0C1\uB2F4 \uAC80\uC0C9\uC5D0 \uC0AC\uC6A9\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4." };
  else extracted = (options.preserveExistingReference ? existingReference(document, sha256) : null) ?? await extractBankDocument(document.name, inputBytes);
  if (extracted.text.length > MAX_TEXT) extracted = { status: "review", text: "", sourceKind: extracted.sourceKind, reason: "\uBCF8\uBB38 \uAE38\uC774\uAC00 \uC790\uB3D9 \uD1B5\uD569 \uD55C\uB3C4\uB97C \uCD08\uACFC\uD574 \uC6D0\uBCF8 \uAC80\uD1A0\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4." };
  if (containsCredential(extracted.text)) extracted = { status: "review", text: "", sourceKind: "sensitive", reason: "\uBBFC\uAC10\uC815\uBCF4\uAC00 \uD3EC\uD568\uB420 \uC218 \uC788\uC5B4 \uC6D0\uBCF8\uB9CC \uAD00\uB9AC\uC790 \uC790\uB8CC\uC2E4\uC5D0 \uBCF4\uAD00\uD569\uB2C8\uB2E4." };
  if (extracted.status === "ready" && !extracted.text.trim()) extracted = { ...extracted, status: "review", reason: "\uC790\uB3D9 \uD1B5\uD569\uD560 \uBCF8\uBB38\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4." };
  return withBankLock((retainLock) => {
    const stored = readDocument(document.id);
    if (!stored || stored.info.name !== document.name || stored.info.size !== document.size || hash(stored.bytes) !== sha256) throw new DataBankError(409, "\uBCF4\uAD00\uB41C \uC6D0\uBCF8\uC774 \uBCC0\uACBD\uB418\uC5C8\uAC70\uB098 \uD734\uC9C0\uD1B5\uC73C\uB85C \uC774\uB3D9\uD588\uC2B5\uB2C8\uB2E4. \uC790\uB8CC\uB97C \uB2E4\uC2DC \uBD88\uB7EC\uC640 \uC8FC\uC138\uC694.");
    const bank = readDataBank();
    for (const family2 of bank.families) {
      const duplicate = family2.versions.find((version2) => version2.sha256 === sha256);
      if (duplicate) return { bank, familyId: family2.id, versionId: duplicate.id, duplicate: true };
    }
    if (bank.families.flatMap((family2) => family2.versions).length >= 2e3) throw new DataBankError(413, "\uC790\uB8CC\uC2E4 \uBC84\uC804 \uC800\uC7A5 \uD55C\uB3C4\uC5D0 \uB3C4\uB2EC\uD588\uC2B5\uB2C8\uB2E4.");
    const title = normalizeBankTitle(document.name);
    let family = options.familyId ? bank.families.find((item) => item.id === options.familyId) : bank.families.find((item) => item.title.normalize("NFKC").toLocaleLowerCase("ko-KR") === title.toLocaleLowerCase("ko-KR"));
    if (options.familyId && !family) throw new DataBankError(404, "\uC120\uD0DD\uD55C \uBB38\uC11C \uBB36\uC74C\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    if (!family) {
      if (bank.families.length >= 500) throw new DataBankError(413, "\uC790\uB8CC\uC2E4 \uBB38\uC11C \uBB36\uC74C \uD55C\uB3C4\uC5D0 \uB3C4\uB2EC\uD588\uC2B5\uB2C8\uB2E4.");
      family = { id: (0, import_node_crypto.randomUUID)(), title, versions: [] };
      bank.families.push(family);
    }
    const current = family.versions.find((version2) => version2.id === family.currentVersionId);
    const versionLabel = bankVersionLabel(document.name);
    const comparison = compareBankVersionLabels(versionLabel, current?.versionLabel);
    const uploadedAt = typeof document.createdAt === "string" && Number.isFinite(Date.parse(document.createdAt)) ? document.createdAt : (/* @__PURE__ */ new Date()).toISOString();
    const older = comparison === -1 || (comparison === null || comparison === 0) && current !== void 0 && Date.parse(uploadedAt) < Date.parse(current.uploadedAt);
    const safe = extracted.status === "ready" && extracted.sourceKind !== "sensitive" && extracted.sourceKind !== "image";
    const activate = safe && !older;
    const version = {
      id: (0, import_node_crypto.randomUUID)(),
      documentId: document.id,
      name: document.name,
      sha256,
      uploadedAt,
      status: activate ? "current" : "review",
      extraction: extracted.status,
      ...extracted.reason ? { reason: extracted.reason } : {},
      ...older ? { reason: "\uD45C\uC2DC\uB41C \uBC84\uC804 \uB610\uB294 \uC6D0\uBCF8 \uB4F1\uB85D \uC2DC\uC810\uC774 \uD604\uC7AC \uCD5C\uC2E0\uBCF8\uBCF4\uB2E4 \uC774\uC804\uC774\uB77C \uC790\uB3D9 \uAD50\uCCB4\uD558\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4. \uC6D0\uBCF8\uACFC \uBCC0\uACBD \uB0B4\uC5ED\uC740 \uBCF4\uAD00\uD588\uC2B5\uB2C8\uB2E4." } : {},
      summary: safe ? summarizeBankChanges(current ? textFor(current).text : "", extracted.text) : emptyBankSummary(),
      ...versionLabel ? { versionLabel } : {},
      textLength: extracted.text.length,
      sourceKind: extracted.sourceKind,
      consultationEnabled: options.allowConsultation !== false && safe && extracted.preservedPolicyEnabled !== false,
      category: options.category ?? document.category,
      documentAvailable: true
    };
    if (activate) {
      if (current) current.status = "superseded";
      family.currentVersionId = version.id;
    }
    family.versions.push(version);
    bank.revision++;
    bank.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    syncBank(bank, family, actor, "upload", retainLock, { version, extracted, preservePolicies: options.preserveExistingReference === true });
    return { bank, familyId: family.id, versionId: version.id, duplicate: false };
  });
}

// scripts/integrate-data-bank.ts
var sha = (value) => (0, import_node_crypto2.createHash)("sha256").update(value).digest("hex");
var object2 = (value) => !!value && typeof value === "object" && !Array.isArray(value);
function plainPath2(file) {
  let current = import_node_path4.default.resolve(file);
  for (; ; ) {
    if (import_node_fs4.default.existsSync(current) && import_node_fs4.default.lstatSync(current).isSymbolicLink()) throw Error("UNSAFE_MIGRATION_PATH");
    const parent = import_node_path4.default.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
function validateDirectory(dataDir) {
  plainPath2(dataDir);
  if (!import_node_path4.default.isAbsolute(dataDir) || !import_node_fs4.default.existsSync(import_node_path4.default.join(dataDir, "documents/index.json"))) throw Error("EXISTING_DOCUMENT_STORE_REQUIRED");
  if (/(?:^|[\\/])(?:public|dist|\.next|\.git)(?:[\\/]|$)/i.test(dataDir)) throw Error("PRIVATE_DATA_DIRECTORY_REQUIRED");
}
function saveResult(dataDir, result) {
  const directory = import_node_path4.default.join(dataDir, "data-bank");
  plainPath2(directory);
  import_node_fs4.default.mkdirSync(directory, { recursive: true });
  const target = import_node_path4.default.join(directory, "migration-result.json");
  const temporary = import_node_path4.default.join(directory, (0, import_node_crypto2.randomUUID)() + ".tmp");
  try {
    import_node_fs4.default.writeFileSync(temporary, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 384 });
    import_node_fs4.default.renameSync(temporary, target);
  } finally {
    if (import_node_fs4.default.existsSync(temporary)) import_node_fs4.default.unlinkSync(temporary);
  }
}
async function integrateDataBank(options) {
  const dataDir = import_node_path4.default.resolve(options.dataDir);
  validateDirectory(dataDir);
  const previousDataDir = process.env.BAREUN_DATA_DIR;
  process.env.BAREUN_DATA_DIR = dataDir;
  try {
    const inventory = documentInventory();
    if (inventory.documents.length > 1e3) throw Error("MIGRATION_DOCUMENT_COUNT_LIMIT");
    const initialBank = readDataBank();
    const known = new Set(initialBank.families.flatMap((family) => family.versions.map((version) => version.sha256)));
    const seen = /* @__PURE__ */ new Set();
    const policyPath = import_node_path4.default.join(dataDir, "reference-corpus/knowledge-policy.json");
    plainPath2(policyPath);
    let entries = [];
    if (import_node_fs4.default.existsSync(policyPath)) {
      if (import_node_fs4.default.statSync(policyPath).size > 2e6) throw Error("INVALID_KNOWLEDGE_POLICY");
      const policy = JSON.parse(import_node_fs4.default.readFileSync(policyPath, "utf8").replace(/^\uFEFF/, ""));
      if (!object2(policy) || !Array.isArray(policy.entries) || policy.entries.length > 1e3 || !policy.entries.every(object2)) throw Error("INVALID_KNOWLEDGE_POLICY");
      entries = policy.entries;
    }
    const result = { mode: options.apply ? "applied" : "dry-run", sourceDocuments: inventory.documents.length, integrated: 0, skippedExisting: 0, skippedDuplicate: 0, skippedTrash: inventory.trash.length, failed: 0, current: 0, currentEnabled: 0, review: 0, archived: 0, superseded: 0, revision: initialBank.revision };
    for (const document of [...inventory.documents].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
      try {
        const original = readDocument(document.id);
        if (!original || original.bytes.byteLength !== document.size) {
          result.failed++;
          continue;
        }
        const id = sha(original.bytes);
        if (known.has(id)) {
          result.skippedExisting++;
          continue;
        }
        if (seen.has(id)) {
          result.skippedDuplicate++;
          continue;
        }
        seen.add(id);
        if (!options.apply) {
          result.integrated++;
          continue;
        }
        const policy = entries.find((entry) => entry.id === id);
        const enabled = policy?.enabled === true && policy.supersededBy === void 0 && ["design", "guide", "audit"].includes(String(policy.kind));
        const next = await ingestBankDocument(document, original.bytes, { category: document.category, allowConsultation: enabled, preserveExistingReference: true }, options.actor ?? "data-bank-migration");
        if (next.duplicate) result.skippedDuplicate++;
        else result.integrated++;
        known.add(id);
      } catch (error) {
        const status = object2(error) ? error.status : void 0;
        if (status === 409 || status === 503) throw Error("MIGRATION_PAUSED_RETRY_AFTER_STORE_REVIEW");
        result.failed++;
      }
    }
    const bank = readDataBank();
    result.revision = bank.revision;
    for (const version of bank.families.flatMap((family) => family.versions)) {
      if (version.status === "current") {
        result.current++;
        if (version.consultationEnabled) result.currentEnabled++;
      } else if (version.status === "review") result.review++;
      else if (version.status === "archived") result.archived++;
      else result.superseded++;
    }
    if (options.apply) saveResult(dataDir, result);
    return result;
  } finally {
    if (previousDataDir === void 0) delete process.env.BAREUN_DATA_DIR;
    else process.env.BAREUN_DATA_DIR = previousDataDir;
  }
}
async function migrationMain(args) {
  let dataDir;
  let actor;
  let apply = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--data-dir" && args[i + 1]) dataDir = args[++i];
    else if (args[i] === "--actor" && args[i + 1]) actor = args[++i];
    else if (args[i] === "--apply") apply = true;
    else throw Error("INVALID_MIGRATION_ARGUMENT");
  }
  if (!dataDir) throw Error("DATA_DIRECTORY_REQUIRED");
  return integrateDataBank({ dataDir, apply, actor });
}
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  migrationMain(process.argv.slice(2)).then((result) => {
    console.log(JSON.stringify(result));
    if (result.failed > 0) process.exitCode = 2;
  }).catch((error) => {
    console.error(JSON.stringify({ error: error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "MIGRATION_FAILED_CHECK_PRIVATE_STORE" }));
    process.exitCode = 1;
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  integrateDataBank,
  migrationMain
});
