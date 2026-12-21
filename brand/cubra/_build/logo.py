"""Cubra mark, v2: one true circle, two tapering strokes, one star.

Construction (all relative to the ring's outer radius R):
  ring      the OUTER edge of everything is one perfect circle, centre c, radius R,
            so the mark always reads as a circle
  gaps      two 18 deg gaps centred at 150 and 284 deg split the ring into two strokes
  stroke A  the bright side, 293 -> 501 (141) deg through 0: grows inward from the circle,
            0.13 R at its middle (37 deg), easing to a 0.009 R blunt round end at each gap
  stroke B  the dark side, 159 -> 275 deg: a hairline that swells to 0.03 R at its middle
            and thins to the same 0.009 R round ends
  width     w(t) = w_end + (w_max - w_end) * cos(pi t / 2) ** p, t = -1..1 along the stroke
            (p = 1.4 for A, 1.0 for B), the profile measured on the supplied image
  star      centre on the circle at 45 deg; 8 kites, long arms 0.633 R, short 0.425 R,
            each split along its axis: counter-clockwise half light, clockwise half deep
All numbers in a 48-unit box, R = 17.6, the whole mark centred in the box.
"""
import math, json, os, io, sys

R0 = 17.6
SPEC = dict(
    gaps=(150.0, 284.0), gap_w=18.0,
    a_max=0.13, a_p=1.4, b_max=0.03, b_p=1.0, w_end=0.009,
    star_ang=45.0, long=0.633, long_base=0.118, short=0.425, short_base=0.095, base_ang=22.5,
)
# optical size for 16-32 px: heavier strokes and broader, shorter arms
SMALL = dict(SPEC, gap_w=24.0, a_max=0.17, a_p=1.3, b_max=0.07, b_p=0.8, w_end=0.04,
             long=0.60, long_base=0.165, short=0.37, short_base=0.13)

GOLD = dict(long_light='#FBCC0A', long_deep='#F39C08', short_light='#F8C52F', short_deep='#E7A619', flat='#F6B414')
f = lambda v: f"{v:.3f}".rstrip('0').rstrip('.') if abs(v) > 1e-9 else '0'


def geometry(spec=SPEC, R=R0, box=48.0):
    s = spec
    u = math.radians(s['star_ang'])
    sc = (R * math.cos(u), R * math.sin(u))                 # star centre, y up, relative to c
    xs = [-R, R, sc[0] + s['long'] * R]; ys = [-R, R, sc[1] + s['long'] * R]
    bx = (min(xs) + max(xs)) / 2; by = (min(ys) + max(ys)) / 2
    cx, cy = box / 2 - bx, box / 2 + by
    P = lambda x, y: (cx + x, cy - y)
    return dict(c=(cx, cy), R=R, S=P(*sc), spec=s, size=(max(xs) - min(xs), max(ys) - min(ys)))


def strokes(g):
    """The two ring strokes as (start_deg, end_deg, w_max, p)."""
    s = g['spec']; g1, g2 = s['gaps']; h = s['gap_w'] / 2
    return [(g2 + h, g1 + 360 - h, s['a_max'], s['a_p']),     # A: bright side, through 0 deg
            (g1 + h, g2 - h, s['b_max'], s['b_p'])]           # B: dark side


def stroke_d(g, a0, a1, wmax, p, step=1.0):
    """Outer edge: exact arc on the circle. Inner edge: the width profile, sampled every `step` deg.
    Ends: round caps (half circles of the end width), so the tips are fine but blunt."""
    (cx, cy), R, s = g['c'], g['R'], g['spec']
    we = s['w_end'] * R; wm = wmax * R
    pt = lambda a, rad: (cx + rad * math.cos(math.radians(a)), cy - rad * math.sin(math.radians(a)))
    n = max(8, int(round((a1 - a0) / step)))
    inner = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n; t = 2 * i / n - 1
        w = we + (wm - we) * math.cos(math.pi * t / 2) ** p
        inner.append(pt(a, R - w))
    x0, y0 = pt(a0, R); x1, y1 = pt(a1, R)
    large = 1 if a1 - a0 > 180 else 0
    d = f"M{f(x0)},{f(y0)}A{f(R)},{f(R)} 0 {large},0 {f(x1)},{f(y1)}"          # outer arc, CCW on screen
    cap = we / 2
    d += f"A{f(cap)},{f(cap)} 0 0,0 {f(inner[-1][0])},{f(inner[-1][1])}"         # round end
    d += 'L' + 'L'.join(f"{f(x)},{f(y)}" for x, y in reversed(inner[:-1]))        # inner edge back
    d += f"A{f(cap)},{f(cap)} 0 0,0 {f(x0)},{f(y0)}Z"                             # round start
    return d


