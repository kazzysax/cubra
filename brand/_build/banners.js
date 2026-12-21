// Builds banner HTML (brand/banners/src/*.html) for the two shortlisted concepts.
// Render with: node _build/render.js banners
const fs = require('fs');
const path = require('path');
const { eclipseHero, veilChart, handle, rng, BASE_CSS, P } = require('./lib');

const SRC = path.join(__dirname, '..', 'banners', 'src');
fs.mkdirSync(SRC, { recursive: true });

const page = (W, H, css, body) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="../../fonts/fonts.css">
<style>${BASE_CSS}
body{width:${W}px;height:${H}px}
.frame{width:${W}px;height:${H}px}
${css}</style></head><body><div class="frame">${body}</div></body></html>`;

const LOGO = (concept, variant) => {
  const m = { eclipse: '1-eclipse/eclipse', veilline: '2-veil-line/veilline' }[concept];
  return `../../logos/${m}-lockup-${variant}.svg`;
};

// ---------- ECLIPSE (dark) ----------
const darkCss = `
.frame{background:var(--ink);color:var(--paper)}
.glow{position:absolute;border-radius:50%;background:radial-gradient(closest-side,rgba(245,225,75,.13),rgba(245,225,75,.04) 55%,transparent);pointer-events:none}
.grain{position:absolute;inset:0;opacity:.5;background-image:radial-gradient(rgba(255,255,255,.035) 1px,transparent 1px);background-size:4px 4px}
.eyebrow{font:500 15px/1 "JetBrains Mono",monospace;letter-spacing:.14em;text-transform:uppercase;color:var(--mist)}
.eyebrow b{color:var(--lemon);font-weight:500}
h1{font-family:Sora;font-weight:600;letter-spacing:-.025em;margin:0;line-height:1.02}
h1 em{font-style:normal;color:var(--lemon)}
.sub{color:var(--mist);font-size:22px;line-height:1.45;margin:0}
.hero{position:absolute}
.pill{display:inline-flex;align-items:center;gap:10px;border:1.5px solid var(--ink6);background:rgba(27,26,38,.8);border-radius:999px;padding:10px 18px 10px 14px;font:500 17px Inter;color:var(--paper)}
.pill i{width:10px;height:10px;border-radius:50%;background:var(--lemon);display:inline-block}
`;

const lockIcon = (c = 'currentColor', s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none"><rect x="2.5" y="7" width="11" height="7.5" rx="2" fill="${c}"/><path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="${c}" stroke-width="1.8"/></svg>`;

function eclipseHeader() {
  return page(1500, 500, darkCss + `
.copy{position:absolute;left:330px;top:118px;width:680px}
.copy h1{font-size:68px;margin:22px 0 20px}
.hero{right:20px;top:-6px}
.foot{position:absolute;right:56px;bottom:34px;font:500 14px "JetBrains Mono";letter-spacing:.08em;color:var(--mist);opacity:.8}
`, `
<div class="grain"></div>
<div class="glow" style="width:900px;height:900px;right:-260px;top:-200px"></div>
${eclipseHero({ size: 512, uid: 'xh' })}
<div class="copy">
  <div class="eyebrow"><b>●</b>&nbsp; Private prediction markets</div>
  <h1>Predict in <em>private.</em></h1>
  <p class="sub">Your side, size and payout stay encrypted.<br>Pools stay sealed until the market resolves.</p>
</div>
<div class="foot">BNB CHAIN · ZAMA FHE</div>
`);
}

