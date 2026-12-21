// Contact sheet of all marks at several sizes on dark and light — for review only.
const { PALETTE: P, svgMark, svgAppIcon } = require('./marks');
const names = ['eclipse', 'veilline', 'seal', 'cipher'];
let h = `<body style="margin:0;font:13px Inter;background:#777">`;
for (const nm of names) {
  h += `<div style="display:flex;gap:0">`;
  for (const [bg, fg] of [[P.ink, P.lemon], [P.paper, P.ink]]) {
    h += `<div style="background:${bg};padding:16px;display:flex;align-items:center;gap:18px">`;
    for (const s of [160, 64, 32, 16]) h += svgMark(nm, fg, s);
    for (const s of [64, 32, 16]) h += svgAppIcon(nm, s);
    h += `</div>`;
  }
  h += `</div>`;
}
require('fs').writeFileSync(process.argv[2], h + '</body>');
