/* Cubra app reference behaviours (UI critic mocks, v1). Plain JS, no libraries.
   - icons:       <svg data-i="search"></svg> becomes a 24-unit monoline icon (Lucide-style paths, MIT).
   - identicon:   <span class="idn" data-addr="0x..."></span> becomes a 3x3 stepped-tile avatar (greys only).
   - field:       <canvas data-field></canvas> draws the living stepped field (Canvas 2D, 30 fps cap).
   - seal/reveal: scramble(el, text, ms) and seal(el, ms) for the decrypt reveal and the seal-on-submit. */
(() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
window.CUBRA_STILL = still;

/* ---------------- icons ---------------- */
const P = {
  search: '<circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.2-4.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  ext: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5"/><path d="M12 16.2v.3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8v.3"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
  share: '<path d="M12 15V3.5"/><path d="m7.5 8 4.5-4.5L16.5 8"/><path d="M5 13v5.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V13"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/>',
  sort: '<path d="M4 7h16"/><path d="M7 12h10"/><path d="M10 17h4"/>',
  home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><path d="M15 12h2.5"/><path d="M4 9h16"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  /* categories: no coins, no rockets-to-the-moon, no charts */
  crypto: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5"/><path d="M12 12v9"/><path d="M12 12 4 7.5"/>',
  politics: '<path d="M3.5 20.5h17"/><path d="M5.5 17V10.5"/><path d="M10 17V10.5"/><path d="M14 17V10.5"/><path d="M18.5 17V10.5"/><path d="M4 8.5 12 4l8 4.5z"/>',
  sports: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H5a2 2 0 0 0 0 4h2.8"/><path d="M16.5 6H19a2 2 0 0 1 0 4h-2.8"/><path d="M12 13.5V17"/><path d="M8.5 20.5h7l-.8-3.5H9.3z"/>',
  culture: '<rect x="3.5" y="5.5" width="17" height="14" rx="2"/><path d="M3.5 9.5h17"/><path d="m8 5.5 2 4"/><path d="m13 5.5 2 4"/>',
  science: '<path d="M9.5 3.5h5"/><path d="M10.5 3.5v5.2L5 18.2A1.5 1.5 0 0 0 6.3 20.5h11.4a1.5 1.5 0 0 0 1.3-2.3l-5.5-9.5V3.5"/><path d="M7.4 14.5h9.2"/>',
  tech: '<rect x="5" y="5" width="14" height="14" rx="2.5"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2.5V5M15 2.5V5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5"/>',
  economy: '<path d="M18.5 5.5 5.5 18.5"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  weather: '<path d="M7 15.5a4.5 4.5 0 1 1 1.3-8.8A5.5 5.5 0 0 1 18.5 9a3.5 3.5 0 0 1-.5 6.5"/><path d="M9 18v2.5M13 17v2.5M17 18v2.5"/>',
  community: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6"/><path d="M18 14.3A6.5 6.5 0 0 1 21.5 20"/>',
};
function icons(root = document) {
  root.querySelectorAll('svg[data-i]').forEach((s) => {
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.classList.add('ic');
    s.innerHTML = P[s.dataset.i] || '';
  });
}

/* ---------------- logo ---------------- */
function logos() {
  document.querySelectorAll('[data-logo]').forEach((a) => {
    const base = a.dataset.logo; // path to brand/cubra/logo/
    a.innerHTML = `<img class="mk" src="${base}cubra-mark-small.svg" alt="" width="30" height="30"><img class="wm" src="${base}cubra-wordmark.svg" alt="Cubra" height="15">`;
  });
}

/* ---------------- identicon: 3x3 stepped tiles, greys only ---------------- */
function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function idn() {
  const tones = ['#18213C', '#2A3860', '#4A5878', '#8792AE', '#C4CCDE'];
  document.querySelectorAll('.idn[data-addr]').forEach((el) => {
    let h = hash(el.dataset.addr); let s = '';
    for (let i = 0; i < 9; i++) { s += `<i style="background:${tones[h % 5]}"></i>`; h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0; }
    el.innerHTML = s;
  });
}

/* ---------------- seal and reveal ---------------- */
const GLYPHS = '▚▞▖▗▘▝◆◇⋄∙';
// reveal: sealed dots → clear text, left to right, ice → frost. 600 ms. Never on a timer: only on request.
function scramble(el, text, ms = 600, done) {
  if (still) { el.textContent = text; done && done(); return; }
  const t0 = performance.now();
  el.style.minWidth = el.offsetWidth + 'px';
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms)), n = Math.floor((1 - Math.pow(1 - k, 2)) * text.length);
    // digits cycle as random tabular digits (same width, no layout shift); letters use the kit's glyphs
    const tail = [...text.slice(n)].map((c) => /[0-9]/.test(c) ? String((Math.random() * 10) | 0) : /[A-Za-z]/.test(c) ? GLYPHS[(Math.random() * GLYPHS.length) | 0] : c).join('');
    el.innerHTML = `<span class="revealed">${text.slice(0, n)}</span><span class="scr">${tail}</span>`;
    if (k < 1) requestAnimationFrame(step); else { el.textContent = text; el.style.minWidth = ''; done && done(); }
  };
  requestAnimationFrame(step);
}
// seal: clear text → dots, right to left. Used the moment encryption starts on submit.
function seal(el, dots = '••••••', ms = 600, done) {
  // v1.1: each character from the right becomes one ice dot in place (width kept), then the row settles to
  // the standard sealed dots. No random digits: they read as the amount changing.
  const text = el.value !== undefined ? el.value : el.textContent;
  const set = (v) => { if (el.value !== undefined) el.value = v; else el.textContent = v; };
  if (still) { set(el.value !== undefined ? '' : dots); done && done(); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms)), n = Math.ceil((1 - k) * text.length);
    if (k < 1) { set(text.slice(0, n) + '•'.repeat(Math.max(0, text.length - n))); requestAnimationFrame(step); }
    else { set(el.value !== undefined ? '' : dots); done && done(); }
  };
  requestAnimationFrame(step);
}
window.CUBRA = { scramble, seal, icons };

