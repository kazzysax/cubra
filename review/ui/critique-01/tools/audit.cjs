const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const PAGES = [['/', '2'], ['/market/10', '2'], ['/market/0', '2'], ['/market/4', '2'], ['/portfolio', '2'], ['/money', '2'], ['/create', '2'], ['/resolve', '2'], ['/team', '1'], ['/verify', '2'], ['/nope', '2']];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  const fails = new Map();
  for (const [path, acct] of PAGES) {
    await page.evaluate((a) => { localStorage.setItem('cubra.localAccount', a); localStorage.setItem('cubra.localAccount.on', '1'); }, acct);
    await page.goto(base + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const blend = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1);
      const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } if (getComputedStyle(e).backgroundImage !== 'none' && e !== el) {} } let b = [5, 7, 13, 1]; for (let i = stack.length - 1; i >= 0; i--) b = blend(stack[i], b); return b; };
      const out = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const seen = new Set();
      while (walker.nextNode()) {
        const t = walker.currentNode; const el = t.parentElement; if (!el || seen.has(el) || !t.textContent.trim()) continue; seen.add(el);
        const cs = getComputedStyle(el); const rect = el.getBoundingClientRect();
        if (rect.width === 0 || cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue;
        if (el.closest('[aria-hidden=true]') && !el.closest('.dots')) continue;
        if (el.closest('button:disabled,[aria-disabled=true]')) continue;
        let fg = parse(cs.color); if (!fg) continue; let op = 1; for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
        const bg = bgOf(el); fg = blend([fg[0], fg[1], fg[2], fg[3] * op], bg);
        const L1 = lum(fg), L2 = lum(bg); const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        const size = parseFloat(cs.fontSize), w = parseInt(cs.fontWeight); const large = size >= 24 || (size >= 18.66 && w >= 700);
        if (cr < (large ? 3 : 4.5)) out.push(`${cr.toFixed(2)} ${cs.color} on rgb(${bg.slice(0,3).map(Math.round)}) ${size}px "${t.textContent.trim().slice(0, 30)}" <${el.tagName.toLowerCase()}.${(el.className && el.className.baseVal === undefined ? el.className : '').toString().slice(0, 30)}>`);
      }
      // placeholders
      document.querySelectorAll('input[placeholder],textarea[placeholder]').forEach((i) => { const c = getComputedStyle(i, '::placeholder').color; out.push(`PLACEHOLDER ${c} "${i.placeholder}" bg=${bgOf(i).slice(0,3).map(Math.round)}`); });
      return out;
    });
    for (const l of r) { const k = l.replace(/^\S+ /, ''); if (!fails.has(k)) fails.set(k, [l.split(' ')[0], path]); }
  }
  for (const [k, [cr, p]] of fails) console.log(cr, p, k);
  await browser.close();
})();
