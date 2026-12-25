#!/usr/bin/env python3
"""
Cubra design v2: original privacy imagery, generated in code (docs/DESIGN_V2.md "Imagery").
Writes app/public/art/*.svg (the reusable pieces listed on /brand) and app/public/markets/art-<kind>-<n>.svg
(category art for demo and community markets, 16:9). Brand colours only (brand/BRAND.md, Midnight). Deterministic:
the same run gives the same files. Run: python3 scripts/gen-art.py
"""
import math, os, random

ROOT = os.path.join(os.path.dirname(__file__), '..', 'public')
NIGHT, S1, S2, S3, LINE = '#05070D', '#0B1020', '#11182D', '#18213C', '#1E2945'
STEEL, FROST, GOLD, FACET, ICE = '#8792AE', '#EEF2FA', '#F6B414', '#F39C08', '#8EC5FF'
HEX = '0123456789abcdef'


def f(x):
    return f'{x:.1f}'.rstrip('0').rstrip('.')


def svg(w, h, body, defs='', title=''):
    t = f'<title>{title}</title>' if title else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
            f'preserveAspectRatio="xMidYMid slice" role="img">{t}<defs>{defs}</defs>{body}</svg>\n')


def common_defs(uid, w, h, blur=38):
    return (
        f'<filter id="b{uid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{blur}"/></filter>'
        f'<filter id="bb{uid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{blur * 1.9:.0f}"/></filter>'
        f'<filter id="g{uid}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7" stitchTiles="stitch"/>'
        f'<feColorMatrix values="0 0 0 0 .93  0 0 0 0 .95  0 0 0 0 .98  0 0 0 .06 0"/></filter>'
        f'<linearGradient id="bg{uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{S2}"/><stop offset=".55" stop-color="{S1}"/><stop offset="1" stop-color="{NIGHT}"/></linearGradient>'
        f'<radialGradient id="oi{uid}"><stop offset="0" stop-color="{ICE}" stop-opacity=".42"/><stop offset="1" stop-color="{ICE}" stop-opacity="0"/></radialGradient>'
        f'<radialGradient id="of{uid}"><stop offset="0" stop-color="{FROST}" stop-opacity=".16"/><stop offset="1" stop-color="{FROST}" stop-opacity="0"/></radialGradient>'
        f'<radialGradient id="os{uid}"><stop offset="0" stop-color="{STEEL}" stop-opacity=".45"/><stop offset="1" stop-color="{STEEL}" stop-opacity="0"/></radialGradient>'
        f'<radialGradient id="og{uid}"><stop offset="0" stop-color="{GOLD}" stop-opacity=".40"/><stop offset="1" stop-color="{GOLD}" stop-opacity="0"/></radialGradient>'
    )


