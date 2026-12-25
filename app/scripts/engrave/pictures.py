"""Turns market pictures (git-ignored downloads in services/markets/images) into card headers, each with a sealed twin.

python3 -I scripts/engrave/pictures.py <services/markets/images> <app/public/markets> '<json list of files>' '<json list: which show people>'
For each file: src-<stem>.webp (the picture, unaltered, on a dimmed blur of itself so any shape
fits 16:9) and src-<stem>-sealed.webp (the same, sliced and pixelated, like the engraved plates).
"""
import json, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

src, out, listing, people = sys.argv[1:]
people = set(json.loads(people))
W, H = 640, 360
NIGHT = np.array([5, 7, 13], np.float32)


def header(path):
    im = ImageOps.exif_transpose(Image.open(path)).convert('RGBA'); flat = Image.new('RGBA', im.size, (24, 33, 60, 255)); flat.alpha_composite(im); im = flat.convert('RGB')
    bg = ImageOps.fit(im, (W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(34))
    a = np.asarray(bg).astype(np.float32); grey = a.mean(2, keepdims=True); a = (a * .55 + grey * .45) * .30 + NIGHT * .70
    bg = Image.fromarray(a.clip(0, 255).astype('uint8'))
    if im.width / im.height > 1.5: fg = ImageOps.fit(im, (W, H), Image.LANCZOS); return fg
    s = min(264 / im.height, 400 / im.width); fg = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    m = Image.new('L', (fg.width * 4, fg.height * 4), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, m.width - 1, m.height - 1), 72, fill=255)
    bg.paste(fg, ((W - fg.width) // 2, (H - fg.height) // 2), m.resize(fg.size, Image.LANCZOS)); return bg


def pixelate(im, seed):
    """For categories that show people: an even mosaic with a few bars, like a face made anonymous. No slices."""
    r = random.Random(seed); b = 20
    im = im.resize((W // b, H // b), Image.BOX).resize((W, H), Image.NEAREST); d = ImageDraw.Draw(im)
    for _ in range(6):
        w = r.randint(3, 8) * b; x = r.randrange(0, W - w, b); y = r.randrange(b, H - 2 * b, b)
        if W * .3 < x + w / 2 < W * .7: x = (x + W // 2) % (W - w)
        d.rectangle((x, y, x + w, y + b * .7), fill=(128, 178, 230) if r.random() < .25 else (24, 33, 60))
    return im


def seal(im, seed):
    r = random.Random(seed); a = np.asarray(im).copy(); h, w = H, W; flip = r.random() < .5
    if flip: a = a[:, ::-1].copy()
    k = np.clip((np.arange(w) / w - .30) / .5, 0, 1); src_a = a.copy(); y = 0
    while y < h:
        n = r.choice([4, 6, 8, 12, 18, 30])
        if r.random() < .45:
            s = int(r.uniform(-.18, .18) * w); x0 = int(w * r.uniform(.25, .6)); a[y:y + n, x0:] = np.roll(src_a[y:y + n], s, 1)[:, x0:]
        y += n
    b = 20; mos = np.asarray(Image.fromarray(a).resize((w // b, h // b), Image.BOX).resize((w, h), Image.NEAREST))
    for by in range(0, h, b):
        for bx in range(0, w, b):
            if r.random() < k[bx] * .74: a[by:by + b, bx:bx + b * 2] = mos[by:by + b, bx:bx + b * 2]
    f = a.astype(np.float32); ice = np.array([142, 197, 255], np.float32)
    g = np.roll(f, 5, 1); f[..., 2] = f[..., 2] * (1 - k * .5) + g[..., 2] * k * .5; f[..., 0] = f[..., 0] * (1 - k * .5) + np.roll(f, -5, 1)[..., 0] * k * .5
    f = f * (1 - .16 * k[None, :, None]) + np.array([24, 33, 60]) * .16 * k[None, :, None]
    f[::3] *= .93
    a = f.clip(0, 255).astype('uint8')
    for _ in range(7):
        bw = r.randint(3, 8) * b; bh = r.choice([10, 14, 18]); x = int(w * r.uniform(.42, .92)); yy = r.randrange(24, h - 40)
        a[yy:yy + bh, x:x + bw] = ice * .9 if r.random() < .25 else (24, 33, 60)
    return Image.fromarray(a[:, ::-1].copy() if flip else a)


total = 0
for f in json.loads(listing):
    stem = os.path.splitext(os.path.basename(f))[0]; im = header(f'{src}/{os.path.basename(f)}')
    for name, x, q in ((f'src-{stem}.webp', im, 72), (f'src-{stem}-sealed.webp', (pixelate if f in people else seal)(im, stem), 60)):
        x.save(f'{out}/{name}', 'WEBP', quality=q, method=6); total += os.path.getsize(f'{out}/{name}')
print(f'{round(total / 1024)} KB')
