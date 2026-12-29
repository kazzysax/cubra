import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { categoryIcon } from '../components/icons';
import { useReveal } from '../lib/reveal';
import eclipse from '../assets/cubra-mark.svg';
import { Caption, Plate, StepEdge, type PlateName } from './Plate';
import { Head, SitePage } from './SiteChrome';
import { art, marketFile } from './files';
import { LIVE_MARKETS } from './liveMarkets';

/*
 * The landing page at /. Every privacy claim here comes from docs/CONFIDENTIALITY.md §3 and §4 (Phase 1, what runs
 * today). Demo content is labelled. No numbers are invented: no TVL, user counts, prices or charts of real markets.
 */

/** The star is the light of the scene: long beams and a hot core over the vector star (vector too, so always sharp). */
function StarLight() {
  const beam = (deg: number, len: number, w: number, o: number) => (
    <path key={deg} transform={`rotate(${deg})`} opacity={o} d={`M0 ${-w}Q${len * 0.12} ${-w * 0.35} ${len} 0Q${len * 0.12} ${w * 0.35} 0 ${w}Z`} />
  );
  return (
    <svg className="s-starlight" viewBox="-100 -100 200 200">
      <defs>
        <radialGradient id="sl-b" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="98">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".16" stopColor="#FFF3CF" stopOpacity=".95" />
          <stop offset=".45" stopColor="#FFD35C" stopOpacity=".42" />
          <stop offset="1" stopColor="#F6B414" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sl-c" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="26">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".2" stopColor="#FFFBEB" stopOpacity=".96" />
          <stop offset=".45" stopColor="#FFE28A" stopOpacity=".5" />
          <stop offset="1" stopColor="#F6B414" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g fill="url(#sl-b)">
        {[0, 90, 180, 270].map((d) => beam(d, 98, 2.6, 1))}
        {[45, 135, 225, 315].map((d) => beam(d, 52, 2, 0.8))}
        {[22, 68, 112, 158, 202, 248, 292, 338].map((d) => beam(d, 34, 1.3, 0.45))}
      </g>
      <circle r="26" fill="url(#sl-c)" />
    </svg>
  );
}

function Hero() {
  return (
    <section className="s-hero" aria-labelledby="h-hero">
      <div className="wrap s-hero-copy">
        <p className="s-label">Private prediction markets on BNB Chain</p>
        <h1 id="h-hero">Predict in private.</h1>
        <p className="s-hero-sub">
          Your stake, your balance and your payout stay encrypted with Zama FHE. Your side stays hidden unless you choose to show it.
        </p>
        <div className="s-cta">
          <Link to="/markets" className="s-btn s-btn-frost">
            Launch app
          </Link>
          <Link to="/#how" className="s-btn s-btn-ghost">
            How it works
          </Link>
        </div>
      </div>
      <div className="s-stage" aria-hidden="true">
        <div className="s-stage-fig fx-host">
          <Plate name="globe" w={1800} h={907} eager />
          <i className="s-lit-plate" style={{ maskImage: `url(${art('globe.webp')})`, WebkitMaskImage: `url(${art('globe.webp')})` }} />
          <i className="s-halo" />
          <img className="s-stage-ring" src={eclipse} alt="" width={900} height={900} />
          <StarLight />
          <code className="s-stage-bar">0x8f3a…c21d</code>
        </div>
        <Caption className="s-stage-l" k="Your side" v="Hidden by default" />
        <Caption className="s-stage-r" k="Your stake" v="Sealed in your browser" />
      </div>
    </section>
  );
}

function BuiltWith() {
  return (
    <section className="s-built" aria-labelledby="h-built">
      <div className="wrap s-built-in fx-reveal">
        <h2 id="h-built" className="s-label">
          Built with
        </h2>
        <ul>
          <li>Zama FHE</li>
          <li>BNB Chain</li>
          <li>OpenZeppelin</li>
        </ul>
        <p className="s-note">Tools we build on. No endorsement implied.</p>
      </div>
    </section>
  );
}

const EXHIBITS: { img: PlateName; w: number; h: number; k: string; v: string; body: string }[] = [
  { img: 'envelope', w: 900, h: 607, k: 'Your bet', v: 'Sealed before it is sent', body: 'Your stake is encrypted in your browser. What reaches the chain is a ciphertext, not a number.' },
  { img: 'urns', w: 1200, h: 817, k: 'The pools', v: 'Never shown to anyone', body: 'Not to you, not to us, not even after the result. Payouts are worked out on encrypted totals.' },
  { img: 'key', w: 1200, h: 654, k: 'Your key', v: 'The only one that opens it', body: 'Your stake, balance and payout open for you alone. The team, the oracle and the keeper hold no decryption rights.' },
];

