#!/usr/bin/env python3
"""Builds the Draft 3 agreement PDF from agreement.html (the text source).

agreement.html holds the contract wording. This script re-lays it out (cover, contents,
hanging clause numbers, signature grid, schedules), renders it with Playwright, fills the
contents page numbers from the real render, and merges cover + body.
Run:  NODE_PATH=$(npm root -g) python3 build.py
"""
import re, subprocess, os, sys, tempfile
import pypdf

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = open(os.path.join(HERE, 'agreement.html'), encoding='utf-8').read()
OUT = os.path.join(HERE, 'Phronesis-Carthigan-Agreement-DRAFT_3.pdf')
TMP = tempfile.mkdtemp(prefix='phr_')

CSS = r"""
:root{--green:#00785A;--deep:#005a43;--tint:#eaf4f0;--tint2:#f6faf8;--ink:#1b1b1b;--grey:#6b6b6b;--rule:#d9dedc}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:"Liberation Sans",Arial,Helvetica,sans-serif;font-size:9.6pt;line-height:1.43;color:var(--ink);margin:0;text-align:left}
p{margin:0 0 6pt;orphans:3;widows:3}
b{font-weight:700}
h1{font-size:19pt;line-height:1.2;letter-spacing:.8pt;text-transform:uppercase;margin:0 0 6pt;color:var(--ink)}
.rule{height:3px;background:var(--green);margin:0 0 8pt;width:100%}
.draftnote{background:var(--tint);border-left:4px solid var(--green);padding:5pt 9pt;font-size:8.6pt;color:#2d4a41;margin:0 0 12pt}
h3.part{color:var(--green);font-size:10.5pt;text-transform:uppercase;letter-spacing:1.6pt;margin:15pt 0 7pt;break-after:avoid;display:flex;align-items:center;gap:8pt}
h3.part:after{content:"";flex:1;height:1px;background:var(--rule)}
h2{font-size:11.6pt;margin:17pt 0 7pt;display:flex;align-items:center;break-after:avoid;color:var(--ink);padding-bottom:4pt;border-bottom:1px solid var(--rule)}
h2 .hn{display:inline-block;min-width:7.5mm;height:7.5mm;line-height:7.5mm;text-align:center;background:var(--green);color:#fff;font-weight:700;font-size:10.5pt;margin-right:3.5mm;border-radius:1.2mm;padding:0 1mm}
.cl{position:relative;padding-left:12mm;margin:0 0 5.5pt;orphans:3;widows:3}
.cl .n{position:absolute;left:0;top:0;color:var(--green);font-weight:700;font-size:9.2pt}
.cl.sub{margin-left:12mm;padding-left:8.5mm;margin-bottom:3.5pt}
.cl.sub .n{color:var(--grey);font-weight:600}
.cl.party{margin-left:0;padding-left:8mm}
.cl.cont{padding-left:12mm}
.cl.s{padding-left:8mm}
.note{font-style:italic;color:#444;font-size:9pt}
.pagebreak{break-before:page}
ul.dash{margin:0 0 7pt 12mm;padding:0;list-style:none}
ul.dash li{padding-left:5mm;position:relative;margin:0 0 2.5pt}
ul.dash li:before{content:"";position:absolute;left:0;top:.62em;width:2.4mm;height:2px;background:var(--green)}
table{width:100%;border-collapse:collapse;margin:6pt 0 10pt;font-size:8.8pt;text-align:left}
th{background:var(--green);color:#fff;padding:5pt 7pt;text-align:left;vertical-align:top;font-weight:700}
td{padding:5pt 7pt;border-bottom:1px solid var(--rule);vertical-align:top}
tr:nth-child(even) td{background:var(--tint2)}
tr{break-inside:avoid}
.sched{background:var(--tint);border-left:5px solid var(--green);padding:6pt 11pt;font-size:12.5pt;font-weight:700;color:var(--deep);margin:16pt 0 8pt;break-after:avoid}
.sched.first{margin-top:0}
.sched small{display:block;font-size:8pt;letter-spacing:1.6pt;color:var(--green);font-weight:700;margin-bottom:1pt}
/* contents */
.pagehead{font-size:19pt;font-weight:700;margin:0 0 5pt}
.toc-sec{color:var(--green);font-size:8.8pt;font-weight:700;letter-spacing:1.6pt;text-transform:uppercase;margin:10pt 0 4pt}
.guide-grid{display:grid;grid-template-columns:1fr 1fr;gap:5pt 8mm;margin-top:2pt}
.gi{background:var(--tint2);border-left:3px solid var(--green);padding:4pt 8pt;font-size:8.6pt;line-height:1.3}
.gi b{display:block;font-size:8.8pt}
.toc{display:flex;align-items:baseline;padding:1.7pt 0;font-size:9.8pt}
.toc .tn{width:9mm;color:var(--green);font-weight:700}
.toc .tt{white-space:nowrap}
.toc .dots{flex:1;border-bottom:1.2px dotted #9aa8a3;margin:0 3pt;transform:translateY(-2pt)}
.toc .tp{width:8mm;text-align:right;font-weight:700}
.guide{margin-top:18pt}
.guide table td:first-child{font-weight:700;width:32%}
/* signing */
.sigrid{display:grid;grid-template-columns:1fr 1fr;gap:10mm;margin:6pt 0 4pt}
.sigbox{border:1px solid var(--rule);border-top:3px solid var(--green);padding:8pt 11pt 10pt;break-inside:avoid}
.sigbox .lab{color:var(--green);font-weight:700;text-transform:uppercase;letter-spacing:1.2pt;font-size:8.6pt;margin-bottom:6pt}
.fld{border-bottom:1px solid #222;height:11mm}
.fld.sm{height:8mm}
.cap{font-size:7.6pt;color:var(--grey);margin:2pt 0 7pt;text-transform:uppercase;letter-spacing:.8pt}
.kv{font-size:9.4pt;margin:0 0 3pt}
.kv span{color:var(--grey);display:inline-block;width:14mm}
.stamp{border:1px dashed #aab5b0;height:15mm;margin-top:4pt;display:flex;align-items:center;justify-content:center;font-size:7.6pt;color:#8a8a8a;letter-spacing:.8pt;text-transform:uppercase}
.advbox{background:var(--tint2);border:1px solid var(--rule);border-left:5px solid var(--green);padding:9pt 12pt;margin-top:10pt;break-inside:avoid}
.advbox .lab{color:var(--green);font-weight:700;margin-bottom:3pt}
.advrow{display:grid;grid-template-columns:1.4fr 1fr 0.8fr;gap:8mm}
"""

