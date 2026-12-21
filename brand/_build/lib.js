// Shared pieces for banners, the brand board and motion.
const { PALETTE: P, MARKS } = require('./marks');

// Deterministic PRNG so every render is identical.
function rng(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const HEX = '0123456789abcdef';
function hex(r, n) { let o = ''; for (let i = 0; i < n; i++) o += HEX[Math.floor(r() * 16)]; return o; }
function cipherLine(r, groups = 12) { return Array.from({ length: groups }, () => hex(r, 4)).join(' '); }
function handle(r) { return `0x${hex(r, 4)}…${hex(r, 4)}`; }

// The Eclipse mark as a hero graphic, with ciphertext filling the veiled half.
function eclipseHero({ size = 400, color = P.lemon, cipher = true, cipherColor = P.lemon, cipherOpacity = 0.26, seed = 3, uid = 'h' } = {}) {
  const r = rng(seed);
  let rows = '';
  if (cipher) {
    for (let y = 9.4, i = 0; y < 38; y += 1.75, i++) {
      rows += `<text x="${(i % 2 ? 5.2 : 6.4)}" y="${y.toFixed(2)}">${cipherLine(r, 13)}</text>`;
    }
  }
  return `<svg class="hero" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">
    <defs>
      <clipPath id="${uid}-in"><circle cx="32" cy="32" r="19.6"/></clipPath>
      <clipPath id="${uid}-veil"><path d="M2 34.3C11 26.3 21 26.3 32 34.3S53 42.3 62 34.3V0H2Z"/></clipPath>
    </defs>
    ${cipher ? `<g clip-path="url(#${uid}-in)"><g clip-path="url(#${uid}-veil)" font-family="JetBrains Mono, monospace" font-size="1.12" font-weight="500" fill="${cipherColor}" opacity="${cipherOpacity}" letter-spacing=".04">${rows}</g></g>` : ''}
    ${MARKS.eclipse(color, { uid: `${uid}-m` })}
  </svg>`;
}

// Smooth random-walk forecast line (Catmull-Rom → cubic Bézier).
function walk({ x0, x1, yMid, amp, n = 14, seed = 11, trend = -0.35 }) {
  const r = rng(seed);
  const pts = [];
  let y = yMid + amp * 0.5;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    y += (r() - 0.5) * amp * 0.95 + trend * (amp / n);
    y = Math.max(yMid - amp, Math.min(yMid + amp, y));
    pts.push([x, y]);
  }
  return pts;
}
function smooth(pts) {
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1.map((v) => v.toFixed(1)).join(' ')} ${c2.map((v) => v.toFixed(1)).join(' ')} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/**
 * The Veil Line as a full-width chart: solid history, then a veil band of ciphertext the line
 * runs under as a dashed projection, ending in a hollow outcome ring.
 */
function veilChart({ W, H, x0 = -20, xVeil, x1, yMid, amp, stroke = 6, color = P.ink, bg = P.lemon, seed = 11, uid = 'vc', veilTop = 0, veilBottom = H, cipherSize = 13, cipherOpacity = 0.15, endY }) {
  const pts = walk({ x0, x1, yMid, amp, seed });
  if (endY != null) pts[pts.length - 1][1] = endY;
  const d = smooth(pts);
  const r = rng(seed + 5);
  let rows = '';
  for (let y = veilTop + cipherSize * 1.6, i = 0; y < veilBottom; y += cipherSize * 1.7, i++) {
    rows += `<text x="${xVeil + 14 + (i % 2) * cipherSize * 1.2}" y="${y.toFixed(1)}">${cipherLine(r, 20)}</text>`;
  }
  const end = pts[pts.length - 1];
  return `<svg class="chart" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <defs>
      <clipPath id="${uid}-pub"><rect x="-50" y="-50" width="${xVeil + 50}" height="${H + 100}"/></clipPath>
      <clipPath id="${uid}-priv"><rect x="${xVeil}" y="-50" width="${W}" height="${H + 100}"/></clipPath>
      <linearGradient id="${uid}-m" gradientUnits="userSpaceOnUse" x1="${xVeil}" x2="${xVeil + 260}" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset="1" stop-color="#fff"/></linearGradient>
      <mask id="${uid}-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect x="${xVeil}" y="0" width="${W}" height="${H}" fill="url(#${uid}-m)"/></mask>
      <linearGradient id="${uid}-fade" x1="0" x2="1"><stop offset="0" stop-color="${color}" stop-opacity="0"/><stop offset=".12" stop-color="${color}" stop-opacity=".07"/><stop offset="1" stop-color="${color}" stop-opacity=".1"/></linearGradient>
    </defs>
    <rect x="${xVeil}" y="${veilTop}" width="${W - xVeil}" height="${veilBottom - veilTop}" fill="url(#${uid}-fade)"/>
    <g clip-path="url(#${uid}-priv)" mask="url(#${uid}-mask)" font-family="JetBrains Mono, monospace" font-size="${cipherSize}" font-weight="500" fill="${color}" opacity="${cipherOpacity}">${rows}</g>
    <line x1="${xVeil}" y1="${veilTop}" x2="${xVeil}" y2="${veilBottom}" stroke="${color}" stroke-width="1.5" stroke-dasharray="2 6" opacity=".5"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" clip-path="url(#${uid}-pub)"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${stroke * 0.01} ${stroke * 2.6}" clip-path="url(#${uid}-priv)"/>
    <circle cx="${end[0]}" cy="${end[1]}" r="${stroke * 2.2}" fill="${bg}" stroke="${color}" stroke-width="${stroke * 0.85}"/>
  </svg>`;
}

const BASE_CSS = `
:root{--lemon:${P.lemon};--ink:${P.ink};--ink8:${P.ink800};--ink6:${P.ink600};--paper:${P.paper};--mist:${P.mist};--graphite:${P.graphite};--violet:${P.violet};--violet-deep:${P.violetDeep};--vellum:${P.vellum}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
.frame{position:relative;overflow:hidden;font-family:Inter,system-ui,sans-serif}
.mono{font-family:"JetBrains Mono",ui-monospace,monospace}
.display{font-family:Sora,Inter,sans-serif}
`;

module.exports = { rng, hex, cipherLine, handle, eclipseHero, veilChart, walk, smooth, BASE_CSS, P };
