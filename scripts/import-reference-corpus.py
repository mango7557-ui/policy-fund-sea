"""Inventory user-supplied sources; preserve full text, tables and original bytes privately.
Run with the bundled Python (pypdf/Pillow). Never publish .data to GitHub Pages.
"""
from pathlib import Path
import argparse, hashlib, io, json, shutil, zipfile
from datetime import datetime, timezone
import xml.etree.ElementTree as ET

W = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
S = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

def office_blocks(raw, suffix):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if suffix == '.docx':
            result = []
            for part in z.namelist():
                if part == 'word/document.xml' or part.startswith(('word/header', 'word/footer', 'word/footnotes', 'word/endnotes')) and part.endswith('.xml'):
                    root = ET.fromstring(z.read(part))
                    for i, p in enumerate(root.findall('.//w:p', W), 1):
                        text = ''.join(n.text or '' for n in p.findall('.//w:t', W))
                        if text.strip(): result.append({'location': f'{part}:paragraph:{i}', 'text': text, 'method': 'ooxml'})
            return result
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            shared = [''.join(n.text or '' for n in item.findall('.//s:t', S)) for item in ET.fromstring(z.read('xl/sharedStrings.xml'))]
        result = []
        for part in z.namelist():
            if part.startswith('xl/worksheets/sheet') and part.endswith('.xml'):
                for row in ET.fromstring(z.read(part)).findall('.//s:row', S):
                    cells = []
                    for c in row.findall('s:c', S):
                        v = c.find('s:v', S)
                        value = v.text or '' if v is not None else ''
                        if c.get('t') == 's': value = shared[int(value)]
                        elif c.get('t') == 'inlineStr': value = ''.join(t.text or '' for t in c.findall('.//s:t', S))
                        formula = c.find('s:f', S)
                        cells.append({'cell': c.get('r'), 'value': value, 'formula': formula.text if formula is not None else None})
                    if cells: result.append({'location': f'{part}:row:{row.get("r")}', 'text': json.dumps(cells, ensure_ascii=False), 'method': 'ooxml'})
        return result

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--workspace', default=str(Path.cwd().parent))
    ap.add_argument('--downloads', default='D:/다운로드')
    ap.add_argument('--plans', default='C:/Users/cline/Desktop/AEO_GEO_6개_실행플랜_2026-11-29')
    ap.add_argument('--output', default='.data/reference-corpus')
    ap.add_argument('--add-file', action='append', type=Path, default=[],
                    help='Add a named attachment to the existing private inventory')
    ap.add_argument('--applications', type=Path,
                    help='Private JSON mapping source filenames to review notes and evidence')
    args = ap.parse_args()
    out = Path(args.output)
    (out/'originals').mkdir(parents=True, exist_ok=True)
    (out/'records').mkdir(exist_ok=True)
    (out/'ocr-images').mkdir(exist_ok=True)
    sources = []
    manifest_path = out/'manifest.json'
    previous = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
    applications = json.loads(args.applications.read_text(encoding='utf-8-sig')) if args.applications else {}
    for p in args.add_file:
        if p.suffix.lower() not in ('.docx','.xlsx','.pdf','.txt','.png'):
            raise ValueError(f'Unsupported attachment: {p.name}')
        if p.suffix.lower() == '.png' and not applications.get(p.name, {}).get('summary'):
            raise ValueError(f'A reviewed description is required for {p.name}')
        sources.append((p.name, p.read_bytes(), str(p)))
    for directory in ([] if args.add_file else [Path(args.workspace), Path(args.downloads), Path(args.plans)]):
        if not directory.exists(): continue
        for p in sorted(directory.iterdir()):
            allowed = p.name.startswith('바른자금_') or p.name in ['2027년 경영지원서비스 가이드북(프라임경영기술).pdf','2027년 경영지원서비스 브로셔(프라임경영기술).pdf','정책자금 플랫폼 개발자료_2026-11-01.docx'] or directory == Path(args.plans)
            if p.is_file() and p.suffix.lower() in ['.docx','.pdf','.xlsx','.txt'] and allowed:
                sources.append((p.name,p.read_bytes(),str(p)))
    archive = Path(args.workspace)/'bareun-reference-transfer.zip'
    if archive.exists() and not args.add_file:
        with zipfile.ZipFile(archive) as z:
            sources.extend((Path(name).name,z.read(name),f'{archive.name}!{name}') for name in z.namelist() if Path(name).suffix.lower() in ['.docx','.xlsx','.pdf'])
    by_hash = {d['id']: d for d in previous.get('documents', [])}
    for name, raw, origin in sources:
        digest = hashlib.sha256(raw).hexdigest()
        if digest in by_hash:
            known = by_hash[digest]
            known['origins'] = list(dict.fromkeys([*known.get('origins', []), origin]))
            continue
        suffix = Path(name).suffix.lower()
        doc = {'id': digest, 'name': name, 'sha256': digest, 'bytes':len(raw), 'origins':[origin], 'kind':'design' if '설계' in name else 'reference', 'status':'extracted', 'blocks':0, 'pageCount':None, 'ocrPending':[], 'verification':'원문 추출 · 정책 최신성 및 운영 구현 완료와 별개'}
        (out/'originals'/f'{digest}{suffix}').write_bytes(raw)
        # Resume only records bound to these exact original bytes. Preserve human/OCR work.
        previous_path = out/'records'/f'{digest}.json'
        if previous_path.exists():
            previous_record = json.loads(previous_path.read_text(encoding='utf-8'))
            if previous_record.get('document', {}).get('sha256') == digest and previous_record.get('blocks'):
                restored = previous_record['document']
                restored['origins'] = list(dict.fromkeys(restored.get('origins', []) + [origin]))
                restored['blocks'] = len(previous_record['blocks'])
                by_hash[digest] = restored
                continue
        blocks = []
        if suffix in ['.docx','.xlsx']: blocks = office_blocks(raw,suffix)
        elif suffix == '.png':
            doc['status'] = 'visually-reviewed'
            blocks = [{'location':'image:1','text':applications[name]['summary'],'method':'visual-review'}]
        elif suffix == '.txt': blocks = [{'location':f'line:{i}','text':t,'method':'text'} for i,t in enumerate(raw.decode('utf-8-sig').splitlines(),1) if t.strip()]
        elif suffix == '.pdf':
            from pypdf import PdfReader
            pdf = PdfReader(io.BytesIO(raw))
            doc['pageCount'] = len(pdf.pages)
            for i,page in enumerate(pdf.pages,1):
                text = page.extract_text() or ''
                if len(text.strip()) > 40: blocks.append({'location':f'page:{i}','text':text,'method':'pdf-text'})
                else:
                    doc['ocrPending'].append(i)
                    # Render the complete page, including text overlays and image transforms.
                    import pypdfium2 as pdfium
                    with pdfium.PdfDocument(raw) as rendered:
                        bitmap = rendered[i-1].render(scale=2)
                        bitmap.to_pil().convert('RGB').save(out/'ocr-images'/f'{digest}-{i}-render.png')
                        bitmap.close()
        doc['blocks'] = len(blocks)
        if doc['ocrPending']: doc['status'] = 'ocr-pending'
        (out/'records'/f'{digest}.json').write_text(json.dumps({'document':doc,'blocks':blocks},ensure_ascii=False,indent=2),encoding='utf-8')
        by_hash[digest] = doc
    documents = list(by_hash.values())
    for doc in documents:
        if doc['name'] in applications:
            doc['application'] = applications[doc['name']]
    missing = ['2027년 경영지원서비스 브로셔(프라임경영기술).pdf']
    missing = [name for name in missing if not any(d['name']==name for d in documents)]
    manifest = {'version':1,'importedAt':datetime.now(timezone.utc).isoformat(),'documents':documents,'missing':missing}
    temporary = out/'manifest.next.json'
    temporary.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    temporary.replace(manifest_path)
    print(json.dumps({'documents':len(documents),'blocks':sum(d['blocks'] for d in documents),'ocrPages':sum(len(d['ocrPending']) for d in documents),'missing':missing},ensure_ascii=False))

if __name__ == '__main__': main()
