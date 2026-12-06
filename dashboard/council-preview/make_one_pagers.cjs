// Print the nine district one-pagers to PDF, one Letter page each, at scale 1.
//
//   node make_one_pagers.cjs HTML_DIR PDF_DIR           (build_views.py --pdf runs this)
//   node make_one_pagers.cjs HTML_DIR PDF_DIR --check   (print nothing; report page counts and spare room only)
//
// Reads HTML_DIR/<n>/one-pager.html and writes PDF_DIR/<n>/one-pager.pdf. PDF_DIR is kept out of
// dashboard/council-preview on purpose: the folder's tests read every file there as text, and a PDF is not text.
// Chromium stamps the time of printing in
// the PDF's /CreationDate and /ModDate; both are replaced, byte for byte at the same length, with the data snapshot's
// date (FIXED_DATE), so two builds from the same pages give the same bytes on the same machine. The print uses the
// computer's own fonts (the pages' print rules), so another machine with other fonts can give other bytes.
// Fails (exit 1) unless every PDF is exactly one page and nothing on the page is cut off.
// Uses Playwright from the repository's node_modules. No network: the pages load nothing from outside.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const FIXED_DATE = "D:20261117000000+00'00'";
const DATE_RE = /\/(CreationDate|ModDate) \(D:\d{14}[+-Z]\d{2}'\d{2}'\)/g;
const PAGE_W_IN = 8.5;
const PAGE_H_IN = 11;
const MARGIN_X_IN = 0.6; // must match ONE_CSS's @page margin in build_views.py
const MARGIN_Y_IN = 0.5;

function normalise(buf) {
  const s = buf.toString('latin1');
  let found = 0;
  const out = s.replace(DATE_RE, (m, key) => {
    found += 1;
    const v = `/${key} (${FIXED_DATE})`;
    if (v.length !== m.length) throw new Error('date stamp of an unexpected length');
    return v;
  });
  if (found !== 2) throw new Error(`expected 2 date stamps, found ${found}`);
  return Buffer.from(out, 'latin1');
}

function pageCount(buf) {
  return (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
}

async function main() {
  const args = process.argv.slice(2).filter((x) => x !== '--check');
  if (args.length !== 2) throw new Error('usage: node make_one_pagers.cjs HTML_DIR PDF_DIR [--check]');
  const out = path.resolve(args[0]);
  const pdfOut = path.resolve(args[1]);
  const checkOnly = process.argv.includes('--check');
  const browser = await chromium.launch();
  const report = [];
  let failed = false;
  try {
    const ctx = await browser.newContext({
      viewport: { width: Math.round((PAGE_W_IN - 2 * MARGIN_X_IN) * 96), height: 200 },
    });
    const page = await ctx.newPage();
    for (let n = 1; n <= 9; n += 1) {
      const html = path.join(out, String(n), 'one-pager.html');
      await page.goto(pathToFileURL(html).href);
      await page.emulateMedia({ media: 'print' });
      const m = await page.evaluate(() => {
        const de = document.documentElement;
        const wide = [...document.querySelectorAll('body *')].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > de.clientWidth + 0.5;
        }).length;
        let bottom = 0;
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.height > 0 && r.bottom > bottom) bottom = r.bottom;
        }
        return { height: Math.max(bottom + window.scrollY, 0), scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, wide };
      });
      const usable = (PAGE_H_IN - 2 * MARGIN_Y_IN) * 96;
      const pdfPath = path.join(pdfOut, String(n), 'one-pager.pdf');
      let pages = null;
      if (!checkOnly) {
        const buf = normalise(await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true, scale: 1 }));
        fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
        fs.writeFileSync(pdfPath, buf);
        pages = pageCount(buf);
      } else if (fs.existsSync(pdfPath)) {
        pages = pageCount(fs.readFileSync(pdfPath));
      }
      const row = {
        district: n,
        pages,
        content_height_in: +(m.height / 96).toFixed(2),
        spare_in: +((usable - m.height) / 96).toFixed(2),
        clipped: m.scrollWidth > m.clientWidth || m.wide > 0,
      };
      if (row.pages !== 1 || row.clipped || row.spare_in < 0) failed = true;
      report.push(row);
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(JSON.stringify(report) + '\n');
  if (failed) {
    process.stderr.write('a one-pager is not exactly one page, or something on it is cut off\n');
    process.exit(1);
  }
}

main().catch((e) => {
  process.stderr.write(String(e && e.stack ? e.stack : e) + '\n');
  process.exit(1);
});
