"""Cubra mark: the supplied logo rebuilt as clean geometry.

Measured on the 1024 px source (93b16c9b-image.jpg) and normalised to the moon radius r:
  moon circle M     centre m, radius r                      (fit: 130.35 px)
  light circle L    radius 1.0133 r, centre m + 0.1207 r at 35 deg   (fit: 132.08 px, 15.73 px at 33.2 deg)
  crescent          L minus M: 0.134 r at its widest, tapering to points at 129 and 297 deg
  moon rim          a 0.02 r line on M all the way round, cut by two 18 deg gaps centred at 150 and 284 deg
  star              centre on L's outer edge at 45 deg; 8 kites
                    long arms 0.655 r (base radius 0.112 r), short arms 0.44 r (base 0.0905 r)
                    each arm split along its axis: counter-clockwise half light, clockwise half deep
All numbers are in a 48-unit box; r = 17, the whole mark centred in the box.
"""
import math, json, os, io, sys

R0 = 17.0
SPEC = dict(
    light_off=0.1207, light_ang=35.0, light_r=1.0133,
    rim_w=0.02, gaps=(150.0, 284.0), gap_w=18.0,
    star_ang=45.0, long=0.655, long_base=0.122, short=0.44, short_base=0.098, base_ang=22.5,
)
# optical size for 16-32 px: heavier crescent, visible rim, broader shorter arms
SMALL = dict(SPEC, light_off=0.17, light_r=1.02, rim_w=0.06, gap_w=24.0,
             long=0.62, long_base=0.17, short=0.38, short_base=0.135)

GOLD = dict(long_light='#FBCC0A', long_deep='#F39C08', short_light='#F8C52F', short_deep='#E7A619', flat='#F6B414')
f = lambda v: f"{v:.3f}".rstrip('0').rstrip('.') if abs(v) > 1e-9 else '0'


def geometry(spec=SPEC, r=R0, box=48.0):
    s = spec
    a = math.radians(s['light_ang'])
    lc = (s['light_off'] * r * math.cos(a), s['light_off'] * r * math.sin(a))  # y up, relative to m
    lr = s['light_r'] * r
    # star centre: on L's outer edge along star_ang
    u = math.radians(s['star_ang']); ux, uy = math.cos(u), math.sin(u)
    b = lc[0] * ux + lc[1] * uy
    t = b + math.sqrt(b * b - (lc[0] ** 2 + lc[1] ** 2 - lr * lr))
    sc = (t * ux, t * uy)
    rim = s['rim_w'] * r
    # bounding box (y up) to centre the mark
    xs = [-(r + rim / 2), lc[0] + lr, sc[0] + s['long'] * r]
    ys = [-(r + rim / 2), lc[1] + lr, sc[1] + s['long'] * r]
    bx = (min(xs) + max(xs)) / 2; by = (min(ys) + max(ys)) / 2
    mx, my = box / 2 - bx, box / 2 + by           # m in SVG coords (y down)
    P = lambda x, y: (mx + x, my - y)            # y-up relative -> svg
    return dict(r=r, m=(mx, my), L=P(*lc), lr=lr, S=P(*sc), rim=rim, P=P, spec=s,
                size=(max(xs) - min(xs), max(ys) - min(ys)))


def circle(cx, cy, rr):
    return f"M{f(cx - rr)},{f(cy)}a{f(rr)},{f(rr)} 0 1,0 {f(2 * rr)},0a{f(rr)},{f(rr)} 0 1,0 {f(-2 * rr)},0Z"


def crescent_d(g):
    """Exact crescent outline: outer arc on L between the two intersection points, inner arc back along M."""
    (mx, my), (lx, ly), r, lr = g['m'], g['L'], g['r'], g['lr']
    dx, dy = lx - mx, ly - my; d = math.hypot(dx, dy)
    a = (d * d + r * r - lr * lr) / (2 * d)       # distance from m to the chord
    h = math.sqrt(r * r - a * a)
    ex, ey = dx / d, dy / d
    p1 = (mx + a * ex - h * ey, my + a * ey + h * ex)
    p2 = (mx + a * ex + h * ey, my + a * ey - h * ex)
    # outer: from p1 to p2 along L the long way round the far side of m (large arc), inner back along M
    return (f"M{f(p1[0])},{f(p1[1])}A{f(lr)},{f(lr)} 0 1,0 {f(p2[0])},{f(p2[1])}"
            f"A{f(r)},{f(r)} 0 1,1 {f(p1[0])},{f(p1[1])}Z")


def rim_d(g):
    """The rim: two arcs on M, split by the two gaps."""
    (mx, my), r, s = g['m'], g['r'], g['spec']
    g1, g2 = s['gaps']; gw = s['gap_w'] / 2
    p = lambda a: (mx + r * math.cos(math.radians(a)), my - r * math.sin(math.radians(a)))
    out = ''
    for a0, a1 in ((g1 + gw, g2 - gw), (g2 + gw, g1 + 360 - gw)):   # far arc, near arc (both CCW)
        (x0, y0), (x1, y1) = p(a0), p(a1)
        out += f"M{f(x0)},{f(y0)}A{f(r)},{f(r)} 0 {1 if a1 - a0 > 180 else 0},0 {f(x1)},{f(y1)}"
    return out


