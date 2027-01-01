/**
 * The ticket: "Take a position". Side picker, Hide my side (on by default), amount, the gold
 * "Place sealed position", the live "The public sees" line, and the real steps while it runs.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useConnection, useSwitchChain } from 'wagmi';
import { CHAIN_ID, explorerTx, MODE, MODE_LABEL, ON_CHAIN } from '../config/mode';
import { isFirstEncryption, usePrefetchEncryption } from '../config/zamaWorker';
import { useActions } from '../data/actionsContext';
import { useActor, useBalances, useMe, useReveal, useRun, valueOf } from '../data/hooks';
import { PHASE2 } from '../config/phase';
import { useProfile } from '../profile/store';
import { useOpenProfile } from '../profile/useOpenProfile';
import { openConnect } from '../data/ui';
import { MARKET_OPENING, type Market } from '../data/types';
import { cents, formatAmount, parseAmount, shortAddress } from '../lib/format';
import { SIDE_HIDDEN_SHORT, SIDE_SHOWN_SHORT, SMALL_MARKET_NOTE } from '../lib/privacy';
import { busyLabel } from '../lib/stages';
import { Icon } from './Icon';
import { Dots, SEAL_HOLD_MS, SealedAmount, SealingText, SealedTag } from './Sealed';
import { EclProg, OkLine, Steps } from './Steps';
import { Switch } from './Switch';

export type Side = 'yes' | 'no' | null;

/** The contract's MAX_ORDER: a bigger order goes through as 0. */
const MAX_ORDER = 500_000_000n;

const NO_WALLET_HINT = {
  local: import.meta.env.DEV ? 'Connect a Hardhat test account, or any wallet on the local node, to take a position.' : '',
  testnet: 'No side is picked for you. Cubra works with any EVM wallet on BSC testnet.',
} as const;