/** One large object per view, bleeding off alternate edges, each with a ruled caption. */
function Exhibits() {
  return (
    <section className="s-exs" aria-labelledby="h-ex">
      <div className="wrap">
        <Head id="h-ex" label="What stays sealed" title="The parts worth hiding," dim="hidden." />
      </div>
      {EXHIBITS.map((e, i) => (
        <div key={e.img} className={`s-ex ${i % 2 ? 'left' : 'right'} x-${e.img} fx-host fx-reveal`}>
          <div className="s-ex-img" aria-hidden="true">
            <Plate name={e.img} w={e.w} h={e.h} />
          </div>
          <Caption k={e.k} v={e.v} head>
            {e.body}
          </Caption>
        </div>
      ))}
    </section>
  );
}

/**
 * What the public really sees of a sealed value: a ciphertext handle (Geist Mono, ice), not a blurred copy of the value
 * (CRITIQUE-02 M8). The handles are sample strings, like the rest of the demo.
 */
function Handle({ h, label }: { h: string; label: string }) {
  return (
    <span className="s-handle" aria-label={`${label}: sealed, ciphertext handle ${h}`}>
      <code aria-hidden="true">{h}</code>
    </span>
  );
}

/** Sample ciphertext for the illustration: what a pool looks like from outside. */
const CIPHER =
  '8f3a c21d 04be 77e9 1f60 b2d8 5ac3 e914 6d0f 93b7 2e41 f08c a57d 1b96 c3e2 480a 9df5 62b1 0e7c d834 f1a6 3c59 87eb 20d4 be63 5f18 a9c0 74e2 16fd 8b3a c705 e29f 41d6 0ab8 f37c 952e 6b04 d1e8 3fa9 7c52 08db e4b6 519f 2ac7 86f0 bd13 4e7a 90c5 1f8e a362 dc09 57b4 fe21 08a3 6cd7 b95e 3410 e7fc 82a6 1d4b';

function SealChip() {
  return (
    <span className="s-seal fx-glitch">
      <Icon name="lock" />
      Sealed
    </span>
  );
}

function PublicVsSealed() {
  return (
    <section className="s-sec" aria-labelledby="h-vs">
      <div className="wrap">
        <Head
          id="h-vs"
          label="Public versus sealed"
          title="On a public market, every bet is a signal."
          dim="Here, it is a sealed envelope."
          lead="The same market, twice. First, how a public order book shows a large bet. Then, what Cubra puts on chain."
        />
        <div className="s-vs">
          <article className="s-vs-card vs-pub fx-reveal" aria-label="A public market">
            <header>
              <span className="s-chip">Public market</span>
              <span className="s-demo">Illustration</span>
            </header>
            <p className="s-vs-q">Will the Fed leave rates unchanged in January?</p>
            <div className="s-vs-jump" aria-label="Yes price jumps from 54 to 77 percent after one bet">
              <svg viewBox="0 0 300 90" aria-hidden="true" preserveAspectRatio="none">
                <polyline points="0,58 40,56 80,60 120,55 160,57 190,56 200,22 240,20 300,18" fill="none" strokeWidth="2" />
              </svg>
              <span className="s-vs-pct">
                <small>Yes</small> 77%
              </span>
            </div>
            <ul className="s-vs-feed">
              <li>
                <span className="mono">0x9c41…e07a</span> bought <b className="yes">Yes</b> for <b>$480,000</b>
              </li>
              <li className="s-steel">Copy traders follow the wallet within minutes</li>
              <li className="s-steel">Market makers move against it</li>
            </ul>
          </article>
          <article className="s-vs-card vs-seal fx-host fx-reveal" aria-label="The same market on Cubra">
            <header>
              <span className="s-chip">On Cubra</span>
              <span className="s-demo">Illustration</span>
            </header>
            <p className="s-vs-q">Will the Fed leave rates unchanged in January?</p>
            <div className="s-vs-well" role="img" aria-label="Yes and No pools: sealed">
              <code aria-hidden="true">{CIPHER}</code>
              <SealChip />
            </div>
            <ul className="s-vs-feed">
              <li>
                <span className="mono">0x9c41…e07a</span> placed a bet
              </li>
              <li>
                Side and stake <Handle h="0x8f3a…c21d" label="Side and stake" />
              </li>
              <li className="s-steel">No price moves, because no pool size is ever shown</li>
            </ul>
          </article>
        </div>
        <p className="s-foot-note fx-reveal">
          Honest about today: that a wallet bet in a market is public on Cubra. Its side, unless shown, and its size are not.
        </p>
      </div>
    </section>
  );
}

