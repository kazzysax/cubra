import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { IS_DEMO, MODE_LABEL, MODE } from '../config/mode';
import { resetDemo } from '../demo/store';
import { isBettable, useIsTeam, useMarket } from '../data/hooks';
import { MOBILE, useMedia } from '../lib/media';
import { useQueryClient } from '@tanstack/react-query';
import { Brand } from './Brand';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';
import { RunToasts } from './RunToasts';
import { BalanceChip, ConnectDialog, NetworkBadge, WalletButton } from './Wallet';
import { ProfileChip } from './Profile';

const NAV: { to: string; label: string }[] = [
  { to: '/markets', label: 'Markets' },
  { to: '/portfolio', label: 'Portfolio' },
  { to: '/money', label: 'Money' },
  { to: '/create', label: 'Create' },
  { to: '/verify', label: 'Verify' },
];

const MORE: { to: string; label: string; icon: IconName; note: string }[] = [
  { to: '/create', label: 'Create a market', icon: 'plus', note: 'Ask your own question. Needs a bond.' },
  { to: '/resolve', label: 'Resolution', icon: 'scale', note: 'Propose, challenge and finalize outcomes.' },
  { to: '/verify', label: 'Verify', icon: 'shield', note: 'Contracts, explorer links, who can see what.' },
  { to: '/team', label: 'Team tools', icon: 'tool', note: 'Oracle and keeper actions.' },
];

function DemoBar() {
  const qc = useQueryClient();
  return (
    <div className="demobar" role="note">
      <div className="wrap demobar-in">
        <span className="demo-pill">Demo data</span>
        <span className="grow">Sample markets and amounts, kept in this tab only. Nothing is sent to a chain.</span>
        <button
          type="button"
          className="txtbtn"
          onClick={() => {
            resetDemo();
            void qc.invalidateQueries({ queryKey: ['cubra'] });
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}

function TabBar() {
  const [more, setMore] = useState(false);
  const team = useIsTeam();
  const { pathname } = useLocation();
  const moreActive = ['/create', '/resolve', '/team', '/verify'].includes(pathname);
  return (
    <>
      <nav className="tabbar" aria-label="Main">
        <NavLink to="/markets" end>
          <Icon name="grid" />
          Markets
        </NavLink>
        <NavLink to="/portfolio">
          <Icon name="pie" />
          Portfolio
        </NavLink>
        <NavLink to="/money">
          <Icon name="wallet" />
          Money
        </NavLink>
        <button type="button" onClick={() => setMore(true)} aria-current={moreActive ? 'page' : undefined} aria-haspopup="dialog">
          <Icon name="more" />
          More
        </button>
      </nav>
      <Dialog open={more} onClose={() => setMore(false)} title="More">
        <div className="dlg-b">
          {MORE.filter((m) => team || m.to !== '/team').map((m) => (
            <Link key={m.to} to={m.to} className="opt" onClick={() => setMore(false)}>
              <span className="cat">
                <Icon name={m.icon} />
              </span>
              <span className="grow">
                <b>{m.label}</b>
                <small>{m.note}</small>
              </span>
              <Icon name="right" />
            </Link>
          ))}
        </div>
      </Dialog>
    </>
  );
}

function Footer() {
  const team = useIsTeam();
  return (
    <footer className="foot">
      <div className="wrap">
        <span>
          {IS_DEMO ? 'Sample markets and amounts. ' : `Running on ${MODE_LABEL[MODE]}. `}
          Imported markets: data from Polymarket. Not affiliated.
        </span>
        <span className="foot-links">
          <Link to="/verify">Verify the contracts</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/verify#who">Who can see what</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/resolve">Resolution</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/">About Cubra</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/brand">Design</Link>
          {team && (
            <>
              <span aria-hidden="true"> · </span>
              <Link to="/team">Team tools</Link>
            </>
          )}
        </span>
      </div>
    </footer>
  );
}

/**
 * A second skip link on market pages (CRITIQUE-01 m5): straight to the ticket, or to the status card once betting
 * is over. Desktop only; on mobile the ticket is a sheet opened from the action bar. DOM order stays as is.
 */
function MarketSkip() {
  const { pathname } = useLocation();
  const raw = pathname.split('/')[2];
  const q = useMarket(raw !== undefined && /^\d+$/.test(raw) ? BigInt(raw) : undefined);
  const mobile = useMedia(MOBILE);
  if (mobile || !q.data) return null;
  return (
    <a
      className="skip"
      href="#side"
      onClick={(e) => {
        const el = document.getElementById('side');
        if (!el) return;
        e.preventDefault();
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: 'nearest' });
      }}
    >
      {isBettable(q.data) ? 'Skip to Take a position' : 'Skip to the market status'}
    </a>
  );
}

/** Scroll to the top on page change, or to the #hash target when there is one. */
function ScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el) {
        el.scrollIntoView();
        return;
      }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export function Shell({ children }: { children: ReactNode }) {
  const team = useIsTeam();
  const { pathname } = useLocation();
  const onMarket = pathname.startsWith('/market/');
  useEffect(() => {
    document.body.classList.toggle('has-tabbar', !onMarket);
  }, [onMarket]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {onMarket && <MarketSkip />}
      <ScrollManager />
      <header className="top">
        <div className="wrap top-in">
          {onMarket && (
            <Link className="iconbtn only-m back" to="/markets" aria-label="Back to markets">
              <Icon name="left" />
            </Link>
          )}
          <Brand />
          <nav className="nav" aria-label="Main">
            {[...NAV, ...(team ? [{ to: '/team', label: 'Team tools' }] : [])].map((n) =>
              n.to === '/markets' ? (
                <Link key={n.to} to="/markets" aria-current={pathname === '/markets' || onMarket ? 'page' : undefined}>
                  {n.label}
                </Link>
              ) : (
                <NavLink key={n.to} to={n.to}>
                  {n.label}
                </NavLink>
              ),
            )}
          </nav>
          <div className="top-r">
            <ProfileChip />
            <BalanceChip />
            <NetworkBadge />
            <WalletButton />
          </div>
        </div>
      </header>
      {IS_DEMO && <DemoBar />}
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Footer />
      {!onMarket && <TabBar />}
      <RunToasts />
      <ConnectDialog />
    </>
  );
}