def logo_svg(h=34):
    return f'''<svg height="{h}" viewBox="0 0 330 40" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Phronesis">
<g fill="none"><circle cx="16" cy="20" r="11" stroke="#1b1b1b" stroke-width="3.2"/><line x1="16" y1="6" x2="16" y2="34" stroke="#00785A" stroke-width="3.6"/></g>
<text x="48" y="29" font-family="Liberation Sans, Arial, sans-serif" font-weight="700" font-size="26" letter-spacing="7" fill="#1b1b1b">PHR</text>
<g fill="none"><circle cx="148" cy="20" r="11" stroke="#00785A" stroke-width="3.4"/><line x1="148" y1="5" x2="148" y2="35" stroke="#1b1b1b" stroke-width="3.6"/></g>
<text x="168" y="29" font-family="Liberation Sans, Arial, sans-serif" font-weight="700" font-size="26" letter-spacing="7" fill="#1b1b1b">NESIS</text></svg>'''

# ---------- split the text source ----------
i_main = SRC.index('<p><b>This Agreement is made on')
i_sign = SRC.index('<div class="pagebreak"></div>\n<h3 class="part" style="margin-top:0">Signed')
i_sched = SRC.index('<div class="pagebreak"></div>\n<div class="sched">SCHEDULE 1')
i_end = SRC.index('</body>')
MAIN, SCHED = SRC[i_main:i_sign], SRC[i_sched:i_end]

def relayout(block):
    out = []
    for ln in block.split('\n'):
        s = ln.strip()
        m = re.match(r'^<h2>(\d+)\. (.*)</h2>$', s)
        if m:
            out.append(f'<h2 id="c{m.group(1)}"><span class="hn">{m.group(1)}</span>{m.group(2)}</h2>'); continue
        m = re.match(r'^<p class="sub">\(([a-z]+)\)\s*(.*)</p>$', s)
        if m:
            out.append(f'<div class="cl sub"><span class="n">({m.group(1)})</span>{m.group(2)}</div>'); continue
        m = re.match(r'^<p class="sub">(\d)\.(?:&nbsp;)+(.*)</p>$', s)
        if m:
            out.append(f'<div class="cl party"><span class="n">{m.group(1)}.</span>{m.group(2)}</div>'); continue
        m = re.match(r'^<p>(\d+\.\d+A?|\d+\.|[A-D]\.)\s(.*)</p>$', s)
        if m:
            cls = 'cl s' if re.fullmatch(r'\d+\.', m.group(1)) or re.fullmatch(r'[A-D]\.', m.group(1)) else 'cl'
            out.append(f'<div class="{cls}"><span class="n">{m.group(1)}</span>{m.group(2)}</div>'); continue
        if s.startswith('<p>If the Founder does not serve a Reversion Election'):
            out.append('<div class="cl cont">' + s[3:-4] + '</div>'); continue
        out.append(ln)
    return '\n'.join(out)

