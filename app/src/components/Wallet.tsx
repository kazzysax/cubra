/**
 * Wallet: connect (injected / EIP-6963 wallets; the Hardhat test accounts on the local node; the demo wallet
 * in demo mode), the account menu, the network badge and the sealed balance chip.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useConnect, useConnection, useConnectors, useSwitchChain } from 'wagmi';
import { HARDHAT_ACCOUNTS, rememberLocal, storedLocalAccount } from '../chain/localConnector';
import { CHAIN_ID, explorerAddress, IS_DEMO, MODE, MODE_LABEL } from '../config/mode';
import { useActions } from '../data/actionsContext';
import { friendlyError, useBalances, useDisconnectMe, useMe, useReveal, valueOf } from '../data/hooks';
import { demoConnection, forget, revealed } from '../data/session';
import { openConnect, setConnectOpen, useConnectOpen } from '../data/ui';
import { shortAddress } from '../lib/format';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Identicon } from './Identicon';
import { SealedAmount } from './Sealed';

type LocalConnector = { selectAccount?: (i: number) => void };

/** The network as one short word on narrow screens (CRITIQUE-01 m12). */
const SHORT_LABEL = { demo: 'Demo', local: 'Local', testnet: 'Testnet' } as const;

export function NetworkBadge() {
  const conn = useConnection();
  const wrong = !IS_DEMO && conn.isConnected && conn.chainId !== CHAIN_ID;
  return (
    <span className={wrong ? 'net bad' : 'net'} title={wrong ? 'Your wallet is on another network' : `Network: ${MODE_LABEL[MODE]}`}>
      <i aria-hidden="true" />
      <span className="t">{wrong ? 'Wrong network' : MODE_LABEL[MODE]}</span>
      <span className="tm" aria-hidden="true">
        {wrong ? 'Wrong network' : SHORT_LABEL[MODE]}
      </span>
      <span className="sr">{wrong ? 'Wrong network' : MODE_LABEL[MODE]}</span>
    </span>
  );
}

export function BalanceChip() {
  const { isConnected } = useMe();
  const bal = useBalances();
  const rev = useReveal();
  const { ready } = useActions();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // CRITIQUE-01 m6: closing by Esc, or by a click on nothing focusable, hands focus back to the chip.
    const down = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      setOpen(false);
      if (!(e.target as Element).closest?.('a,button,input,select,textarea,[tabindex]')) requestAnimationFrame(() => chip.current?.focus());
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      chip.current?.focus();
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  if (!isConnected) return null;
  const b = bal.data;
  const shown = b && valueOf(rev.revealed, b.vault.handle) !== undefined && valueOf(rev.revealed, b.cusdc.handle) !== undefined;
  return (
    <div className="balwrap" ref={box}>
      <button
        type="button"
        ref={chip}
        className="balchip"
        aria-expanded={open}
        aria-controls="balpop"
        aria-label="Your Cubra balance, sealed. Show balances."
        onClick={() => setOpen((o) => !o)}
      >
        <span className="dot" aria-hidden="true" />
        <SealedAmount handle={b?.vault.handle} className="num" sealedLabel="Sealed" />
        <span className="u only-d">cUSDC</span>
      </button>
      {open && (
        <div className="balpop" id="balpop" role="dialog" aria-label="Balances">
          <div className="r">
            <span>Cubra balance</span>
            <SealedAmount handle={b?.vault.handle} unit="cUSDC" />
          </div>
          <div className="r">
            <span>Wallet cUSDC</span>
            <SealedAmount handle={b?.cusdc.handle} unit="cUSDC" />
          </div>
          <p className="fine">Only you can open these, in this browser.</p>
          <div className="acts">
            {shown ? (
              <button type="button" className="btn btn-ghost sm" onClick={() => b && forget([b.vault.handle, b.cusdc.handle])}>
                Hide
              </button>
            ) : (
              <button type="button" className="btn btn-ghost sm" disabled={!b || rev.busy || !ready} onClick={() => b && void rev.reveal([b.vault, b.cusdc])}>
                {rev.busy ? 'Opening…' : 'Reveal'}
              </button>
            )}
            <Link className="btn btn-quiet sm" to="/money#add" onClick={() => setOpen(false)}>
              Add funds privately
            </Link>
          </div>
          {rev.error && <p className="hint">{rev.error}</p>}
        </div>
      )}
    </div>
  );
}

