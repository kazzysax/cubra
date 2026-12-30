import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import mark from '../assets/cubra-mark-small.svg';
import wordmark from '../assets/cubra-wordmark.svg';
import { Icon } from '../components/Icon';
import '../styles/fx.css';
import './site.css';
import { StepEdge } from './Plate';
import { art, brandFile } from './files';

/* Site pages (/, /brand, /token, /docs). Light on purpose: nothing here imports wallet, chain or Zama code. */

const LINKS: { to: string; label: string }[] = [
  { to: '/#how', label: 'How it works' },
  { to: '/markets', label: 'Markets' },
  { to: '/docs', label: 'Docs' },
  { to: '/verify', label: 'Verify' },
  { to: '/brand', label: 'Design' },
  { to: '/token', label: 'Token' },
];


function SiteLink({ to, label, onClick }: { to: string; label: string; onClick?: () => void }) {
  if (to.includes('#')) {
    return (
      <Link to={to} onClick={onClick}>
        {label}
      </Link>
    );
  }
  return (
    <NavLink to={to} onClick={onClick}>
      {label}
    </NavLink>
  );
}

function Announce() {
  return (
    <div className="s-announce" role="note">
      <div className="wrap s-announce-in">
        <span className="s-tag">Testnet</span>
        <span className="grow">Private beta on BNB Chain testnet. Test tokens only.</span>
        <Link to="/verify" className="s-announce-link">
          Verify it yourself
          <Icon name="right" />
        </Link>
      </div>
    </div>
  );
}

function SiteNav() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);
  return (
    <header className="s-top">
      <div className="wrap s-top-in">
        <Link to="/" className="brand" aria-label="Cubra, home">
          <img className="mk" src={mark} alt="" width={30} height={30} />
          <img className="wm" src={wordmark} alt="" height={15} />
        </Link>
        <nav className="s-nav" aria-label="Site">
          {LINKS.map((l) => (
            <SiteLink key={l.to} {...l} />
          ))}
        </nav>
        <Link to="/markets" className="s-launch">
          Launch app
        </Link>
        <button
          type="button"
          className="s-menu"
          aria-expanded={open}
          aria-controls="s-menu-panel"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'x' : 'menu'} />
        </button>
      </div>
      <div id="s-menu-panel" className="s-menu-panel" hidden={!open}>
        <nav className="wrap" aria-label="Site menu">
          {LINKS.map((l) => (
            <SiteLink key={l.to} {...l} onClick={() => setOpen(false)} />
          ))}
        </nav>
      </div>
    </header>
  );
}

/** The closing panel and footer in one Frost sheet, on every site page: the one place the page turns to light. */
function SiteFooter() {
  return (
    <footer className="s-foot s-paper">
      <StepEdge />
      <img className="s-foot-moon" src={art('moon.webp')} alt="" loading="lazy" decoding="async" width={1300} height={1300} />
      <div className="wrap s-foot-in">
        <div className="s-foot-close">
          <p className="s-foot-h">
            Your position, <span className="dim">covered.</span>
          </p>
          <p className="s-lead">Pick a side. Keep it to yourself.</p>
          <Link to="/markets" className="s-btn s-btn-ink">
            Launch app
            <Icon name="right" />
          </Link>
        </div>
        <div className="s-foot-top">
          <div className="s-foot-brand">
            <img src={brandFile('cubra-lockup-light-transparent.svg')} alt="Cubra" height={40} />
            <p>Private prediction markets on BNB Chain, sealed with Zama FHE.</p>
          </div>
          <div className="s-foot-cols">
            <div>
              <h2>Product</h2>
              <Link to="/markets">Markets</Link>
              <Link to="/verify">Verify</Link>
              <Link to="/verify#who">Who can see what</Link>
            </div>
            <div>
              <h2>Cubra</h2>
              <Link to="/#how">How it works</Link>
              <Link to="/docs">Docs</Link>
              <Link to="/#faq">Questions</Link>
              <Link to="/brand">Design</Link>
              <Link to="/token">Token</Link>
            </div>
            <div>
              <h2>Source</h2>
              <Link to="/verify">Contracts</Link>
              <p className="s-soon">Contracts and the verification scripts ship with the testnet release.</p>
            </div>
          </div>
        </div>
        <div className="s-foot-legal">
          <p>Running on BNB Chain testnet in a private beta. Test tokens only. Nothing here is financial advice.</p>
          <p>Imported markets: data from Polymarket. Not affiliated. Built with tools from Zama, BNB Chain and OpenZeppelin; not affiliated with them either.</p>
        </div>
      </div>
    </footer>
  );
}

export function SitePage({ children, className }: { children: ReactNode; className?: string }) {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else scrollTo(0, 0);
  }, [hash, pathname]);
  return (
    <div className={className ? `site ${className}` : 'site'}>
      <a className="skip" href="#s-main">
        Skip to content
      </a>
      <Announce />
      <SiteNav />
      <main id="s-main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * A section heading block. Split by default (title left, lead or a visual right), so no head sits beside an empty
 * half; `dim` is the second, muted line of a two-tone title; `center` for the statement sections (QUALITY_BAR 14.1).
 */
export function Head({ id, label, title, dim, lead, aside, center }: { id: string; label: string; title: ReactNode; dim?: ReactNode; lead?: ReactNode; aside?: ReactNode; center?: boolean }) {
  const cls = center ? 's-head center' : aside || lead ? 's-head split' : 's-head';
  return (
    <div className={`${cls} fx-reveal`}>
      <div>
        <p className="s-label">{label}</p>
        <h2 id={id}>
          {title}
          {dim && (
            <>
              {' '}
              <span className="dim">{dim}</span>
            </>
          )}
        </h2>
        {aside && lead && <p className="s-lead">{lead}</p>}
        {center && lead && <p className="s-lead">{lead}</p>}
      </div>
      {!center && (aside ?? (lead && <p className="s-lead">{lead}</p>))}
    </div>
  );
}