MAIN = relayout(MAIN)
SCHED = relayout(SCHED)

# schedule headings -> banded headings
sched_titles = re.findall(r'<div class="sched"[^>]*>(SCHEDULE \d: [^<]*)</div>', SCHED)
def band(m):
    t = m.group(2)
    label, title = t.split(': ', 1)
    return f'<div class="sched" data-t="{t}"><small>{label}</small>{title}</div>'
SCHED = re.sub(r'<div class="sched"( style="[^"]*")?>(SCHEDULE \d: [^<]*)</div>', band, SCHED)
SCHED = SCHED.replace('<div class="pagebreak"></div>\n<div class="sched" data-t="SCHEDULE 1',
                      '<div class="pagebreak"></div>\n<div class="sched first" data-t="SCHEDULE 1', 1)
SCHED = SCHED.replace('<div class="pagebreak"></div>\n<div class="sched" data-t="SCHEDULE 3',
                      '<div class="pagebreak"></div>\n<div class="sched first" data-t="SCHEDULE 3', 1)

clauses = re.findall(r'<h2>(\d+)\. (.*?)</h2>', SRC)

SIGNING = '''
<div class="pagebreak"></div>
<h3 class="part" style="margin-top:0">Signed</h3>
<div class="sigrid">
  <div class="sigbox">
    <div class="lab">The Founder</div>
    <div class="fld"></div><div class="cap">Signature</div>
    <div class="kv"><span>Name</span><b>WEBALEMUKAMA NOAH</b></div>
    <div class="kv"><span>NIN</span>CM0805210PNNAG</div>
    <div class="fld sm" style="margin-top:8pt"></div><div class="cap">Date</div>
  </div>
  <div class="sigbox">
    <div class="lab">For and on behalf of Carthigan</div>
    <div class="fld"></div><div class="cap">Signature</div>
    <div class="kv"><span>Name</span><b>NABUSITA RUTH</b></div>
    <div class="kv"><span>Title</span>Chief Executive Officer</div>
    <div class="fld sm" style="margin-top:8pt"></div><div class="cap">Date</div>
    <div class="stamp">Company stamp / seal (if any)</div>
  </div>
</div>
<h3 class="part">In the presence of (witnesses)</h3>
<div class="sigrid">
  <div class="sigbox">
    <div class="lab">Witness 1</div>
    <div class="fld"></div><div class="cap">Signature</div>
    <div class="kv"><span>Name</span><b>EDEN GILBERT KISEKA</b></div>
    <div class="fld sm"></div><div class="cap">Address</div>
    <div class="fld sm"></div><div class="cap">Occupation</div>
    <div class="fld sm"></div><div class="cap">Date</div>
  </div>
  <div class="sigbox">
    <div class="lab">Witness 2 (independent, recommended)</div>
    <div class="fld"></div><div class="cap">Signature</div>
    <div class="fld sm"></div><div class="cap">Name</div>
    <div class="fld sm"></div><div class="cap">Address</div>
    <div class="fld sm"></div><div class="cap">Occupation</div>
    <div class="fld sm"></div><div class="cap">Date</div>
  </div>
</div>
<div class="advbox">
  <div class="lab">Advocate's certificate (recommended for each Party)</div>
  <p style="margin-bottom:8pt">I, [name], an advocate of the High Court of Uganda, certify that I explained this Agreement to [the Founder / the signatory for Carthigan] before signing, and that [he / she] confirmed [he / she] understood it.</p>
  <div class="advrow">
    <div><div class="fld sm"></div><div class="cap" style="margin-bottom:0">Signature</div></div>
    <div><div class="fld sm"></div><div class="cap" style="margin-bottom:0">Name</div></div>
    <div><div class="fld sm"></div><div class="cap" style="margin-bottom:0">Date</div></div>
  </div>
</div>
'''

