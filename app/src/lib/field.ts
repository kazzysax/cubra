/**
 * The living stepped field (brand: tile 1.0, gap 0.075, one step 0.12, grid turn 28°, camera 3.6, fog to
 * Midnight). Ported from the UI critic's reference (review/ui/mocks/cubra.js). Canvas 2D, no libraries:
 * the camera breathes on a 6 s closed loop, a pool of cool light drifts, tiles near the pointer rise one step.
 * DPR capped at 1.5, 30 fps cap, paused when hidden or off-screen, one still frame under reduced motion.
 */
export interface FieldOptions {
  cam?: number;
  pitch?: number;
  spread?: number;
  light?: [number, number];
  ice?: boolean;
  horizon?: number;
  /** Element that receives pointer moves (defaults to the canvas parent). */
  host?: HTMLElement | null;
}

export function hash(str: string): number {
  let h = 2166136261;
  for (const c of str) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type V3 = [number, number, number];
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgb = (c: V3) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

export function startField(cv: HTMLCanvasElement, opts: FieldOptions = {}): () => void {
  const ctx = cv.getContext('2d');
  if (!ctx) return () => undefined;
  const still = reducedMotion();
  const o = {
    cam: opts.cam ?? 3.6,
    pitch: opts.pitch ?? 0.36,
    spread: opts.spread ?? 1,
    light: opts.light ?? [0.15, 7],
    // No ice line in the app: in the product, ice means sealed and nothing else (QUALITY_BAR 8.1).
    ice: opts.ice ?? false,
    horizon: opts.horizon ?? 0.42,
  };
  const N = 24;
  const TILE = 1;
  const GAP = 0.075;
  const STEP = 0.12;
  const TURN = (28 * Math.PI) / 180;
  const FOG = 0.06;
  const cosT = Math.cos(TURN);
  const sinT = Math.sin(TURN);
  const side = 2 * N + 1;
  const lvl = new Float32Array(side * side);
  const lift = new Float32Array(lvl.length);
  for (let v = -N; v <= N; v++)
    for (let u = -N; u <= N; u++) {
      const h = hash(u * 7919 + ',' + v * 104729) % 100;
      lvl[(v + N) * side + (u + N)] = h < 46 ? 0 : h < 82 ? 1 : 2;
    }
  let W = 0;
  let H = 0;
  let dpr = 1;
  let f = 1;
  let ptr: [number, number] | null = null;
  let visible = true;
  let raf = 0;
  let last = 0;

  function resize() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(1.5, devicePixelRatio || 1);
    W = r.width;
    H = r.height;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    f = Math.max(W * 0.3, H * 0.9) * o.spread;
  }

  function draw(t: number) {
    if (!ctx || W === 0 || H === 0) return;
    const ph = (t / 6000) * Math.PI * 2;
    const camY = o.cam + (still ? 0 : 0.07 * Math.sin(ph));
    const camX = still ? 0 : 0.22 * Math.sin(ph + 1.1);
    const camZ = still ? 0 : 0.18 * Math.cos(ph);
    const a = o.pitch;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cx = W / 2;
    const cy = H * o.horizon + f * Math.tan(a);
    const lx = o.light[0] * 6 + (still ? 0 : 0.6 * Math.cos(ph));
    const lz = o.light[1] + (still ? 0 : 0.5 * Math.sin(ph));
    const proj = (x: number, y: number, z: number): V3 | null => {
      const dx = x - camX;
      const dy = y - camY;
      const dz = z - camZ;
      const zc = -dy * sa + dz * ca;
      const yc = dy * ca + dz * sa;
      return zc < 0.3 ? null : [cx + (f * dx) / zc, cy - (f * yc) / zc, zc];
    };
    let px: number | null = null;
    let pz = 0;
    if (ptr) {
      const xc = (ptr[0] - cx) / f;
      const yc = -(ptr[1] - cy) / f;
      const dy = yc * ca - sa;
      const dz = yc * sa + ca;
      if (dy < -0.01) {
        const k = (0 - camY) / dy;
        px = camX + xc * k;
        pz = camZ + dz * k;
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#05070D';
    ctx.fillRect(0, 0, W, H);
    const list: [number, number, number, number, number][] = [];
    const half = (TILE - GAP) / 2;
    for (let v = -N; v <= N; v++)
      for (let u = -N; u <= N; u++) {
        const wx = u * cosT - v * sinT;
        const wz = u * sinT + v * cosT + 9;
        if (wz < 0.5 || wz > 34) continue;
        const i = (v + N) * side + (u + N);
        let target = 0;
        if (px !== null) {
          const d = Math.hypot(wx - px, wz - pz);
          target = d < 2.6 ? 1 - d / 2.6 : 0;
        }
        lift[i] += (target - lift[i]) * 0.12;
        const y = (lvl[i] + lift[i]) * STEP;
        const c = proj(wx, y, wz);
        if (!c) continue;
        if (c[0] < -200 || c[0] > W + 200 || c[1] > H + 200) continue;
        list.push([c[2], wx, wz, y, i]);
      }
    list.sort((p, q) => q[0] - p[0]);
    const corner = (wx: number, wz: number, du: number, dv: number, y: number) =>
      proj(wx + du * cosT - dv * sinT, y, wz + du * sinT + dv * cosT);
    const faces: [number, number, number, number, number, number][] = [
      [-half, -half, half, -half, 0, -1],
      [half, -half, half, half, 1, 0],
      [half, half, -half, half, 0, 1],
      [-half, half, -half, -half, -1, 0],
    ];
    for (const [zc, wx, wz, y, i] of list) {
      const dl = Math.hypot(wx - lx, wz - lz);
      const light = Math.exp(-(dl * dl) / 22) * 0.95 + 0.06;
      const fog = Math.exp(-FOG * Math.max(0, zc - 2) * 1.6);
      const step = (lvl[i] + lift[i]) / 2;
      const top = mix([11, 16, 32], [132, 148, 184], Math.min(1, light * (0.72 + step * 0.35)));
      const sideC = mix([4, 6, 12], [30, 38, 62], light * 0.6);
      const c1 = corner(wx, wz, -half, -half, y);
      const c2 = corner(wx, wz, half, -half, y);
      const c3 = corner(wx, wz, half, half, y);
      const c4 = corner(wx, wz, -half, half, y);
      if (!c1 || !c2 || !c3 || !c4) continue;
      const yb = -0.25;
      for (const [au, av, bu, bv, nu, nv] of faces) {
        const nx = nu * cosT - nv * sinT;
        const nz = nu * sinT + nv * cosT;
        const fx = wx + ((au + bu) / 2) * cosT - ((av + bv) / 2) * sinT;
        const fz = wz + ((au + bu) / 2) * sinT + ((av + bv) / 2) * cosT;
        if (nx * (camX - fx) + nz * (camZ - fz) <= 0) continue;
        const a1 = corner(wx, wz, au, av, y);
        const b1 = corner(wx, wz, bu, bv, y);
        const b0 = corner(wx, wz, bu, bv, yb);
        const a0 = corner(wx, wz, au, av, yb);
        if (!a1 || !b1 || !b0 || !a0) continue;
        ctx.fillStyle = rgb(mix([5, 7, 13], sideC, fog));
        ctx.beginPath();
        ctx.moveTo(a1[0], a1[1]);
        ctx.lineTo(b1[0], b1[1]);
        ctx.lineTo(b0[0], b0[1]);
        ctx.lineTo(a0[0], a0[1]);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = rgb(mix([5, 7, 13], top, fog));
      ctx.beginPath();
      ctx.moveTo(c1[0], c1[1]);
      ctx.lineTo(c2[0], c2[1]);
      ctx.lineTo(c3[0], c3[1]);
      ctx.lineTo(c4[0], c4[1]);
      ctx.closePath();
      ctx.fill();
      const e = Math.min(1, light * 1.25) * fog;
      if (e > 0.04) {
        ctx.strokeStyle = `rgba(214,226,246,${(e * 0.6).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, 1.1 * fog);
        ctx.beginPath();
        ctx.moveTo(c4[0], c4[1]);
        ctx.lineTo(c3[0], c3[1]);
        ctx.stroke();
      }
    }
    if (o.ice) {
      // The thin ice line across the floor: brand field art, the one place ice is not a value.
      ctx.strokeStyle = 'rgba(142,197,255,0.30)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      let started = false;
      for (let s = -90; s <= 90; s += 0.5) {
        const p = proj(s, 0.37, 6 + s * 0.42 + 4);
        if (!p) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(p[0], p[1]);
          started = true;
        } else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
  }

  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    if (!visible || document.hidden || t - last < 33) return;
    last = t;
    draw(t);
  };
  const onResize = () => {
    resize();
    draw(performance.now());
  };
  resize();
  draw(0);
  addEventListener('resize', onResize);
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  ro?.observe(cv);
  if (still) {
    return () => {
      removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }
  const host = opts.host ?? cv.parentElement;
  const move = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    ptr = [e.clientX - r.left, e.clientY - r.top];
  };
  const leave = () => {
    ptr = null;
  };
  if (host && matchMedia('(pointer:fine)').matches) {
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', leave);
  }
  const io = new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
  });
  io.observe(cv);
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('resize', onResize);
    ro?.disconnect();
    io.disconnect();
    host?.removeEventListener('pointermove', move);
    host?.removeEventListener('pointerleave', leave);
  };
}
