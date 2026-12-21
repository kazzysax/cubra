"""Veilcast mark + wordmark generator. Geometry on a 32-unit tile (see construction in the brand page)."""
import io, math, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import uharfbuzz as hb

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'logo')
FONTS = os.path.join(os.path.dirname(__file__), '..', '..', 'fonts')
NIGHT, LILAC, GOLD, CORE, VIOLET = '#08071A', '#F4F2FF', '#FFE14A', '#FFF6D6', '#8C7CFF'

# ---- geometry (units, on a 32 tile) ---------------------------------------
C = 16.0            # centre of the tile
R = 11.0            # corona ring, outer radius
r = 8.6             # moon radius: ring is 2.4u, the same all round (a total eclipse)
DX = 0.0
BEAD_A = 8.0        # bead angle above 3 o'clock, measured on the reference photo
RING_MID = (R + r) / 2 + 0.15
bx = C + RING_MID * math.cos(math.radians(BEAD_A)); by = C - RING_MID * math.sin(math.radians(BEAD_A))
BEAD = 2.7          # the diamond: bead 2.25x the ring width
G_OUT, G_IN, G_W = 5.4, 4.6, 0.8   # horizontal glint: outward, inward across the moon, half-width

def glint(cx, cy, out=G_OUT, inn=G_IN, w=G_W):
    return f"M{cx-inn:.3f},{cy:.3f} L{cx:.3f},{cy-w:.3f} L{cx+out:.3f},{cy:.3f} L{cx:.3f},{cy+w:.3f}Z"

def mark_flat(ground=NIGHT, moon=None, ring=GOLD, core=CORE, small=False):
    """Flat mark in the 0..32 box. small: for 24 px and under (heavier ring, no glint)."""
    moon = moon or NIGHT
    if small:
        sx = C + 9.6 * math.cos(math.radians(BEAD_A)); sy = C - 9.6 * math.sin(math.radians(BEAD_A))
        return (f'<circle cx="{C}" cy="{C}" r="{R+0.6}" fill="{ring}"/>'
                f'<circle cx="{C}" cy="{C}" r="{R-2.6}" fill="{moon}"/>'
                f'<circle cx="{sx:.3f}" cy="{sy:.3f}" r="3.3" fill="{core}"/>')
    return (f'<circle cx="{C}" cy="{C}" r="{R}" fill="{ring}"/>'
            f'<circle cx="{C}" cy="{C}" r="{r}" fill="{moon}"/>'
            f'<path d="{glint(bx, by)}" fill="{core}"/>'
            f'<circle cx="{bx:.3f}" cy="{by:.3f}" r="{BEAD}" fill="{core}"/>')

def svg(body, vb="0 0 32 32", w=None, h=None, extra=""):
    wh = f' width="{w}" height="{h}"' if w else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"{wh}>{extra}{body}</svg>\n'

def mark_glow(uid="g"):
    """Photographic mark: halo, soft ring, bead with starburst rays crossing the moon. viewBox -8 -8 48 48."""
    rays = []
    import random
    rnd = random.Random(8)
    for i in range(30):
        a = i * 12 + rnd.uniform(-4, 4)
        L = rnd.uniform(2.2, 6.0)
        if min(abs(((a + 180) % 360) - 180), abs((a % 360) - 180)) < 8: L = rnd.uniform(9.5, 12)   # long horizontal pair
        w = rnd.uniform(0.07, 0.16)
        ex, ey = bx + L * math.cos(math.radians(a)), by - L * math.sin(math.radians(a))
        nx, ny = -math.sin(math.radians(a)) * w, -math.cos(math.radians(a)) * w
        rays.append(f'<path d="M{bx+nx:.3f},{by+ny:.3f} L{ex:.3f},{ey:.3f} L{bx-nx:.3f},{by-ny:.3f}Z" fill="url(#{uid}ray)" opacity="{rnd.uniform(.6,1):.2f}"/>')
    defs = f'''<defs>
<radialGradient id="{uid}halo" cx="{C}" cy="{C}" r="22" gradientUnits="userSpaceOnUse">
 <stop offset=".46" stop-color="#FFF1C2" stop-opacity=".85"/><stop offset=".56" stop-color="#FFE14A" stop-opacity=".32"/>
 <stop offset=".74" stop-color="#8C7CFF" stop-opacity=".14"/><stop offset="1" stop-color="#8C7CFF" stop-opacity="0"/></radialGradient>
<radialGradient id="{uid}moon" cx="{C+DX}" cy="{C}" r="{r}" gradientUnits="userSpaceOnUse">
 <stop offset="0" stop-color="#121030"/><stop offset=".85" stop-color="#0A0920"/><stop offset="1" stop-color="#07061A"/></radialGradient>
<radialGradient id="{uid}bead" cx="{bx:.3f}" cy="{by:.3f}" r="3.6" gradientUnits="userSpaceOnUse">
 <stop offset="0" stop-color="#FFFFFF"/><stop offset=".22" stop-color="#FFF6D6"/><stop offset=".5" stop-color="#FFE14A" stop-opacity=".55"/><stop offset="1" stop-color="#FFE14A" stop-opacity="0"/></radialGradient>
<radialGradient id="{uid}ray" cx="{bx:.3f}" cy="{by:.3f}" r="11" gradientUnits="userSpaceOnUse">
 <stop offset="0" stop-color="#FFFBEA"/><stop offset=".45" stop-color="#FFE9A0" stop-opacity=".55"/><stop offset="1" stop-color="#FFE14A" stop-opacity="0"/></radialGradient>
<filter id="{uid}b1" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.1"/></filter>
<filter id="{uid}b0" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".28"/></filter>
<filter id="{uid}b2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".12"/></filter>
</defs>'''
    body = (f'<circle cx="{C}" cy="{C}" r="22" fill="url(#{uid}halo)"/>'
            f'<circle cx="{C}" cy="{C}" r="{R+0.3}" fill="#FFE7A6" filter="url(#{uid}b1)" opacity=".85"/>'
            f'<circle cx="{C}" cy="{C}" r="{R-0.6}" fill="#FFF8E6" filter="url(#{uid}b0)"/>'
            f'<circle cx="{C+DX}" cy="{C}" r="{r}" fill="url(#{uid}moon)" filter="url(#{uid}b2)"/>'
            f'<circle cx="{bx:.3f}" cy="{by:.3f}" r="3.6" fill="url(#{uid}bead)"/>'
            f'<g filter="url(#{uid}b2)">{"".join(rays)}</g>'
            f'<circle cx="{bx:.3f}" cy="{by:.3f}" r="1.25" fill="#FFFFFF" filter="url(#{uid}b2)"/>')
    return defs + body

