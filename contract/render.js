// Usage: node render.js <html> <out.pdf> <cover|body|notes>
const { chromium } = require('playwright');
const path = require('path');

const [, , htmlPath, outPdf, mode] = process.argv;

const mark = (c1, c2) => `<svg width="14" height="14" viewBox="0 0 28 28" style="vertical-align:middle"><circle cx="14" cy="14" r="10" fill="none" stroke="${c1}" stroke-width="3"/><line x1="14" y1="2" x2="14" y2="26" stroke="${c2}" stroke-width="3.2"/></svg>`;

const header = (side, label) => `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:8px;width:100%;margin:0 ${side}mm;padding-bottom:5px;border-bottom:1.2px solid #00785A;display:flex;justify-content:space-between;align-items:center;-webkit-print-color-adjust:exact;">
  <div style="font-weight:700;font-size:10px;letter-spacing:3px;color:#1b1b1b;">${mark('#1b1b1b', '#00785A')} PHR<span style="color:#00785A">&#934;</span>NESIS</div>
  <div style="color:#7a7a7a;">${label}</div>
</div>`;

const footer = (side, mid) => `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#8a8a8a;width:100%;margin:0 ${side}mm;display:flex;justify-content:space-between;align-items:center;">
  <div style="width:34%">Initials: &nbsp;________ &nbsp;&nbsp;________</div>
  <div style="width:32%;text-align:center;">${mid}</div>
  <div style="width:34%;text-align:right;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>
</div>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.resolve(htmlPath));
  await page.emulateMedia({ media: 'print' });
  let opts;
  if (mode === 'cover') {
    opts = { format: 'A4', printBackground: true, displayHeaderFooter: false, margin: { top: '0', bottom: '0', left: '0', right: '0' } };
  } else if (mode === 'notes') {
    opts = { format: 'A4', printBackground: true, displayHeaderFooter: true,
      headerTemplate: header(20, 'Drafting notes: not part of the Agreement'),
      footerTemplate: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#8a8a8a;width:100%;margin:0 20mm;display:flex;justify-content:space-between;"><div>Phronesis Agreement, Draft 3: drafting notes</div><div>Page <span class="pageNumber"></span> of <span class="totalPages"></span></div></div>`,
      margin: { top: '26mm', bottom: '20mm', left: '20mm', right: '20mm' } };
  } else {
    opts = { format: 'A4', printBackground: true, displayHeaderFooter: true,
      headerTemplate: header(22, "Joint Venture and Shareholders' Agreement"),
      footerTemplate: footer(22, 'Draft 3 &middot; Not for signing'),
      margin: { top: '26mm', bottom: '22mm', left: '22mm', right: '22mm' } };
  }
  await page.pdf({ ...opts, path: path.resolve(outPdf) });
  await browser.close();
})();
