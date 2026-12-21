// Builds brand/brand-board.html — the review page for the founder.
const fs = require('fs');
const path = require('path');
const { PALETTE: P, svgMark } = require('./marks');
const ROOT = path.join(__dirname, '..');

// ---- contrast maths (WCAG 2.x) ----
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const grade = (r) => (r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'Fail');

const SWATCHES = [
  ['Veil Lemon', P.lemon, 'Primary. Marks, highlights, primary buttons, key words.', P.ink],
  ['Ink', P.ink, 'Primary dark. Backgrounds, text on Lemon and Paper.', P.paper],
  ['Ink 800', P.ink800, 'Raised surfaces and cards on Ink.', P.paper],
  ['Ink 600', P.ink600, 'Hairlines, borders, sealed placeholders.', P.paper],
  ['Paper', P.paper, 'Primary light. Light backgrounds, text on Ink.', P.ink],
  ['Vellum', P.vellum, 'Lemon tint for light-mode highlights.', P.ink],
  ['Mist', P.mist, 'Secondary text on dark.', P.ink],
  ['Graphite', P.graphite, 'Secondary text on light.', P.paper],
  ['Cipher Violet', P.violet, 'Accent on dark: links, focus rings, NO side in the UI.', P.ink],
  ['Violet Deep', P.violetDeep, 'Accent on light.', P.paper],
];

const PAIRS = [
  ['Ink', P.ink, 'on Veil Lemon', P.lemon, 'Buttons, app icon, lemon banners'],
  ['Veil Lemon', P.lemon, 'on Ink', P.ink, 'Highlights, mark, key words'],
  ['Veil Lemon', P.lemon, 'on Ink 800', P.ink800, 'Ciphertext values in cards'],
  ['Paper', P.paper, 'on Ink', P.ink, 'Body and headings on dark'],
  ['Mist', P.mist, 'on Ink', P.ink, 'Secondary text on dark'],
  ['Mist', P.mist, 'on Ink 800', P.ink800, 'Secondary text in cards'],
  ['Ink', P.ink, 'on Paper', P.paper, 'Body and headings on light'],
  ['Graphite', P.graphite, 'on Paper', P.paper, 'Secondary text on light'],
  ['Graphite', P.graphite, 'on Veil Lemon', P.lemon, 'Small print on lemon'],
  ['Cipher Violet', P.violet, 'on Ink', P.ink, 'Links / accent on dark'],
  ['Violet Deep', P.violetDeep, 'on Paper', P.paper, 'Links / accent on light'],
  ['Veil Lemon', P.lemon, 'on Paper', P.paper, 'Never for text or the mark'],
  ['Paper', P.paper, 'on Veil Lemon', P.lemon, 'Never'],
];

const CONCEPTS = [
  {
    key: 'eclipse', dir: '1-eclipse', n: '01', name: 'Eclipse', rec: true,
    idea: 'An orb half behind a veil. The outline is what exists but stays sealed; the solid half is what is revealed. The wavy hem reads as fabric lifting.',
    story: 'One symbol for the whole product: a market is the orb, the veil lifts at resolution. It animates naturally (the veil rises, ciphertext sits behind it), and the lowercase Sora wordmark with a lemon i-dot feels calm and premium.',
    pros: ['Most ownable silhouette; no prediction-market or crypto cliché', 'Strongest at 16–32 px', 'Built-in motion story: veil lifts → outcome'],
    cons: ['Abstract: “forecast” is carried by the name, not the mark', 'Can read as a moon or a water level if shown without the wordmark'],
  },
  {
    key: 'veilline', dir: '2-veil-line', n: '02', name: 'Veil Line', rec: false,
    idea: 'A forecast line that draws a V. The left arm is solid (the public question); the right arm turns into a dashed projection (positions you can’t see) and ends in a hollow outcome.',
    story: 'Says “prediction + privacy” in one stroke and becomes a great system graphic: charts that run under a veil of ciphertext. Wide tracked caps make it feel like a trading desk.',
    pros: ['Tells the product story literally', 'Chart-under-a-veil graphic is a strong banner language', 'Works beautifully on full lemon'],
    cons: ['Thin parts need the bold favicon cut', 'Checkmark/“V” shapes are common in fintech'],
  },
  {
    key: 'seal', dir: '3-seal', n: '03', name: 'Seal', rec: false,
    idea: 'A sealed envelope: the flap draws the V and the wax seal is your position. Paired with an editorial serif wordmark.',
    story: 'The most “trust and discretion” of the four. Feels like a private ballot rather than a trading app.',
    pros: ['Instantly understood: sealed = private', 'Serif wordmark sets it apart from crypto brands'],
    cons: ['Envelope reads as “mail/email” at small sizes', 'Serif wordmark is less legible below ~18 px'],
  },
  {
    key: 'cipher', dir: '4-cipher-v', n: '04', name: 'Cipher V', rec: false,
    idea: 'A V made of bits on a 5×5 grid; the rest of the grid is encrypted noise and the vertex (the outcome) is a hollow cell.',
    story: 'The most technical, “FHE-native” option, with a mono wordmark. Good for a developer-facing audience.',
    pros: ['Feels engineered and on-theme for a Zama track', 'Pixel grid is easy to animate (bits flipping)'],
    cons: ['Weakest at 16 px (grid turns to texture)', 'Pixel/grid marks are common in crypto'],
  },
];