function ticket(seed = 9) {
  const r = rng(seed);
  return `
<div class="ticket">
  <div class="t-head"><span class="mono">MARKET #0142</span><span class="mono">CLOSES MAR 31</span></div>
  <div class="t-q">Will the proposal pass<br>by March 31?</div>
  <div class="t-rows">
    <div class="row"><span>Your side</span><span class="cipher">${lockIcon(P.lemon)} ${handle(r)}</span><span class="who">only you</span></div>
    <div class="row"><span>Your size</span><span class="cipher">${lockIcon(P.lemon)} ${handle(r)}</span><span class="who">only you</span></div>
    <div class="row"><span>YES pool</span><span class="sealed"><b></b><b></b><b></b><b></b><b></b><b></b></span><span class="who dim">at resolution</span></div>
    <div class="row"><span>NO pool</span><span class="sealed"><b></b><b></b><b></b><b></b><b></b><b></b></span><span class="who dim">at resolution</span></div>
  </div>
  <div class="t-foot"><div class="btn">Decrypt my position</div><div class="note mono">signed permit · your browser only</div></div>
</div>`;
}
const ticketCss = `
.ticket{position:absolute;background:var(--ink8);border:1.5px solid var(--ink6);border-radius:28px;padding:34px 36px;box-shadow:0 40px 120px rgba(0,0,0,.55)}
.t-head{display:flex;justify-content:space-between;font-size:14px;letter-spacing:.12em;color:var(--mist)}
.t-q{font:600 30px/1.22 Sora;letter-spacing:-.015em;margin:18px 0 26px;color:var(--paper)}
.row{display:grid;grid-template-columns:118px 1fr auto;align-items:center;padding:15px 0;border-top:1px solid var(--ink6);font-size:18px;color:var(--mist)}
.cipher{display:inline-flex;align-items:center;gap:10px;font:500 18px "JetBrains Mono";color:var(--lemon)}
.sealed{display:flex;gap:5px}.sealed b{width:16px;height:16px;border-radius:4px;background:#3A3850}
.who{font:600 13px Inter;letter-spacing:.08em;text-transform:uppercase;color:var(--ink);background:var(--lemon);padding:6px 10px;border-radius:999px}
.who.dim{background:transparent;color:var(--mist);border:1.5px solid var(--ink6)}
.t-foot{display:flex;align-items:center;gap:18px;margin-top:22px}
.btn{background:var(--lemon);color:var(--ink);font:600 18px Inter;padding:15px 22px;border-radius:14px}
.note{font-size:13px;color:var(--mist);letter-spacing:.02em}
`;

function eclipseCard() {
  return page(1600, 900, darkCss + ticketCss + `
.logo{position:absolute;left:96px;top:86px;height:52px}
.copy{position:absolute;left:96px;top:250px;width:640px}
.copy h1{font-size:84px;margin:0 0 30px}
.copy .sub{font-size:25px;max-width:560px}
.pills{position:absolute;left:96px;bottom:92px;display:flex;gap:12px}
.hero{right:-150px;top:40px;opacity:.95}
.ticket{right:110px;top:190px;width:610px}
`, `
<div class="grain"></div>
<div class="glow" style="width:1300px;height:1300px;right:-500px;top:-250px"></div>
${eclipseHero({ size: 900, uid: 'pc', cipherOpacity: 0.2 })}
<img class="logo" src="${LOGO('eclipse', 'on-dark')}" alt="Veilcast">
<div class="copy">
  <h1>Only you can<br>see <em>your bet.</em></h1>
  <p class="sub">Side and size are encrypted in your browser before they reach the chain. Pool totals open only after the market resolves.</p>
</div>
<div class="pills"><span class="pill"><i></i>Encrypted side</span><span class="pill"><i></i>Encrypted size</span><span class="pill"><i></i>Sealed pools</span></div>
${ticket()}
`);
}

function eclipseCover() {
  return page(1200, 630, darkCss + `
.logo{position:absolute;left:80px;top:84px;height:60px}
.copy{position:absolute;left:80px;top:206px;width:700px}
.copy h1{font-size:56px;margin:0 0 22px}
.copy .sub{font-size:21px;max-width:520px}
.pills{position:absolute;left:80px;bottom:78px;display:flex;gap:10px}
.pill{font-size:15px;padding:9px 15px 9px 12px}
.hero{right:-150px;top:30px}
`, `
<div class="grain"></div>
<div class="glow" style="width:1000px;height:1000px;right:-420px;top:-200px"></div>
${eclipseHero({ size: 600, uid: 'cv', cipherOpacity: 0.24 })}
<img class="logo" src="${LOGO('eclipse', 'on-dark')}" alt="Veilcast">
<div class="copy">
  <h1>Private prediction<br>markets on <em>BNB&nbsp;Chain.</em></h1>
  <p class="sub">Bets stay encrypted with Zama FHE. Only you can decrypt your position.</p>
</div>
<div class="pills"><span class="pill"><i></i>Encrypted side &amp; size</span><span class="pill"><i></i>Sealed pools</span><span class="pill"><i></i>Oracle-settled</span></div>
`);
}

