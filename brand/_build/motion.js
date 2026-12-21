// Builds motion/veilcast-reveal.html — a self-contained, loopable logo reveal (4 s).
// The page plays itself in a browser; with ?capture it waits for renderAt(t) calls (frame capture).
const fs = require('fs');
const path = require('path');
const { PALETTE: P } = require('./marks');
const { CONCEPTS, wordmarkFor } = require('./build-logos');

const ROOT = path.join(__dirname, '..');
const b64 = (f) => fs.readFileSync(path.join(ROOT, 'fonts', f)).toString('base64');

const c = CONCEPTS.find((x) => x.key === 'eclipse');
const w = wordmarkFor(c);
const gap = 18;
const baseline = 32 - (w.y1 + (w.y2 - w.y1) / 2);
const tx = 64 + gap - w.x1;
const size = w.scale * w.font.unitsPerEm;
const glyphs = w.glyphs.map((g) => {
  const p = g.glyph.getPath(g.x, 0, size);
  const bb = p.getBoundingBox();
  return { d: p.toPathData(2), cx: +(((bb.x1 + bb.x2) / 2)).toFixed(2) };
});
// The i's tittle, same maths as the static logo.
const gi = w.glyphs.find((g) => g.char === 'ı');
const ip = w.font.charToGlyph('i').getPath(gi.x, 0, size);
const contours = []; let cur = null;
for (const cmd of ip.commands) { if (cmd.type === 'M') { cur = []; contours.push(cur); } if ('x' in cmd) cur.push(cmd); }
const t = contours.map((pts) => ({ x1: Math.min(...pts.map((p) => p.x)), x2: Math.max(...pts.map((p) => p.x)), y1: Math.min(...pts.map((p) => p.y)), y2: Math.max(...pts.map((p) => p.y)) })).sort((a, b) => a.y1 - b.y1)[0];
const dot = { cx: +((t.x1 + t.x2) / 2).toFixed(2), cy: +((t.y1 + t.y2) / 2).toFixed(2), r: +((Math.max(t.x2 - t.x1, t.y2 - t.y1) / 2) * 1.08).toFixed(2) };
const W = Math.ceil(tx + w.x2 + 1);

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Veilcast — logo reveal</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
@font-face{font-family:"JetBrains Mono";font-weight:500;src:url(data:font/woff2;base64,${b64('jetbrains-mono-latin-500-normal.woff2')}) format("woff2")}
@font-face{font-family:"Inter";font-weight:500;src:url(data:font/woff2;base64,${b64('inter-latin-500-normal.woff2')}) format("woff2")}
html,body{margin:0;height:100%;background:${P.ink};overflow:hidden}
#stage{position:absolute;left:50%;top:50%;width:1920px;height:1080px;transform-origin:0 0;background:${P.ink};overflow:hidden}
#glow{position:absolute;left:330px;top:120px;width:840px;height:840px;border-radius:50%;background:radial-gradient(closest-side,rgba(245,225,75,.075),rgba(245,225,75,.02) 55%,transparent)}
#logo{position:absolute;left:50%;top:50%;width:1180px;transform:translate(-50%,-58%)}
#tag{position:absolute;left:0;right:0;top:700px;text-align:center;font:500 30px/1 Inter,sans-serif;letter-spacing:.32em;text-transform:uppercase;color:${P.mist}}
#tag b{color:${P.lemon};font-weight:500}
.scr{font-family:"JetBrains Mono",monospace;font-weight:500}
</style></head>
<body>
<div id="stage">
  <div id="glow"></div>
  <svg id="logo" viewBox="0 0 ${W} 64" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <clipPath id="disc"><circle cx="32" cy="32" r="24.5"/></clipPath>
      <clipPath id="inner"><circle cx="32" cy="32" r="19.6"/></clipPath>
      <clipPath id="above"><path id="aboveP" d=""/></clipPath>
    </defs>
    <g clip-path="url(#inner)"><g clip-path="url(#above)" id="cipher" class="scr" font-size="1.12" fill="${P.lemon}" opacity=".34" letter-spacing=".04"></g></g>
    <circle cx="32" cy="32" r="22.25" fill="none" stroke="${P.lemon}" stroke-width="4.5"/>
    <path id="fill" clip-path="url(#disc)" fill="${P.lemon}" d=""/>
    <g transform="translate(${tx.toFixed(2)} ${baseline.toFixed(2)})">
      <g id="letters">${glyphs.map((g, i) => `<path id="L${i}" fill="${P.paper}" d="${g.d}"/>`).join('')}</g>
      <g id="scramble" class="scr" font-size="25" fill="${P.lemon}" text-anchor="middle">${glyphs.map((g, i) => `<text id="S${i}" x="${g.cx}" y="0" data-narrow="${'ıl'.includes(c.text.replace('i', 'ı')[i]) ? 1 : 0}"></text>`).join('')}</g>
      <circle id="dot" cx="${dot.cx}" cy="${dot.cy}" r="${dot.r}" fill="${P.lemon}"/>
    </g>
  </svg>
  <div id="tag">Predict in <b>private</b></div>
