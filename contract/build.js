// Renders agreement.html to PDF with Phronesis header/footer.
// Page 1 comes from a render without the running header (the cover has its own large logo).
const { chromium } = require('playwright');
const path = require('path');

const dir = __dirname;
const src = 'file://' + path.join(dir, 'agreement.html');
const out = process.argv[2] || path.join(dir, 'tmp');

const markSvg = (c1, c2) => `<svg width="14" height="14" viewBox="0 0 28 28" style="vertical-align:middle"><circle cx="14" cy="14" r="10" fill="none" stroke="${c1}" stroke-width="3"/><line x1="14" y1="2" x2="14" y2="26" stroke="${c2}" stroke-width="3.2"/></svg>`;

const header = `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:8px;width:100%;margin:0 24mm;padding-bottom:4px;border-bottom:1px solid #00785A;display:flex;justify-content:space-between;align-items:center;-webkit-print-color-adjust:exact;">
  <div style="font-weight:700;font-size:10px;letter-spacing:3px;color:#111;">${markSvg('#111', '#00785A')} PHR<span style="color:#00785A">&#934;</span>NESIS</div>
  <div style="color:#7a7a7a;">Joint Venture and Shareholders' Agreement: Draft for review</div>
</div>`;

const footer = `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#8a8a8a;width:100%;margin:0 24mm;display:flex;justify-content:space-between;">
  <div>Initials: &nbsp;________ &nbsp;&nbsp;________</div>
  <div>Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>
</div>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(src);
  await page.emulateMedia({ media: 'print' });
  const base = { format: 'A4', printBackground: true, displayHeaderFooter: true, footerTemplate: footer,
                 margin: { top: '24mm', bottom: '22mm', left: '24mm', right: '24mm' } };
  await page.pdf({ ...base, headerTemplate: header, path: out + '_with_header.pdf' });
  await page.pdf({ ...base, headerTemplate: '<div></div>', path: out + '_no_header.pdf' });
  await browser.close();
})();