# ---- wordmark: Figtree Medium, outlined ------------------------------------
def outline(text, weight=500, size=100.0, track=-0.02):
    tt = TTFont(os.path.join(FONTS, f'figtree-latin-{weight}-normal.woff2'))
    tt.flavor = None; buf = io.BytesIO(); tt.save(buf); data = buf.getvalue()
    tt = TTFont(io.BytesIO(data))
    upm = tt['head'].unitsPerEm; gs = tt.getGlyphSet()
    face = hb.Face(data); font = hb.Font(face); hbuf = hb.Buffer(); hbuf.add_str(text); hbuf.guess_segment_properties()
    hb.shape(font, hbuf, {"kern": True, "liga": True})
    s = size / upm; x = 0.0; paths = []
    order = tt.getGlyphOrder()
    for info, pos in zip(hbuf.glyph_infos, hbuf.glyph_positions):
        name = order[info.codepoint]
        pen = SVGPathPen(gs); tp = TransformPen(pen, (s, 0, 0, -s, x + pos.x_offset * s, 0))
        gs[name].draw(tp); paths.append(pen.getCommands())
        x += pos.x_advance * s + track * size
    cap = tt['OS/2'].sCapHeight * s
    return ' '.join(paths), x - track * size, cap

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    w = lambda n, s: open(os.path.join(OUT, n), 'w').write(s)
    # marks
    w('veilcast-mark-night.svg', svg(f'<rect width="32" height="32" rx="7.5" fill="{NIGHT}"/>' + mark_flat()))
    w('veilcast-mark-onlight.svg', svg(mark_flat(moon=NIGHT, core=GOLD)))           # transparent, for light grounds
    w('veilcast-mark-ondark.svg', svg(mark_flat(moon=NIGHT)))            # transparent, moon stays Night
    w('veilcast-mark-mono-lilac.svg', svg(mark_flat(moon=NIGHT, ring=LILAC, core=LILAC)))
    w('veilcast-mark-mono-night.svg', svg(mark_flat(moon=LILAC, ring=NIGHT, core=NIGHT)))
    w('veilcast-favicon.svg', svg(f'<rect width="32" height="32" rx="7.5" fill="{NIGHT}"/>' + mark_flat(small=True)))
    w('veilcast-mark-glow.svg', svg(f'<rect x="-8" y="-8" width="48" height="48" fill="{NIGHT}"/>' + mark_glow(), vb="-8 -8 48 48"))
    w('veilcast-mark-glow-transparent.svg', svg(mark_glow('t'), vb="-8 -8 48 48"))
    # wordmark lockups: eclipse diameter 22u, cap height = 0.5 x eclipse, gap = 1 ring-width-right x 3
    d, adv, cap = outline('Veilcast', 500, 100.0)
    sc = 11.0 / cap                     # cap height 11u
    tw = adv * sc
    gap = 6.0
    W = 32 + gap + tw + 2
    base = C + 11.0 / 2                 # optically centre caps on the eclipse centre
    for name, ground, ink in [('night', NIGHT, LILAC), ('lilac', LILAC, NIGHT)]:
        bg = f'<rect width="{W:.2f}" height="32" fill="{ground}"/>' if True else ''
        body = bg + mark_flat(moon=NIGHT, core=(CORE if name == 'night' else GOLD)) + f'<path transform="translate({32+gap-2:.3f},{base:.3f}) scale({sc:.5f})" d="{d}" fill="{ink}"/>'
        w(f'veilcast-lockup-{name}.svg', svg(body, vb=f"0 0 {W:.2f} 32"))
        w(f'veilcast-lockup-{name}-transparent.svg', svg(body.replace(bg, ''), vb=f"0 0 {W:.2f} 32"))
    w('veilcast-wordmark-lilac.svg', svg(f'<path transform="translate(0,{cap*1.0:.3f})" d="{d}" fill="{LILAC}"/>', vb=f"0 -2 {adv:.2f} {cap+4:.2f}"))
    w('veilcast-wordmark-night.svg', svg(f'<path transform="translate(0,{cap*1.0:.3f})" d="{d}" fill="{NIGHT}"/>', vb=f"0 -2 {adv:.2f} {cap+4:.2f}"))
    print('bead', round(bx, 3), round(by, 3), 'lockup W', round(W, 2), 'cap', round(cap, 2), 'textw', round(tw,2))