def ring_d(g):
    return ''.join(stroke_d(g, *st) for st in strokes(g))


def star_parts(g):
    """16 triangles: per arm, (centre, ccw base, tip) and (centre, tip, cw base). Short arms first."""
    s, R = g['spec'], g['R']; cx, cy = g['S']
    out = []
    for kind in ('short', 'long'):
        L = s[kind] * R; rb = s[kind + '_base'] * R; ba = math.radians(s['base_ang'])
        for k in range(4):
            ang = math.radians(k * 90 + (45 if kind == 'short' else 0))
            pt = lambda rad, a: (cx + rad * math.cos(a), cy - rad * math.sin(a))
            tip = pt(L, ang); ccw = pt(rb, ang + ba); cw = pt(rb, ang - ba)
            tri = lambda *ps: 'M' + 'L'.join(f"{f(x)},{f(y)}" for x, y in ps) + 'Z'
            out.append((kind, 'light', tri((cx, cy), ccw, tip)))
            out.append((kind, 'deep', tri((cx, cy), tip, cw)))
    return out


def star_flat_d(g):
    return ''.join(d for _, _, d in star_parts(g))


def mark(g=None, ring='#FFFFFF', star=None):
    g = g or geometry()
    body = f'<path d="{ring_d(g)}" fill="{ring}"/>'
    star = star or GOLD
    if isinstance(star, str):
        body += f'<path d="{star_flat_d(g)}" fill="{star}"/>'
    else:
        groups = {}
        for kind, side, d in star_parts(g):
            groups.setdefault(f"{kind}_{side}", []).append(d)
        for key in ('short_light', 'short_deep', 'long_light', 'long_deep'):
            body += f'<path d="{"".join(groups[key])}" fill="{star[key]}"/>'
    return body


def svg(body, vb='0 0 48 48', extra=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"{extra}>{body}</svg>\n'


FONTS = '/home/user/veilcast/brand/v3/fonts'


def outline(text, weight=500, size=100.0, track=-0.02):
    from fontTools.ttLib import TTFont
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    import uharfbuzz as hb
    tt = TTFont(os.path.join(FONTS, f'figtree-latin-{weight}-normal.woff2'))
    tt.flavor = None; buf = io.BytesIO(); tt.save(buf); data = buf.getvalue()
    tt = TTFont(io.BytesIO(data))
    upm = tt['head'].unitsPerEm; gs = tt.getGlyphSet()
    face = hb.Face(data); font = hb.Font(face); hbuf = hb.Buffer(); hbuf.add_str(text); hbuf.guess_segment_properties()
    hb.shape(font, hbuf, {"kern": True, "liga": True})
    s = size / upm; x = 0.0; paths = []
    order = tt.getGlyphOrder()
    for info, pos in zip(hbuf.glyph_infos, hbuf.glyph_positions):
        pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip('0').rstrip('.'))
        tp = TransformPen(pen, (s, 0, 0, -s, x + pos.x_offset * s, 0))
        gs[order[info.codepoint]].draw(tp); paths.append(pen.getCommands())
        x += pos.x_advance * s + track * size
    cap = tt['OS/2'].sCapHeight * s
    return ' '.join(paths), x - track * size, cap


# Midnight (chosen palette, option C)
MID = dict(night='#05070D', s1='#0B1020', s2='#11182D', s3='#18213C', line='#1E2945', steel='#8792AE',
           frost='#EEF2FA', gold='#F6B414', deep='#F39C08', ice='#8EC5FF', yes='#3FD28B', no='#F2615E')