/* ---------------- the living stepped field ----------------
   A perspective floor of tiles (brand spec: tile 1.0, gap 0.075, one step 0.12, grid turn 28°, camera 3.6,
   fog to Midnight). The camera breathes on a 6 s closed loop; a pool of cool light drifts; tiles near the
   pointer rise one step. Canvas 2D, DPR capped at 1.5, 30 fps cap, paused when hidden or off-screen,
   one still frame under prefers-reduced-motion. */
function field(cv) {
  const ctx = cv.getContext('2d');
  const o = { cam: +(cv.dataset.cam || 3.6), pitch: +(cv.dataset.pitch || 0.36), spread: +(cv.dataset.spread || 1), light: (cv.dataset.light || '0.15,7').split(',').map(Number), ice: cv.dataset.ice !== 'off', horizon: +(cv.dataset.horizon || 0.42) };
  const N = 24, TILE = 1, GAP = 0.075, STEP = 0.12, TURN = 28 * Math.PI / 180, FOG = 0.06;
  const cosT = Math.cos(TURN), sinT = Math.sin(TURN);
  const lvl = new Float32Array((2 * N + 1) ** 2), lift = new Float32Array(lvl.length);
  for (let v = -N; v <= N; v++) for (let u = -N; u <= N; u++) {
    const h = hash(u * 7919 + ',' + v * 104729) % 100;
    lvl[(v + N) * (2 * N + 1) + (u + N)] = h < 46 ? 0 : h < 82 ? 1 : 2;
  }
  let W = 0, H = 0, dpr = 1, f = 1, ptr = null, visible = true, raf = 0, last = 0;
  function resize() {
    const r = cv.getBoundingClientRect(); dpr = Math.min(1.5, devicePixelRatio || 1);
    W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    f = Math.max(W * 0.3, H * 0.9) * o.spread;
  }
  function draw(t) {
    const ph = (t / 6000) * Math.PI * 2;
    const camY = o.cam + (still ? 0 : 0.07 * Math.sin(ph)), camX = still ? 0 : 0.22 * Math.sin(ph + 1.1), camZ = still ? 0 : 0.18 * Math.cos(ph);
    const a = o.pitch, ca = Math.cos(a), sa = Math.sin(a);
    const cx = W / 2, cy = H * o.horizon + f * Math.tan(a);
    const lx = o.light[0] * 6 + (still ? 0 : 0.6 * Math.cos(ph)), lz = o.light[1] + (still ? 0 : 0.5 * Math.sin(ph));
    const proj = (x, y, z) => {
      const dx = x - camX, dy = y - camY, dz = z - camZ;
      const zc = -dy * sa + dz * ca, yc = dy * ca + dz * sa;
      return zc < 0.3 ? null : [cx + f * dx / zc, cy - f * yc / zc, zc];
    };
    // pointer → floor point
    let px = null, pz = null;
    if (ptr) {
      const xc = (ptr[0] - cx) / f, yc = -(ptr[1] - cy) / f;
      const dy = yc * ca - sa, dz = yc * sa + ca, dx = xc; // camera → world direction
      if (dy < -0.01) { const k = (0 - camY) / dy; px = camX + dx * k; pz = camZ + dz * k; }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#05070D'; ctx.fillRect(0, 0, W, H);
    const list = [];
    const half = (TILE - GAP) / 2;
    for (let v = -N; v <= N; v++) for (let u = -N; u <= N; u++) {
      const wx = u * cosT - v * sinT, wz = u * sinT + v * cosT + 9;
      if (wz < 0.5 || wz > 34) continue;
      const i = (v + N) * (2 * N + 1) + (u + N);
      let target = 0;
      if (px !== null) { const d = Math.hypot(wx - px, wz - pz); target = d < 2.6 ? 1 - d / 2.6 : 0; }
      lift[i] += (target - lift[i]) * 0.12;
      const y = (lvl[i] + lift[i]) * STEP;
      const c = proj(wx, y, wz); if (!c) continue;
      if (c[0] < -200 || c[0] > W + 200 || c[1] > H + 200) continue;
      list.push([c[2], wx, wz, y, i]);
    }
    list.sort((p, q) => q[0] - p[0]);
    const corner = (wx, wz, du, dv, y) => proj(wx + du * cosT - dv * sinT, y, wz + du * sinT + dv * cosT);
    for (const [zc, wx, wz, y, i] of list) {
      const dl = Math.hypot(wx - lx, wz - lz);
      const light = Math.exp(-(dl * dl) / 22) * 0.95 + 0.06;
      const fog = Math.exp(-FOG * Math.max(0, zc - 2) * 1.6);
      const step = (lvl[i] + lift[i]) / 2;
      const top = mix([11, 16, 32], [132, 148, 184], Math.min(1, light * (0.72 + step * 0.35))), sideC = mix([4, 6, 12], [30, 38, 62], light * 0.6);
      const k = fog;
      const c1 = corner(wx, wz, -half, -half, y), c2 = corner(wx, wz, half, -half, y), c3 = corner(wx, wz, half, half, y), c4 = corner(wx, wz, -half, half, y);
      if (!c1 || !c2 || !c3 || !c4) continue;
      // side faces (down to the floor), only the ones facing the camera
      const yb = -0.25;
      const faces = [[-half, -half, half, -half, 0, -1], [half, -half, half, half, 1, 0], [half, half, -half, half, 0, 1], [-half, half, -half, -half, -1, 0]];
      for (const [au, av, bu, bv, nu, nv] of faces) {
        const nx = nu * cosT - nv * sinT, nz = nu * sinT + nv * cosT;
        const fx = wx + (au + bu) / 2 * cosT - (av + bv) / 2 * sinT, fz = wz + (au + bu) / 2 * sinT + (av + bv) / 2 * cosT;
        if (nx * (camX - fx) + nz * (camZ - fz) <= 0) continue;
        const a1 = corner(wx, wz, au, av, y), b1 = corner(wx, wz, bu, bv, y), b0 = corner(wx, wz, bu, bv, yb), a0 = corner(wx, wz, au, av, yb);
        if (!a1 || !b1 || !b0 || !a0) continue;
        ctx.fillStyle = rgb(mix([5, 7, 13], sideC, k));
        ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(b1[0], b1[1]); ctx.lineTo(b0[0], b0[1]); ctx.lineTo(a0[0], a0[1]); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = rgb(mix([5, 7, 13], top, k));
      ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(c3[0], c3[1]); ctx.lineTo(c4[0], c4[1]); ctx.closePath(); ctx.fill();
      // lit edge: the far edge of each top catches the light
      const e = Math.min(1, light * 1.25) * k;
      if (e > 0.04) {
        ctx.strokeStyle = `rgba(214,226,246,${(e * 0.6).toFixed(3)})`; ctx.lineWidth = Math.max(0.5, 1.1 * k);
        ctx.beginPath(); ctx.moveTo(c4[0], c4[1]); ctx.lineTo(c3[0], c3[1]); ctx.stroke();
      }
    }
    // the thin ice line across the floor (brand field art; the one place ice is not a value)
    if (o.ice) {
      ctx.strokeStyle = 'rgba(142,197,255,0.30)'; ctx.lineWidth = 1; ctx.beginPath();
      let started = false;
      for (let s = -90; s <= 90; s += 0.5) {
        const p = proj(s, 0.37, 6 + s * 0.42 + 4); if (!p) { started = false; continue; }
        if (!started) { ctx.moveTo(p[0], p[1]); started = true; } else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
  }
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const loop = (t) => {
    raf = requestAnimationFrame(loop);
    if (!visible || document.hidden || t - last < 33) return;
    last = t; draw(t);
  };
  resize(); draw(0);
  addEventListener('resize', () => { resize(); draw(performance.now()); });
  if (still) return;
  if (matchMedia('(pointer:fine)').matches) {
    const host = cv.parentElement;
    host.addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(); ptr = [e.clientX - r.left, e.clientY - r.top]; });
    host.addEventListener('pointerleave', () => { ptr = null; });
  }
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(cv);
  raf = requestAnimationFrame(loop);
}

/* ---------------- small interactions ---------------- */
function wire() {
  // chips: single select
  document.querySelectorAll('.chips').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    g.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', c === b));
  }));
  document.querySelectorAll('.seg').forEach((g) => g.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    g.querySelectorAll('button').forEach((c) => c.setAttribute('aria-selected', c === b));
  }));
  // "/" focuses search
  const s = document.querySelector('.search input');
  if (s) addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement !== s) { e.preventDefault(); s.focus(); } });
  // switches
  document.querySelectorAll('.switch').forEach((sw) => sw.addEventListener('click', () => {
    const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', on);
    sw.dispatchEvent(new CustomEvent('cubra:switch', { bubbles: true, detail: on }));
  }));
  // reveal buttons: [data-reveal="#target"] data-value="1,250.00"
  document.querySelectorAll('[data-reveal]').forEach((b) => b.addEventListener('click', () => {
    const el = document.querySelector(b.dataset.reveal); if (!el) return;
    if (b.dataset.open === '1') { el.innerHTML = '<span class="dots">' + (el.dataset.dots || '••••••') + '</span>'; b.dataset.open = '0'; b.textContent = 'Reveal'; return; }
    b.disabled = true; b.textContent = 'Opening…';
    setTimeout(() => { el.classList.add('revealed'); scramble(el, b.dataset.value, 600, () => { b.disabled = false; b.dataset.open = '1'; b.textContent = 'Hide'; }); }, still ? 0 : 500);
  }));
}

document.addEventListener('DOMContentLoaded', () => {
  icons(); logos(); idn(); wire();
  document.querySelectorAll('canvas[data-field]').forEach(field);
  // stagger shimmer so sealed values never blink in unison
  document.querySelectorAll('.dots').forEach((d, i) => d.style.setProperty('--sd', (-(i * 0.73) % 6).toFixed(2) + 's'));
});
})();
