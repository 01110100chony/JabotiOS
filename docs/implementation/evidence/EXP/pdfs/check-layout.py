"""Read-only PDF evidence checks; visual inspection remains a separate gate."""
import hashlib
import json
import re
from pathlib import Path
import pdfplumber
from pypdf import PdfReader

root = Path.cwd()
directory = root / 'docs/implementation/evidence/EXP/pdfs'
results = []
for name in ['job-v1-baseline', 'job-v2-short', 'job-v2-long']:
    path = directory / (name + '.pdf')
    reader = PdfReader(path)
    raw = json.loads((directory / (name + '.json')).read_text(encoding='utf-8'))
    snapshot = raw.get('snapshot', raw)
    texts = [page.extract_text() or '' for page in reader.pages]
    violations = []
    with pdfplumber.open(path) as doc:
        for number, page in enumerate(doc.pages, 1):
            outside = [char for char in page.chars if char.get('text', '').strip() and (char['x0'] < 43 or char['x1'] > 553 or char['top'] < 20 or char['bottom'] > 825)]
            if outside:
                violations.append({'page': number, 'charactersOutsideContent': len(outside)})
    if violations:
        raise AssertionError(f'{name}: text outside page content {violations}')
    checks = {'pageBounds': 'PASS'}
    if snapshot['templateVersion'] == 'job-v1':
        assert hashlib.sha256(path.read_bytes()).hexdigest() == raw['checksumSha256'] == '895093c214d70713bbdedc8685595779c07e43f9ec08e5f17d62a50487314312'
        checks['legacyBytes'] = 'PASS'
    else:
        body = []
        for number, text in enumerate(texts, 1):
            assert 'jabotiOS' in text and 'ORDEM DE SERVIÇO' in text and snapshot['publicNumber'] in text
            assert f'Página {number} de {len(texts)}' in text
            for line in text.splitlines():
                if line == snapshot['publicNumber'] or line.startswith('jabotiOS') or line == 'ORDEM DE SERVIÇO' or re.fullmatch(r'Página \d+ de \d+', line) or line.endswith('(continuação)'):
                    continue
                body.append(line)
        normalized = re.sub(r'\s+', '', '\n'.join(body))
        expected = [snapshot['organizationName'], snapshot['jobTitle'], snapshot['customerName'], snapshot['statusLabel']]
        for section in snapshot['sections']:
            for entry in section['entries']:
                if entry['title']:
                    expected.append(entry['title'])
                expected.extend(entry['details'])
        for value in expected:
            assert re.sub(r'\s+', '', value) in normalized, f'{name}: content missing or truncated'
        checks.update({'headersEveryPage': 'PASS', 'pageNumbers': 'PASS', 'allSnapshotText': 'PASS'})
    results.append({'file': str(path.relative_to(root)).replace('\\', '/'), 'pages': len(texts), 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'checks': checks, 'visualInspection': 'All rendered pages inspected separately at 90dpi'})
report = {'status': 'PASS', 'renderer': 'Poppler pdftoppm at90dpi', 'extractors': 'pypdf/pdfplumber from bundled runtime26.1025.11240', 'documents': results, 'boundary': 'Synthetic fixture layout/content evidence only. Private download authorization uses actual app/Storage/runtime tests.'}
(directory / 'layout-checks.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'status': 'PASS', 'documents': [{'pages': r['pages'], 'sha256': r['sha256']} for r in results]}))