const BANNERS = [
  ['eclipse-x-header-1500x500', 'Eclipse · X header', '1500×500'],
  ['eclipse-x-post-1600x900', 'Eclipse · X post card', '1600×900'],
  ['eclipse-cover-1200x630', 'Eclipse · HackQuest / OG cover', '1200×630'],
  ['veilline-x-header-1500x500', 'Veil Line · X header', '1500×500'],
  ['veilline-x-post-1600x900', 'Veil Line · X post card', '1600×900'],
  ['veilline-cover-1200x630', 'Veil Line · HackQuest / OG cover', '1200×630'],
];

const f = (c, n) => `logos/${c.dir}/${c.key}-${n}`;

const conceptCard = (c) => `
<article class="concept${c.rec ? ' rec' : ''}" id="c-${c.key}">
  <header><span class="num mono">${c.n}</span><h3>${c.name}</h3>${c.rec ? '<span class="badge">Recommended</span>' : ''}</header>
  <div class="tiles">
    <div class="tile dark big"><img src="${f(c, 'lockup-on-dark.svg')}" alt="${c.name} lockup on dark"></div>
    <div class="tile light big"><img src="${f(c, 'lockup-on-light.svg')}" alt="${c.name} lockup on light"></div>
    <div class="tile lemon big"><img src="${f(c, 'lockup-on-lemon.svg')}" alt="${c.name} lockup on lemon"></div>
    <div class="minis">
      <div class="tile dark sq"><img src="${f(c, 'mark-lemon.svg')}" alt=""></div>
      <div class="tile light sq"><img src="${f(c, 'mark-ink.svg')}" alt=""></div>
      <div class="tile sq clear"><img class="appicon" src="${f(c, 'app-icon.svg')}" alt=""></div>
      <div class="tile sizes">
        <div class="sz dark"><img src="logos/${c.dir}/png/${c.key}-favicon-32.png" width="32" height="32" alt=""><img src="logos/${c.dir}/png/${c.key}-favicon-16.png" width="16" height="16" alt=""><img src="${f(c, 'mark-lemon.svg')}" width="32" height="32" alt=""><img src="${f(c, 'mark-lemon.svg')}" width="16" height="16" alt=""></div>
        <div class="sz light"><img src="logos/${c.dir}/png/${c.key}-favicon-32.png" width="32" height="32" alt=""><img src="logos/${c.dir}/png/${c.key}-favicon-16.png" width="16" height="16" alt=""><img src="${f(c, 'mark-ink.svg')}" width="32" height="32" alt=""><img src="${f(c, 'mark-ink.svg')}" width="16" height="16" alt=""></div>
        <span class="cap mono">32 / 16 px, real size</span>
      </div>
    </div>
  </div>
  <div class="why">
    <p class="idea">${c.idea}</p>
    <p>${c.story}</p>
    <div class="pc"><ul class="pros">${c.pros.map((x) => `<li>${x}</li>`).join('')}</ul><ul class="cons">${c.cons.map((x) => `<li>${x}</li>`).join('')}</ul></div>
  </div>
</article>`;

const swatch = ([name, hex, role, on]) => `
<div class="sw"><div class="chip" style="background:${hex};color:${on}"><span class="mono">${hex}</span>${hex === P.lemon ? '<b>Primary</b>' : ''}</div><div class="meta"><strong>${name}</strong><span>${role}</span></div></div>`;

