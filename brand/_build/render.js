// Renders HTML sources to PNG with Playwright (Chromium).
//   node _build/render.js banners        → banners/*.png (@2x and @1x)
//   node _build/render.js logos          → logos/**/png previews + favicons
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

async function shoot(browser, file, out, W, H, scale) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
  await page.goto('file://' + file);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H }, omitBackground: true });
  await page.close();
}

(async () => {
  const what = process.argv[2] || 'banners';
  const browser = await chromium.launch();
  if (what === 'banners') {
    const src = path.join(ROOT, 'banners', 'src');
    for (const f of fs.readdirSync(src).filter((f) => f.endsWith('.html'))) {
      const [, W, H] = f.match(/(\d+)x(\d+)\.html$/).map(Number);
      const base = f.replace('.html', '');
      await shoot(browser, path.join(src, f), path.join(ROOT, 'banners', `${base}@2x.png`), W, H, 2);
      await shoot(browser, path.join(src, f), path.join(ROOT, 'banners', `${base}.png`), W, H, 1);
      console.log('rendered', base);
    }
  }
  if (what === 'logos') {
    // PNG exports of each SVG: favicons at true pixel size, app icons at 512, lockups at 2x.
    const dirs = fs.readdirSync(path.join(ROOT, 'logos')).filter((d) => /^\d-/.test(d));
    for (const d of dirs) {
      const dir = path.join(ROOT, 'logos', d);
      const pngDir = path.join(dir, 'png');
      fs.mkdirSync(pngDir, { recursive: true });
      for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.svg'))) {
        const svg = fs.readFileSync(path.join(dir, f), 'utf8');
        const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
        const vw = +vb[1], vh = +vb[2];
        const jobs = [];
        if (f.includes('favicon')) { const k = f.split('-favicon')[0]; jobs.push([32, 32, 1, `${k}-favicon-32.png`], [16, 16, 1, `${k}-favicon-16.png`], [32, 32, 2, `${k}-favicon-32@2x.png`]); }
        else if (f.includes('app-icon')) jobs.push([512, 512, 1, f.replace('.svg', '-512.png')], [180, 180, 1, f.replace('.svg', '-180.png')]);
        else if (f.includes('mark')) jobs.push([512, 512, 1, f.replace('.svg', '-512.png')]);
        else { const h = 200; jobs.push([Math.round((vw / vh) * h), h, 2, f.replace('.svg', '@2x.png')]); }
        for (const [w, h, s, name] of jobs) {
          const html = path.join(pngDir, '_tmp.html');
          fs.writeFileSync(html, `<html><body style="margin:0;background:transparent"><img src="../${f}" style="width:${w}px;height:${h}px;display:block"></body></html>`);
          await shoot(browser, html, path.join(pngDir, name), w, h, s);
        }
      }
      fs.rmSync(path.join(pngDir, '_tmp.html'), { force: true });
      console.log('pngs', d);
    }
  }
  await browser.close();
})();
