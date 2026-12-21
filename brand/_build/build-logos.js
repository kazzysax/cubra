// Builds every logo SVG into brand/logos/<concept>/.
// Run: NODE_PATH=<node_modules with opentype.js + @fontsource/*> node _build/build-logos.js
const fs = require('fs');
const path = require('path');
const { PALETTE: P, MARKS, svgMark, svgAppIcon } = require('./marks');
const { outline } = require('./wordmark');

const OUT = path.join(__dirname, '..', 'logos');

const CONCEPTS = [
  { key: 'eclipse', dir: '1-eclipse', title: 'Eclipse', font: 'sora600', text: 'veilcast', lower: true, track: -0.012, accentDot: true },
  { key: 'veilline', dir: '2-veil-line', title: 'Veil Line', font: 'sora700', text: 'VEILCAST', track: 0.11 },
  { key: 'seal', dir: '3-seal', title: 'Seal', font: 'serif', text: 'Veilcast', track: 0.005, lowerSerif: true },
  { key: 'cipher', dir: '4-cipher-v', title: 'Cipher V', font: 'mono700', text: 'VEILCAST', track: 0.02 },
];

const r2 = (v) => +v.toFixed(2);

function wordmarkFor(c) {
  // Size the word against the 64-unit mark.
  if (c.lower) {
    // Sora lowercase: x-height ≈ 37% of mark height.
    const probe = outline(c.font, c.text.replace('i', 'ı'), 100, c.track);
    const size = (0.37 * 64) / (probe.xH / 100);
    return outline(c.font, c.text.replace('i', 'ı'), size, c.track);
  }
  if (c.lowerSerif) {
    const probe = outline(c.font, c.text, 100, c.track);
    const size = (0.56 * 64) / (probe.capH / 100); // serif caps read smaller; give it more height
    return outline(c.font, c.text, size, c.track);
  }
  const probe = outline(c.font, c.text, 100, c.track);
  const size = (0.4 * 64) / (probe.capH / 100);
  return outline(c.font, c.text, size, c.track);
}

function lockup(c, markColor, wordColor, dotColor) {
  const w = wordmarkFor(c);
  const gap = c.key === 'seal' ? 16 : 18;
  // Vertically centre the word's real outline on the mark (no descenders in these words).
  const wordH = w.y2 - w.y1;
  const baseline = 32 - (w.y1 + wordH / 2);
  const tx = 64 + gap - w.x1;
  let dot = '';
  if (c.accentDot) {
    // Replace the dot of the i with a filled circle (the "outcome"), sitting where Sora's tittle sits.
    // Place it exactly over the font's own tittle: outline a real "i" and take its upper contour.
    const gi = w.glyphs.find((g) => g.char === 'ı');
    const iGlyph = w.font.charToGlyph('i');
    const pth = iGlyph.getPath(gi.x, 0, w.scale * w.font.unitsPerEm);
    // Split contours at each M command and take the one with the smallest top y.
    const contours = []; let cur = null;
    for (const cmd of pth.commands) { if (cmd.type === 'M') { cur = []; contours.push(cur); } if ('x' in cmd) cur.push(cmd); }
    const boxes = contours.map((pts) => ({ x1: Math.min(...pts.map((p) => p.x)), x2: Math.max(...pts.map((p) => p.x)), y1: Math.min(...pts.map((p) => p.y)), y2: Math.max(...pts.map((p) => p.y)) }));
    const t = boxes.sort((a, b) => a.y1 - b.y1)[0];
    const cx = (t.x1 + t.x2) / 2, cy = (t.y1 + t.y2) / 2;
    const r = (Math.max(t.x2 - t.x1, t.y2 - t.y1) / 2) * 1.08;
    dot = `<circle cx="${r2(cx + tx)}" cy="${r2(cy + baseline)}" r="${r2(r)}" fill="${dotColor}"/>`;
  }
  const W = Math.ceil(tx + w.x2 + 1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 64" width="${W * 4}" height="256">
  <title>Veilcast</title>
  <g>${MARKS[c.key](markColor, { uid: `${c.key}-l` })}</g>
  <path transform="translate(${r2(tx)} ${r2(baseline)})" fill="${wordColor}" d="${w.d}"/>
  ${dot}
</svg>
`;
}

function wordOnly(c, color, dotColor) {
  const w = wordmarkFor(c);
  const pad = 2;
  const tx = pad - w.x1, ty = pad - w.y1;
  const W = Math.ceil(w.x2 - w.x1 + 2 * pad), H = Math.ceil(w.y2 - w.y1 + 2 * pad + (c.accentDot ? 0 : 0));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 4}" height="${H * 4}"><path transform="translate(${r2(tx)} ${r2(ty)})" fill="${color}" d="${w.d}"/></svg>\n`;
}

function main() {
fs.mkdirSync(OUT, { recursive: true });
const manifest = [];
for (const c of CONCEPTS) {
  const d = path.join(OUT, c.dir);
  fs.mkdirSync(d, { recursive: true });
  const files = {
    [`${c.key}-lockup-on-dark.svg`]: lockup(c, P.lemon, P.paper, P.lemon),
    [`${c.key}-lockup-on-light.svg`]: lockup(c, P.ink, P.ink, P.ink),
    [`${c.key}-lockup-on-lemon.svg`]: lockup(c, P.ink, P.ink, P.ink),
    [`${c.key}-mark-lemon.svg`]: svgMark(c.key, P.lemon, 256).replace('<svg ', '<svg ') + '\n',
    [`${c.key}-mark-ink.svg`]: svgMark(c.key, P.ink, 256) + '\n',
    [`${c.key}-mark-paper.svg`]: svgMark(c.key, P.paper, 256) + '\n',
    [`${c.key}-app-icon.svg`]: svgAppIcon(c.key, 512) + '\n',
    [`${c.key}-favicon.svg`]: svgAppIcon(c.key, 32, { scale: 0.86, r: 12, bold: true }) + '\n',
  };
  for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(d, f), s);
  manifest.push({ ...c, files: Object.keys(files) });
}
fs.writeFileSync(path.join(__dirname, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('logos built:', manifest.map((m) => m.dir).join(', '));
}

module.exports = { CONCEPTS, wordmarkFor, lockup };
if (require.main === module) main();