GUIDE = [
 ('Staged assignment of the IP', 'Clauses 4.3 and 4.4; Schedule 4'),
 ('Reversion if milestones are missed', 'Clauses 4.8 and 4.9; Schedule 6'),
 ("Vesting of Carthigan's shares", 'Clause 5; Schedule 2'),
 ("The Founder's final say (Product Matters)", 'Clause 6.2'),
 ('Decisions needing both Parties (Shared Matters)', 'Clause 6.3'),
 ('Deadlock and exit', 'Clause 7'),
 ('Founder Fee and profit sharing', 'Clause 8; Schedule 5'),
 ('Valuation of shares', 'Clause 13.8'),
]

def toc_html(pages):
    rows = ['<div class="pagehead">Contents</div><div class="rule"></div>',
            '<div class="toc-sec">The Agreement</div>']
    for n, t in clauses:
        rows.append(f'<div class="toc"><span class="tn">{n}</span><span class="tt">{t}</span><span class="dots"></span><span class="tp">{pages.get("c"+n, "")}</span></div>')
    rows.append('<div class="toc"><span class="tn"></span><span class="tt">Signature page</span><span class="dots"></span><span class="tp">%s</span></div>' % pages.get('sign', ''))
    rows.append('<div class="toc-sec">Schedules</div>')
    for t in sched_titles:
        label, title = t.split(': ', 1)
        num = label.split()[1]
        rows.append(f'<div class="toc"><span class="tn">{num}</span><span class="tt">{title}</span><span class="dots"></span><span class="tp">{pages.get("s"+num, "")}</span></div>')
    g = ''.join(f'<div class="gi"><b>{a}</b>{b}</div>' for a, b in GUIDE)
    rows.append('<div class="guide" style="margin-top:6pt"><div class="toc-sec">Quick guide to the key mechanisms</div>'
                f'<div class="guide-grid">{g}</div>'
                '<p class="note" style="margin-top:5pt">A guide only. The clauses govern.</p></div>')
    return '\n'.join(rows)

