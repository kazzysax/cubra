/**
 * The ticket: "Take a position". Side picker, Hide my side (on by default), amount, the gold
 * "Place sealed position", the live "The public sees" line, and the real steps while it runs.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useConnection, useSwitchChain } from 'wagmi';
import { CHAIN_ID, explorerTx, IS_DEMO, MODE, MODE_LABEL, ON_CHAIN } from '../config/mode';
import { useActions } from '../data/actionsContext';
import { useBalances, useMe, useParams, useReveal, useRun, valueOf } from '../data/hooks';
import { openConnect } from '../data/ui';
import type { Market } from '../data/types';
import { formatAmount, parseAmount, shortAddress } from '../lib/format';
import { SIDE_HIDDEN_SHORT, SIDE_SHOWN_SHORT } from '../lib/privacy';
import { busyLabel } from '../lib/stages';
import { Icon } from './Icon';
import { Dots, SealedAmount, SealingText, SealedTag } from './Sealed';
import { EclProg, OkLine, Steps } from './Steps';
import { Switch } from './Switch';

export type Side = 'yes' | 'no' | null;

const NO_WALLET_HINT = {
  demo: 'No side is picked for you. The demo wallet uses sample funds; nothing is sent to a chain.',
  local: 'No side is picked for you. Use a Hardhat test account, or any EVM wallet on the local node.',
  testnet: 'No side is picked for you. Cubra works with any EVM wallet on BSC testnet.',
} as const;

const PLAN = (hide: boolean) =>
  [
    { stage: 'encrypting', label: hide ? 'Seal side and amount' : 'Seal the amount', done: hide ? 'Side and amount sealed' : 'Amount sealed' },
    { stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' },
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
  const conn = useConnection();
  const { mutate: switchChain, isPending: switching } = useSwitchChain();
  const { actions, ready } = useActions();
  const params = useParams();
  const bal = useBalances();
  const rev = useReveal();
  const run = useRun();
  const [text, setText] = useState('');
  const [sealedText, setSealedText] = useState('');
  const [placedHide, setPlacedHide] = useState(hide);
  const pick = useRef<HTMLDivElement>(null);

  const amount = parseAmount(text);
  const vaultHandle = bal.data?.vault.handle;
  const balance = valueOf(rev.revealed, vaultHandle);
  const minStake = params.data?.minStake ?? 1_000_000n;
  const fee = params.data ? params.data.feeBps / 100 : undefined;
  const wrongNet = !IS_DEMO && me.isConnected && conn.chainId !== CHAIN_ID;
  const sealing = run.busy || run.stage === 'done';
  const done = run.stage === 'done' && !run.busy && !run.error;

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
    void run.run((on) => actions.bet(market.id, side === 'yes', amount, hide, on));
  };

  if (done) {
    return (
      <div className="tk-done">
        <OkLine ok title="Position sealed">
          {placedHide
            ? 'Your side and amount are on-chain as ciphertext. Only you can open them.'
            : 'Your amount is on-chain as ciphertext. Only you can open it. Your side is public, as you chose.'}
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
  const under = amount !== undefined && amount > 0n && amount < minStake;
  const noFunds = balance === 0n;

  let gold: { label: string; onClick?: () => void; to?: string; disabled?: boolean; busy?: boolean };
  if (!me.isConnected) gold = { label: 'Connect wallet', onClick: openConnect };
  else if (wrongNet) gold = { label: `Switch to ${MODE_LABEL[MODE]}`, onClick: () => switchChain({ chainId: CHAIN_ID }), busy: switching };
  else if (noFunds) gold = { label: 'Add funds privately', to: '/money' };
  else if (run.busy) gold = { label: busyLabel(run.stage, 'Encrypting your position'), busy: true };
  else if (!side) gold = { label: 'Pick Yes or No', disabled: true };
  else if (!amount) gold = { label: 'Enter an amount', disabled: true };
  else if (!ready) gold = { label: 'Loading encryption', disabled: true };
  else gold = { label: run.error ? 'Try again' : 'Place sealed position', onClick: place };

  return (
    <>
      {!inSheet && (
        <div className="th">
          <h2 className="t-h">Take a position</h2>
          {fee !== undefined && <span className="t-cap">Fee {fee}%{MODE === 'testnet' ? ' on testnet' : ''}</span>}
        </div>
      )}
      {run.error && (
        <OkLine ok={false} title={run.declined ? 'You declined in your wallet' : 'Your position wasn’t placed'}>
          {run.declined ? 'Nothing was sent. Your amount was never readable outside this browser.' : run.error}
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
            disabled={run.busy}
            onClick={() => setSide(s)}
          >
            <Icon name="check" />
            {s === 'yes' ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
      <div className="sw-row">
        <div>
          <b id="hide-l">Hide my side</b>
          <small aria-live="polite">{hide ? SIDE_HIDDEN_SHORT : SIDE_SHOWN_SHORT}</small>
        </div>
        <Switch checked={hide} onChange={setHide} labelledBy="hide-l" disabled={run.busy} />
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
      {!sealing && (over || under || (text !== '' && amount === undefined)) && (
        <p className="hint warn" role="status">
          <Icon name="info" />
          {text !== '' && amount === undefined
            ? 'Use a number with up to 6 decimals.'
            : over
              ? 'That’s more than your Cubra balance. It would go through as 0.'
              : `Bets under ${formatAmount(minStake)} cUSDC don’t count toward the ${params.data?.minBettors ?? 3}-a-side minimum.`}
        </p>
      )}
      {noFunds && !run.busy && <p className="hint">Your Cubra balance is 0. Add funds privately first, then come back.</p>}
      <div className="sumrows">
        <div className="r">
          <span>Your payout</span>
          <span>Sealed. Only you will see it.</span>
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
      {run.busy && <Steps run={run} plan={PLAN(hide)} />}
      {run.busy && run.stage === 'wallet' && (
        <div className="walletprompt">
          <span className="mono">What your wallet will show</span>
          {hide ? 'A call to Cubra markets with encrypted inputs. It carries no readable amount or side.' : 'A call to Cubra markets. Your side is readable in it; your amount is not.'}
        </div>
      )}
      <div className="pubsees" aria-live="polite">
        <div className="l">
          <span>The public sees</span>
        </div>
        <div className="v">
          {me.address ? <span className="mono">{shortAddress(me.address)}</span> : 'Your wallet'} placed a position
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
