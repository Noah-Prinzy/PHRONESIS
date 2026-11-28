const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.join(__dirname, 'notes.html'));
  await page.emulateMedia({ media: 'print' });
  await page.pdf({
    format: 'A4', printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: '<div style="font-family:Arial,sans-serif;font-size:8px;color:#8a8a8a;width:100%;margin:0 22mm;display:flex;justify-content:space-between;"><div>Phronesis Agreement: drafting notes (not part of the Agreement)</div><div>Page <span class="pageNumber"></span> of <span class="totalPages"></span></div></div>',
    margin: { top: '20mm', bottom: '18mm', left: '22mm', right: '22mm' },
    path: path.join(__dirname, 'Phronesis-Agreement-Drafting-Notes.pdf'),
  });
  await browser.close();
})();
