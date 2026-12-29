import { useRef } from 'react';
import { Icon } from '../components/Icon';
import { useReveal } from '../lib/reveal';
import { Plate, StepEdge, type PlateName } from './Plate';
import { Head, SitePage } from './SiteChrome';
import { art, brandFile, marketFile } from './files';

/* /brand: the Cubra design page. Mirrors brand/BRAND.md and the brand kit (brand/cubra/index.html). Files are served
   from app/public/brand/ (copies of brand/cubra/), so nothing loads from a third party. */

const LOGOS: { f: string; name: string; note: string; light?: boolean; wide?: boolean; png?: string }[] = [
  { f: 'cubra-mark.svg', name: 'Mark', note: 'Frost ring, faceted star', png: 'cubra-mark-1024.png' },
  { f: 'cubra-lockup-midnight-transparent.svg', name: 'Lockup', note: 'Mark and wordmark', wide: true, png: 'cubra-lockup-midnight-1638.png' },
  { f: 'cubra-wordmark.svg', name: 'Wordmark', note: 'Figtree Regular, +2% tracking', wide: true },
  { f: 'cubra-lockup-light-transparent.svg', name: 'Lockup on light', note: 'For white grounds', light: true, wide: true },
  { f: 'cubra-app-icon.svg', name: 'App icon', note: 'Rounded square on Midnight', png: 'cubra-app-icon-1024.png' },
  { f: 'cubra-mark-mono-white.svg', name: 'One colour', note: 'Stamps, partner lists' },
];

const COLOURS: [string, string, string][] = [
  ['Midnight', '#05070D', 'Page ground'],
  ['Step 1', '#0B1020', 'Cards'],
  ['Step 2', '#11182D', 'Raised surfaces'],
  ['Step 3', '#18213C', 'Inputs, chips'],
  ['Line', '#1E2945', 'Hairlines, borders'],
  ['Steel', '#8792AE', 'Secondary text'],
  ['Frost', '#EEF2FA', 'Text, the logo ring'],
  ['Star gold', '#F6B414', 'The star, the main action, a win'],
  ['Facet', '#F39C08', 'Deep star facets, pressed gold'],
  ['Ice', '#8EC5FF', 'Sealed values only'],
  ['Yes', '#3FD28B', 'The Yes side, profit'],
  ['No', '#F2615E', 'The No side, loss'],
];

const PLATES: [PlateName, number, number, string][] = [
  ['globe', 1800, 907, 'The globe: a prediction, sealed under glass'],
  ['envelope', 900, 609, 'The envelope: a sealed bet'],
  ['urns', 1200, 819, 'The urns: two pools, never opened'],
  ['key', 1200, 655, 'The key: yours alone'],
  ['lock', 820, 969, 'The lock: encryption'],
  ['scales', 900, 662, 'The scales: settlement'],
  ['coin', 900, 1032, 'The coins: cUSDC'],
  ['eye', 1300, 660, 'The eye: verify it yourself'],
];

const CATEGORIES = ['crypto-0', 'politics-0', 'sports-1', 'economy-1', 'culture-0', 'science-0', 'tech-2', 'weather-0', 'community-0', 'crypto-1', 'sports-2', 'science-2'];

const FILES: [string, string][] = [
  ['cubra-mark.svg', 'Mark, SVG'],
  ['cubra-mark-1024.png', 'Mark, PNG 1024'],
  ['cubra-mark-flat.svg', 'Mark, flat gold star, SVG'],
  ['cubra-mark-small.svg', 'Mark for 32 px and under, SVG'],
  ['cubra-mark-mono-white.svg', 'Mark, all white, SVG'],
  ['cubra-mark-mono-black.svg', 'Mark, all black, SVG'],
  ['cubra-wordmark.svg', 'Wordmark, SVG'],
  ['cubra-lockup-midnight.svg', 'Lockup on Midnight, SVG'],
  ['cubra-lockup-midnight-transparent.svg', 'Lockup for dark grounds, transparent, SVG'],
  ['cubra-lockup-midnight-1638.png', 'Lockup on Midnight, PNG 1638'],
  ['cubra-lockup-light.svg', 'Lockup on light, SVG'],
  ['cubra-lockup-light-transparent.svg', 'Lockup for light grounds, transparent, SVG'],
  ['cubra-lockup-dark.svg', 'Lockup on black, SVG'],
  ['cubra-app-icon.svg', 'App icon, SVG'],
  ['cubra-app-icon-1024.png', 'App icon, PNG 1024'],
  ['eclipse-rendered-midnight.jpg', 'Rendered eclipse, Midnight grade, JPG'],
  ['field-hero.jpg', 'Field, 16:9, JPG'],
  ['field-square.jpg', 'Field, square, JPG'],
  ['Figtree-OFL.txt', 'Figtree licence (SIL OFL)'],
  ['GeistMono-OFL.txt', 'Geist Mono licence (SIL OFL)'],
];