def star_parts(g):
    """16 triangles: per arm, (centre, ccw base, tip) and (centre, tip, cw base). Short arms first."""
    s, r = g['spec'], g['r']; cx, cy = g['S']
    out = []
    for kind in ('short', 'long'):
        L = s[kind] * r; rb = s[kind + '_base'] * r; ba = math.radians(s['base_ang'])
        for k in range(4):
            ang = math.radians(k * 90 + (45 if kind == 'short' else 0))
            pt = lambda rad, a: (cx + rad * math.cos(a), cy - rad * math.sin(a))
            tip = pt(L, ang); ccw = pt(rb, ang + ba); cw = pt(rb, ang - ba)
            tri = lambda *ps: 'M' + 'L'.join(f"{f(x)},{f(y)}" for x, y in ps) + 'Z'
            out.append((kind, 'light', tri((cx, cy), ccw, tip)))
            out.append((kind, 'deep', tri((cx, cy), tip, cw)))
    return out


def star_flat_d(g):
    parts = star_parts(g)
    return ''.join(d for _, _, d in parts)


def mark(g=None, ring='#FFFFFF', star=None, faceted=True, rim=True):
    g = g or geometry()
    body = f'<path d="{crescent_d(g)}" fill="{ring}"/>'
    if rim:
        body += f'<path d="{rim_d(g)}" fill="none" stroke="{ring}" stroke-width="{f(g["rim"])}" stroke-linecap="butt"/>'
    star = star or GOLD
    if isinstance(star, str):
        body += f'<path d="{star_flat_d(g)}" fill="{star}"/>'
    elif faceted:
        groups = {}
        for kind, side, d in star_parts(g):
            groups.setdefault(f"{kind}_{side}", []).append(d)
        for key in ('short_light', 'short_deep', 'long_light', 'long_deep'):
            body += f'<path d="{"".join(groups[key])}" fill="{star[key]}"/>'
    else:
        body += f'<path d="{star_flat_d(g)}" fill="{star["flat"]}"/>'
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


if __name__ == '__main__':
    OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'logo')
    os.makedirs(OUT, exist_ok=True)
    w = lambda n, s: open(os.path.join(OUT, n), 'w').write(s)
    g = geometry(); gs_ = geometry(SMALL)
    BLACK, WHITE = '#000000', '#FFFFFF'
    w('cubra-mark.svg', svg(mark(g)))
    w('cubra-mark-on-black.svg', svg(f'<rect width="48" height="48" fill="{BLACK}"/>' + mark(g)))
    w('cubra-mark-flat.svg', svg(mark(g, star=GOLD['flat'])))
    w('cubra-mark-small.svg', svg(mark(gs_, star=GOLD['flat'])))
    w('cubra-favicon.svg', svg(f'<rect width="48" height="48" rx="11" fill="{BLACK}"/>' + mark(gs_, star=GOLD['flat'])))
    w('cubra-mark-mono-white.svg', svg(mark(g, ring=WHITE, star=WHITE)))
    w('cubra-mark-mono-black.svg', svg(mark(g, ring=BLACK, star=BLACK)))
    # wordmark: Figtree Regular, +2% tracking; cap height = 0.34 of the mark box, gap = 0.14 of the box
    d, adv, cap = outline('Cubra', 400, 100.0, track=0.02)
    json.dump(dict(d=d, adv=adv, cap=cap), open(os.path.join(os.path.dirname(__file__), 'wordmark.json'), 'w'))
    sc = 48 * 0.34 / cap; tw = adv * sc; gap = 48 * 0.14
    W = 48 + gap + tw + 3
    base = 24 + cap * sc / 2
    for name, ground, ink in [('dark', BLACK, WHITE), ('light', WHITE, '#0A0A0A')]:
        m = mark(g) if name == 'dark' else mark(g, ring='#0A0A0A', star=dict(GOLD))
        word = f'<path transform="translate({f(48 + gap)},{f(base)}) scale({sc:.5f})" d="{d}" fill="{ink}"/>'
        w(f'cubra-lockup-{name}.svg', svg(f'<rect width="{f(W)}" height="48" fill="{ground}"/>' + m + word, vb=f"0 0 {f(W)} 48"))
        w(f'cubra-lockup-{name}-transparent.svg', svg(m + word, vb=f"0 0 {f(W)} 48"))
    w('cubra-wordmark.svg', svg(f'<path transform="translate(0,{f(cap)})" d="{d}" fill="{WHITE}"/>', vb=f"0 -2 {f(adv)} {f(cap + 4)}"))
    json.dump(dict(spec=SPEC, small=SMALL, gold=GOLD, size=g['size'], m=g['m'], L=g['L'], S=g['S'], lr=g['lr'], r=g['r'],
                   crescent=crescent_d(g), rim=rim_d(g), rim_w=g['rim'], star=star_parts(g),
                   small_g=dict(crescent=crescent_d(gs_), rim=rim_d(gs_), rim_w=gs_['rim'], star=star_parts(gs_)),
                   word=dict(d=d, adv=adv, cap=cap)),
              open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'geo.json'), 'w'))
    print('mark size (units):', [round(v, 2) for v in g['size']], 'm', [round(v, 2) for v in g['m']], 'star', [round(v, 2) for v in g['S']])
