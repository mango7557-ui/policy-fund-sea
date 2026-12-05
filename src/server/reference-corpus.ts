import fs from "node:fs";
import path from "node:path";

type Application = { summary: string; application: string; evidence: string[]; remaining: string };
type Source = { id: string; name: string; sha256: string; bytes: number; blocks: number; pageCount: number | null; status: string; ocrPending: number[]; verification: string; application?: Application };
type Block = { location: string; text: string; method: string; confidence?: number };
const directory = () => path.resolve(process.env.BAREUN_DATA_DIR || path.join(process.cwd(), ".data"), "reference-corpus");
export function implementationInventory(){
  const file=path.join(directory(),'implementation.json');
  return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{requirements:[],verification:'요구사항 대조표가 아직 설치되지 않았습니다.'};
}
export function referenceInventory() {
  const file = path.join(directory(), "manifest.json");
  if (!fs.existsSync(file)) return { importedAt: null, documents: [], missing: [], available: false };
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  return { available: true, importedAt: manifest.importedAt, missing: manifest.missing,
    documents: manifest.documents.map(({ id, name, sha256, bytes, blocks, pageCount, status, ocrPending, verification, application }: Source) =>
      ({ id, name, sha256, bytes, blocks, pageCount, status, ocrPending, verification, application })) as Source[] };
}
export function searchReference(id: string, query: string, page: number) {
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  const source = referenceInventory().documents.find((d: Source) => d.id === id);
  if (!source) return null;
  const record = JSON.parse(fs.readFileSync(path.join(directory(), "records", id + ".json"), "utf8"));
  const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const blocks = (record.blocks as Block[]).filter(block => tokens.every(token => block.text.toLocaleLowerCase().includes(token)));
  const start = Math.max(0, page) * 20;
  return { source, total: blocks.length, page, blocks: blocks.slice(start, start + 20) };
}