const pairRow = ([a, ah, b, bh, use]) => {
  const r = ratio(ah, bh), g = grade(r);
  return `<tr><td><span class="pv" style="background:${bh};color:${ah}">Aa</span></td><td>${a} <span class="dim">${b}</span></td><td class="mono">${r.toFixed(2)}:1</td><td><span class="g g-${g.replace(' ', '-').toLowerCase()}">${g}</span></td><td class="dim">${use}</td></tr>`;
};

const dont = (label, inner, bg = P.ink) => `<figure class="dd no"><div class="ddv" style="background:${bg}">${inner}</div><figcaption><b>✕</b> ${label}</figcaption></figure>`;
const doo = (label, inner, bg = P.ink) => `<figure class="dd yes"><div class="ddv" style="background:${bg}">${inner}</div><figcaption><b>✓</b> ${label}</figcaption></figure>`;
const L = (v) => `logos/1-eclipse/eclipse-lockup-${v}.svg`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Veilcast — Brand Board v0.1</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="logos/1-eclipse/eclipse-favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="fonts/fonts.css">
<style>
:root{--lemon:${P.lemon};--ink:${P.ink};--ink8:${P.ink800};--ink6:${P.ink600};--paper:${P.paper};--mist:${P.mist};--graphite:${P.graphite};--violet:${P.violet};--vd:${P.violetDeep};--vellum:${P.vellum}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--ink);color:var(--paper);font:400 16px/1.55 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.mono{font-family:"JetBrains Mono",ui-monospace,monospace}
a{color:var(--lemon);text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:1280px;margin:0 auto;padding:0 40px}
nav{position:sticky;top:0;z-index:5;background:rgba(15,14,23,.86);backdrop-filter:blur(10px);border-bottom:1px solid var(--ink6)}
nav .wrap{display:flex;align-items:center;gap:28px;height:64px}
nav img{height:26px}
nav .links{display:flex;gap:22px;margin-left:auto;font-size:14px}
nav .links a{color:var(--mist)}nav .links a:hover{color:var(--paper);text-decoration:none}
.hero{padding:96px 0 72px;position:relative;overflow:hidden;border-bottom:1px solid var(--ink6)}
.hero .eyebrow{font:500 13px "JetBrains Mono";letter-spacing:.16em;text-transform:uppercase;color:var(--mist)}
.hero h1{font:600 76px/1.02 Sora;letter-spacing:-.03em;margin:18px 0 22px;max-width:820px}
.hero h1 em{font-style:normal;color:var(--lemon)}
.hero p{font-size:20px;color:var(--mist);max-width:640px;margin:0}
.hero .orb{position:absolute;right:-60px;top:40px;width:460px;opacity:.95}
.meta-row{display:flex;gap:12px;margin-top:34px;flex-wrap:wrap}
.tag{border:1px solid var(--ink6);border-radius:999px;padding:7px 14px;font-size:13px;color:var(--mist)}
section{padding:88px 0;border-bottom:1px solid var(--ink6)}
section > .wrap > h2{font:600 44px/1.05 Sora;letter-spacing:-.025em;margin:0 0 10px}
section > .wrap > .lede{color:var(--mist);font-size:18px;max-width:760px;margin:0 0 44px}
.kicker{font:500 12px "JetBrains Mono";letter-spacing:.18em;text-transform:uppercase;color:var(--lemon);margin-bottom:14px}
/* recommendation */
.recbox{display:grid;grid-template-columns:1.1fr 1fr;gap:0;background:var(--lemon);color:var(--ink);border-radius:28px;overflow:hidden}
.recbox .l{padding:48px}
.recbox h3{font:600 36px/1.1 Sora;letter-spacing:-.02em;margin:0 0 16px}
.recbox p{margin:0 0 12px;font-size:17px;color:#2C2A3B}
.recbox ol{margin:12px 0 0;padding-left:20px;color:#2C2A3B}
.recbox ol li{margin:4px 0}
.recbox .r{background:var(--ink);display:flex;align-items:center;justify-content:center;padding:40px}
.recbox .r video{width:100%;border-radius:16px;display:block}
/* concepts */
.concept{background:var(--ink8);border:1px solid var(--ink6);border-radius:28px;padding:32px;margin-bottom:28px}
.concept.rec{border-color:var(--lemon);box-shadow:0 0 0 1px var(--lemon)}
.concept header{display:flex;align-items:center;gap:16px;margin-bottom:22px}
.concept h3{font:600 28px Sora;letter-spacing:-.02em;margin:0}
.num{color:var(--mist);font-size:14px;letter-spacing:.1em}
.badge{background:var(--lemon);color:var(--ink);font:600 12px Inter;letter-spacing:.1em;text-transform:uppercase;padding:6px 12px;border-radius:999px}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.tile{border-radius:18px;display:flex;align-items:center;justify-content:center;overflow:hidden}
.tile.dark{background:var(--ink);border:1px solid var(--ink6)}
.tile.light{background:var(--paper)}
.tile.lemon{background:var(--lemon)}
.tile.big{height:170px;padding:0 28px}
.tile.big img{width:100%;max-width:290px;height:auto}
.minis{grid-column:1/-1;display:grid;grid-template-columns:120px 120px 120px 1fr;gap:12px}
.tile.sq{height:120px}.tile.sq img{width:64px;height:64px}
.tile.clear{background:repeating-conic-gradient(#1f1e2b 0 25%,#262533 0 50%) 0 0/16px 16px;border:1px solid var(--ink6)}
.tile.clear img.appicon{width:76px;height:76px}
.tile.sizes{flex-direction:column;gap:8px;align-items:stretch;padding:0;background:transparent}
.sz{flex:1;display:flex;align-items:center;gap:18px;padding:0 20px;border-radius:14px}
.sz.dark{background:var(--ink);border:1px solid var(--ink6)}.sz.light{background:#fff}
.sz img{image-rendering:auto}
.cap{font-size:11px;color:var(--mist);letter-spacing:.06em;text-align:right}
.why{display:grid;grid-template-columns:1fr 1fr;gap:12px 40px;margin-top:24px}
.why p{margin:0;color:var(--mist)}
.why .idea{color:var(--paper)}
.pc{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:40px}
.pc ul{list-style:none;margin:6px 0 0;padding:0;font-size:15px}
.pc li{padding:7px 0 7px 26px;position:relative;border-top:1px solid var(--ink6);color:var(--paper)}
.pros li::before{content:"+";position:absolute;left:4px;color:var(--lemon);font-weight:700}
.cons li::before{content:"−";position:absolute;left:4px;color:var(--violet);font-weight:700}
/* palette */
.sws{display:grid;grid-template-columns:repeat(6,1fr);gap:14px}
.sw .chip{height:130px;border-radius:18px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;border:1px solid rgba(255,255,255,.06)}
.sw .chip span{font-size:13px;font-weight:500}
.sw .chip b{align-self:flex-start;font:600 11px Inter;letter-spacing:.1em;text-transform:uppercase;background:var(--ink);color:var(--lemon);padding:4px 8px;border-radius:999px;order:-1}
.sw .meta{padding:10px 2px 0;font-size:13px;color:var(--mist);display:flex;flex-direction:column;gap:2px}
.sw .meta strong{color:var(--paper);font-size:15px;font-weight:600}
.sws .sw:nth-child(-n+2){grid-column:span 2}
.sws .sw:first-child .chip{height:130px}
.yref{display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;margin-top:40px}
.yref div{border-radius:16px;padding:18px 18px 14px;color:var(--ink);font-size:14px;min-height:120px;display:flex;flex-direction:column;justify-content:space-between}
.yref b{font:600 16px Sora}
.yref .note{grid-column:1/-1;background:transparent;color:var(--mist);min-height:0;padding:0;font-size:15px}
table{width:100%;border-collapse:collapse;margin-top:44px;font-size:15px}
th{text-align:left;font:500 12px "JetBrains Mono";letter-spacing:.12em;text-transform:uppercase;color:var(--mist);padding:10px 12px;border-bottom:1px solid var(--ink6)}
td{padding:10px 12px;border-bottom:1px solid var(--ink6)}
.dim{color:var(--mist)}
.pv{display:inline-flex;width:54px;height:34px;border-radius:8px;align-items:center;justify-content:center;font:600 17px Sora;border:1px solid var(--ink6)}
.g{font:600 12px Inter;letter-spacing:.06em;padding:4px 9px;border-radius:999px}
.g-aaa,.g-aa{background:var(--lemon);color:var(--ink)}
.g-aa-large{background:var(--ink6);color:var(--paper)}
.g-fail{background:transparent;color:var(--violet);border:1px solid var(--violet)}
/* type */
.type{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.ts{background:var(--ink8);border:1px solid var(--ink6);border-radius:22px;padding:28px;display:flex;flex-direction:column;gap:12px}
.ts .big{font-size:64px;line-height:1;letter-spacing:-.02em}
.ts h4{margin:0;font:600 18px Inter}
.ts p{margin:0;color:var(--mist);font-size:14px}
.ts .sample{color:var(--paper);font-size:15px;line-height:1.5}
.scale{margin-top:28px;background:var(--paper);color:var(--ink);border-radius:22px;padding:40px}
.scale .d1{font:600 64px/1.02 Sora;letter-spacing:-.03em}
.scale .d2{font:600 34px/1.15 Sora;letter-spacing:-.02em;margin-top:16px}
.scale .b{font:400 18px/1.55 Inter;color:var(--graphite);max-width:720px;margin-top:14px}
.scale .m{font:500 15px "JetBrains Mono";color:var(--vd);margin-top:14px}
/* usage */
.rules{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-bottom:36px}
.rule{background:var(--ink8);border:1px solid var(--ink6);border-radius:22px;padding:26px}
.rule h4{margin:0 0 8px;font:600 18px Inter}
.rule p{margin:0;color:var(--mist);font-size:15px}
.clearspace{position:relative;display:inline-block;margin-top:18px;padding:34px;border:1px dashed var(--mist);border-radius:6px}
.clearspace img{height:68px;display:block;outline:1px dashed rgba(245,225,75,.6)}
.clearspace span{position:absolute;font:500 11px "JetBrains Mono";color:var(--lemon)}
.dds{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.dd{margin:0}
.ddv{height:150px;border-radius:16px;display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid var(--ink6);position:relative}
.ddv img{width:72%}
.dd figcaption{font-size:14px;padding:10px 2px;color:var(--mist)}
.dd.yes figcaption b{color:var(--lemon)}
.dd.no figcaption b{color:var(--violet)}
/* banners */
.bans{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.ban{margin:0}
.ban img{width:100%;display:block;border-radius:14px;border:1px solid var(--ink6)}
.ban figcaption{display:flex;justify-content:space-between;font-size:14px;color:var(--mist);padding:10px 2px}
.ban figcaption a{font-size:13px}
.ban.wide{grid-column:1/-1}
/* motion */
.mot{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.mot figure{margin:0}
.mot video{width:100%;border-radius:14px;border:1px solid var(--ink6);display:block;background:#000}
.mot figcaption{font-size:14px;color:var(--mist);padding:10px 2px}
/* voice */
.voice{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.vcard{background:var(--ink8);border:1px solid var(--ink6);border-radius:22px;padding:28px}
.vcard h4{margin:0 0 14px;font:600 18px Inter}
.vcard ul{margin:0;padding:0;list-style:none}
.vcard li{padding:10px 0;border-top:1px solid var(--ink6);font-size:15px}
.vcard.say li::before{content:"“";color:var(--lemon);font:600 20px Sora;margin-right:6px}
.vcard.avoid li{color:var(--mist)!important;text-decoration:line-through;text-decoration-color:var(--violet)}
.pillars{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:24px}
.pillars div{border-left:3px solid var(--lemon);padding:4px 0 4px 18px}
.pillars b{display:block;font:600 20px Sora;margin-bottom:4px}
.pillars span{color:var(--mist);font-size:15px}
footer{padding:60px 0 80px;color:var(--mist);font-size:14px}
footer code{font-family:"JetBrains Mono";font-size:13px;color:var(--paper)}
.files{columns:2;column-gap:40px;margin-top:16px}
.files div{break-inside:avoid;padding:4px 0}
@media (max-width:1000px){.tiles,.minis,.why,.pc,.sws,.type,.rules,.dds,.bans,.mot,.voice,.recbox,.pillars,.yref{grid-template-columns:1fr}.hero h1{font-size:48px}.hero .orb{display:none}.sws .sw:first-child{grid-column:auto}.files{columns:1}}
</style></head>
<body>
<nav><div class="wrap"><img src="${L('on-dark')}" alt="Veilcast"><div class="links"><a href="#rec">Recommendation</a><a href="#concepts">Logos</a><a href="#palette">Colour</a><a href="#type">Type</a><a href="#usage">Usage</a><a href="#banners">Banners</a><a href="#motion">Motion</a><a href="#voice">Voice</a></div></div></nav>

<header class="hero"><div class="wrap">
  <img class="orb" src="logos/1-eclipse/eclipse-mark-lemon.svg" alt="">
  <div class="eyebrow">Brand exploration · v0.1 · for founder review</div>
  <h1>Veilcast, <em>in private.</em></h1>
  <p>Four logo directions, a lemon-led palette, type, usage rules, launch banners and motion for a private prediction market on BNB Chain built with Zama FHE. Pick one direction; everything else adapts to it.</p>
  <div class="meta-row"><span class="tag">Primary: Veil Lemon ${P.lemon}</span><span class="tag">Type: Sora · Inter · JetBrains Mono</span><span class="tag">Nothing here is published</span></div>
</div></header>

<section id="rec"><div class="wrap">
  <div class="kicker">Recommendation</div>
  <div class="recbox">
    <div class="l">
      <h3>Go with 01 Eclipse. Use the Veil Line chart as a supporting graphic.</h3>
      <p>Eclipse is the most ownable mark, the clearest at favicon size, and it carries our whole confidentiality story in one image: the outcome exists, but it is veiled until the market resolves.</p>
      <p>The Veil Line’s “chart running under a veil of ciphertext” is too good to lose. Keep it as a pattern for banners, charts and the market page, not as a logo.</p>
      <ol><li>Lock Eclipse + Veil Lemon + Sora/Inter/JetBrains Mono.</li><li>Use the dark Eclipse banners for the X profile and HackQuest.</li><li>Use the lemon Veil Line cards for launch posts that need to stand out in the feed.</li></ol>
    </div>
    <div class="r"><video src="motion/veilcast-reveal-1080p.mp4" poster="motion/veilcast-reveal-poster.jpg" autoplay loop muted playsinline></video></div>
  </div>
</div></section>

<section id="concepts"><div class="wrap">
  <div class="kicker">Logo concepts</div>
  <h2>Four directions</h2>
  <p class="lede">Each concept has a lockup (mark + wordmark) for dark, light and lemon, a single-colour mark, an app icon, and a heavier favicon cut. Small previews below are shown at true pixel size. Wordmarks are outlined to paths, so the SVGs need no fonts.</p>
  ${CONCEPTS.map(conceptCard).join('')}
</div></section>

<section id="palette"><div class="wrap">
  <div class="kicker">Colour</div>
  <h2>Veil Lemon on Ink</h2>
  <p class="lede">Yellow leads, but it is a cooler, lighter lemon than BNB Chain’s gold or Zama’s saturated yellow, so Veilcast holds its own next to both. It is paired with an indigo-tinted Ink (not pure black) and a violet accent. Neither partner brand uses violet, and it is the complement of lemon.</p>
  <div class="sws">${SWATCHES.map(swatch).join('')}</div>
  <div class="yref">
    <div style="background:#F0B90B"><span class="mono">#F0B90B · hue 46°</span><b>BNB Chain gold</b></div>
    <div style="background:#FFD208"><span class="mono">≈#FFD208 · hue 49°</span><b>Zama yellow (approx.)</b></div>
    <div style="background:${P.lemon}"><span class="mono">${P.lemon} · hue 53°</span><b>Veil Lemon</b></div>
    <p class="note">Shown for reference only, so we keep our distance when we appear next to these brands. Veil Lemon is about 4–7° cooler and noticeably lighter, and it never sits on white or Paper. When co-branding, use each partner’s official assets and colours unchanged.</p>
  </div>
  <table><thead><tr><th>Pair</th><th>Text / background</th><th>Contrast</th><th>WCAG</th><th>Use</th></tr></thead><tbody>${PAIRS.map(pairRow).join('')}</tbody></table>
</div></section>

<section id="type"><div class="wrap">
  <div class="kicker">Typography</div>
  <h2>Three typefaces, one job each</h2>
  <p class="lede">All three are free under the SIL Open Font License (installed from npm via @fontsource and copied to <span class="mono">brand/fonts/</span>). Instrument Serif appears only in the Seal concept.</p>
  <div class="type">
    <div class="ts"><div class="big" style="font-family:Sora;font-weight:600">Aa</div><h4>Sora · 600 / 700</h4><p>Display: wordmark, headlines, numbers that matter. Tight tracking (−2 to −3%).</p><div class="sample" style="font-family:Sora;font-weight:600;font-size:22px">Predict in private.</div></div>
    <div class="ts"><div class="big" style="font-family:Inter;font-weight:600">Aa</div><h4>Inter · 400 / 500 / 600</h4><p>UI and body copy. Readable at small sizes, neutral, and already the default in most wallet UIs.</p><div class="sample">Your side and size are encrypted in your browser before they reach the chain.</div></div>
    <div class="ts"><div class="big mono" style="font-weight:500">0x</div><h4>JetBrains Mono · 400 / 500</h4><p>Ciphertext, handles, addresses, labels and eyebrows. Encrypted values are always shown in mono and Lemon.</p><div class="sample mono" style="color:var(--lemon)">0x8c1f…a24e · only you</div></div>
  </div>
  <div class="scale">
    <div class="d1">The forecast is public.</div>
    <div class="d2">Your position isn’t.</div>
    <div class="b">Veilcast keeps your side, size and payout encrypted with Zama FHE. Pool totals open only after the market resolves, with a proof the contract checks on-chain.</div>
    <div class="m">YES pool · sealed until resolution · 0x3be0…91fd</div>
  </div>
</div></section>

<section id="usage"><div class="wrap">
  <div class="kicker">Logo usage</div>
  <h2>Do and don’t</h2>
  <p class="lede">Shown with Eclipse; the same rules apply to whichever concept is chosen.</p>
  <div class="rules">
    <div class="rule"><h4>Clear space and minimum size</h4><p>Keep clear space equal to half the mark’s height on every side. Lockup at least 96 px wide on screen; below that, use the mark alone. Use the bold favicon cut at 32 px and below.</p>
      <div class="clearspace"><img src="${L('on-dark')}" alt=""><span style="top:10px;left:50%;transform:translateX(-50%)">½ mark</span><span style="left:6px;top:50%;transform:translateY(-50%) rotate(-90deg)">½</span></div></div>
    <div class="rule"><h4>Colour combinations</h4><p>Only three: Lemon mark + Paper wordmark on Ink, all-Ink on Lemon, all-Ink on Paper. The mark is always a single solid colour. Never place Lemon on white or Paper, where it drops to 1.2:1 contrast.</p></div>
  </div>
  <div class="dds">
    ${doo('Lemon + Paper on Ink', `<img src="${L('on-dark')}">`)}
    ${doo('Ink on Veil Lemon', `<img src="${L('on-lemon')}">`, P.lemon)}
    ${doo('Ink on Paper', `<img src="${L('on-light')}">`, P.paper)}
    ${doo('Mark alone, app icon', `<img src="logos/1-eclipse/eclipse-app-icon.svg" style="width:84px">`, '#262533')}
    ${dont('Lemon on white or Paper', `<img src="${L('on-dark')}" style="filter:none">`, '#FFFFFF')}
    ${dont('Stretch, squash or rotate', `<img src="${L('on-dark')}" style="transform:scaleX(1.35) rotate(-6deg)">`)}
    ${dont('Recolour (e.g. BNB gold) or add gradients', `<img src="${L('on-dark')}" style="filter:hue-rotate(-12deg) saturate(2.2) brightness(.92)">`)}
    ${dont('Busy or low-contrast backgrounds', `<img src="${L('on-dark')}">`, 'repeating-linear-gradient(45deg,#F5E14B 0 14px,#A8A6B8 14px 28px)')}
    ${dont('Glow, shadow or outline effects', `<img src="${L('on-dark')}" style="filter:drop-shadow(0 0 10px #F5E14B) drop-shadow(0 0 22px #F5E14B)">`)}
    ${dont('Rebuild the wordmark in another font', `<div style="display:flex;align-items:center;gap:14px"><img src="logos/1-eclipse/eclipse-mark-lemon.svg" style="width:56px"><span style="font:italic 700 40px Georgia,serif;color:${P.paper}">Veilcast</span></div>`)}
    ${dont('Lock up with partner logos', `<div style="display:flex;align-items:center;gap:12px"><img src="logos/1-eclipse/eclipse-mark-lemon.svg" style="width:52px"><span style="font:600 22px Sora;color:${P.paper}">veilcast × ▢ × ▢</span></div>`)}
    ${dont('Change the veil’s shape or fill the ring', `<svg width="90" height="90" viewBox="0 0 64 64"><circle cx="32" cy="32" r="24.5" fill="${P.lemon}"/><path d="M2 30H62" stroke="${P.ink}" stroke-width="4"/></svg>`)}
  </div>
  <p class="dim" style="margin-top:18px;font-size:14px">Partner logos (Zama, BNB Chain) appear only in a separate “Built with” row, using their official files, sized and spaced per their own guidelines, never fused into our lockup.</p>
</div></section>

<section id="banners"><div class="wrap">
  <div class="kicker">Banners</div>
  <h2>Social and project covers</h2>
  <p class="lede">Built in HTML/SVG and rendered with Playwright at 2× (the files ending <span class="mono">@2x.png</span>). The 1× files are exact platform size. The X header keeps text clear of the avatar (bottom-left) and of the top and bottom strips that get cropped on mobile. Market text on the post card is illustrative.</p>
  <div class="bans">
    ${BANNERS.map(([n, label, size]) => `<figure class="ban${n.includes('header') ? ' wide' : ''}"><img src="banners/${n}.png" alt="${label}" loading="lazy"><figcaption><span>${label} · <span class="mono">${size}</span></span><span><a href="banners/${n}@2x.png">@2x</a> · <a href="banners/${n}.png">1×</a> · <a href="banners/src/${n}.html">source</a></span></figcaption></figure>`).join('')}
  </div>
</div></section>

<section id="motion"><div class="wrap">
  <div class="kicker">Motion</div>
  <h2>The veil lifts</h2>
  <p class="lede">Both pieces are self-contained HTML (fonts embedded) that play in any browser, plus MP4/GIF renders captured frame by frame. The logo reveal loops seamlessly every 4 seconds.</p>
  <div class="mot">
    <figure><video src="motion/veilcast-reveal-1080p.mp4" poster="motion/veilcast-reveal-poster.jpg" autoplay loop muted playsinline></video><figcaption>Logo reveal · 4 s loop · <a href="motion/veilcast-reveal.html">live HTML</a> · <a href="motion/veilcast-reveal-1080p.mp4">MP4 1080p</a> · <a href="motion/veilcast-reveal.gif">GIF</a></figcaption></figure>
    <figure><video src="motion/ciphertext-to-result-1080p.mp4" poster="motion/ciphertext-to-result-poster.jpg" autoplay loop muted playsinline></video><figcaption>Ciphertext → result · 8 s, for the pitch video · <a href="motion/ciphertext-to-result.html">live HTML</a> · <a href="motion/ciphertext-to-result-1080p.mp4">MP4</a> · <a href="motion/PITCH_STORYBOARD.md">storyboard</a></figcaption></figure>
  </div>
</div></section>

<section id="voice"><div class="wrap">
  <div class="kicker">Voice</div>
  <h2>Confident, calm, privacy-first</h2>
  <p class="lede">We sound like a careful engineer explaining something important, not a trader shouting. We are precise about what is encrypted and who can decrypt it, every time.</p>
  <div class="pillars"><div><b>Precise</b><span>Say exactly what is hidden, from whom, and until when.</span></div><div><b>Calm</b><span>No urgency, no hype, no price talk. Privacy is the point.</span></div><div><b>Honest</b><span>Name the limits (participation is visible in Phase 1) before anyone else does.</span></div></div>
  <div class="voice">
    <div class="vcard say"><h4>Say</h4><ul><li>Only you can see your bet.</li><li>Your side and size are encrypted in your browser before they reach the chain.</li><li>Pool totals stay sealed until the market resolves.</li><li>The oracle posts outcomes. It can’t read positions.</li><li>Predict in private.</li></ul></div>
    <div class="vcard avoid"><h4>Avoid</h4><ul><li>Anonymous, untraceable betting</li><li>To the moon / 100× / don’t miss out</li><li>Military-grade, unhackable encryption</li><li>Polymarket, but private (implies affiliation)</li><li>Nobody can ever see anything</li></ul></div>
  </div>
</div></section>

<footer><div class="wrap">
  <div class="kicker">Files</div>
  <div class="files">
    <div><code>logos/&lt;concept&gt;/*.svg</code> master SVGs (lockups, marks, app icon, favicon)</div>
    <div><code>logos/&lt;concept&gt;/png/</code> PNG exports (favicon 16/32, app icon 180/512, lockups @2x)</div>
    <div><code>banners/*.png</code> + <code>banners/src/*.html</code> sources</div>
    <div><code>motion/</code> reveal + ciphertext→result (HTML, MP4, GIF), storyboard</div>
    <div><code>fonts/</code> Sora, Inter, JetBrains Mono, Instrument Serif (OFL)</div>
    <div><code>BRAND.md</code> written guide · <code>_build/</code> generators</div>
  </div>
  <p style="margin-top:30px">Veilcast brand board v0.1 · exploration only, nothing published. Veilcast is not affiliated with Polymarket. Zama and BNB Chain marks belong to their owners and are not used here.</p>
</div></footer>
</body></html>
`;
fs.writeFileSync(path.join(ROOT, 'brand-board.html'), html);
console.log('brand-board.html', (html.length / 1024).toFixed(0) + ' KB');
console.log(PAIRS.map(([a, ah, b, bh]) => `${a} ${b}: ${ratio(ah, bh).toFixed(2)} ${grade(ratio(ah, bh))}`).join('\n'));