def body_html(pages):
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Phronesis Joint Venture and Shareholders' Agreement (Draft 3)</title><style>{CSS}</style></head><body>
{toc_html(pages)}
<div class="pagebreak"></div>
<h1>Phronesis Joint Venture and Shareholders' Agreement</h1>
<div class="rule"></div>
<div class="draftnote"><b>Draft for review: not for signing.</b> Items in [square brackets] are to be completed or agreed. This draft has not been reviewed by an advocate, is not legal advice, and must not be signed until an advocate admitted in Uganda has reviewed it.</div>
{MAIN}
{SIGNING}
{SCHED}
</body></html>'''

COVER = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cover</title><style>{CSS}
@page{{size:A4;margin:0}}
.cover{{height:297mm;position:relative;padding:26mm 22mm 18mm;display:flex;flex-direction:column}}
.cover:before{{content:"";position:absolute;left:0;top:0;right:0;height:9mm;background:var(--green)}}
.eyebrow{{color:var(--green);font-weight:700;letter-spacing:2.4pt;font-size:9pt;text-transform:uppercase;margin:34mm 0 6mm}}
.ctitle{{font-size:34pt;line-height:1.1;font-weight:700;margin:0;letter-spacing:.3pt}}
.csub{{font-size:12pt;color:#444;margin:6mm 0 0;max-width:135mm}}
.crule{{height:4px;width:34mm;background:var(--green);margin:9mm 0 10mm}}
.cards{{display:grid;grid-template-columns:1fr 1fr;gap:8mm;margin-bottom:12mm}}
.card{{background:var(--tint);border-top:4px solid var(--green);padding:9pt 12pt 11pt}}
.card .k{{font-size:8pt;letter-spacing:1.8pt;text-transform:uppercase;color:var(--green);font-weight:700;margin-bottom:4pt}}
.card .v{{font-size:11.5pt;font-weight:700;margin-bottom:2pt}}
.card .d{{font-size:9pt;color:#444;margin:0}}
.glance-h{{font-size:8.6pt;letter-spacing:1.8pt;text-transform:uppercase;color:var(--grey);font-weight:700;margin:0 0 5pt}}
.glance{{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm}}
.g{{border:1px solid var(--rule);padding:8pt 10pt 9pt;min-height:23mm}}
.g .t{{font-size:8.4pt;color:var(--green);font-weight:700;margin-bottom:2pt}}
.g .x{{font-size:9.2pt;line-height:1.35}}
.cfoot{{margin-top:auto;display:flex;justify-content:space-between;gap:12mm;border-top:1px solid var(--rule);padding-top:7pt;font-size:8pt;color:var(--grey)}}
.cfoot b{{color:#333}}
</style></head><body>
<div class="cover">
  <div>{logo_svg(36)}</div>
  <div class="eyebrow">Draft 3 &middot; For review &middot; Not for signing</div>
  <h1 class="ctitle" style="text-transform:none;letter-spacing:.3pt;font-size:34pt">Joint Venture and<br>Shareholders' Agreement</h1>
  <p class="csub">Phronesis, an AI car assistant for drivers, developed and commercialised together by its Founder and Carthigan.</p>
  <div class="crule"></div>
  <div class="cards">
    <div class="card"><div class="k">The Founder</div><div class="v">Webalemukama Noah</div><p class="d">Owner of Phronesis. NIN CM0805210PNNAG</p></div>
    <div class="card"><div class="k">Carthigan</div><div class="v">[Registered name]</div><p class="d">Acting through its Chief Executive Officer, Nabusita Ruth</p></div>
  </div>
  <div class="glance-h">The deal at a glance</div>
  <div class="glance">
    <div class="g"><div class="t">Ownership of the Company</div><div class="x">50% Founder, 50% Carthigan. Carthigan's shares vest as it delivers its milestones.</div></div>
    <div class="g"><div class="t">The product</div><div class="x">Stays with the Founder and moves in four tranches, each when Carthigan earns it.</div></div>
    <div class="g"><div class="t">Product direction</div><div class="x">The Founder has the final say on Product Matters. Money and structure need both.</div></div>
    <div class="g"><div class="t">Founder Fee</div><div class="x">Accrues until revenue passes a threshold, then is paid before profit is split.</div></div>
    <div class="g"><div class="t">Profit</div><div class="x">Shared 50% each, after costs, the Founder Fee and loans.</div></div>
    <div class="g"><div class="t">Protection</div><div class="x">If milestones are missed, the Founder can take the product back and pay fair value for vested shares.</div></div>
  </div>
  <div class="cfoot">
    <div style="white-space:nowrap;flex:none"><b>Draft 3</b> &middot; 28 November 2026<br>Governing law: Uganda &middot; Place: Kampala</div>
    <div style="text-align:right">Summary only; the clauses govern. This is a working draft, not legal advice. An advocate admitted in Uganda must review it before it is signed.</div>
  </div>
</div>
</body></html>'''

def render(html, out, mode):
    hp = os.path.join(TMP, os.path.basename(out) + '.html')
    open(hp, 'w', encoding='utf-8').write(html)
    subprocess.run(['node', os.path.join(HERE, 'render.js'), hp, out, mode], check=True)

def norm(s): return re.sub(r'\s+', '', s).lower()

def find_pages(pdf):
    r = pypdf.PdfReader(pdf)
    texts = [[norm(l) for l in (p.extract_text() or '').split('\n')] for p in r.pages]
    pages = {}
    def locate(key, target):
        for i in range(1, len(texts)):  # skip contents page
            if any(l == target for l in texts[i]):
                pages[key] = i + 1; return
    for n, t in clauses: locate('c' + n, norm(n + t))
    locate('sign', 'signed')
    start = pages.get('sign', 1)
    for t in sched_titles:
        label = norm(t.split(':')[0])  # e.g. "schedule1": the small label line of the band
        for i in range(start, len(texts)):
            if any(l == label for l in texts[i]):
                pages['s' + t.split()[1].rstrip(':')] = i + 1; break
    return pages

body0 = os.path.join(TMP, 'body0.pdf'); body = os.path.join(TMP, 'body.pdf'); cover = os.path.join(TMP, 'cover.pdf')
render(body_html({}), body0, 'body')
pages = find_pages(body0)
render(body_html(pages), body, 'body')
pages2 = find_pages(body)
if pages2 != pages:
    render(body_html(pages2), body, 'body'); pages = pages2
render(COVER, cover, 'cover')

w = pypdf.PdfWriter()
for src in (cover, body):
    for p in pypdf.PdfReader(src).pages: w.add_page(p)
w.add_metadata({'/Title': "Phronesis Joint Venture and Shareholders' Agreement (Draft 3)"})
w.write(OUT)
missing = [n for n, _ in clauses if 'c' + n not in pages]
print('pages total', len(w.pages), '| toc entries found', len(pages), '| missing', missing)
