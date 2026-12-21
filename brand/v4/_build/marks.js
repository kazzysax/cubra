// Veilcast logo options, all built from circles on a 48-unit grid (centre 24,24).
// Shared by the options page (browser) and the exporter (node).
(function (g) {
  const NIGHT = '#08071A', GOLD = '#FFE14A', CORE = '#FFF6D6', LILAC = '#F4F2FF';
  const rad = (d) => d * Math.PI / 180;
  const at = (r, a, c = 24) => [c + r * Math.cos(rad(a)), c - r * Math.sin(rad(a))];
  const f = (n) => +n.toFixed(3);
  let uid = 0;

  // themes: 'dark' (on night), 'light' (on lilac), 'mono' (one ink colour)
  function pal(theme, ink) {
    if (theme === 'mono') return { light: ink, bead: ink, moon: 'none', ground: null };
    if (theme === 'light') return { light: GOLD, bead: GOLD, moon: NIGHT, ground: LILAC };
    return { light: GOLD, bead: CORE, moon: NIGHT, ground: NIGHT };
  }

  const OPTIONS = {
    // A: a bold corona ring with the bead set into it, cut free by a clean gap
    ring: {
      name: 'Diamond ring',
      line: 'A bold corona ring with the bead set into it like a stone, cut free by a clean gap. Two shapes, nothing else.',
      geo: { R: 18, w: 4.6, a: 40, br: 4.8, gap: 1.6 },
      draw(t = 'dark', ink) {
        const { R, w, a, br, gap } = this.geo, p = pal(t, ink), id = 'm' + (uid++);
        const [bx, by] = at(R - w / 2, a);
        return `<mask id="${id}"><rect width="48" height="48" fill="#fff"/><circle cx="${f(bx)}" cy="${f(by)}" r="${br + gap}" fill="#000"/></mask>`
          + (p.moon !== 'none' && t === 'light' ? `<circle cx="24" cy="24" r="${R - w}" fill="${p.moon}" mask="url(#${id})"/>` : '')
          + `<path fill-rule="evenodd" d="M${24 - R},24a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0ZM${24 - R + w},24a${R - w},${R - w} 0 1,1 ${2 * (R - w)},0a${R - w},${R - w} 0 1,1 ${-2 * (R - w)},0Z" fill="${p.light}" mask="url(#${id})"/>`
          + `<circle cx="${f(bx)}" cy="${f(by)}" r="${br}" fill="${p.bead}"/>`;
      },
      dims: (G) => [
        ['ring', `R ${G.R}, weight ${G.w}`], ['bead', `${G.br} on the ring line at ${G.a}°`], ['gap', `${G.gap} all round the bead`],
      ],
    },
    // B: one continuous shape; the corona swells on the right where the sun returns, ending in the bead
    swell: {
      name: 'Returning light',
      line: 'One clean shape: the corona is a hairline on the left and swells to the right, where the sun comes back as a bead of light inside it.',
      geo: { R: 18, r: 15, dx: -2.2, dy: 0.31, a: 8, br: 2.4 },
      draw(t = 'dark', ink) {
        const { R, r, dx, dy, a, br } = this.geo, p = pal(t, ink), id = 'm' + (uid++);
        const mx = 24 + dx, my = 24 + dy;
        // the bead sits in the middle of the thickest part of the corona
        const thick = R - (r + dx * Math.cos(rad(a)) * -1);
        const [bx, by] = at(R - (R - (r - Math.hypot(dx, dy))) / 2, a);
        return `<mask id="${id}"><rect width="48" height="48" fill="#fff"/><circle cx="${mx}" cy="${my}" r="${r}" fill="#000"/>${t === 'dark' ? '' : `<circle cx="${f(bx)}" cy="${f(by)}" r="${br}" fill="#000"/>`}</mask>`
          + (t === 'light' ? `<circle cx="${mx}" cy="${my}" r="${r}" fill="${p.moon}"/>` : '')
          + `<circle cx="24" cy="24" r="${R}" fill="${p.light}" mask="url(#${id})"/>`
          + (t === 'dark' ? `<circle cx="${f(bx)}" cy="${f(by)}" r="${br}" fill="${CORE}"/>` : '');
      },
      dims: (G) => [
        ['sun', `R ${G.R}`], ['moon', `r ${G.r}, set ${Math.abs(G.dx)} left`], ['corona', '0.8 on the left, 5.2 on the right'], ['bead', `${G.br} inside the corona at ${G.a}°`],
      ],
    },
    // C: Gloam-style solid tile: the tile is the light, the moon a dark disc, the bead breaking its edge
    tile: {
      name: 'Eclipse tile',
      line: 'The tile is the light. The moon is a dark disc inside it, and the bead breaks through its edge. Built for app icons first.',
      geo: { rx: 12, mr: 14.5, mx: 22.6, my: 24.6, a: 8, br: 3.6, gap: 1.3 },
      tileOnly: true,
      draw(t = 'dark', ink) {
        const { rx, mr, mx, my, a, br, gap } = this.geo;
        const tile = t === 'mono' ? ink : GOLD, moon = t === 'mono' ? (ink === NIGHT ? LILAC : NIGHT) : NIGHT, bead = t === 'mono' ? tile : CORE;
        const bx = mx + mr * Math.cos(rad(a)), by = my - mr * Math.sin(rad(a));
        return `<rect width="48" height="48" rx="${rx}" fill="${tile}"/><circle cx="${mx}" cy="${my}" r="${mr}" fill="${moon}"/>`
          + `<circle cx="${f(bx)}" cy="${f(by)}" r="${br + gap}" fill="${moon}"/><circle cx="${f(bx)}" cy="${f(by)}" r="${br}" fill="${bead}"/>`;
      },
      dims: (G) => [
        ['tile', `48, corner ${G.rx}`], ['moon', `r ${G.mr}`], ['bead', `${G.br} on the moon's edge at ${G.a}°, gap ${G.gap}`],
      ],
    },
    // D: corona in three steps that thin outward, echoing the stepped field
    steps: {
      name: 'Stepped corona',
      line: 'The corona in two steps, a heavy ring and a thin one, the same stair rhythm as our tile field. The bead sits on the first ring.',
      geo: { r0: 12, rings: [[12, 16.2], [18.2, 19.8]], a: 8, br: 4, gap: 1.5 },
      draw(t = 'dark', ink) {
        const { rings, a, br, gap } = this.geo, p = pal(t, ink), id = 'm' + (uid++);
        const [bx, by] = at((rings[0][0] + rings[0][1]) / 2, a);
        const ann = (r1, r2) => `<path fill-rule="evenodd" d="M${24 - r2},24a${r2},${r2} 0 1,0 ${2 * r2},0a${r2},${r2} 0 1,0 ${-2 * r2},0ZM${24 - r1},24a${r1},${r1} 0 1,1 ${2 * r1},0a${r1},${r1} 0 1,1 ${-2 * r1},0Z"/>`;
        return `<mask id="${id}"><rect width="48" height="48" fill="#fff"/><circle cx="${f(bx)}" cy="${f(by)}" r="${br + gap}" fill="#000"/></mask>`
          + (t === 'light' ? `<circle cx="24" cy="24" r="${rings[0][0]}" fill="${p.moon}"/>` : '')
          + `<g fill="${p.light}" mask="url(#${id})">${rings.map(([a1, a2]) => ann(a1, a2)).join('')}</g>`
          + `<circle cx="${f(bx)}" cy="${f(by)}" r="${br}" fill="${p.bead}"/>`;
      },
      dims: (G) => [
        ['rings', G.rings.map(([a, b]) => f(b - a)).join(', ') + ' thick'], ['gap', '2.0 between rings'], ['bead', `${G.br} at ${G.a}°, gap ${G.gap}`],
      ],
    },
  };

  const svg = (body, size, vb = '0 0 48 48') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"${size ? ` width="${size}" height="${size}"` : ''}>${body}</svg>`;

  // app icon: the mark on a night tile (the tile option is its own icon)
  function icon(k, size) {
    const o = OPTIONS[k];
    if (o.tileOnly) return svg(o.draw('dark'), size);
    return svg(`<rect width="48" height="48" rx="11" fill="${NIGHT}"/><g transform="translate(24 24) scale(.8) translate(-24 -24)">${o.draw('dark')}</g>`, size);
  }

  // lockup: mark + Figtree Medium wordmark (outlined). Cap height = 0.42 of the mark, gap = 0.3 of the mark.
  function lockup(k, theme, WM) {
    const o = OPTIONS[k], ink = theme === 'light' ? NIGHT : LILAC, capH = 48 * 0.42, sc = capH / 70, gap = 48 * 0.3;
    const tw = 344.4 * sc, W = 48 + gap + tw + 1;
    const ground = theme === 'light' ? LILAC : NIGHT;
    return { W, svg: (withGround) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} 48">${withGround ? `<rect width="${f(W)}" height="48" fill="${ground}"/>` : ''}${o.draw(theme)}<path transform="translate(${f(48 + gap)} ${f(24 + capH / 2)}) scale(${f(sc)})" d="${WM.d}" fill="${ink}"/></svg>` };
  }

  g.MARKS = { OPTIONS, svg, icon, lockup, NIGHT, GOLD, CORE, LILAC };
})(typeof window !== 'undefined' ? window : globalThis);