</div>
<script>
const D = 4.0;                       // loop length, seconds
const N = ${glyphs.length};
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const io = (x) => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const out = (x) => 1 - Math.pow(1 - x, 3);
const back = (x) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const H = (a, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const HEX = '0123456789abcdef';
const SCR = '0123456789abcdef#%&*=+';
const NAR = '1|!:;/';

// Base ciphertext rows; a few characters flicker every tick.
const ROWS = []; for (let r = 0; r < 27; r++) { let s = ''; for (let j = 0; j < 64; j++) s += (j % 5 === 4) ? ' ' : HEX[Math.floor(H(r, j, 1) * 16)]; ROWS.push(s); }
const cipher = document.getElementById('cipher');
cipher.innerHTML = ROWS.map((s, r) => '<text x="' + (r % 2 ? 5.2 : 6.4) + '" y="' + (9.4 + r * 1.75).toFixed(2) + '"></text>').join('');
const rowEls = [...cipher.children];

function wave(level, phase, lift) {
  // level 1 = resting logo; 0 = veil fully down (fill hidden below the orb).
  const off = (1 - level) * 26;
  let d = '';
  for (let x = 0; x <= 64; x += 1) {
    const y = 36.5 + off - 6 * Math.sin(2 * Math.PI * (x - 2) / 60 + phase) - lift;
    d += (x ? 'L' : 'M') + x + ' ' + y.toFixed(3);
  }
  return d;
}

function renderAt(t) {
  t = ((t % D) + D) % D;
  const level = io(seg(t, 0.3, 1.5)) * (1 - io(seg(t, 3.2, 3.85)));
  const phase = (1 - level) * Math.PI * 1.15;
  const w = wave(level, phase, 0);
  document.getElementById('fill').setAttribute('d', w + 'L64 80L0 80Z');
  document.getElementById('aboveP').setAttribute('d', wave(level, phase, 2.2) + 'L64 -10L0 -10Z');

  const tick = Math.floor(t * 12);
  rowEls.forEach((el, r) => {
    let s = ''; const base = ROWS[r];
    for (let j = 0; j < base.length; j++) s += (base[j] !== ' ' && H(r, j, tick + 7) < .16) ? HEX[Math.floor(H(j, r, tick) * 16)] : base[j];
    el.textContent = s;
  });

  const st = Math.floor(t * 16);
  for (let i = 0; i < N; i++) {
    const on = out(seg(t, 0.72 + i * 0.085, 0.92 + i * 0.085)) * (1 - io(seg(t, 3.05 + (N - 1 - i) * 0.04, 3.2 + (N - 1 - i) * 0.04)));
    const L = document.getElementById('L' + i), S = document.getElementById('S' + i);
    L.setAttribute('opacity', on.toFixed(3));
    L.setAttribute('transform', 'translate(0 ' + ((1 - on) * 5).toFixed(3) + ')');
    S.setAttribute('opacity', (1 - on).toFixed(3));
    const set = S.dataset.narrow === '1' ? NAR : SCR;
    S.textContent = set[Math.floor(H(i, st, 3) * set.length)];
  }
  const dp = seg(t, 1.6, 1.95), dh = seg(t, 3.0, 3.12);
  const ds = dp <= 0 ? 0 : back(dp) * (1 - dh);
  const dot = document.getElementById('dot');
  dot.setAttribute('transform', 'translate(${dot.cx} ${dot.cy}) scale(' + Math.max(0, ds).toFixed(3) + ') translate(${-dot.cx} ${-dot.cy})');
  document.getElementById('tag').style.opacity = (io(seg(t, 1.8, 2.3)) * (1 - io(seg(t, 2.95, 3.25)))).toFixed(3);
  document.getElementById('glow').style.opacity = (0.35 + 0.65 * level).toFixed(3);
}
window.renderAt = renderAt; window.DURATION = D;

function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  const st = document.getElementById('stage');
  st.style.transform = 'scale(' + s + ') translate(-50%,-50%)';
}
addEventListener('resize', fit); fit();
if (!location.search.includes('capture')) {
  const t0 = performance.now();
  const loop = (now) => { renderAt((now - t0) / 1000); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
} else renderAt(0);
</script>
</body></html>
`;
fs.mkdirSync(path.join(ROOT, 'motion'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'motion', 'veilcast-reveal.html'), html);
console.log('motion/veilcast-reveal.html', (html.length / 1024).toFixed(0) + ' KB');
