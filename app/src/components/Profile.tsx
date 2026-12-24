/**
 * Phase 2: the private profile panel (docs/PHASE2.md §2 and §5). Rendered only when VITE_PHASE2 is on.
 * Open with a wallet signature (twice on this wallet's first use, to check the wallet signs the same way), show the
 * name and address, offer a key backup, lock. The key stays in memory; nothing about it goes on-chain.
 */
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Hex } from 'viem';
import { PHASE2 } from '../config/phase';
import { useMe } from '../data/hooks';
import { shortAddress } from '../lib/format';
import { P2 } from '../lib/privacy';
import { backupFile, lockProfile, openFromBackup, useProfile } from '../profile/store';
import { friendlyProfileError as friendly, useOpenProfile } from '../profile/useOpenProfile';
import { Icon } from './Icon';
import { Identicon } from './Identicon';
import { SealedTag, WhoTag } from './Sealed';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ProfilePanel({ gold = true }: { gold?: boolean }) {
  const me = useMe();
  const p = useProfile();
  const { open, needsPassphrase } = useOpenProfile();
  const file = useRef<HTMLInputElement>(null);
  const ppId = useId();
  const [ppOpen, setPpOpen] = useState(false);
  const [pp, setPp] = useState('');
  const showPp = ppOpen || needsPassphrase;
  const [fileErr, setFileErr] = useState<string>();
  const [copied, setCopied] = useState(false);
  if (!PHASE2) return null;

  if (p.status !== 'open' || !p.address) {
    const signing = p.status === 'opening';
    return (
      <section className="prof" aria-labelledby="prof-h" id="profile">
        <div className="prof-mark" aria-hidden="true">
          <Icon name="key" />
        </div>
        <div className="prof-b">
          <h2 className="t-title" id="prof-h">
            Your private profile
          </h2>
          <p className="prof-sub">{P2.profileWhat}</p>
          <p className="fine">{P2.profileKey}</p>
          <div className="prof-acts">
            <button type="button" className={gold ? 'btn btn-gold' : 'btn btn-ghost'} disabled={signing} aria-busy={signing || undefined} onClick={() => {
                const v = showPp ? pp : '';
                setPp('');
                void open(v);
              }}
            >
              {!me.isConnected ? 'Connect wallet' : signing ? (p.signing === 2 ? 'Sign once more' : 'Sign in your wallet') : 'Open your private profile'}
            </button>
            {me.isConnected && !signing && (
              <button type="button" className="txtbtn" onClick={() => file.current?.click()}>
                Open from a backup
              </button>
            )}
            {me.isConnected && !signing && !needsPassphrase && (
              <button type="button" className="txtbtn" aria-expanded={ppOpen} aria-controls={ppId} onClick={() => setPpOpen((v) => !v)}>
                {ppOpen ? 'No passphrase' : 'Add a passphrase'}
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              className="sr"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f || !me.address) return;
                setFileErr(undefined);
                void f.text().then(
                  (t) => openFromBackup(me.address as Hex, t),
                  () => setFileErr('That file couldn’t be read.'),
                ).catch((err: unknown) => setFileErr(friendly(err)));
              }}
            />
          </div>
          {me.isConnected && showPp && !signing && (
            <div className="prof-pp" id={ppId}>
              <label htmlFor={`${ppId}-i`}>{needsPassphrase ? 'Your passphrase' : 'Passphrase'}</label>
              <input
                id={`${ppId}-i`}
                className="inp"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={pp}
                onChange={(e) => setPp(e.target.value)}
              />
              <p className="fine">{needsPassphrase ? P2.passphraseAgain : P2.passphrase}</p>
            </div>
          )}
          {me.isConnected && (
            <p className="fine prof-site">
              <Icon name="info" />
              {P2.siteCheck(window.location.host)}
            </p>
          )}
          {signing && (
            <p className="hint" role="status">
              <Icon name="info" />
              {p.signing === 2
                ? 'Sign the same message once more. This checks your wallet signs the same way each time, so you can recover the profile.'
                : 'Your wallet asks you to sign a message. It doesn’t send a transaction or cost anything.'}
            </p>
          )}
          {(p.error || fileErr) && !signing && (
            <p className="hint warn" role="alert">
              <Icon name="alert" />
              {fileErr ?? friendly(p.error)}
            </p>
          )}
        </div>
      </section>
    );
  }

  const differs = p.determinism === 'differs';
  return (
    <section className="prof on" aria-labelledby="prof-h" id="profile">
      <Identicon address={p.address} size={44} />
      <div className="prof-b">
        <div className="prof-top">
          <h2 className="t-title" id="prof-h">
            <span className="mono prof-name">{p.name}</span>
          </h2>
          <SealedTag>Unlinked from your wallet</SealedTag>
        </div>
        <div className="prof-addr">
          <span className="mono">{shortAddress(p.address, 8, 6)}</span>
          <button
            type="button"
            className="txtbtn"
            onClick={() => {
              void navigator.clipboard?.writeText(p.address as string).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              });
            }}
          >
            <Icon name="copy" />
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p className="who-line">
          <WhoTag all>Public</WhoTag>
          <span>{P2.profileSees}</span>
        </p>
        {differs && !p.backedUp ? (
          <p className="hint warn" role="alert">
            <Icon name="alert" />
            {P2.diffSig}
          </p>
        ) : (
          <p className="fine">{differs ? P2.backupNote : P2.sameSig}</p>
        )}
        <div className="prof-acts">
          <button
            type="button"
            className={differs && !p.backedUp ? 'btn btn-ghost sm prof-need' : 'btn btn-quiet sm'}
            onClick={() => {
              const f = backupFile();
              download(f.name, f.text);
            }}
          >
            <Icon name="arrowdown" />
            Download backup
          </button>
          <button type="button" className="btn btn-quiet sm" onClick={lockProfile}>
            <Icon name="lock" />
            Lock profile
          </button>
        </div>
      </div>
    </section>
  );
}

/** A compact "open your profile" call for places that need the profile (bet ticket, portfolio). */
export function ProfileNeeded({ what }: { what: string }) {
  const { open, busy } = useOpenProfile();
  const p = useProfile();
  if (!PHASE2) return null;
  return (
    <div className="prof-need-line">
      <p>{what}</p>
      <button type="button" className="btn btn-gold" disabled={busy} aria-busy={busy || undefined} onClick={() => void open()}>
        {busy ? (p.signing === 2 ? 'Sign once more' : 'Sign in your wallet') : 'Open your private profile'}
      </button>
    </div>
  );
}

/** Header chip: the open profile's name. Nothing renders while the flag is off or the profile is locked. */
export function ProfileChip() {
  const p = useProfile();
  if (!PHASE2 || p.status !== 'open' || !p.address) return null;
  return (
    <Link className="profchip" to="/money#profile" aria-label={`Private profile ${p.name}`}>
      <Identicon address={p.address} size={18} />
      <span className="mono">{p.name}</span>
    </Link>
  );
}