// ---------- VEIL LINE (lemon) ----------
const lemonCss = `
.frame{background:var(--lemon);color:var(--ink)}
.paper-grain{position:absolute;inset:0;background-image:radial-gradient(rgba(15,14,23,.06) 1px,transparent 1px);background-size:5px 5px}
h1{font-family:Sora;font-weight:700;letter-spacing:-.03em;margin:0;line-height:1}
.sub{font-size:22px;line-height:1.45;margin:0;color:#2C2A3B}
.tag{font:600 13px/1 "JetBrains Mono";letter-spacing:.14em;text-transform:uppercase}
.chart{position:absolute;left:0;top:0}
.lbl{position:absolute;font:600 13px/1 "JetBrains Mono";letter-spacing:.14em;text-transform:uppercase}
.chip{background:var(--lemon);border:1.5px solid var(--ink);border-radius:999px;padding:9px 14px 8px}
`;

function veilHeader() {
  const W = 1500, H = 500;
  return page(W, H, lemonCss + `
.copy{position:absolute;left:330px;top:78px}
.copy h1{font-size:66px}
.copy .sub{margin-top:18px;font-size:21px}
`, `
<div class="paper-grain"></div>
${veilChart({ W, H, x0: -20, xVeil: 1130, x1: 1400, yMid: 400, amp: 46, stroke: 7, seed: 21, endY: 250, uid: 'vh', cipherSize: 12 })}
<div class="copy">
  <h1>The forecast is public.<br>Your position isn’t.</h1>
  <p class="sub">Private prediction markets on BNB Chain, encrypted with Zama FHE.</p>
</div>
<div class="lbl chip" style="left:1152px;top:60px">● veiled until resolution</div>
`);
}

function veilCard() {
  const W = 1600, H = 900;
  return page(W, H, lemonCss + `
.logo{position:absolute;left:96px;top:86px;height:50px}
.copy{position:absolute;left:96px;top:220px}
.copy h1{font-size:104px}
.copy .sub{margin-top:30px;font-size:26px;max-width:720px}
`, `
<div class="paper-grain"></div>
${veilChart({ W, H, x0: -30, xVeil: 1010, x1: 1480, yMid: 720, amp: 90, stroke: 8, seed: 33, endY: 560, uid: 'vp', veilTop: 0, cipherSize: 14 })}
<img class="logo" src="${LOGO('veilline', 'on-lemon')}" alt="Veilcast">
<div class="copy">
  <h1>The forecast<br>is public.<br>Your position<br>isn’t.</h1>
</div>
<div class="lbl chip" style="left:1036px;top:90px">● veiled until resolution</div>
<div class="lbl" style="left:96px;bottom:60px;opacity:.7">Private prediction markets · BNB Chain · Zama FHE</div>
`);
}

function veilCover() {
  const W = 1200, H = 630;
  return page(W, H, lemonCss + `
.logo{position:absolute;left:72px;top:70px;height:52px}
.copy{position:absolute;left:72px;top:184px}
.copy h1{font-size:62px}
.copy .sub{margin-top:20px;font-size:21px;max-width:560px}
`, `
<div class="paper-grain"></div>
${veilChart({ W, H, x0: -20, xVeil: 820, x1: 1110, yMid: 500, amp: 60, stroke: 6.5, seed: 21, endY: 330, uid: 'vv', cipherSize: 12 })}
<img class="logo" src="${LOGO('veilline', 'on-lemon')}" alt="Veilcast">
<div class="copy">
  <h1>Private prediction<br>markets.</h1>
  <p class="sub">Side, size and payout encrypted with Zama FHE on BNB Chain. Pools open at resolution.</p>
</div>
<div class="lbl chip" style="left:844px;top:40px">● veiled until resolution</div>
`);
}

const out = {
  'eclipse-x-header-1500x500': eclipseHeader(),
  'eclipse-x-post-1600x900': eclipseCard(),
  'eclipse-cover-1200x630': eclipseCover(),
  'veilline-x-header-1500x500': veilHeader(),
  'veilline-x-post-1600x900': veilCard(),
  'veilline-cover-1200x630': veilCover(),
};
for (const [n, h] of Object.entries(out)) fs.writeFileSync(path.join(SRC, n + '.html'), h);
console.log('banner html:', Object.keys(out).join(', '));
