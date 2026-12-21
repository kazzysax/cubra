// Outline a word to SVG path data with opentype.js, so the logo files carry no font dependency.
const opentype = require('opentype.js');
const path = require('path');

const FONTS = {
  sora600: '@fontsource/sora/files/sora-latin-600-normal.woff',
  sora700: '@fontsource/sora/files/sora-latin-700-normal.woff',
  serif: '@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff',
  mono700: '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff',
  mono500: '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff',
};
const cache = {};
function font(key) {
  if (!cache[key]) { const b = require("fs").readFileSync(require.resolve(FONTS[key])); cache[key] = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
  return cache[key];
}

/**
 * Returns { d, width, capTop, baseline, glyphs:[{char,x,adv}] } at `size` px,
 * baseline at y=0, with letter-spacing `track` in em applied between glyphs.
 */
function outline(key, text, size, track = 0, kernOverrides = {}) {
  const f = font(key);
  const scale = size / f.unitsPerEm;
  let x = 0;
  const parts = [], glyphs = [];
  const gl = f.stringToGlyphs(text);
  gl.forEach((g, i) => {
    const p = g.getPath(x, 0, size);
    parts.push(p.toPathData(2));
    glyphs.push({ char: text[i], x, adv: g.advanceWidth * scale, glyph: g });
    let adv = g.advanceWidth * scale;
    if (i < gl.length - 1) {
      adv += f.getKerningValue(g, gl[i + 1]) * scale + track * size;
      adv += (kernOverrides[text[i] + text[i + 1]] || 0) * size;
    }
    x += adv;
  });
  // Tight bounds from the real outlines.
  const full = new opentype.Path();
  gl.forEach((g, i) => full.extend(g.getPath(glyphs[i].x, 0, size)));
  const bb = full.getBoundingBox();
  const capH = (f.tables.os2.sCapHeight || f.tables.os2.sxHeight) * scale;
  const xH = f.tables.os2.sxHeight * scale;
  return { d: parts.join(''), x1: bb.x1, x2: bb.x2, y1: bb.y1, y2: bb.y2, capH, xH, glyphs, scale, font: f };
}

module.exports = { outline, font };
