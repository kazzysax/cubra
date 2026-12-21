"""Midnight gradient map for photos: luminance -> night, navy, steel blue, frost, and a warm gold-white at the very top."""
import sys, numpy as np
from PIL import Image, ImageFilter
STOPS = [(0.00, '#05070D'), (0.18, '#0B1020'), (0.40, '#22325C'), (0.62, '#5F7FB8'), (0.82, '#C9D8F2'), (0.93, '#F4F6FB'), (1.00, '#FFEDBE')]
def ramp():
    xs = np.array([s for s, _ in STOPS]); cs = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for _, h in STOPS], float)
    t = np.linspace(0, 1, 256); return np.stack([np.interp(t, xs, cs[:, k]) for k in range(3)], 1)
def grade(src, out, size=None, crop=None, gamma=1.0):
    im = Image.open(src).convert('RGB')
    if crop: im = im.crop(crop)
    if size: im = im.resize(size, Image.LANCZOS)
    a = np.asarray(im).astype(float) / 255
    L = (0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]) ** gamma
    R = ramp(); idx = np.clip((L * 255).round().astype(int), 0, 255)
    g = R[idx].astype(np.uint8)
    Image.fromarray(g).save(out, quality=90, optimize=True, progressive=True)
if __name__ == '__main__':
    U = '/root/.claude/uploads/13535c2a-45fe-5c4e-9482-6dfab999cec5/681b2d74'
    import glob; src = glob.glob(U + '*')[0]
    P = '../photo/'; W = '../web/'
    grade(src, P + 'eclipse-photo-midnight-1476x828.jpg', (1476, 828))
    grade(src, W + 'eclipse-photo-midnight.jpg', (1200, 673))
    grade(src, W + 'eclipse-photo-original.jpg' if False else '/dev/null', None) if False else None
    rend = '/home/user/veilcast/brand/v4/photo/eclipse-rendered-natural-2400x1350.jpg'
    grade(rend, P + 'eclipse-rendered-midnight-2400x1350.jpg', None, gamma=1.05)
    grade(rend, W + 'eclipse-rendered-midnight.jpg', (1440, 810), gamma=1.05)
    print('ok', src)
