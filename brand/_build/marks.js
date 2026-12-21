// Veilcast logo marks. Hand-written SVG geometry on a 64×64 grid.
// Each mark is a function (colour, opts) → SVG inner markup, single colour unless noted.
// `uid` keeps clipPath/mask ids unique when several marks share one HTML page.

const PALETTE = {
  lemon: '#F5E14B',   // Veil Lemon — primary
  ink: '#0F0E17',     // Ink — primary dark
  ink800: '#1B1A26',
  ink600: '#2C2A3B',
  paper: '#F7F5EE',   // Paper — primary light
  mist: '#A8A6B8',
  graphite: '#55536A',
  violet: '#9D8FFF',  // Cipher Violet — accent on dark
  violetDeep: '#5B4BD6', // accent on light
  vellum: '#FBF4C2',
};

let n = 0;
const id = (p) => `${p}${++n}`;

// 1 — ECLIPSE: an orb half behind a veil. Outline = sealed, solid = revealed.
function eclipse(c, { uid = id('ec'), bold = false } = {}) {
  const sw = bold ? 6.5 : 4.5; // favicon cut: heavier ring
  return `
  <clipPath id="${uid}"><circle cx="32" cy="32" r="24.5"/></clipPath>
  <circle cx="32" cy="32" r="${24.5 - sw / 2}" fill="none" stroke="${c}" stroke-width="${sw}"/>
  <path clip-path="url(#${uid})" fill="${c}" d="M2 36.5C11 28.5 21 28.5 32 36.5S53 44.5 62 36.5V62H2Z"/>`;
}

// 2 — VEIL LINE: a forecast line that forms a V. Left arm solid (public question),
// right arm dashed like a chart projection (private positions), ending in a hollow outcome.
function veilline(c, { bold = false } = {}) {
  // Right arm runs from the vertex V(31,49) to the outcome ring at E(53,13).
  const V = [31, 49], E = [53.5, 13.5], L = Math.hypot(E[0] - V[0], E[1] - V[1]);
  const u = [(E[0] - V[0]) / L, (E[1] - V[1]) / L];
  const at = (t) => [V[0] + u[0] * t, V[1] + u[1] * t].map((v) => +v.toFixed(2));
  const w = bold ? 9.5 : 7.5, cap = w / 2, ringR = bold ? 6.5 : 6.25, ringW = bold ? 6 : 5, G = bold ? 4.5 : 4.25; // G = visible gap
  const a = 7;                                         // solid stub after the vertex
  const ringStart = L - ringR - ringW / 2;
  const p = a + cap + G + cap, q = ringStart - G - cap; // dash between stub and ring
  const s = at(a), d0 = at(p), d1 = at(q);
  return `
  <g fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 13L${V[0]} ${V[1]}L${s[0]} ${s[1]}"/>
    <path d="M${d0[0]} ${d0[1]}L${d1[0]} ${d1[1]}"/>
  </g>
  <circle cx="${E[0]}" cy="${E[1]}" r="${ringR}" fill="none" stroke="${c}" stroke-width="${ringW}"/>`;
}

// 3 — SEAL: a sealed envelope whose flap draws the V; the seal is your position.
function seal(c, { uid = id('se'), bold = false } = {}) {
  return `
  <mask id="${uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
    <rect width="64" height="64" fill="#fff"/><circle cx="32" cy="38" r="12" fill="#000"/>
  </mask>
  <g mask="url(#${uid})" fill="none" stroke="${c}" stroke-width="${bold ? 6.5 : 5}" stroke-linejoin="round" stroke-linecap="round">
    <rect x="6.5" y="14.5" width="51" height="37" rx="6"/>
    <path d="M9 17L32 37L55 17"/>
  </g>
  <circle cx="32" cy="38" r="8" fill="${c}"/>`;
}

// 4 — CIPHER V: a V made of bits on a 5×5 grid; the rest is encrypted noise;
// the vertex (the outcome) is a hollow cell until resolution.
function cipher(c) {
  const V = new Set(['0,0', '0,4', '1,0', '1,4', '2,1', '2,3', '3,1', '3,3']);
  const out = [];
  const s = 10, g = 2.5, o = (64 - (5 * s + 4 * g)) / 2;
  for (let r = 0; r < 5; r++) for (let k = 0; k < 5; k++) {
    const x = o + k * (s + g), y = o + r * (s + g);
    if (V.has(`${r},${k}`)) out.push(`<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="2" fill="${c}"/>`);
    else if (r === 4 && k === 2) out.push(`<rect x="${x + 1.5}" y="${y + 1.5}" width="${s - 3}" height="${s - 3}" rx="1.5" fill="none" stroke="${c}" stroke-width="3"/>`);
    else out.push(`<circle cx="${x + s / 2}" cy="${y + s / 2}" r="1.6" fill="${c}" opacity=".38"/>`);
  }
  return out.join('');
}

const MARKS = { eclipse, veilline, seal, cipher };

// Wrap a mark into a standalone SVG.
function svgMark(name, color, size = 64, extra = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">${extra}${MARKS[name](color)}</svg>`;
}

// App icon / favicon: Veil Lemon tile with the ink mark, scaled to sit in the safe area.
function svgAppIcon(name, size = 64, { bg = PALETTE.lemon, fg = PALETTE.ink, scale = 0.78, r = 14, bold = false } = {}) {
  const t = 32 - 32 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"><rect width="64" height="64" rx="${r}" fill="${bg}"/><g transform="translate(${t} ${t}) scale(${scale})">${MARKS[name](fg, { bold })}</g></svg>`;
}

module.exports = { PALETTE, MARKS, svgMark, svgAppIcon };