const ext = (f: string) => f.split('.').pop()?.toUpperCase();

export default function BrandPage() {
  const ref = useRef<HTMLDivElement>(null);
  useReveal(ref);
  return (
    <SitePage className="s-brand">
      <div ref={ref}>
        <section className="b-hero" aria-labelledby="b-h">
          <div className="b-hero-art" aria-hidden="true">
            <img src={brandFile('cubra-mark.svg')} alt="" width={960} height={960} />
          </div>
          <div className="wrap">
            <p className="s-label">Design</p>
            <h1 id="b-h">
              Covered, <span className="dim">not gone.</span>
            </h1>
            <p className="s-lead">
              A ring of light and one star. The moon covers the sun and only its edge still shows; the star flares where the light breaks through. Your position stays
              covered, and the one thing that gets through is the result.
            </p>
            <nav className="b-jump" aria-label="On this page">
              {[
                ['#logo', 'Logo'],
                ['#colour', 'Colour'],
                ['#type', 'Type'],
                ['#imagery', 'Imagery'],
                ['#motion', 'Motion'],
                ['#voice', 'Voice'],
                ['#files', 'Files'],
              ].map(([h, l]) => (
                <a key={h} href={h}>
                  {l}
                </a>
              ))}
            </nav>
          </div>
        </section>

        <section className="b-sec" id="logo" aria-labelledby="b-logo">
          <div className="wrap">
            <Head id="b-logo" label="01 Logo" title="The mark, the wordmark, the lockups." lead="Gold star, frost or white ring, always. The outer edge is one exact circle." />
            <div className="b-grid">
              {LOGOS.map((l) => (
                <figure key={l.f} className="b-tile fx-reveal">
                  <div className={`b-stage${l.light ? ' light' : ''}${l.wide ? ' wide' : ''}`}>
                    <img src={brandFile(l.f)} alt={`Cubra ${l.name.toLowerCase()}`} loading="lazy" />
                  </div>
                  <figcaption className="b-cap">
                    <span>
                      {l.name}
                      <br />
                      <small>{l.note}</small>
                    </span>
                    <span className="b-dl">
                      <a href={brandFile(l.f)} download aria-label={`Download ${l.name}, SVG`}>
                        SVG
                      </a>
                      {l.png && (
                        <a href={brandFile(l.png)} download aria-label={`Download ${l.name}, PNG`}>
                          PNG
                        </a>
                      )}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
            <div className="b-grid two" style={{ marginTop: 16 }}>
              <figure className="b-tile fx-reveal">
                <div className="b-space">
                  <div className="box">
                    <img src={brandFile('cubra-mark.svg')} alt="The mark with its clear space marked" />
                  </div>
                </div>
                <figcaption className="b-cap">
                  <span>
                    Clear space
                    <br />
                    <small>One short star arm on every side</small>
                  </span>
                </figcaption>
              </figure>
              <figure className="b-tile fx-reveal">
                <div className="b-min">
                  {[64, 32, 24, 16].map((s) => (
                    <span key={s}>
                      <img src={brandFile(s > 32 ? 'cubra-mark.svg' : 'cubra-mark-small.svg')} alt="" width={s} height={s} />
                      {s} px
                    </span>
                  ))}
                </div>
                <figcaption className="b-cap">
                  <span>
                    Minimum size
                    <br />
                    <small>16 px. At 32 px and under, use the small cut</small>
                  </span>
                </figcaption>
              </figure>
            </div>
            <div className="b-dos fx-reveal">
              <div>
                <h3>
                  <Icon name="check" />
                  Do
                </h3>
                <ul>
                  <li>Keep the ring frost or white and the star gold.</li>
                  <li>Give the mark its clear space, and use the small cut at 32 px and under.</li>
                  <li>Put the mark on Midnight or a step, or the light lockup on white.</li>
                </ul>
              </div>
              <div>
                <h3>
                  <Icon name="x" />
                  Don’t
                </h3>
                <ul>
                  <li>Recolour the ring or the star, or add gradients to them.</li>
                  <li>Move the star off its place at 45°, or rotate the mark.</li>
                  <li>Stretch, outline or put the mark on a busy photo.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="b-sec" id="colour" aria-labelledby="b-col">
          <div className="wrap">
            <Head
              id="b-col"
              label="02 Colour"
              title="Midnight."
              lead="Blue-black grounds that step up one tone at a time. Star gold is the one warm thing on screen. Ice means sealed and nothing else."
            />
            <div className="b-sw">
              {COLOURS.map(([n, hex, use]) => (
                <div key={n} className="fx-reveal">
                  <i style={{ background: hex, boxShadow: n === 'Midnight' ? 'inset 0 -1px 0 var(--line)' : undefined }} />
                  <p>
                    {n}
                    <small>{hex}</small>
                    <em>{use}</em>
                  </p>
                </div>
              ))}
            </div>
            <div className="b-dos fx-reveal">
              <div>
                <h3>
                  <Icon name="check" />
                  Do
                </h3>
                <ul>
                  <li>Use ice for a sealed dot, a Sealed badge, a hidden amount or a ciphertext handle.</li>
                  <li>Make one gold pill the loudest thing on screen: the main action.</li>
                  <li>Write Yes and No as words beside their green and red.</li>
                </ul>
              </div>
              <div>
                <h3>
                  <Icon name="x" />
                  Don’t
                </h3>
                <ul>
                  <li>Use ice for links, charts or decoration.</li>
                  <li>Fill panels or headlines with gold.</li>
                  <li>Use green or red for anything but the two sides and profit or loss.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="b-sec s-paper" id="type" aria-labelledby="b-type">
          <StepEdge />
          <div className="wrap">
            <Head id="b-type" label="03 Type" title="Figtree, light and quiet." lead="One family in three weights, and Geist Mono for ciphertext and addresses. Both under the SIL Open Font License." />
            <div className="b-type">
              <div className="fx-reveal">
                <p className="aa">Aa</p>
                <p style={{ marginTop: 12, fontSize: 22, fontWeight: 300 }}>Predict in private.</p>
                <ul>
                  <li>
                    <b style={{ fontWeight: 300 }}>Light 300</b> Display, amounts
                  </li>
                  <li>
                    <b>Regular 400</b> Body, titles, wordmark
                  </li>
                  <li>
                    <b style={{ fontWeight: 500 }}>Medium 500</b> Labels, buttons
                  </li>
                </ul>
              </div>
              <div className="fx-reveal">
                <p className="aa mono">0x</p>
                <p className="mono" style={{ marginTop: 18, fontSize: 15 }}>
                  0x5e1a…9c0f
                </p>
                <ul>
                  <li>
                    <b>Geist Mono 400</b> Ciphertext handles, addresses
                  </li>
                  <li>
                    <b>Never</b> An amount or a heading
                  </li>
                  <li>
                    <b>Sentence case</b> Headlines, buttons, labels
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <StepEdge foot />
        </section>

        <section className="b-sec" id="imagery" aria-labelledby="b-img">
          <div className="wrap">
            <Head
              id="b-img"
              label="04 Imagery"
              title="Engraved, then sealed."
              lead="Every plate is an original 3D scene cut into lines, like a banknote. Each has a sealed twin, scrambled and redacted. Show it sealed; let it sharpen on hover. One large plate per view, bleeding off an edge, never behind body text."
            />
            <div className="b-grid two" style={{ marginBottom: 16 }}>
              <figure className="b-tile fx-reveal">
                <img src={brandFile('field-hero.jpg')} alt="The stepped block field in Midnight" loading="lazy" style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />
                <figcaption className="b-cap">
                  <span>
                    The field
                    <br />
                    <small>Stepped tiles, lit cold. Type sits in the sky.</small>
                  </span>
                </figcaption>
              </figure>
              <figure className="b-tile fx-reveal">
                <img src={brandFile('eclipse-rendered-midnight.jpg')} alt="A rendered total eclipse, graded to Midnight" loading="lazy" style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />
                <figcaption className="b-cap">
                  <span>
                    The eclipse
                    <br />
                    <small>Rendered, ours to use. One per view.</small>
                  </span>
                </figcaption>
              </figure>
            </div>
            <div className="b-art">
              {PLATES.map(([n, w, h, cap]) => (
                <figure key={n} className="fx-host fx-reveal">
                  <div className="b-art-img" aria-hidden="true">
                    <Plate name={n} w={w} h={h} />
                  </div>
                  <figcaption>
                    {cap}
                    <a href={art(`${n}.webp`)} download aria-label={`Download ${n}, WebP`}>
                      {n}.webp
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
            <div className="b-cats" aria-hidden="true">
              {CATEGORIES.map((c) => (
                <div key={c} className="fx-host fx-reveal">
                  <span className="fx-plate">
                    <img src={marketFile(`art-${c}.webp`)} alt="" loading="lazy" decoding="async" width={832} height={468} />
                    <img className="sl" src={marketFile(`art-${c}-sealed.webp`)} alt="" loading="lazy" decoding="async" width={832} height={468} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="b-sec" id="motion" aria-labelledby="b-mo">
          <div className="wrap">
            <Head id="b-mo" label="05 Motion" title="Slow and exact." lead="Everything moves on one ease, with no bounce and no spin. Under reduced motion, nothing moves." />
            <div className="b-motion">
              {[
                ['160 ms', 'Hover, press, toggle.'],
                ['640 ms', 'Unseal a plate on hover: three jumps, then sharp. Never on a loop.'],
                ['700 ms', 'The glitch on a sealed chip: once per hover, never looping.'],
                ['2.8 s', 'The shimmer across a redaction bar. Slow enough to never flash.'],
              ].map(([t, d]) => (
                <div key={t} className="fx-reveal">
                  <b>{t}</b>
                  <p>{d}</p>
                </div>
              ))}
            </div>
            <div className="b-fx fx-host fx-reveal">
              <span className="s-seal fx-glitch">
                <Icon name="lock" />
                Sealed
              </span>
              <i className="fx-redact" style={{ width: 96 }} aria-hidden="true" />
              <span>Hover this row to see the glitch. Ease out: cubic-bezier(.2, .7, .2, 1).</span>
            </div>
          </div>
        </section>

        <section className="b-sec" id="voice" aria-labelledby="b-vo">
          <div className="wrap">
            <Head id="b-vo" label="06 Voice" title="Plain, specific, calm." lead="Sentence case everywhere. No em dashes: use a comma, a colon or a full stop. No hype, no exclamation marks, no emoji." />
            <div className="b-voice">
              {[
                ['Plain', 'Name things by what people recognise.', 'Your amount is sealed.'],
                ['Specific', 'Real limits, real names, real times.', 'Settles when the oracle reports.'],
                ['Calm', 'Say what happens, then stop.', 'Only your key opens it.'],
              ].map(([h, p, q]) => (
                <div key={h} className="fx-reveal">
                  <h3>{h}</h3>
                  <p>{p}</p>
                  <q>{q}</q>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="b-sec" id="files" aria-labelledby="b-fi">
          <div className="wrap">
            <Head id="b-fi" label="07 Files" title="Download the files." lead="SVG and PNG logos, the field and the eclipse." />
            <div className="b-files fx-reveal">
              {FILES.map(([f, l]) => (
                <a key={f} href={brandFile(f)} download>
                  {l}
                  <small>{ext(f)}</small>
                </a>
              ))}
            </div>
          </div>
        </section>
      </div>
    </SitePage>
  );
}
