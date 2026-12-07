#!/usr/bin/env python3
from pathlib import Path
import html, json, re, struct, sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit

from site_stats import load_stats, server_count_label
ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'_site'
errors=[]
BASE_URL='https://tradlinker.com'


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.meta={}
        self.links=[]
        self.resources=[]
        self.cards=[]
        self.h1_count=0
        self.json_ld=[]
        self.in_json_ld=False
        self.language=''
        self.direction=''
        self.title=[]
        self.in_title=False
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs=dict(attrs)
        if tag=='html':
            self.language=attrs.get('lang','')
            self.direction=attrs.get('dir','')
        if tag=='title': self.in_title=True
        if tag=='meta': self.meta[attrs.get('name')]=attrs.get('content','')
        if tag=='link': self.links.append(attrs)
        if tag=='h1': self.h1_count+=1
        if 'data-card-page' in attrs: self.cards.append((tag,attrs))
        if tag in ('img','script') and attrs.get('src'): self.resources.append(attrs['src'])
        if tag=='a' and attrs.get('href'): self.resources.append(attrs['href'])
        if tag=='link' and attrs.get('rel') in ('stylesheet','icon','apple-touch-icon'): self.resources.append(attrs.get('href',''))
        if tag=='script': self.in_json_ld=attrs.get('type')=='application/ld+json'

    def handle_data(self, text):
        if self.in_json_ld: self.json_ld.append(text)
        if self.in_title: self.title.append(text)

    def handle_endtag(self, tag):
        if tag=='script': self.in_json_ld=False
        if tag=='title': self.in_title=False

    def link(self, rel):
        return [item for item in self.links if item.get('rel')==rel]


def local_file(url, base=BASE_URL+'/'):
    parsed=urlsplit(urljoin(base,url))
    if parsed.scheme not in ('http','https') or parsed.hostname!='tradlinker.com': return None
    target=(SITE/unquote(parsed.path).lstrip('/')).resolve()
    if not target.is_relative_to(SITE.resolve()): raise ValueError(f'URL outside site: {url}')
    if target.is_dir(): target=target/'index.html'
    return target


if not (SITE/'index.html').is_file():
    raise SystemExit('Missing build output: run scripts/build.py successfully first')

pages={}
for p in SITE.rglob('*.html'):
    text=p.read_text(encoding='utf-8')
    page=Page(text)
    pages[p.resolve()]=page
    if p.name not in ('index.html','404.html') and p.parent==SITE:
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
    for resource in page.resources:
        target=local_file(resource, BASE_URL+'/'+p.relative_to(SITE).as_posix())
        if target is not None and not target.is_file():
            errors.append(f'{p}: missing internal resource {resource}')
    icons=page.link('icon')
    if not any(item.get('href')=='/favicon.ico' for item in icons):
        errors.append(f'{p}: missing standard favicon')
    if not any(item.get('type')=='image/png' and item.get('sizes')=='180x180' for item in icons):
        errors.append(f'{p}: missing large PNG favicon')
    for tag,attrs in page.cards:
        if tag!='a' or not attrs.get('href'):
            errors.append(f'{p}: product card needs a native link')
    for data in page.json_ld:
        try: json.loads(data)
        except ValueError: errors.append(f'{p}: invalid structured data')

