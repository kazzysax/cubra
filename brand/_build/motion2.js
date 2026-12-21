// Builds motion/ciphertext-to-result.html — the "ciphertext → result" pitch moment (8 s, loopable).
// Faithful to docs/CONFIDENTIALITY.md: every bet updates BOTH pools (so the side is hidden),
// only pool totals are publicly decrypted after resolution (KMS proof), the user's stake never is.
const fs = require('fs');
const path = require('path');
const { PALETTE: P, MARKS } = require('./marks');
const ROOT = path.join(__dirname, '..');
const b64 = (f) => fs.readFileSync(path.join(ROOT, 'fonts', f)).toString('base64');
const font = (fam, w, f) => `@font-face{font-family:"${fam}";font-weight:${w};src:url(data:font/woff2;base64,${b64(f)}) format("woff2")}`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Veilcast — ciphertext to result</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
${font('Sora', 600, 'sora-latin-600-normal.woff2')}
${font('Inter', 500, 'inter-latin-500-normal.woff2')}
${font('Inter', 600, 'inter-latin-600-normal.woff2')}
${font('JetBrains Mono', 500, 'jetbrains-mono-latin-500-normal.woff2')}
:root{--lemon:${P.lemon};--ink:${P.ink};--ink8:${P.ink800};--ink6:${P.ink600};--paper:${P.paper};--mist:${P.mist};--violet:${P.violet}}
html,body{margin:0;height:100%;background:var(--ink);overflow:hidden}
#stage{position:absolute;left:50%;top:50%;width:1920px;height:1080px;transform-origin:0 0;background:var(--ink);overflow:hidden;font-family:Inter,sans-serif;color:var(--paper);-webkit-font-smoothing:antialiased}
.mono{font-family:"JetBrains Mono",monospace}
#brand{position:absolute;left:120px;top:96px;display:flex;align-items:center;gap:16px;font:600 30px Sora;letter-spacing:-.01em}
#caps{position:absolute;left:120px;top:330px;width:700px}
.cap{position:absolute;left:0;top:0;width:700px;opacity:0}
.cap .n{font:500 20px "JetBrains Mono";letter-spacing:.16em;color:var(--mist)}
.cap .n b{color:var(--lemon);font-weight:500}
.cap h2{font:600 62px/1.08 Sora;letter-spacing:-.025em;margin:22px 0 22px}
.cap h2 em{font-style:normal;color:var(--lemon)}
.cap p{font:500 26px/1.45 Inter;color:var(--mist);margin:0}
#card{position:absolute;right:140px;top:190px;width:760px;background:var(--ink8);border:2px solid var(--ink6);border-radius:34px;padding:42px 46px;box-sizing:border-box}
.head{display:flex;justify-content:space-between;align-items:center;font:500 18px "JetBrains Mono";letter-spacing:.12em;color:var(--mist)}
#status{font:600 16px Inter;letter-spacing:.1em;padding:9px 16px;border-radius:999px;border:2px solid var(--ink6);color:var(--paper)}
#status.res{background:var(--lemon);border-color:var(--lemon);color:var(--ink)}
.q{font:600 38px/1.2 Sora;letter-spacing:-.015em;margin:22px 0 30px}
.row{display:grid;grid-template-columns:200px 1fr;align-items:center;padding:22px 0;border-top:1.5px solid var(--ink6);font-size:22px;color:var(--mist)}
.val{font:500 24px "JetBrains Mono";color:var(--lemon);display:flex;align-items:center;gap:12px;white-space:nowrap}
.val.clear{color:var(--paper)}
.bar{height:8px;border-radius:4px;background:var(--ink6);margin-top:12px;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--lemon);border-radius:4px}
.bar.no i{background:var(--mist)}
.who{margin-left:auto;font:600 14px Inter;letter-spacing:.1em;padding:7px 12px;border-radius:999px;background:var(--lemon);color:var(--ink)}
#mine{border-radius:16px;margin:0 -18px;padding:22px 18px;transition:none}
#proof{margin-top:22px;display:flex;align-items:center;gap:12px;font:500 18px "JetBrains Mono";color:var(--mist);opacity:0}
#proof b{color:var(--lemon);font-weight:500}
.chip{position:absolute;font:500 20px "JetBrains Mono";color:var(--ink);background:var(--lemon);padding:10px 16px;border-radius:12px;opacity:0;white-space:nowrap;box-shadow:0 12px 40px rgba(0,0,0,.4)}
#count{color:var(--paper)}
</style></head>
<body>
<div id="stage">
  <div id="brand"><svg width="44" height="44" viewBox="0 0 64 64">${MARKS.eclipse(P.lemon, { uid: 'b' })}</svg>veilcast</div>
  <div id="caps">
    <div class="cap" id="c0"><div class="n"><b>01</b> / 04</div><h2>Bets arrive<br><em>encrypted.</em></h2><p>Side and size are encrypted in the bettor’s browser. Every bet updates <b style="color:var(--paper);font-weight:500">both</b> pools, so nobody can tell which side it took.</p></div>
    <div class="cap" id="c1"><div class="n"><b>02</b> / 04</div><h2>The market closes.<br>The oracle posts <em>YES.</em></h2><p>The oracle holds no decryption rights. It only posts the outcome.</p></div>
    <div class="cap" id="c2"><div class="n"><b>03</b> / 04</div><h2>Only the pool totals<br>are <em>revealed.</em></h2><p>Zama’s threshold KMS decrypts the two totals. The contract verifies the proof on-chain before paying out.</p></div>
    <div class="cap" id="c3"><div class="n"><b>04</b> / 04</div><h2>Your stake stays<br><em>yours.</em></h2><p>Your side, size and payout are never made public, even after resolution. Only you can decrypt them.</p></div>
  </div>
  <div id="card">
    <div class="head"><span>MARKET #0142</span><span id="status">OPEN</span></div>
    <div class="q">Will the proposal pass<br>by March 31?</div>
    <div class="row"><span>Bets placed</span><span class="val clear" id="count">0</span></div>
    <div class="row"><span>YES pool</span><div><span class="val" id="yes"></span><div class="bar"><i id="yesb"></i></div></div></div>
    <div class="row"><span>NO pool</span><div><span class="val" id="no"></span><div class="bar no"><i id="nob"></i></div></div></div>
    <div class="row" id="mine"><span>Your position</span><span class="val" id="pos"><svg width="18" height="18" viewBox="0 0 16 16"><rect x="2.5" y="7" width="11" height="7.5" rx="2" fill="${P.lemon}"/><path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="${P.lemon}" stroke-width="1.8" fill="none"/></svg><span id="posh"></span><span class="who">ONLY YOU</span></span></div>
    <div id="proof"><svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="${P.lemon}"/><path d="M7 12.5l3.2 3.2L17 9" stroke="${P.ink}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>KMS proof verified</b> · FHE.checkSignatures</span></div>
  </div>
  <div id="chips"></div>
