// Frame-accurate capture of a motion page: calls window.renderAt(t) per frame and screenshots.
//   node _build/capture.js <html> <framesDir> [fps=30] [W=1920] [H=1080]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const [html, dir, fps = 30, W = 1920, H = 1080] = process.argv.slice(2);
  fs.mkdirSync(dir, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.resolve(html) + '?capture');
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  const D = await p.evaluate(() => window.DURATION);
  const n = Math.round(D * fps);
  for (let i = 0; i < n; i++) {
    await p.evaluate((t) => window.renderAt(t), i / fps);
    await p.screenshot({ path: path.join(dir, `f${String(i).padStart(4, '0')}.png`) });
  }
  await b.close();
  console.log(`captured ${n} frames`);
})();
