"""Packs render.mjs's plates for the site: crops, sizes, and makes the "sealed" (glitched) twin of each.

python3 -I scripts/engrave/post.py <renders dir> <app/public dir> [name...]
Landing plates: <public>/art/<name>.webp (transparent) and <name>-sealed.webp.
Category plates: <public>/markets/art-<category>-<n>.webp on a Midnight ground, and -sealed.webp.
Every plate is original: drawn from scenes.mjs, nothing photographed or traced.
"""
import sys, os, random
import numpy as np
from PIL import Image, ImageFilter

src, pub, *only = sys.argv[1:]
ICE = np.array([142, 197, 255], np.float32); FROST = np.array([238, 242, 250], np.float32); STEEL = np.array([96, 112, 160], np.float32)
WIDTH = {'globe': 1800, 'moon': 1300, 'eye': 1300, 'key': 1200, 'urns': 1200, 'lock': 820, 'unlock': 820, 'envelope': 900, 'scales': 900, 'coin': 900}
GROUND = [((11, 16, 32), (24, 33, 60)), ((5, 7, 13), (17, 24, 45)), ((17, 24, 45), (42, 56, 96))]


def seal(a, seed, start=.34, unit=6, flip=False, low=0., amt=.62):
    """Datamosh an ink plate (h, w floats 0..1). Returns rgba. Ink stays put on the near side and breaks up toward the far one."""
    r = random.Random(seed); h, w = a.shape
    if flip: a = a[:, ::-1]
    k = np.clip((np.arange(w) / w - start) / (1 - start), 0, 1)
    v = np.clip((np.arange(h) / h - low) / .25, .10, 1) if low else np.ones(h)                 # low: leave the top of the plate alone
    out = a.copy(); shift = np.zeros(h, int); y = 0
    while y < h:                                                   # slices: rows slide sideways, more toward the far side
        n = r.choice([1, 2, 2, 3, 5, 8]) * unit; big = r.random() < .42 * v[y]
        s = int(r.uniform(-.16, .16) * w) if big else 0
        shift[y:y + n] = s
        if s:
            x0 = int(w * r.uniform(start * .6, .72)); x1 = min(w, x0 + int(w * r.uniform(.2, .7)))
            band = np.roll(a[y:y + n], s, 1); out[y:y + n, x0:x1] = band[:, x0:x1]
        y += n
    small = Image.fromarray((out * 255).astype('uint8')); b = unit * 2                        # mosaic blocks
    mos = np.asarray(small.resize((w // b, h // b), Image.BOX).resize((w, h), Image.NEAREST), np.float32) / 255
    mos = np.clip(mos * 1.15, 0, 1); mask = np.zeros((h, w), bool)
    for by in range(0, h, b * 2):
        for bx in range(0, w, b * 2):
            p = k[min(w - 1, bx)] * v[by]
            if r.random() < p * amt: mask[by:by + b * 2, bx:bx + b * r.choice([2, 4, 6])] = True
    out = np.where(mask, mos, out)
    d = max(2, unit // 2)                                                                      # split: an ice ghost, a steel ghost
    hot = np.abs(shift)[:, None] > 0
    g1 = np.roll(out, d * 2, 1) * (.35 + .5 * hot) * k; g2 = np.roll(out, -d * 2, 1) * (.35 + .4 * hot) * k
    al = np.maximum(out, np.maximum(g1 * .9, g2 * .8))
    rgb = (FROST * out[..., None] + (1 - out[..., None]) * (ICE * g1[..., None] + STEEL * g2[..., None]) / np.maximum((g1 + g2)[..., None], 1e-4))
    for _ in range(int(5 + w / 160)):                                                          # redaction bars
        bw = r.randint(5, 22) * b; bh = r.choice([2, 2, 3]) * b; x = int(w * min(.97, r.triangular(start, 1.1, .85))); y = r.randrange(0, max(1, h - bh))
        if r.random() > v[y]: continue
        cell = a[y:y + bh, max(0, x - bw // 2):x + bw // 2]
        if cell.size == 0 or cell.mean() < .10: continue
        x0 = max(0, x - bw // 2); al[y:y + bh, x0:x + bw // 2] = 1; ice = r.random() < .22
        rgb[y:y + bh, x0:x + bw // 2] = ICE if ice else (24, 33, 60)
        if ice: al[y:y + bh, x0:x + bw // 2] = .9
    rgba = np.dstack([rgb, al * 255]).clip(0, 255).astype('uint8')
    return rgba[:, ::-1] if flip else rgba


def save(im, path, q):
    # 150 KB at most per plate (docs/DESIGN_V2.md): step the quality down until it fits
    for aq in (70, 55, 40, 28, 18, 10):
        im.save(path, 'WEBP', quality=min(q, aq + 5), method=6, alpha_quality=aq)
        if os.path.getsize(path) <= 150_000: break
    return os.path.getsize(path)


total = 0
for f in sorted(os.listdir(src)):
    n = f[:-4]
    if not f.endswith('.png') or (only and n not in only): continue
    im = Image.open(f'{src}/{f}').convert('RGBA'); cat = '-' in n
    if cat:
        c, i = n.split('-'); i = int(i); a = np.asarray(im)[..., 3].astype(np.float32) / 255; h, w = a.shape
        lo, hi = GROUND[i]; yy, xx = np.mgrid[0:h, 0:w]; t = np.clip(1.05 - np.hypot((xx / w - .3) * 1.1, (yy / h - .1) * 1.0), 0, 1)[..., None]
        bg = Image.fromarray((np.array(lo) * (1 - t) + np.array(hi) * t).astype('uint8')).convert('RGBA')
        sharp = bg.copy(); sharp.alpha_composite(im); s = bg.copy()
        s.alpha_composite(Image.fromarray(seal(a, n, .30, 5, flip=i == 1)))
        sizes = [save(sharp.convert('RGB'), f'{pub}/markets/art-{n}.webp', 62), save(s.convert('RGB'), f'{pub}/markets/art-{n}-sealed.webp', 58)]
    elif n in WIDTH:
        box = im.getbbox() if n not in ('moon',) else None
        if box: im = im.crop(box)
        if n == 'globe': print('globe crop', box)
        if n not in ('moon', 'globe'):                                # room for the glitch to spill into
            m = int(im.width * .07); pad = Image.new('RGBA', (im.width + 2 * m, im.height), (0, 0, 0, 0)); pad.paste(im, (m, 0)); im = pad
        im = im.resize((WIDTH[n], round(im.height * WIDTH[n] / im.width)), Image.LANCZOS)
        a = np.asarray(im)[..., 3].astype(np.float32) / 255
        if n == 'globe':                                              # opaque plate: ink is its lightness, on a Midnight body
            rgb = np.asarray(im).astype(np.float32); body = im.getchannel('A'); ink = np.clip((rgb[..., 0] - 5) / 233, 0, 1) * rgb[..., 3] / 255
            base = Image.new('RGBA', im.size, (5, 7, 13, 0)); base.putalpha(body); sl = base.copy(); sl.alpha_composite(Image.fromarray(seal(ink, n, .22, 8, amt=.34)))
            sizes = [save(im, f'{pub}/art/{n}.webp', 58), save(sl, f'{pub}/art/{n}-sealed.webp', 52)]
            print(n, im.size, [round(s / 1024) for s in sizes], 'KB'); total += sum(sizes); continue
        # flat ink: only alpha carries detail, which packs far smaller
        ink = (5, 7, 13) if n == 'moon' else (238, 242, 250); flat = Image.new('RGBA', im.size, ink + (0,)); flat.putalpha(im.getchannel('A'))
        sizes = [save(flat, f'{pub}/art/{n}.webp', 60)]
        if n != 'moon': sizes.append(save(Image.fromarray(seal(a, n, .30, 8)), f'{pub}/art/{n}-sealed.webp', 55))
        print(n, im.size, end=' ')
    else: continue
    total += sum(sizes); print(n, [round(s / 1024) for s in sizes], 'KB')
print('total', round(total / 1024), 'KB')