if __name__ == '__main__':
    OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'logo')
    os.makedirs(OUT, exist_ok=True)
    w = lambda n, s: open(os.path.join(OUT, n), 'w').write(s)
    g = geometry(); gs_ = geometry(SMALL)
    BLACK, WHITE, N, FR = '#000000', '#FFFFFF', MID['night'], MID['frost']
    w('cubra-mark.svg', svg(mark(g)))                                   # transparent, white ring
    w('cubra-mark-on-black.svg', svg(f'<rect width="48" height="48" fill="{BLACK}"/>' + mark(g)))
    w('cubra-mark-midnight.svg', svg(f'<rect width="48" height="48" fill="{N}"/>' + mark(g, ring=FR)))
    w('cubra-mark-flat.svg', svg(mark(g, star=GOLD['flat'])))
    w('cubra-mark-small.svg', svg(mark(gs_, star=GOLD['flat'])))
    w('cubra-favicon.svg', svg(f'<rect width="48" height="48" rx="11" fill="{N}"/>' + mark(gs_, ring=FR, star=GOLD['flat'])))
    w('cubra-app-icon.svg', svg(f'<rect width="48" height="48" fill="{N}"/>' + f'<g transform="translate(7.2,7.2) scale(.7)">{mark(gs_, ring=FR, star=GOLD["flat"])}</g>'))
    w('cubra-mark-mono-white.svg', svg(mark(g, ring=WHITE, star=WHITE)))
    w('cubra-mark-mono-black.svg', svg(mark(g, ring=BLACK, star=BLACK)))
    # wordmark: Figtree Regular, +2% tracking; cap height = 0.34 of the mark box, gap = 0.14 of the box
    d, adv, cap = outline('Cubra', 400, 100.0, track=0.02)
    sc = 48 * 0.34 / cap; tw = adv * sc; gap = 48 * 0.14
    W = 48 + gap + tw + 3
    base = 24 + cap * sc / 2
    for name, ground, ring, ink in [('midnight', N, FR, FR), ('dark', BLACK, WHITE, WHITE), ('light', WHITE, '#0A0A0A', '#0A0A0A')]:
        word = f'<path transform="translate({f(48 + gap)},{f(base)}) scale({sc:.5f})" d="{d}" fill="{ink}"/>'
        body = mark(g, ring=ring) + word
        w(f'cubra-lockup-{name}.svg', svg(f'<rect width="{f(W)}" height="48" fill="{ground}"/>' + body, vb=f"0 0 {f(W)} 48"))
        w(f'cubra-lockup-{name}-transparent.svg', svg(body, vb=f"0 0 {f(W)} 48"))
    # glow version for socials and heroes: a soft frost halo on the ring, a gold bloom on the star
    sx, sy = g['S']; cx, cy = g['c']; R = g['R']
    glow = (f'<defs><radialGradient id="h" cx="{f(cx)}" cy="{f(cy)}" r="{f(R * 1.5)}" gradientUnits="userSpaceOnUse">'
            f'<stop offset=".62" stop-color="#8EC5FF" stop-opacity="0"/><stop offset=".69" stop-color="#8EC5FF" stop-opacity=".16"/><stop offset="1" stop-color="#8EC5FF" stop-opacity="0"/></radialGradient>'
            f'<radialGradient id="s" cx="{f(sx)}" cy="{f(sy)}" r="{f(R * .62)}" gradientUnits="userSpaceOnUse">'
            f'<stop offset="0" stop-color="#FFE7A3" stop-opacity=".55"/><stop offset=".35" stop-color="#F6B414" stop-opacity=".16"/><stop offset="1" stop-color="#F6B414" stop-opacity="0"/></radialGradient></defs>'
            f'<rect x="-8" y="-8" width="64" height="64" fill="url(#h)"/><rect x="-8" y="-8" width="64" height="64" fill="url(#s)"/>')
    w('cubra-mark-glow-transparent.svg', svg(glow + mark(g, ring=FR), vb="-8 -8 64 64"))
    w('cubra-mark-glow.svg', svg(f'<rect x="-8" y="-8" width="64" height="64" fill="{N}"/>' + glow + mark(g, ring=FR), vb="-8 -8 64 64"))
    w('cubra-wordmark.svg', svg(f'<path transform="translate(0,{f(cap)})" d="{d}" fill="{WHITE}"/>', vb=f"0 -2 {f(adv)} {f(cap + 4)}"))
    H = os.path.dirname(os.path.abspath(__file__))
    json.dump(dict(spec=SPEC, small=SMALL, gold=GOLD, size=g['size'], c=g['c'], R=g['R'], S=g['S'],
                   ring=ring_d(g), strokes=strokes(g), star=star_parts(g),
                   small_g=dict(ring=ring_d(gs_), star=star_parts(gs_)),
                   word=dict(d=d, adv=adv, cap=cap)),
              open(os.path.join(H, 'geo.json'), 'w'))
    print('mark size (units):', [round(v, 2) for v in g['size']], 'c', [round(v, 2) for v in g['c']], 'star', [round(v, 2) for v in g['S']])