</div>
<script>
const D = 8.0;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const io = (x) => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const out = (x) => 1 - Math.pow(1 - x, 3);
const H = (a, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const HEX = '0123456789abcdef';
const hx = (s, n) => { let o = ''; for (let i = 0; i < n; i++) o += HEX[Math.floor(H(s, i, 9) * 16)]; return o; };
const handle = (s) => '0x' + hx(s, 4) + '…' + hx(s + 99, 4);
const $ = (id) => document.getElementById(id);

const ARRIVE = [0.75, 1.1, 1.45, 1.8, 2.15, 2.5];     // encrypted bets landing
const chipsEl = $('chips');
chipsEl.innerHTML = ARRIVE.map((_, i) => '<div class="chip" id="k' + i + '">+ enc ' + handle(500 + i) + '</div>').join('');
const FINAL = { yes: '18,420.00 cUSDC', no: '9,310.00 cUSDC', yesP: .664, noP: .336 };

function scrambleTo(target, p, seed) {
  // Reveal characters left-to-right; unrevealed ones are hex noise.
  const k = Math.floor(p * target.length);
  let s = '';
  for (let i = 0; i < target.length; i++) s += i < k || target[i] === ' ' || target[i] === ',' || target[i] === '.' ? target[i] : HEX[Math.floor(H(i, seed, 5) * 16)];
  return s;
}

function renderAt(t) {
  t = ((t % D) + D) % D;
  const fade = io(seg(t, 0, .35)) * (1 - io(seg(t, 7.55, 7.95)));
  $('card').style.opacity = $('brand').style.opacity = fade.toFixed(3);

  // captions
  const win = [[0.15, 2.85], [2.95, 3.95], [4.05, 5.45], [5.55, 7.5]];
  win.forEach(([a, b], i) => {
    const o = io(seg(t, a, a + .3)) * (1 - io(seg(t, b - .25, b)));
    const el = $('c' + i); el.style.opacity = o.toFixed(3); el.style.transform = 'translateY(' + ((1 - o) * 18).toFixed(1) + 'px)';
  });

  // chips fly from the left edge of the card into the pools; each landing re-randomises BOTH handles
  let landed = 0;
  ARRIVE.forEach((a, i) => {
    const p = seg(t, a - .45, a);
    const el = $('k' + i);
    const x0 = 860, y0 = 780 + (i % 3) * 50, x1 = 1170, y1 = 572;
    const e = io(p);
    el.style.left = (x0 + (x1 - x0) * e) + 'px';
    el.style.top = (y0 + (y1 - y0) * e) + 'px';
    el.style.opacity = (p > 0 && p < 1 ? Math.min(1, p * 5) * (1 - seg(p, .8, 1)) : 0).toFixed(3);
    if (t >= a) landed++;
  });
  $('count').textContent = String(35 + landed);
  const flick = ARRIVE.some((a) => t >= a && t < a + .18);
  const gen = landed * 10 + (flick ? Math.floor(t * 30) : 0);

  // status
  const st = $('status');
  if (t < 3.05) { st.textContent = 'OPEN'; st.className = ''; }
  else if (t < 3.6) { st.textContent = 'CLOSED'; st.className = ''; }
  else { st.textContent = 'RESOLVED · YES'; st.className = 'res'; }

  // proof + reveal of pool totals only
  $('proof').style.opacity = io(seg(t, 4.1, 4.4)).toFixed(3);
  const r = seg(t, 4.45, 5.15);
  const y = $('yes'), n = $('no');
  if (r <= 0) { y.textContent = handle(1000 + gen); n.textContent = handle(2000 + gen); y.classList.remove('clear'); n.classList.remove('clear'); }
  else { const sd = Math.floor(t * 24); y.textContent = scrambleTo(FINAL.yes, r, sd); n.textContent = scrambleTo(FINAL.no, r, sd + 7); y.classList.add('clear'); n.classList.add('clear'); }
  const bp = out(seg(t, 4.9, 5.6));
  $('yesb').style.width = (bp * FINAL.yesP * 100).toFixed(2) + '%';
  $('nob').style.width = (bp * FINAL.noP * 100).toFixed(2) + '%';

  // your position: always ciphertext; it changes only when YOU bet (first arrival) — highlighted in step 4
  $('posh').textContent = handle(t >= ARRIVE[2] ? 3001 : 3000);
  const hl = io(seg(t, 5.6, 5.95)) * (1 - io(seg(t, 7.2, 7.5)));
  $('mine').style.background = 'rgba(245,225,75,' + (hl * .09).toFixed(3) + ')';
  $('mine').style.boxShadow = 'inset 0 0 0 2px rgba(245,225,75,' + (hl * .9).toFixed(3) + ')';
}
window.renderAt = renderAt; window.DURATION = D;
function fit() { const s = Math.min(innerWidth / 1920, innerHeight / 1080); $('stage').style.transform = 'scale(' + s + ') translate(-50%,-50%)'; }
addEventListener('resize', fit); fit();
if (!location.search.includes('capture')) { const t0 = performance.now(); const loop = (now) => { renderAt((now - t0) / 1000); requestAnimationFrame(loop); }; requestAnimationFrame(loop); } else renderAt(0);
</script>
</body></html>
`;
fs.writeFileSync(path.join(ROOT, 'motion', 'ciphertext-to-result.html'), html);
console.log('motion/ciphertext-to-result.html', (html.length / 1024).toFixed(0) + ' KB');