export function WalletButton() {
  const me = useMe();
  const [menu, setMenu] = useState(false);
  if (!me.isConnected || !me.address) {
    return (
      <button type="button" className="btn btn-ghost sm connect" onClick={openConnect}>
        Connect wallet
      </button>
    );
  }
  return (
    <>
      <button type="button" className="wallet" onClick={() => setMenu(true)} aria-haspopup="dialog" aria-label={`Account ${shortAddress(me.address)}`}>
        <Identicon address={me.address} />
        <span className="mono">{shortAddress(me.address)}</span>
      </button>
      <AccountDialog open={menu} onClose={() => setMenu(false)} />
    </>
  );
}

/** The one connect dialog, opened from anywhere with openConnect(). */
export function ConnectDialog() {
  const open = useConnectOpen();
  const onClose = () => setConnectOpen(false);
  const connectors = useConnectors();
  const { mutateAsync, isPending, variables } = useConnect();
  const [err, setErr] = useState<string>();
  const [acct, setAcct] = useState(storedLocalAccount());

  const injected = connectors.filter((c) => c.id !== 'cubra-local');
  // Prefer EIP-6963 wallets; keep the generic injected one only if no wallet announced itself.
  const announced = injected.filter((c) => c.id !== 'injected');
  const wallets = announced.length ? announced : injected;
  const local = connectors.find((c) => c.id === 'cubra-local');

  const connect = async (c: (typeof connectors)[number]) => {
    setErr(undefined);
    try {
      if (c.id === 'cubra-local') {
        localStorage.setItem('cubra.localAccount', String(acct));
        rememberLocal(true);
      }
      await mutateAsync({ connector: c, chainId: CHAIN_ID });
      onClose();
    } catch (e) {
      setErr(friendlyError(e));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Connect">
      <div className="dlg-b">
        {IS_DEMO ? (
          <>
            <button
              type="button"
              className="opt"
              onClick={() => {
                demoConnection.set(true);
                onClose();
              }}
            >
              <Identicon address="demo" />
              <span className="grow">
                <b>Demo wallet</b>
                <small>Sample account and amounts. Nothing is sent to a chain.</small>
              </span>
              <Icon name="right" />
            </button>
          </>
        ) : (
          <>
            {local && (
              <div className="opt col">
                <div className="row">
                  <Identicon address={HARDHAT_ACCOUNTS[acct]} />
                  <span className="grow">
                    <b>Hardhat test account</b>
                    <small>Local node only. The node signs for its own unlocked test accounts.</small>
                  </span>
                </div>
                <div className="row">
                  <label className="sr" htmlFor="acct">
                    Test account
                  </label>
                  <select id="acct" className="select grow" value={acct} onChange={(e) => setAcct(Number(e.target.value))}>
                    {HARDHAT_ACCOUNTS.map((a, i) => (
                      <option key={a} value={i}>
                        Account {i}: {shortAddress(a)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-ghost sm" disabled={isPending} onClick={() => void connect(local)}>
                    {isPending && variables?.connector === local ? 'Connecting…' : 'Use'}
                  </button>
                </div>
              </div>
            )}
            {wallets.map((c) => (
              <button type="button" key={c.uid} className="opt" disabled={isPending} onClick={() => void connect(c)}>
                {c.icon ? <img src={c.icon} alt="" width={26} height={26} className="wicon" /> : <Icon name="wallet" className="s20" />}
                <span className="grow">
                  <b>{c.id === 'injected' ? 'Browser wallet' : c.name}</b>
                  <small>{isPending && variables?.connector === c ? 'Check your wallet…' : MODE === 'testnet' ? 'BNB Chain testnet' : 'Local node, chain 31337'}</small>
                </span>
                <Icon name="right" />
              </button>
            ))}
            {wallets.length === 0 && !local && <p className="muted">No browser wallet found. Install one, then reload this page.</p>}
          </>
        )}
        {err && (
          <p className="step-err" role="alert">
            <span className="bang" aria-hidden="true">
              !
            </span>
            <span>{err}</span>
          </p>
        )}
        <p className="fine">Connecting shares your public address with this page. Your balances stay sealed until you choose to reveal them.</p>
      </div>
    </Dialog>
  );
}

function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const conn = useConnection();
  const disconnect = useDisconnectMe();
  const { mutate: switchChain, isPending: switching } = useSwitchChain();
  const [copied, setCopied] = useState(false);
  const wrong = !IS_DEMO && conn.chainId !== CHAIN_ID;
  const isLocal = conn.connector?.id === 'cubra-local';
  const idx = me.address ? HARDHAT_ACCOUNTS.findIndex((a) => a.toLowerCase() === me.address?.toLowerCase()) : -1;
  if (!me.address) return null;
  return (
    <Dialog open={open} onClose={onClose} title="Account">
      <div className="dlg-b">
        <div className="acct">
          <Identicon address={me.address} size={40} />
          <div className="grow">
            <div className="mono addr">{shortAddress(me.address, 8, 6)}</div>
            <small className="steel">{me.connector ?? 'Wallet'}{isLocal && idx >= 0 ? `, account ${idx}` : ''}</small>
          </div>
          <button
            type="button"
            className="iconbtn"
            aria-label={copied ? 'Copied' : 'Copy address'}
            onClick={() => {
              void navigator.clipboard?.writeText(me.address as string).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              });
            }}
          >
            <Icon name={copied ? 'check' : 'copy'} />
          </button>
        </div>
        {wrong && (
          <div className="banner">
            <span className="grow">Your wallet is on another network.</span>
            <button type="button" className="btn btn-ghost sm" disabled={switching} onClick={() => switchChain({ chainId: CHAIN_ID })}>
              Switch to {MODE_LABEL[MODE]}
            </button>
          </div>
        )}
        {isLocal && (
          <div className="row">
            <label className="t-label" htmlFor="acct2">
              Test account
            </label>
            <select
              id="acct2"
              className="select grow"
              value={idx}
              onChange={(e) => (conn.connector as unknown as LocalConnector).selectAccount?.(Number(e.target.value))}
            >
              {HARDHAT_ACCOUNTS.map((a, i) => (
                <option key={a} value={i}>
                  Account {i}: {shortAddress(a)}
                </option>
              ))}
            </select>
          </div>
        )}
        <nav className="acct-links" aria-label="Account">
          <Link to="/portfolio" onClick={onClose}>
            <Icon name="pie" /> Portfolio
          </Link>
          <Link to="/money" onClick={onClose}>
            <Icon name="wallet" /> Money
          </Link>
          <Link to="/resolve" onClick={onClose}>
            <Icon name="scale" /> Resolution
          </Link>
          {explorerAddress(me.address) && (
            <a href={explorerAddress(me.address)} target="_blank" rel="noreferrer">
              <Icon name="ext" /> View on BscScan
            </a>
          )}
        </nav>
        <ResetPrivate />
        <p className="fine">Values you reveal stay in this tab’s memory only. They are cleared when you switch account or network, or disconnect.</p>
        <button
          type="button"
          className="btn btn-ghost block"
          onClick={() => {
            if (isLocal) rememberLocal(false);
            disconnect();
            onClose();
          }}
        >
          Disconnect
        </button>
      </div>
    </Dialog>
  );
}

/** "Reset private state": forget every revealed value and drop this browser's decryption permits and key pair. */
function ResetPrivate() {
  const { actions, ready } = useActions();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'err'>('idle');
  return (
    <div className="reset-priv">
      <button
        type="button"
        className="btn btn-ghost sm"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          revealed.set({});
          (ready ? actions.resetPrivate() : Promise.resolve())
            .then(() => setState('done'))
            .catch(() => setState('err'));
        }}
      >
        Reset private state
      </button>
      <small className="steel" role="status">
        {state === 'done'
          ? 'Done. Revealed values are hidden, and this browser’s permits and decryption key are gone.'
          : state === 'err'
            ? 'Revealed values are hidden, but the permits couldn’t be cleared. Try again.'
            : 'Hides every revealed value and removes this browser’s permits and decryption key.'}
      </small>
    </div>
  );
}