def orbs(uid, rnd, w, h, n=3, gold=False, filt='b'):
    out = []
    kinds = ['oi', 'of', 'os', 'oi']
    for i in range(n):
        k = 'og' if gold and i == 0 else kinds[i % len(kinds)]
        cx, cy = rnd.uniform(.1, .9) * w, rnd.uniform(.1, .9) * h
        r = rnd.uniform(.22, .42) * max(w, h)
        out.append(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="url(#{k}{uid})" filter="url(#{filt}{uid})"/>')
    return ''.join(out)


def grain(uid, w, h):
    return f'<rect width="{w}" height="{h}" filter="url(#g{uid})" opacity=".9"/>'


def pane(uid, x, y, w, h, inner, r=18):
    """A frosted glass pane: the scene again inside, blurred harder, under a pale fill and a lit edge."""
    cid = f'p{uid}{int(x)}{int(y)}'
    return (f'<clipPath id="{cid}"><rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" rx="{r}"/></clipPath>'
            f'<g clip-path="url(#{cid})"><g filter="url(#bb{uid})">{inner}</g>'
            f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" fill="{S1}" fill-opacity=".38"/>'
            f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" fill="{FROST}" fill-opacity=".04"/></g>'
            f'<rect x="{f(x + .5)}" y="{f(y + .5)}" width="{f(w - 1)}" height="{f(h - 1)}" rx="{r}" fill="none" stroke="{FROST}" stroke-opacity=".16"/>'
            f'<line x1="{f(x + r)}" y1="{f(y + 1)}" x2="{f(x + w - r)}" y2="{f(y + 1)}" stroke="{FROST}" stroke-opacity=".28"/>')


def redactions(rnd, x, y, w, rows=4, gap=16, h=9):
    out = []
    for i in range(rows):
        ww = w * rnd.uniform(.45, 1)
        op = rnd.choice(['.82', '.70', '.9'])
        out.append(f'<rect x="{f(x)}" y="{f(y + i * gap)}" width="{f(ww)}" height="{h}" rx="{h / 2}" fill="{S3}" stroke="{ICE}" stroke-opacity=".30"/>')
        out.append(f'<rect x="{f(x + 2)}" y="{f(y + i * gap + 2)}" width="{f(ww * .35)}" height="{h - 4}" rx="{(h - 4) / 2}" fill="{ICE}" fill-opacity="{float(op) * .22:.2f}"/>')
    return ''.join(out)


def hex_rain(rnd, x, y, w, h, size=11, col=FROST, op=.22):
    out = [f'<g font-family="Geist Mono,ui-monospace,monospace" font-size="{size}" fill="{col}">']
    cols = int(w // (size * 1.25))
    for c in range(cols):
        n = rnd.randint(4, int(h // (size * 1.3)))
        start = rnd.uniform(-.2, .6) * h
        for i in range(n):
            yy = y + start + i * size * 1.3
            if yy < y or yy > y + h:
                continue
            a = op * (i + 1) / n
            out.append(f'<text x="{f(x + c * size * 1.25)}" y="{f(yy)}" fill-opacity="{a:.2f}">{rnd.choice(HEX)}</text>')
    out.append('</g>')
    return ''.join(out)


def contour(cx, cy, n, r0, dr, rnd, amp=.08, col=FROST, op=.18, sw=1):
    out = []
    ph = [rnd.uniform(0, 6.28) for _ in range(3)]
    for k in range(n):
        r = r0 + k * dr
        pts = []
        for i in range(73):
            t = i / 72 * 2 * math.pi
            rr = r * (1 + amp * (math.sin(3 * t + ph[0] + k * .15) * .6 + math.sin(5 * t + ph[1]) * .3 + math.sin(2 * t + ph[2]) * .4))
            pts.append(f'{f(cx + rr * math.cos(t))},{f(cy + rr * math.sin(t) * .78)}')
        out.append(f'<polyline points="{" ".join(pts)}" fill="none" stroke="{col}" stroke-opacity="{op * (1 - k / (n * 1.4)):.3f}" stroke-width="{sw}"/>')
    return ''.join(out)


def hatched_disc(uid, cx, cy, r, lit=(-.6, -.5), step=4.2, col=FROST, op=.55, angle=-24):
    """Engraved-style sphere: parallel lines clipped to a disc, thicker where it is shadowed."""
    cid = f'hd{uid}{int(cx)}{int(cy)}'
    out = [f'<clipPath id="{cid}"><circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}"/></clipPath><g clip-path="url(#{cid})" transform="rotate({angle} {f(cx)} {f(cy)})">']
    y = cy - r
    while y < cy + r:
        dy = (y - cy) / r
        shade = max(0, min(1, .5 + .5 * (dy * lit[1] * -1 + .35)))
        sw = .35 + 1.5 * shade
        out.append(f'<line x1="{f(cx - r)}" y1="{f(y)}" x2="{f(cx + r)}" y2="{f(y)}" stroke="{col}" stroke-opacity="{op * (.35 + .65 * shade):.2f}" stroke-width="{sw:.2f}"/>')
        y += step
    out.append('</g>')
    return ''.join(out)


def eclipse_engraved(uid, cx, cy, r, corona=True, gold=True):
    out = []
    if corona:
        for k in range(26):
            rr = r * (1.04 + k * .045)
            out.append(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(rr)}" fill="none" stroke="{FROST}" stroke-opacity="{.22 * (1 - k / 26):.3f}" stroke-width=".8"/>')
        for k in range(120):
            t = k / 120 * 2 * math.pi
            l1, l2 = r * 1.06, r * (1.25 + .35 * abs(math.sin(k * 1.7)))
            out.append(f'<line x1="{f(cx + l1 * math.cos(t))}" y1="{f(cy + l1 * math.sin(t))}" x2="{f(cx + l2 * math.cos(t))}" y2="{f(cy + l2 * math.sin(t))}" stroke="{FROST}" stroke-opacity=".10" stroke-width=".7"/>')
    out.append(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="{NIGHT}"/>')
    out.append(hatched_disc(uid, cx, cy, r * .995, step=3.6, op=.20))
    # the bright limb, like the mark's ring
    out.append(f'<path d="M {f(cx + r * math.cos(-1.2))} {f(cy + r * math.sin(-1.2))} A {f(r)} {f(r)} 0 0 1 {f(cx + r * math.cos(1.4))} {f(cy + r * math.sin(1.4))}" fill="none" stroke="{FROST}" stroke-opacity=".85" stroke-width="2.4" stroke-linecap="round"/>')
    if gold:
        sx, sy, s = cx + r * math.cos(-.78), cy + r * math.sin(-.78), r * .16
        out.append(f'<path d="M {f(sx)} {f(sy - s)} L {f(sx + s * .18)} {f(sy - s * .18)} L {f(sx + s)} {f(sy)} L {f(sx + s * .18)} {f(sy + s * .18)} L {f(sx)} {f(sy + s)} L {f(sx - s * .18)} {f(sy + s * .18)} L {f(sx - s)} {f(sy)} L {f(sx - s * .18)} {f(sy - s * .18)} Z" fill="{GOLD}"/>')
    return ''.join(out)


def keyhole(cx, cy, s, col=FROST, op=.5):
    return (f'<g fill="none" stroke="{col}" stroke-opacity="{op}" stroke-width="1.4">'
            f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(s)}"/>'
            f'<path d="M {f(cx - s * .45)} {f(cy + s * .6)} L {f(cx - s * .8)} {f(cy + s * 2.6)} L {f(cx + s * .8)} {f(cy + s * 2.6)} L {f(cx + s * .45)} {f(cy + s * .6)}"/></g>')


# ---------------------------------------------------------------- category motifs (line art, 640 x 360)

def m_crypto(rnd):
    out, s = [], 34
    for row in range(-1, 8):
        for col in range(-1, 12):
            x = col * s * 1.5 + 60
            y = row * s * math.sqrt(3) + (col % 2) * s * math.sqrt(3) / 2 + 10
            pts = ' '.join(f'{f(x + s * .92 * math.cos(math.pi / 3 * i))},{f(y + s * .92 * math.sin(math.pi / 3 * i))}' for i in range(6))
            op = .05 + .16 * math.exp(-((x - 420) ** 2 + (y - 170) ** 2) / 40000)
            out.append(f'<polygon points="{pts}" fill="none" stroke="{FROST}" stroke-opacity="{op:.3f}"/>')
    hs = ''.join(f'<text x="{430 + (i % 2) * 30}" y="{60 + i * 34}" fill="{FROST}" fill-opacity="{.22 + .1 * (i % 3):.2f}">{handle(rnd)}</text>' for i in range(8))
    return ''.join(out) + f'<g font-family="Geist Mono,ui-monospace,monospace" font-size="14">{hs}</g>'


def m_politics(rnd):
    out = [f'<g fill="none" stroke="{FROST}" stroke-opacity=".22" stroke-width="1.1">']
    x0, w = 330, 260
    out.append(f'<path d="M {x0} 120 L {x0 + w / 2} 70 L {x0 + w} 120 Z"/><line x1="{x0}" y1="128" x2="{x0 + w}" y2="128"/>')
    for i in range(6):
        cx = x0 + 22 + i * (w - 44) / 5
        for k in range(5):
            out.append(f'<line x1="{f(cx - 10 + k * 5)}" y1="136" x2="{f(cx - 10 + k * 5)}" y2="268" stroke-opacity="{.10 + .05 * (k % 2)}"/>')
    out.append(f'<line x1="{x0 - 14}" y1="276" x2="{x0 + w + 14}" y2="276"/><line x1="{x0 - 26}" y1="290" x2="{x0 + w + 26}" y2="290"/></g>')
    return ''.join(out)


def m_sports(rnd):
    out = []
    for k in range(9):
        rx, ry = 120 + k * 22, 60 + k * 16
        out.append(f'<rect x="{f(430 - rx)}" y="{f(190 - ry)}" width="{f(2 * rx)}" height="{f(2 * ry)}" rx="{f(ry)}" fill="none" stroke="{FROST}" stroke-opacity="{.22 - k * .018:.3f}"/>')
    return ''.join(out)


def m_economy(rnd):
    out = []
    for i in range(9):
        for j in range(5):
            h = 10 + ((i * 7 + j * 3) % 6) * 9
            x, y = 300 + i * 34 - j * 18, 250 - j * 22
            out.append(f'<g fill="none" stroke="{FROST}" stroke-opacity=".16"><rect x="{x}" y="{y - h}" width="30" height="{h}"/><path d="M {x} {y - h} l 12 -9 h 30 l -12 9 M {x + 30} {y - h} l 12 -9 v {h} l -12 9"/></g>')
    return ''.join(out)


def m_culture(rnd):
    return contour(450, 180, 22, 14, 9, rnd, amp=.02, op=.26) + f'<circle cx="450" cy="180" r="10" fill="{FROST}" fill-opacity=".25"/>'


def m_science(rnd):
    out = []
    for k in range(4):
        out.append(f'<ellipse cx="440" cy="180" rx="{150 - k * 6}" ry="{46 + k * 6}" transform="rotate({-30 + k * 38} 440 180)" fill="none" stroke="{FROST}" stroke-opacity=".22"/>')
    for k in range(5):
        t = rnd.uniform(0, 6.28)
        out.append(f'<circle cx="{f(440 + 140 * math.cos(t))}" cy="{f(180 + 48 * math.sin(t))}" r="3" fill="{ICE}" fill-opacity=".7"/>')
    return ''.join(out) + f'<circle cx="440" cy="180" r="16" fill="none" stroke="{FROST}" stroke-opacity=".45"/>'


def m_tech(rnd):
    out = [f'<g fill="none" stroke="{FROST}" stroke-opacity=".2">']
    for i in range(16):
        x, y = rnd.randint(300, 620), rnd.randint(20, 340)
        path = f'M {x} {y}'
        for _ in range(3):
            if rnd.random() < .5:
                x += rnd.choice([-1, 1]) * rnd.randint(20, 70)
            else:
                y += rnd.choice([-1, 1]) * rnd.randint(20, 60)
            path += f' L {x} {y}'
        out.append(f'<path d="{path}"/><circle cx="{x}" cy="{y}" r="3"/>')
    out.append('</g>')
    return ''.join(out)


def m_weather(rnd):
    return contour(500, 120, 14, 20, 16, rnd, amp=.14, op=.24) + contour(330, 300, 8, 18, 15, rnd, amp=.1, op=.16)


def m_community(rnd):
    out = []
    for i in range(7):
        cx, cy = 330 + (i % 4) * 70 + (i // 4) * 35, 140 + (i // 4) * 70
        out.append(f'<circle cx="{cx}" cy="{cy}" r="52" fill="none" stroke="{FROST}" stroke-opacity=".2"/>')
    return ''.join(out)


MOTIFS = {'crypto': m_crypto, 'politics': m_politics, 'sports': m_sports, 'economy': m_economy, 'culture': m_culture,
          'science': m_science, 'tech': m_tech, 'weather': m_weather, 'community': m_community}


ACCENT = {'crypto': ICE, 'tech': ICE}


def boost(svg_text, col, hi=.45):
    """CRITIQUE-02 M6: category line work at 35 to 45% opacity, in the category's one accent (ice or frost/steel)."""
    import re
    def up(m):
        v = float(m.group(2))
        return f'{m.group(1)}="{min(hi, max(.35, v * (2.4 if hi <= .45 else 3.2))):.2f}"'
    t = re.sub(r'(stroke-opacity)="([\d.]+)"', up, svg_text)
    t = re.sub(r'(fill-opacity)="([\d.]+)"', lambda m: f'{m.group(1)}="{min(.6, float(m.group(2)) * 2):.2f}"', t)
    t = re.sub(r'stroke-width="[\d.]+"', lambda m: f'stroke-width="{max(1.7, float(m.group(0)[14:-1]))}"', t)
    t = re.sub(r'<(g|polyline|line|path|rect|circle|ellipse|polygon)\b(?![^>]*stroke-width)([^>]*stroke="{}")'.format(FROST), r'<\1\2 stroke-width="1.7"', t)
    return t.replace(f'stroke="{FROST}"', f'stroke="{col}"')


def category_art(kind, n):
    rnd = random.Random(f'{kind}-{n}')
    uid = f'{kind[:3]}{n}'
    w, h = 640, 360
    o = orbs(uid, rnd, w, h, n=3, gold=False)
    col = ACCENT.get(kind, FROST if n != 1 else STEEL)
    motif = boost(MOTIFS[kind](rnd), col, hi=.6 if kind in ACCENT else .45)
    # CRITIQUE-02 S5: the three variants differ in composition, not only in the pane: as drawn, mirrored, or
    # enlarged and shifted left.
    if n == 1:  # mirrored; text is never mirrored, it moves left instead
        motif = f'<g transform="translate(-300 0)">{motif}</g>' if '<text' in motif else f'<g transform="translate({w} 0) scale(-1 1)">{motif}</g>'
    elif n == 2:
        motif = f'<g transform="translate(-170 -70) scale(1.35)">{motif}</g>'
    if kind == 'culture':  # a faint warm tint, on culture only
        o += f'<circle cx="{f(w * .7)}" cy="{f(h * .35)}" r="{f(w * .32)}" fill="url(#og{uid})" opacity=".55" filter="url(#b{uid})"/>'
    tint = {'crypto': ICE, 'tech': ICE}.get(kind)
    if tint:
        o += f'<rect width="{w}" height="{h}" fill="{tint}" fill-opacity=".05"/>'
    px, py = [(36, 196), (374, 40), (374, 196)][n]
    # one small gold point, never more
    gx, gy = rnd.uniform(.62, .9) * w, rnd.uniform(.15, .45) * h
    body = (f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{o}{motif}'
            f'<circle cx="{f(gx)}" cy="{f(gy)}" r="3.2" fill="{GOLD}"/>'
            f'{pane(uid, px, py, 230, 124, o, r=16)}'
            f'{redactions(rnd, px + 22, py + 26, 186, rows=4, gap=20, h=10)}'
            f'{grain(uid, w, h)}')
    return svg(w, h, body, common_defs(uid, w, h), f'Cubra {kind} art {n}')


# ---------------------------------------------------------------- the reusable pieces (public/art)

def piece(name, w, h, build, title):
    rnd = random.Random(name)
    uid = name.replace('-', '')[:6]
    body = build(rnd, uid, w, h)
    return name, svg(w, h, body, common_defs(uid, w, h), title)


def hero_engraved(rnd, uid, w, h):
    return (f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{orbs(uid, rnd, w, h, 2)}'
            f'{contour(w * .5, h * .62, 30, 40, 13, rnd, amp=.06, op=.2, sw=.8)}'
            f'{eclipse_engraved(uid, w * .5, h * .42, w * .2)}{grain(uid, w, h)}')


def hero_glass(rnd, uid, w, h):
    o = orbs(uid, rnd, w, h, 4, gold=True)
    return (f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{o}'
            f'{pane(uid, w * .12, h * .16, w * .62, h * .5, o, 22)}{pane(uid, w * .3, h * .42, w * .58, h * .44, o, 22)}'
            f'{redactions(rnd, w * .36, h * .52, w * .42, 5, 22, 11)}{grain(uid, w, h)}')


def hero_keyhole(rnd, uid, w, h):
    return (f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{orbs(uid, rnd, w, h, 2)}'
            f'{hatched_disc(uid, w * .5, h * .46, w * .34, step=5, op=.26)}'
            f'<circle cx="{f(w * .5)}" cy="{f(h * .4)}" r="{f(w * .09)}" fill="{NIGHT}"/>'
            f'<path d="M {f(w * .455)} {f(h * .45)} L {f(w * .43)} {f(h * .66)} L {f(w * .57)} {f(h * .66)} L {f(w * .545)} {f(h * .45)} Z" fill="{NIGHT}"/>'
            f'{grain(uid, w, h)}')


def handle(rnd):
    return '0x' + ''.join(rnd.choice(HEX) for _ in range(4)) + '\u2026' + ''.join(rnd.choice(HEX) for _ in range(4))


def cipher_handles(rnd, uid, w, h):
    """CRITIQUE-02 M5: a static field of ciphertext handles, as Cubra shows sealed data. Three opacities, one in ice."""
    out = [f'<rect width="{w}" height="{h}" fill="{NIGHT}"/>{orbs(uid, rnd, w, h, 2)}',
           '<g font-family="Geist Mono,ui-monospace,monospace" font-size="15">']
    rows, cols = 13, 4
    ice = (rnd.randrange(3, rows - 3), rnd.randrange(1, cols))
    for r in range(rows):
        for c in range(cols):
            x = 34 + c * (w - 40) / cols + (r % 2) * 26
            y = 36 + r * (h - 40) / rows
            if (r, c) == ice:
                out.append(f'<rect x="{f(x - 8)}" y="{f(y - 17)}" width="132" height="26" rx="13" fill="{ICE}" fill-opacity=".08" stroke="{ICE}" stroke-opacity=".34"/>')
                out.append(f'<text x="{f(x)}" y="{f(y)}" fill="{ICE}">{handle(rnd)}</text>')
            else:
                out.append(f'<text x="{f(x)}" y="{f(y)}" fill="{FROST}" fill-opacity="{rnd.choice([".08", ".16", ".30"])}">{handle(rnd)}</text>')
    out.append(f'</g>{grain(uid, w, h)}')
    return ''.join(out)


def redacted_doc(rnd, uid, w, h):
    out = [f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{orbs(uid, rnd, w, h, 2)}',
           f'<rect x="{w * .18}" y="{h * .1}" width="{w * .64}" height="{h * .8}" rx="14" fill="{S2}" stroke="{LINE}"/>']
    y = h * .18
    while y < h * .84:
        ww = w * .5 * rnd.uniform(.5, 1)
        if rnd.random() < .45:
            out.append(f'<rect x="{w * .25}" y="{f(y)}" width="{f(ww)}" height="10" rx="5" fill="{S3}" stroke="{ICE}" stroke-opacity=".35"/>')
        else:
            out.append(f'<rect x="{w * .25}" y="{f(y + 3)}" width="{f(ww)}" height="4" rx="2" fill="{STEEL}" fill-opacity=".45"/>')
        y += 20
    out.append(grain(uid, w, h))
    return ''.join(out)


def orb_field(rnd, uid, w, h):
    return f'<rect width="{w}" height="{h}" fill="{NIGHT}"/>{orbs(uid, rnd, w, h, 5, gold=True)}{grain(uid, w, h)}'


def contour_field(rnd, uid, w, h):
    return (f'<rect width="{w}" height="{h}" fill="{NIGHT}"/>{contour(w * .3, h * .4, 18, 20, 16, rnd, amp=.12, op=.42)}'
            f'{contour(w * .75, h * .7, 14, 16, 15, rnd, amp=.1, op=.32)}{grain(uid, w, h)}')


def footer_eclipse(rnd, uid, w, h):
    return (f'<rect width="{w}" height="{h}" fill="{NIGHT}"/>'
            f'{contour(w * .5, h * 1.05, 40, 60, 14, rnd, amp=.04, op=.16, sw=.8)}'
            f'{eclipse_engraved(uid, w * .5, h * .62, h * .26, gold=False)}{grain(uid, w, h)}')


def panes_stack(rnd, uid, w, h):
    o = orbs(uid, rnd, w, h, 4)
    out = [f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{o}']
    for i in range(2):  # QUALITY_BAR 14.5 / CRITIQUE-02 S3: two panes at most
        out.append(pane(uid, w * (.14 + i * .24), h * (.16 + i * .26), w * .5, h * .44, o, 18))
    out.append(grain(uid, w, h))
    return ''.join(out)


def grain_tile(rnd, uid, w, h):
    return f'<rect width="{w}" height="{h}" fill="{S1}"/>{grain(uid, w, h)}{grain(uid, w, h)}'


def keyhole_mark(rnd, uid, w, h):
    return (f'<rect width="{w}" height="{h}" fill="url(#bg{uid})"/>{orbs(uid, rnd, w, h, 2)}'
            f'{contour(w / 2, h / 2, 12, 30, 12, rnd, amp=.02, op=.2)}{keyhole(w / 2, h * .42, w * .08, op=.7)}{grain(uid, w, h)}')


PIECES = [
    ('hero-engraved', 800, 1000, hero_engraved, 'Engraved eclipse over contour lines'),
    ('hero-glass', 800, 1000, hero_glass, 'Frosted panes over blurred light, with redaction bars'),
    ('hero-keyhole', 800, 1000, hero_keyhole, 'Engraved sphere with a keyhole'),
    ('cipher-handles', 800, 500, cipher_handles, 'A field of ciphertext handles'),
    ('redacted', 800, 500, redacted_doc, 'A record with its values redacted'),
    ('orbs', 800, 500, orb_field, 'Blurred orbs'),
    ('contours', 800, 500, contour_field, 'Contour lines'),
    ('panes', 800, 500, panes_stack, 'Stacked frosted panes'),
    ('keyhole', 800, 500, keyhole_mark, 'Keyhole in rings'),
    ('grain', 240, 240, grain_tile, 'Noise grain tile'),
    ('footer-eclipse', 1600, 520, footer_eclipse, 'Engraved eclipse rising over contours, for the footer'),
]


def main():
    os.makedirs(os.path.join(ROOT, 'art'), exist_ok=True)
    os.makedirs(os.path.join(ROOT, 'markets'), exist_ok=True)
    sizes = []
    for name, w, h, build, title in PIECES:
        n, text = piece(name, w, h, build, title)
        p = os.path.join(ROOT, 'art', f'{n}.svg')
        open(p, 'w').write(text)
        sizes.append((p, len(text)))
    for kind in MOTIFS:
        for n in range(3):
            p = os.path.join(ROOT, 'markets', f'art-{kind}-{n}.svg')
            text = category_art(kind, n)
            open(p, 'w').write(text)
            sizes.append((p, len(text)))
    big = [s for s in sizes if s[1] > 150_000]
    print(f'{len(sizes)} files, largest {max(s[1] for s in sizes)} bytes' + (f', OVER 150 KB: {big}' if big else ''))


if __name__ == '__main__':
    main()
