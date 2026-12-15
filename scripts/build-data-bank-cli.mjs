import { build } from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--outfile')) throw new Error('Use --outfile <private CLI path> or omit it.');
const outfile = path.resolve(root, args[1] || '.data/data-bank-tools/integrate-data-bank.cjs');
fs.mkdirSync(path.dirname(outfile), { recursive: true });
await build({ entryPoints: [path.join(root, 'scripts/integrate-data-bank.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['pdfjs-dist', 'pdfjs-dist/*'], logLevel: 'silent', sourcemap: false });
console.log(JSON.stringify({ built: true, format: 'cjs', externalPdfParser: true }));
