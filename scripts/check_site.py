#!/usr/bin/env python3
from pathlib import Path
import html, json, re, sys

from site_stats import load_stats, server_count_label
ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'_site'
errors=[]
for p in SITE.rglob('*.html'):
    text=p.read_text(encoding='utf-8')
    if p.name!='404.html' and p.parent==SITE:
        continue
    if '<html ' in text and ' lang=' not in text:
        errors.append(f'{p}: missing lang')
    if p.parent != SITE and '<link rel="canonical"' not in text and p.name!='404.html':
        errors.append(f'{p}: missing canonical')
    # No source Markdown URLs should leak into generated pages.
    if re.search(r'href="[^"]+\.md(?:[?#"]|$)', text):
        errors.append(f'{p}: leaked .md link')
    if '{{SERVER_COUNT}}' in text:
        errors.append(f'{p}: unresolved server count')
try:
    stats = load_stats(SITE/'stats.json')
    languages = json.loads((ROOT/'src/config/languages.json').read_text(encoding='utf-8'))
    interfaces = json.loads((ROOT/'src/config/interface.json').read_text(encoding='utf-8'))
    for language in languages:
        if not language.get('published'):
            continue
        code = language['code']
        page = SITE/code/'index.html'
        expected = html.escape(server_count_label(stats, code, interfaces[code]))
        if expected not in page.read_text(encoding='utf-8'):
            errors.append(f'{page}: incorrect server count')
except (OSError, ValueError, KeyError, TypeError) as error:
    errors.append(f'Invalid public statistics: {error}')
if errors:
    print('\n'.join(errors), file=sys.stderr)
    raise SystemExit(1)
print(f'Checked {sum(1 for _ in SITE.rglob("*.html"))} HTML files: OK')