try:
    ns={'s':'http://www.sitemaps.org/schemas/sitemap/0.9','x':'http://www.w3.org/1999/xhtml'}
    sitemap=ET.parse(SITE/'sitemap.xml').getroot()
    languages=json.loads((ROOT/'src/config/languages.json').read_text(encoding='utf-8'))
    published=[item for item in languages if item.get('published')]
    language_by_code={item['code']:item for item in published}
    localized_meta={item['code']:json.loads((ROOT/'src/content'/item['code']/'site.json').read_text(encoding='utf-8'))['pages'] for item in published}
    indexed={}
    for row in sitemap.findall('s:url',ns):
        url=row.findtext('s:loc',namespaces=ns)
        if not url or not url.startswith(BASE_URL+'/'):
            errors.append(f'Invalid sitemap URL: {url}'); continue
        if url in indexed: errors.append(f'Duplicate sitemap URL: {url}')
        indexed[url]={item.get('hreflang'):item.get('href') for item in row.findall('x:link',ns)}
        page=pages.get(local_file(url))
        if page is None:
            errors.append(f'Sitemap URL has no HTML page: {url}'); continue
        if 'noindex' in page.meta.get('robots',''):
            errors.append(f'Sitemap URL cannot be indexed: {url}')
        if page.h1_count!=1: errors.append(f'{url}: expected one h1')
        if not page.meta.get('description'): errors.append(f'{url}: missing description')
        parts=urlsplit(url).path.strip('/').split('/')
        code=parts[0]
        page_name=parts[1] if len(parts)>1 else 'home'
        language=language_by_code.get(code)
        if language is None:
            errors.append(f'{url}: unknown published language')
        else:
            if page.language!=language['hreflang'] or page.direction!=language['dir']:
                errors.append(f'{url}: incorrect language or text direction')
            meta=localized_meta[code][page_name]
            if ''.join(page.title).strip()!=meta['title'] or page.meta.get('description')!=meta['description']:
                errors.append(f'{url}: title or description does not match the localized content')
            if code!='en' and (meta['title']==localized_meta['en'][page_name]['title'] or meta['description']==localized_meta['en'][page_name]['description']):
                errors.append(f'{url}: untranslated English title or description')
        if [item.get('href') for item in page.link('canonical')]!=[url]:
            errors.append(f'{url}: canonical must point to this URL')
        html_alternates={item.get('hreflang'):item.get('href') for item in page.link('alternate')}
        if html_alternates!=indexed[url]: errors.append(f'{url}: HTML and sitemap alternates differ')
    expected={f'{BASE_URL}/{item["code"]}/{slug}' for item in published for slug in ('','tradlinker/','tradassist/','tradcoord/')}
    if set(indexed)!=expected: errors.append('Sitemap does not match all published public pages')
    for url,alternates in indexed.items():
        path_parts=urlsplit(url).path.strip('/').split('/')
        expected_default=BASE_URL+'/en/' if len(path_parts)==1 else BASE_URL+'/en/'+path_parts[-1]+'/'
        if alternates.get('x-default')!=expected_default: errors.append(f'{url}: incorrect default language target')
        for language,target in alternates.items():
            if target not in indexed: errors.append(f'{url}: alternate is not indexable: {target}')
            elif indexed[target]!=alternates: errors.append(f'{url}: language links are not reciprocal with {target}')
    root_text=(SITE/'index.html').read_text(encoding='utf-8')
    root_page=pages[(SITE/'index.html').resolve()]
    if 'noindex' not in root_page.meta.get('robots','') or [item.get('href') for item in root_page.link('canonical')]!=[BASE_URL+'/en/']:
        errors.append('Language router must keep locale pages as the indexing targets')
    if 'navigator.languages' not in root_text or 'location.replace(' not in root_text:
        errors.append('Language router must preserve automatic arrival by browser language')
    if any(f'href="/{item["code"]}/"' not in root_text for item in published):
        errors.append('Language router needs fallback links for every published language')
    robots=(SITE/'robots.txt').read_text(encoding='utf-8')
    if f'Sitemap: {BASE_URL}/sitemap.xml' not in robots: errors.append('robots.txt must declare sitemap.xml')
    # Check that every declared icon really exists at its advertised size.
    for filename,size in [('favicon.png',180),('image/favicon-32.png',32),('image/favicon-48.png',48),('image/apple-touch-icon.png',180)]:
        data=(SITE/filename).read_bytes()
        if data[:8]!=b'\x89PNG\r\n\x1a\n' or struct.unpack('>II',data[16:24])!=(size,size):
            errors.append(f'Invalid PNG favicon dimensions: {filename}')
    ico=(SITE/'favicon.ico').read_bytes()
    reserved,kind,count=struct.unpack_from('<HHH',ico)
    sizes=set()
    for index in range(count):
        width,height,_,_,_,_,length,offset=struct.unpack_from('<BBBBHHII',ico,6+16*index)
        sizes.add((width,height))
        payload=ico[offset:offset+length]
        if len(payload)!=length or payload[:8]!=b'\x89PNG\r\n\x1a\n' or struct.unpack('>II',payload[16:24])!=(width,height):
            errors.append('Corrupt favicon.ico image payload')
    if (reserved,kind)!=(0,1) or not {(16,16),(32,32),(48,48)}.issubset(sizes):
        errors.append('favicon.ico must contain valid 16, 32 and 48 pixel icons')
except (OSError,ValueError,TypeError,KeyError,ET.ParseError,struct.error) as error:
    errors.append(f'Invalid SEO or favicon output: {error}')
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
print(f'Checked {len(pages)} HTML files, {len(indexed)} indexable URLs in {len(published)} languages, localized metadata, language alternates, internal resources and favicons: OK')
