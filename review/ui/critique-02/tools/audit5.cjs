const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:4179';
const PAGES = ['/', '/markets', '/brand', '/token', '/verify', '/market/0'];
(async () => {
  const browser = await chromium.launch();
  for (const width of [1440, 400]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const third = new Set(); const errs = [];
    page.on('request', (r) => { const u = new URL(r.url()); if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) third.add(u.host); });
    page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errs.push(m.type() + ': ' + m.text().slice(0, 160)));
    for (const path of PAGES) {
      await page.goto(base + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(700);
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); } await new Promise((r) => setTimeout(r, 1200)); });
      const r = await page.evaluate(() => {
        const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
        const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
        const blend = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
        const bgOf = (el) => { const st = []; let img = false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') img = true; const c = parse(cs.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; } } let b = [5, 7, 13, 1]; for (let i = st.length - 1; i >= 0; i--) b = blend(st[i], b); return [b, img]; };
        const out = []; const seen = new Set(); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) { const t = w.currentNode; const el = t.parentElement; if (!el || seen.has(el) || !t.textContent.trim()) continue; seen.add(el);
          const cs = getComputedStyle(el); const rc = el.getBoundingClientRect(); if (!rc.width || cs.visibility === 'hidden' || cs.display === 'none') continue;
          if (el.closest('[aria-hidden=true],button:disabled,[aria-disabled=true]')) continue; if (cs.filter.includes('blur')) continue;
          let fg = parse(cs.color); if (!fg) continue; let op = 1; for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
          const [bg, img] = bgOf(el); fg = blend([fg[0], fg[1], fg[2], fg[3] * op], bg);
          const L1 = lum(fg), L2 = lum(bg); const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const size = parseFloat(cs.fontSize);
          if (cr < (size >= 24 ? 3 : 4.5)) out.push(`${cr.toFixed(2)}${img ? '(img bg)' : ''} ${size}px "${t.textContent.trim().slice(0, 40)}"`); }
        const text = document.body.innerText;
        return { contrast: out, hscroll: document.documentElement.scrollWidth - window.innerWidth, dashes: (text.match(/.{0,30}[—–].{0,20}/g) || []).slice(0, 5), phase2: (text.match(/.{0,40}(phase 2|Phase 2|private deposit|private withdraw|deposit round|withdrawal round|private profile).{0,30}/gi) || []).slice(0, 5), caps: [...document.querySelectorAll('h1,h2,h3,button,a')].map((e) => e.innerText.trim()).filter((s) => /^([A-Z][a-z]+ ){2,}[A-Z][a-z]+$/.test(s)).slice(0, 6) };
      });
      console.log(`== ${width} ${path} hscroll=${r.hscroll}`);
      if (r.contrast.length) console.log('  contrast:', [...new Set(r.contrast)].slice(0, 12).join(' | '));
      if (r.dashes.length) console.log('  dashes:', r.dashes); if (r.phase2.length) console.log('  phase2:', r.phase2); if (r.caps.length) console.log('  titlecase?', r.caps);
      if (width === 400 && r.hscroll > 0) { const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 5).map((e) => e.tagName + '.' + String(e.className).slice(0, 40) + ' r=' + Math.round(e.getBoundingClientRect().right))); console.log('  overflow:', wide); }
    }
    console.log(`third-party hosts (${width}):`, [...third]); console.log('errors:', [...new Set(errs)].slice(0, 10));
    await ctx.close();
  }
  await browser.close();
})();