function Demo() {
  const [view, setView] = useState<'me' | 'public'>('me');
  const [shown, setShown] = useState(false);
  const pub = view === 'public';
  const rows: [string, ReactNode, ReactNode][] = [
    ['Wallet', <span className="mono">0x4f2e…a9c1</span>, <span className="mono">0x4f2e…a9c1</span>],
    ['Side', <b className="yes">Yes</b>, shown ? <b className="yes">Yes</b> : <Handle h="0x2b7e…41f0" label="Side" />],
    ['Stake', '250.00 cUSDC', <Handle h="0x8f3a…c21d" label="Stake" />],
    ['Cubra balance', '1,240.00 cUSDC', <Handle h="0x61d0…9ae4" label="Cubra balance" />],
    ['Yes and No pools', <span className="s-steel">Sealed for you too</span>, <span className="s-redact-row" aria-label="Sealed pools">
      <i className="fx-redact" /> <i className="fx-redact" />
    </span>],
  ];
  return (
    <section className="s-sec s-paper s-lit" aria-labelledby="h-demo">
      <StepEdge />
      <div className="wrap">
        <Head
          center
          id="h-demo"
          label="Try it"
          title="What you see."
          dim="What the public sees."
          lead="One bet, two views. Flip between them, and choose whether to show your side."
        />
        <div className="s-demo-panel fx-reveal">
          <div className="s-demo-bar">
            <div className="s-seg" role="group" aria-label="View">
              <button type="button" aria-pressed={!pub} onClick={() => setView('me')}>
                <Icon name="eye" />
                What you see
              </button>
              <button type="button" aria-pressed={pub} onClick={() => setView('public')}>
                <Icon name="globe" />
                What the public sees
              </button>
            </div>
            <label className="s-switch">
              <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
              <span aria-hidden="true" />
              Show my side
            </label>
          </div>
          <div className="s-demo-body" aria-live="polite">
            <p className="s-demo-q">
              <span className="s-demo">Illustration</span> Will the Fed leave rates unchanged in January?
            </p>
            <dl className={pub ? 's-rows pub' : 's-rows'}>
              {rows.map(([k, me, them]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{pub ? them : me}</dd>
                </div>
              ))}
            </dl>
            <p className="s-steel s-demo-foot">
              {pub
                ? shown
                  ? 'You chose to show your side, so it is public for this bet. Your stake and balance stay sealed.'
                  : 'Hidden is the default: your bet adds to both pools, an encrypted zero to one of them, so nobody can tell your side.'
                : 'Only your key opens these values. The pools stay sealed for everyone, you included.'}
            </p>
          </div>
        </div>
      </div>
      <StepEdge foot />
    </section>
  );
}

const STEPS: { icon: IconName; title: string; body: string; img: PlateName; w: number; h: number }[] = [
  {
    icon: 'shield',
    title: 'Shield',
    body: 'Turn USDC into cUSDC, an encrypted token, and deposit it. The shield amount is public, as USDC always is. Your balance after it is sealed.',
    img: 'coin',
    w: 900,
    h: 1032,
  },
  {
    icon: 'lock',
    title: 'Bet sealed',
    body: 'Your stake is encrypted in your browser before it is sent. Your side is hidden by default. A bet that would overdraw becomes an encrypted zero, never an error.',
    img: 'lock',
    w: 820,
    h: 967,
  },
  {
    icon: 'scale',
    title: 'Settle on encrypted data',
    body: 'Payouts are computed on encrypted values, so the pools never need decrypting. Nobody sees a pool size, not even after the result.',
    img: 'scales',
    w: 900,
    h: 660,
  },
  {
    icon: 'key',
    title: 'Claim',
    body: 'The keeper claims for every bettor, winners and losers alike, so a claim doesn’t mark a winner. Claim before it does and you can stand out. Only you can open your payout.',
    img: 'unlock',
    w: 820,
    h: 1130,
  },
];