const PLAN = (hide: boolean, loading = false) =>
  [
    {
      stage: 'encrypting',
      // The first encryption of a page load also starts Zama's encryption worker (testnet only).
      label: loading ? 'Loading encryption, once per browser' : hide ? 'Seal side and amount' : 'Seal the amount',
      done: hide ? 'Side and amount sealed' : 'Amount sealed',
    },
    // Phase 2: the private profile signs in this browser; the wallet isn't asked.
    PHASE2
      ? ({ stage: 'signing', label: 'Your profile signs in this browser', done: 'Signed by your profile' } as const)
      : ({ stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' } as const),
    { stage: 'confirming', label: `Recorded on ${ON_CHAIN}` },
  ] as const;

export function Ticket({
  market,
  side,
  setSide,
  hide,
  setHide,
  inSheet,
}: {
  market: Market;
  side: Side;
  setSide: (s: Side) => void;
  hide: boolean;
  setHide: (v: boolean) => void;
  inSheet?: boolean;
}) {
  const me = useMe();
  const actor = useActor();
  const profile = useProfile();
  const openP = useOpenProfile();
  const conn = useConnection();
  const { mutate: switchChain, isPending: switching } = useSwitchChain();
  const { actions, ready } = useActions();
  const bal = useBalances();
  const rev = useReveal();
  const run = useRun();
  const [text, setText] = useState('');
  const [sealedText, setSealedText] = useState('');
  const [placedHide, setPlacedHide] = useState(hide);
  const [loadingEnc, setLoadingEnc] = useState(false);
  // CRITIQUE-01 M1: keep the sealing view on screen until the seal animation finishes, even on a fast chain.
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (!hold) return;
    const t = setTimeout(() => setHold(false), SEAL_HOLD_MS);
    return () => clearTimeout(t);
  }, [hold]);
  const pick = useRef<HTMLDivElement>(null);
  // QUALITY_BAR 11: the encryption worker loads on intent, when a connected wallet has this ticket open.
  usePrefetchEncryption(me.isConnected);

  const amount = parseAmount(text);
  const vaultHandle = bal.data?.vault.handle;
  const balance = valueOf(rev.revealed, vaultHandle);
  const wrongNet = me.isConnected && conn.chainId !== CHAIN_ID;
  const sealing = run.busy || run.stage === 'done' || (hold && !run.error);
  const done = run.stage === 'done' && !run.busy && !run.error && !hold;
  const loading = loadingEnc && run.stage === 'encrypting';

  const onPickKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    // Move from the focused radio (not the checked one), so an arrow from an unpicked group picks the other side.
    const from = (e.target as HTMLElement).closest('[role=radio]')?.classList.contains('no') ? 'no' : 'yes';
    const next: Side = from === 'yes' ? 'no' : 'yes';
    setSide(next);
    pick.current?.querySelector<HTMLButtonElement>(next === 'yes' ? '.yes' : '.no')?.focus();
  };

  const add = (n: bigint) => setText(formatAmount((amount ?? 0n) + n * 1_000_000n).replace(/,/g, ''));

  const place = () => {
    if (!side || !amount || amount === 0n) return;
    setSealedText(formatAmount(amount));
    setPlacedHide(hide);
    setLoadingEnc(MODE === 'testnet' && isFirstEncryption());
    setHold(true);
    void run.run((on) => actions.bet(market.id, side === 'yes', amount, hide, on), {
      title: 'Your sealed position',
      success: 'Position sealed',
      failure: 'Your position wasn’t placed',
      to: `/market/${market.id}`,
      toLabel: 'View market',
    });
  };

  if (done) {
    return (
      <div className="tk-done">
        <OkLine ok title="Position sealed">
          {placedHide
            ? 'Your side and amount are on-chain as ciphertext. Only you can open them. It fills with the next batch.'
            : 'Your amount is on-chain as ciphertext. Only you can open it. Your side is public, as you chose. It fills with the next batch.'}
        </OkLine>
        <Steps run={run} plan={PLAN(placedHide)} />
        <div className="row2">
          <button
            type="button"
            className="btn btn-ghost block"
            onClick={() => {
              run.reset();
              setText('');
              setHide(true);
            }}
          >
            Place another
          </button>
          {run.txHash && explorerTx(run.txHash) && (
            <a className="btn btn-ghost block" href={explorerTx(run.txHash)} target="_blank" rel="noreferrer">
              View on BscScan
              <Icon name="ext" />
            </a>
          )}
        </div>
      </div>
    );
  }

  const over = balance !== undefined && amount !== undefined && amount > balance;
  const tooBig = amount !== undefined && amount > MAX_ORDER;
  const price = side === 'no' ? 10_000 - market.price : market.price;
  // At the odds shown now; the batch sets the real price, which moves with everyone's orders.
  const wins = side && amount && !tooBig ? (amount * 10_000n) / BigInt(price) : undefined;
  const noFunds = balance === 0n;

  // L-02: the run waited for a just-created market's first block (chain/actions.ts whenOpen); the error is calm.
  const opening = run.note === MARKET_OPENING;
  let gold: { label: string; onClick?: () => void; to?: string; disabled?: boolean; busy?: boolean };
  if (!me.isConnected) gold = { label: 'Connect wallet', onClick: openConnect };
  else if (wrongNet) gold = { label: `Switch to ${MODE_LABEL[MODE]}`, onClick: () => switchChain({ chainId: CHAIN_ID }), busy: switching };
  // Phase 2: the wallet never bets; the private profile does.
  else if (PHASE2 && !actor) gold = { label: openP.busy ? 'Sign in your wallet' : 'Open your private profile', onClick: () => void openP.open(), busy: openP.busy };
  else if (noFunds) gold = { label: 'Add funds privately', to: '/money' };
  else if (run.busy && opening) gold = { label: 'Market opens in a moment', busy: true };
  else if (run.busy) gold = { label: loading ? 'Loading encryption' : busyLabel(run.stage, 'Encrypting your position'), busy: true };
  // The sealing view is up before the run reports its first stage, and stays a moment after it ends (the hold).
  else if (sealing) gold = run.stage === 'done' ? { label: 'Position sealed', disabled: true } : { label: loadingEnc ? 'Loading encryption' : 'Encrypting your position', busy: true };
  else if (!side) gold = { label: 'Pick Yes or No', disabled: true };
  else if (!amount) gold = { label: 'Enter an amount', disabled: true };
  else if (tooBig) gold = { label: 'Up to 500 per order', disabled: true };
  else if (!ready) gold = { label: 'Loading encryption', disabled: true };
  else gold = { label: run.error ? 'Try again' : 'Place sealed position', onClick: place };

  return (
    <>
      {!inSheet && (
        <div className="th">
          <h2 className="t-h">Take a position</h2>
          <span className="t-cap">Up to 500 cUSDC per order</span>
        </div>
      )}
      {run.error && (
        <OkLine ok={false} title={run.declined ? 'You declined in your wallet' : opening ? 'Market opens in a moment' : 'Your position wasn’t placed'}>
          {run.declined
            ? 'Nothing was sent. Your amount was never readable outside this browser.'
            : opening
              ? 'Betting starts one block after a market is created. Try again in a few seconds. Nothing was sent.'
              : run.error}
        </OkLine>
      )}
      <div className="side-pick" role="radiogroup" aria-label="Side" ref={pick} onKeyDown={onPickKey}>
        {(['yes', 'no'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={s}
            role="radio"
            aria-checked={side === s}
            tabIndex={side === s || (side === null && s === 'yes') ? 0 : -1}
            disabled={sealing}
            onClick={() => setSide(s)}
          >
            <Icon name="check" />
            {s === 'yes' ? 'Yes' : 'No'} {cents(s === 'yes' ? market.price : 10_000 - market.price)}
          </button>
        ))}
      </div>
      <div className="sw-row">
        <div>
          <b id="hide-l">Hide my side</b>
          <small aria-live="polite">{hide ? SIDE_HIDDEN_SHORT : SIDE_SHOWN_SHORT}</small>
        </div>
        <Switch checked={hide} onChange={setHide} labelledBy="hide-l" disabled={sealing} />
      </div>
      <div className={sealing ? 'amt sealing-on' : 'amt'}>
        <div className="row">
          <label htmlFor={`amt-${inSheet ? 's' : 'd'}`}>Amount</label>
          {sealing ? (
            <SealedTag>{run.stage === 'encrypting' ? 'Sealed in this browser' : 'Sealed'}</SealedTag>
          ) : (
            me.isConnected && (
              <span className="bal">
                Balance <SealedAmount handle={vaultHandle} />
                {balance === undefined ? (
                  <button
                    type="button"
                    className="txtbtn"
                    disabled={rev.busy || !vaultHandle || !ready}
                    onClick={() => vaultHandle && bal.data && void rev.reveal([bal.data.vault])}
                  >
                    {rev.busy ? 'Opening…' : 'Reveal'}
                  </button>
                ) : null}
              </span>
            )
          )}
        </div>
        {sealing ? (
          <div className="seal-in">
            <SealingText text={sealedText} />
            <span className="u">cUSDC</span>
          </div>
        ) : (
          <div className="in">
            <input
              id={`amt-${inSheet ? 's' : 'd'}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={text}
              onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, ''))}
              aria-describedby="amt-hint"
              aria-invalid={text !== '' && amount === undefined}
            />
            <span className="u">cUSDC</span>
          </div>
        )}
        {!sealing && (
          <div className="presets">
            <button type="button" onClick={() => add(1n)}>
              +1
            </button>
            <button type="button" onClick={() => add(10n)}>
              +10
            </button>
            <button type="button" onClick={() => add(100n)}>
              +100
            </button>
            <button
              type="button"
              aria-disabled={balance === undefined}
              title={balance === undefined ? 'Reveal your balance to use Max' : undefined}
              onClick={() => balance !== undefined && setText(formatAmount(balance).replace(/,/g, ''))}
            >
              Max
            </button>
          </div>
        )}
      </div>
      {rev.error && <p className="hint">{rev.error}</p>}
      {!sealing && (over || tooBig || (text !== '' && amount === undefined)) && (
        <p className="hint warn" role="status">
          <Icon name="info" />
          {text !== '' && amount === undefined
            ? 'Use a number with up to 6 decimals.'
            : tooBig
              ? 'One order is at most 500 cUSDC. A bigger one would go through as 0.'
              : 'That’s more than your Cubra balance. It would go through as 0.'}
        </p>
      )}
      {noFunds && !run.busy && <p className="hint">Your Cubra balance is 0. Add funds privately first, then come back.</p>}
      {/* CHALLENGE M-01: participation is public, so say plainly when a market is small enough to deduce from. */}
      {!sealing && (
        <p className="hint few">
          <Icon name="info" />
          {SMALL_MARKET_NOTE}
        </p>
      )}
      <div className="sumrows">
        <div className="r">
          <span>Pays if it wins, about</span>
          <span className="num">{wins === undefined ? 'Pick a side and amount' : `${formatAmount(wins)} cUSDC`}</span>
        </div>
      </div>
      {gold.to ? (
        <Link className="btn btn-gold lg block" to={gold.to}>
          {gold.label}
        </Link>
      ) : (
        <button
          type="button"
          className="btn btn-gold lg block"
          aria-busy={gold.busy || undefined}
          aria-disabled={gold.disabled || undefined}
          disabled={gold.disabled}
          onClick={gold.busy ? undefined : gold.onClick}
        >
          {gold.busy && <EclProg />}
          {gold.label}
        </button>
      )}
      {sealing && <Steps run={run} plan={PLAN(placedHide, loading)} />}
      {run.busy && run.stage === 'wallet' && (
        <div className="walletprompt">
          <span className="mono">{PHASE2 ? 'What the transaction shows' : 'What your wallet will show'}</span>
          {hide ? 'A call to Cubra markets with encrypted inputs. It carries no readable amount or side.' : 'A call to Cubra markets. Your side is readable in it; your amount is not.'}
        </div>
      )}
      <div className="pubsees" aria-live="polite">
        <div className="l">
          <span>The public sees</span>
        </div>
        <div className="v">
          {PHASE2 ? (
            <span className="mono">{profile.status === 'open' ? profile.name : 'Your private profile'}</span>
          ) : me.address ? (
            <span className="mono">{shortAddress(me.address)}</span>
          ) : (
            'Your wallet'
          )}{' '}
          placed a position
        </div>
        <div className="v">
          {hide ? (
            'Side hidden'
          ) : side ? (
            <>
              Side <b className={side === 'yes' ? 'y' : 'n'}>{side === 'yes' ? 'Yes' : 'No'}</b>
            </>
          ) : (
            'Side shown'
          )}
          <span className="steel"> · </span>Amount <Dots label="Sealed" />
        </div>
      </div>
      <p className="hint" id="amt-hint">
        <Icon name="lock" />
        {!me.isConnected
          ? NO_WALLET_HINT[MODE]
          : hide
            ? 'Your amount and side are sealed in this browser before anything is sent.'
            : 'Your amount is sealed in this browser before anything is sent.'}
      </p>
    </>
  );
}