function How() {
  return (
    <section className="s-sec" id="how" aria-labelledby="h-how">
      <div className="wrap">
        <Head
          id="h-how"
          label="How it works"
          title="Four steps,"
          dim="sealed once you’re in."
          lead="Your amounts are encrypted before they leave your browser and stay encrypted through settlement. Only your key opens them."
        />
        <ol className="s-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="s-step fx-host fx-reveal" style={{ transitionDelay: `${i * 80}ms` }}>
              <div className="s-step-img" aria-hidden="true">
                <Plate name={s.img} w={s.w} h={s.h} />
              </div>
              <span className="s-step-n">
                <Icon name={s.icon} />
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Three open markets that are on BSC testnet, one per category. None left open: no cards, only the link. */
const PICKS = LIVE_MARKETS.filter((m) => m.closeTime * 1000 > Date.now())
  .filter((m, i, all) => all.findIndex((o) => o.category === m.category) === i)
  .slice(0, 3);

function Preview() {
  return (
    <section className="s-sec" aria-labelledby="h-mk">
      <div className="wrap">
        <Head
          id="h-mk"
          label="Markets"
          title="Yes or no."
          dim="Nothing else to read."
          lead="No percentages, no prices: the pools are sealed, so there is no number to show. Pick a side and your bet stays yours."
        />
        <div className="s-mk">
          {PICKS.map((m, i) => (
            <Link key={m.id} to={`/market/${m.id}`} className="s-mcard fx-reveal" style={{ transitionDelay: `${i * 80}ms` }}>
              <div className="fx-plate s-mcard-img" aria-hidden="true">
                <img src={marketFile(`art-${categoryIcon(m.category)}-${i}.webp`)} alt="" loading="lazy" decoding="async" width={832} height={468} />
                <img className="sl" src={marketFile(`art-${categoryIcon(m.category)}-${i}-sealed.webp`)} alt="" loading="lazy" decoding="async" width={832} height={468} />
                <SealChip />
              </div>
              <span className="s-mcard-cat">
                <Icon name={categoryIcon(m.category)} />
                {m.category}
              </span>
              <span className="s-mcard-q">{m.question}</span>
              <span className="s-mcard-sides" aria-hidden="true">
                <span className="yes">Yes</span>
                <span className="no">No</span>
              </span>
            </Link>
          ))}
        </div>
        <div className="s-center fx-reveal">
          <Link to="/markets" className="s-btn s-btn-ghost">
            Open all markets
            <Icon name="right" />
          </Link>
          <p className="s-note">Questions mirror public Polymarket markets. Data from Polymarket. Not affiliated.</p>
        </div>
      </div>
    </section>
  );
}

function VerifyIt() {
  const checks = [
    ['#public', 'No sealed value is public', 'Asks Zama’s ACL whether any sealed value of any market can be decrypted by the public: both pools, both counts, the multiplier. None should be.'],
    ['#acl', 'Who may decrypt', 'Reads the ACL for one market: no wallet may decrypt its pools, counts or multiplier. Only the markets contract may compute on them.'],
    ['#binding', 'Vault binding', 'Checks the vault is bound to the markets contract and has no owner, so nobody can add another contract with access to balances.'],
  ];
  return (
    <section className="s-sec s-verify" aria-labelledby="h-ver">
      <div className="s-verify-eye" aria-hidden="true">
        <img src={art('eye.webp')} alt="" loading="lazy" decoding="async" width={1300} height={841} />
      </div>
      <div className="wrap s-verify-in">
        <div className="s-verify-copy fx-reveal">
          <p className="s-label">Verify it yourself</p>
          <h2 id="h-ver">
            Sealed stays sealed. <span className="dim">Check it.</span>
          </h2>
          <p className="s-lead">The Verify page reads the contracts and Zama’s ACL directly from your browser. You don’t have to trust this page.</p>
          <Link to="/verify" className="s-btn s-btn-frost">
            Open Verify
          </Link>
        </div>
        <ol className="s-checks">
          {checks.map(([h, t, b], i) => (
            <li key={h} className="fx-reveal" style={{ transitionDelay: `${i * 80}ms` }}>
              <Link to={`/verify${h}`}>
                <span className="s-check-n">{i + 1}</span>
                <span>
                  <b>{t}</b>
                  <small>{b}</small>
                </span>
                <Icon name="right" />
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

type Who = 'you' | 'nobody' | 'all' | 'choice';
const WHO: [string, Who, string][] = [
  ['Your Cubra and cUSDC balance', 'you', 'Never made public'],
  ['Your stake', 'you', 'Encrypted in your browser'],
  ['Your side', 'choice', 'Hidden by default, shown if you choose'],
  ['Your payout', 'you', 'Computed on encrypted data'],
  ['Yes and No pool sizes', 'nobody', 'Not even after the result'],
  ['How many bettors on each side', 'nobody', 'Counted on encrypted data'],
  ['That your wallet bet in a market', 'all', 'Public today'],
  ['Shield and unshield amounts', 'all', 'USDC is always public'],
  ['That your wallet deposited or withdrew', 'all', 'The amounts are encrypted'],
  ['Question, close time, outcome', 'all', 'Always public'],
];
const WHO_LABEL: Record<Who, string> = { you: 'Only you', nobody: 'Nobody', all: 'Everyone', choice: 'You, or everyone' };

function WhoSees() {
  return (
    <section className="s-sec" aria-labelledby="h-who">
      <div className="wrap">
        <Head
          id="h-who"
          label="Decryption rights"
          title="Who can see what,"
          dim="row by row."
          lead={
            <>
              The Cubra team, the oracle and the keeper hold no decryption rights. The full table, with the known limits, is on{' '}
              <Link className="s-link" to="/verify#who">
                Verify
              </Link>
              .
            </>
          }
        />
        <div className="s-who fx-reveal">
          <table>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Who can see it</th>
                <th scope="col" className="s-hide-s">
                  Note
                </th>
              </tr>
            </thead>
            <tbody>
              {WHO.map(([d, w, n]) => (
                <tr key={d}>
                  <th scope="row">{d}</th>
                  <td>
                    <span className={`s-who-tag ${w}`}>
                      {w === 'you' || w === 'nobody' ? <Icon name="lock" /> : w === 'all' ? <Icon name="globe" /> : <Icon name="eye" />}
                      {WHO_LABEL[w]}
                    </span>
                  </td>
                  <td className="s-hide-s s-steel">{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

const FAQ: [string, string][] = [
  [
    'What is Cubra?',
    'A prediction market on BNB Chain where stakes, balances, payouts and pool sizes stay encrypted with Zama’s fully homomorphic encryption. The contracts compute on encrypted values without decrypting them.',
  ],
  [
    'What can other people see?',
    'The question, the close time and the outcome. That a wallet bet, deposited or withdrew, though not how much. Shield and unshield amounts, because USDC itself is public. Not your stake, balance or payout, and not your side unless you show it.',
  ],
  [
    'Why are there no odds or percentages?',
    'Because the pool sizes are never revealed, not even after the result. Settlement divides on encrypted data, so there is no price to show. You pick Yes or No.',
  ],
  [
    'Can the Cubra team see my bet?',
    'No. The team, the oracle and the keeper hold no decryption rights. Zama’s key service is a threshold network: by Zama’s design, no single operator holds the decryption key.',
  ],
  [
    'Who decides the outcome?',
    'For imported markets, the Cubra oracle posts the source market’s result, which can be challenged before it is final. Community markets are proposed by their creator with a bond and can be challenged. That is a trust assumption, and we say so openly.',
  ],
  [
    'What if a market has very few bettors?',
    'A market needs at least 3 bettors on each side, each with at least 1 cUSDC. If not, everyone gets their exact stake back through the normal sealed payout, and nothing is revealed, not even whether the minimum was met.',
  ],
  ['Is this real money?', 'No. Cubra runs on BNB Chain testnet in a private beta, with test tokens only. Nothing here is financial advice.'],
  ['How can I check any of this?', 'Open Verify. It reads the contracts and Zama’s ACL directly, lists every address, and runs the checks in your browser.'],
];

function Faq() {
  return (
    <section className="s-sec" id="faq" aria-labelledby="h-faq">
      <div className="wrap s-faq-in">
        <div>
          <Head id="h-faq" label="Questions" title="Asked," dim="answered." />
        </div>
        <div className="s-faq fx-reveal">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Icon name="plus" />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  const ref = useRef<HTMLDivElement>(null);
  useReveal(ref);
  return (
    <SitePage className="s-landing">
      <div ref={ref}>
        <Hero />
        <BuiltWith />
        <Exhibits />
        <PublicVsSealed />
        <Demo />
        <How />
        <Preview />
        <VerifyIt />
        <WhoSees />
        <Faq />
      </div>
    </SitePage>
  );
}
