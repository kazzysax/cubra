import { useState } from 'react';
import { Link } from 'react-router-dom';
import { zeroHash, type Hex } from 'viem';
import { Icon } from '../components/Icon';
import { categoryIcon } from '../components/icons';
import { MarketLogo } from '../components/MarketLogo';
import { Dots, RevealText, SealedAmount, SealedTag, WhoTag } from '../components/Sealed';
import { Empty, ErrorState, NotDeployed } from '../components/States';
import { Steps } from '../components/Steps';
import { CONTRACTS_READY, PERMIT_TTL_DAYS } from '../config/mode';
import { PERMIT_NOTE_FOR } from '../lib/privacy';
import { useActions } from '../data/actionsContext';
import {
  MARKETS_ADDRESS,
  bitOf,
  isRevealed,
  phaseOf,
  useBalances,
  useMarkets,
  useActor,
  useMe,
  useMine,
  useMinimumMet,
  usePayout,
  usePosition,
  usePositions,
  useReveal,
  useRun,
  useVoidReason,
  valueOf,
} from '../data/hooks';
import { PHASE2 } from '../config/phase';
import { BondCredit } from '../components/BondCredit';
import { ProfilePanel } from '../components/Profile';
import { forget, revealed as revealedStore } from '../data/session';
import { openConnect } from '../data/ui';
import { ALREADY_PAID, MarketState, type Market, type Sealed } from '../data/types';
import { formatAmount } from '../lib/format';
import { stateText } from '../lib/marketState';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { timeLeft, useNow } from '../lib/time';

const FINAL = [MarketState.Settled, MarketState.Voided] as number[];

export default function PortfolioPage() {
  const me = useMe();
  const actor = useActor();
  const markets = useMarkets();
  const mine = useMine();
  const now = useNow();
  const [tab, setTab] = useState<'open' | 'done'>('open');

  if (!me.isConnected) {
    return (
      <div className="wrap pb">
        <div className="ph">
          <div>
            <h1 className="d-l">Portfolio</h1>
            <p className="ph-sub">Your amounts open only in this browser, only when you ask.</p>
          </div>
        </div>
        <Empty
          title="Connect to see your positions"
          action={
            <button type="button" className="btn btn-gold" onClick={openConnect}>
              Connect wallet
            </button>
          }
        >
          Your balances and stakes stay sealed until you reveal them here.
        </Empty>
      </div>
    );
  }

  if (PHASE2 && !actor) {
    return (
      <div className="wrap pb">
        <div className="ph">
          <div>
            <h1 className="d-l">Portfolio</h1>
            <p className="ph-sub">Your private profile holds your positions. Open it to see them, only in this browser.</p>
          </div>
        </div>
        <ProfilePanel />
      </div>
    );
  }

  const ids = new Set((mine.data ?? []).map(String));
  const mineMarkets = (markets.data ?? []).filter((m) => ids.has(String(m.id)));
  const open = mineMarkets.filter((m) => !FINAL.includes(m.state)).sort((a, b) => a.closeTime - b.closeTime);
  const done = mineMarkets.filter((m) => FINAL.includes(m.state)).sort((a, b) => b.closeTime - a.closeTime);
  const list = tab === 'open' ? open : done;

  return (
    <div className="wrap pb">
      <div className="ph">
        <div>
          <h1 className="d-l">Portfolio</h1>
          <p className="ph-sub">Your amounts open only in this browser, only when you ask.</p>
        </div>
        <button type="button" className="btn btn-ghost sm only-d" onClick={() => revealedStore.set({})}>
          Hide amounts
        </button>
      </div>
      {!CONTRACTS_READY && <NotDeployed />}
      <Balances />
      <ClaimBar markets={done} />
      <BondCredit />

      <div className="ptabs" role="tablist" aria-label="Positions">
        <button type="button" role="tab" aria-selected={tab === 'open'} onClick={() => setTab('open')}>
          Open<span className="n">{open.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'done'} onClick={() => setTab('done')}>
          Settled<span className="n">{done.length}</span>
        </button>
      </div>
      {markets.isError && <ErrorState error={markets.error} retry={() => void markets.refetch()} />}
      {list.length > 0 ? (
        <table className="ptable">
          <thead>
            <tr>
              <th>Market</th>
              <th>Side</th>
              <th>Stake</th>
              <th>Status</th>
              <th>Payout</th>
              <th>
                <span className="sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <PositionRow key={String(m.id)} m={m} now={now} />
            ))}
          </tbody>
        </table>
      ) : (
        !markets.isLoading &&
        !mine.isLoading && (
          <Empty
            title={tab === 'open' ? 'No open positions' : 'Nothing settled yet'}
            action={
              tab === 'open' ? (
                <Link className="btn btn-ghost" to="/markets">
                  Browse markets
                </Link>
              ) : undefined
            }
          >
            {tab === 'open' ? 'Positions you take show here, sealed.' : 'Settled and cancelled markets show here, with your sealed payout.'}
          </Empty>
        )
      )}
    </div>
  );
}

function Balances() {
  const bal = useBalances();
  const rev = useReveal();
  const { ready } = useActions();
  const b = bal.data;
  const vaultOpen = b ? valueOf(rev.revealed, b.vault.handle) !== undefined : false;
  const cusdcOpen = b ? valueOf(rev.revealed, b.cusdc.handle) !== undefined : false;
  const reveal = (items: Sealed[]) => void rev.reveal(items);
  const hide = (h: Hex) => forget([h]);
  return (
    <>
      <div className="bals">
        <section className="bal-card main" aria-labelledby="b1">
          <div className="k">
            <span id="b1">Cubra balance, ready to bet</span>
            <SealedTag>{vaultOpen ? 'Only you' : 'Sealed'}</SealedTag>
          </div>
          <div className="bal-row">
            <SealedAmount handle={b?.vault.handle} size="big" unit="cUSDC" className="amt-xl" />
            {b && (
              <button type="button" className="txtbtn" disabled={rev.busy || !ready} onClick={() => (vaultOpen ? hide(b.vault.handle) : reveal([b.vault]))}>
                {rev.busy ? 'Opening…' : vaultOpen ? 'Hide' : 'Reveal'}
              </button>
            )}
          </div>
          <div className="sub">
            The public sees <Dots label="Sealed" />
          </div>
          <div className="acts">
            <Link className="btn btn-gold sm" to="/money#add">
              Add funds privately
            </Link>
            <Link className="btn btn-ghost sm" to="/money#out">
              Cash out
            </Link>
          </div>
        </section>
        <section className="bal-card" aria-labelledby="b2">
          <div className="k">
            <span id="b2">Wallet, confidential</span>
            <SealedTag>{cusdcOpen ? 'Only you' : 'Sealed'}</SealedTag>
          </div>
          <div className="bal-row">
            <SealedAmount handle={b?.cusdc.handle} size="big" unit="cUSDC" className="amt-xl" />
            {b && (
              <button type="button" className="txtbtn" disabled={rev.busy || !ready} onClick={() => (cusdcOpen ? hide(b.cusdc.handle) : reveal([b.cusdc]))}>
                {rev.busy ? 'Opening…' : cusdcOpen ? 'Hide' : 'Reveal'}
              </button>
            )}
          </div>
          <div className="sub">cUSDC in your wallet, not yet in Cubra</div>
          <div className="acts">
            <Link className="btn btn-ghost sm" to="/money#add">
              Move into Cubra
            </Link>
          </div>
        </section>
        <section className="bal-card" aria-labelledby="b3">
          <div className="k">
            <span id="b3">Wallet, public</span>
            <WhoTag all>Everyone</WhoTag>
          </div>
          <div className="amt-xl fog">
            {b ? formatAmount(b.usdc) : <span className="sk" style={{ display: 'inline-block', width: 120, height: 36 }} />}
            <span className="unit">USDC</span>
          </div>
          <div className="sub">Plain USDC. Anyone can see this amount.</div>
          <div className="acts">
            <Link className="btn btn-ghost sm" to="/money#get">
              Get test USDC
            </Link>
          </div>
        </section>
      </div>
      {rev.busy && rev.stage === 'permit' && (
        <p className="hint" style={{ marginTop: 12 }}>
          {PERMIT_NOTE_FOR(PERMIT_TTL_DAYS)}
        </p>
      )}
      {rev.error && (
        <p className="hint" role="alert" style={{ marginTop: 12 }}>
          {rev.error}
        </p>
      )}
    </>
  );
}

/** Settled or cancelled markets the user hasn't claimed yet. */
function ClaimBar({ markets }: { markets: Market[] }) {
  return <ClaimBarInner key={markets.map((m) => String(m.id)).join(',')} markets={markets} />;
}

function ClaimBarInner({ markets }: { markets: Market[] }) {
  const { actions, ready } = useActions();
  const run = useRun();
  const [todo, setTodo] = useState<Market[] | null>(null);
  // How many of the claims found the position already paid (the keeper claims for every position).
  const [paidFirst, setPaidFirst] = useState(0);
  const claimable = useClaimable(markets);
  const list = todo ?? claimable;
  if (list.length === 0 && run.stage !== 'done') return null;
  const settled = list.filter((m) => m.state === MarketState.Settled).length;
  const voided = list.length - settled;
  const what =
    settled && voided
      ? `${list.length} markets ended.`
      : settled
        ? `${settled} market${settled > 1 ? 's' : ''} settled.`
        : `${voided} market${voided > 1 ? 's' : ''} cancelled.`;
  return (
    <div className="claimbar">
      <span className="cat" style={{ width: 36, height: 36 }}>
        <Icon name={list[0] ? categoryIcon(list[0].category) : 'check'} />
      </span>
      <div className="t">
        {run.stage === 'done' && !run.error ? (
          <>
            <b>Paid to your Cubra balance.</b>{' '}
            {paidFirst === list.length ? 'It was claimed for you first, so nothing was sent.' : 'Sealed. Only you can open it.'}
          </>
        ) : (
          <>
            <b>{what}</b> Not paid yet: claim to add {settled && voided ? 'your payouts and refunds' : settled ? 'your payout' : 'your refund'} to your balance. Only you
            will see the amount.
          </>
        )}
        {(run.busy || run.error) && (
          <div style={{ marginTop: 10 }}>
            <Steps run={run} plan={TX_STEPS} />
            {run.error && <p className="hint">{run.error}</p>}
          </div>
        )}
      </div>
      {!(run.stage === 'done' && !run.error) && (
        <button
          type="button"
          className="btn btn-quiet sm"
          disabled={!ready || run.busy}
          aria-busy={run.busy || undefined}
          onClick={() => {
            setTodo(list);
            setPaidFirst(0);
            void run.run(
              async (on) => {
                // actions.claim reads `claimed` first and sends nothing for a position the keeper already paid.
                let first = 0;
                for (const m of list)
                  await actions.claim(m.id, (stage, info) => {
                    if (info?.note === ALREADY_PAID) first++;
                    on(stage, info);
                  });
                setPaidFirst(first);
              },
              { title: 'Your claims', success: 'Paid to your Cubra balance', failure: 'A claim didn’t go through', to: '/portfolio', toLabel: 'View portfolio' },
            );
          }}
        >
          {run.busy ? busyLabel(run.stage) : list.length > 1 ? 'Claim all' : settled ? 'Claim payout' : 'Claim refund'}
        </button>
      )}
    </div>
  );
}

/** Which of these final markets still have an unclaimed position (positionOf for each, shared cache). */
function useClaimable(markets: Market[]): Market[] {
  const qs = usePositions(markets.map((m) => m.id));
  return markets.filter((_, i) => {
    const p = qs[i]?.data;
    return p && !p.claimed && (p.stakeYes !== zeroHash || p.stakeNo !== zeroHash);
  });
}

function PositionRow({ m, now }: { m: Market; now: number }) {
  const pos = usePosition(m.id);
  const p = pos.data;
  const payout = usePayout(m.id, Boolean(p?.claimed));
  // H-02: after a claim in a settled market, only this account may decrypt the sealed "minimum met" bit.
  const metQ = useMinimumMet(m.id, Boolean(p?.claimed) && m.state === MarketState.Settled);
  const rev = useReveal();
  const { ready } = useActions();
  const why = useVoidReason(m).data;
  const phase = phaseOf(m, now);
  const final = m.state === MarketState.Settled || m.state === MarketState.Voided;

  const contract = MARKETS_ADDRESS;
  const items: Sealed[] = p && contract ? [p.stakeYes, p.stakeNo].filter((h) => h !== zeroHash).map((handle) => ({ handle, contract })) : [];
  if (p?.claimed && payout.data && payout.data.handle !== zeroHash) items.push(payout.data);
  const met = metQ.data && metQ.data.handle !== zeroHash ? metQ.data : undefined;
  if (p?.claimed && met) items.push(met);
  // Shown only on this account's own screen, from its own decryption.
  const belowMinimum = Boolean(p?.claimed) && m.state === MarketState.Settled && bitOf(rev.revealed, met?.handle) === false;
  const yes = p ? valueOf(rev.revealed, p.stakeYes) : undefined;
  const no = p ? valueOf(rev.revealed, p.stakeNo) : undefined;
  const pay = payout.data ? valueOf(rev.revealed, payout.data.handle) : undefined;
  const open = items.length > 0 && items.every((i) => isRevealed(rev.revealed, i.handle));
  const publicSide = p && (p.publicYes || p.publicNo);

  let side;
  if (yes !== undefined && no !== undefined && (yes > 0n || no > 0n)) {
    const w = yes > 0n && no > 0n ? 'Both' : yes > 0n ? 'Yes' : 'No';
    side = (
      <>
        <span className={`tag ${w === 'Yes' ? 'yes' : w === 'No' ? 'no' : ''}`}>{w}</span>{' '}
        {publicSide ? <span className="t-cap">public</span> : <SealedTag>Only you</SealedTag>}
      </>
    );
  } else if (publicSide && p) {
    const w = p.publicYes && p.publicNo ? 'Both' : p.publicYes ? 'Yes' : 'No';
    side = (
      <>
        <span className={`tag ${w === 'Yes' ? 'yes' : w === 'No' ? 'no' : ''}`}>{w}</span> <span className="t-cap">public</span>
      </>
    );
  } else side = <SealedTag>Hidden</SealedTag>;

  const status =
    phase === 'open' || phase === 'closing' ? (
      <>
        <span className="fog">Open</span> <span className="steel">· {timeLeft(m.closeTime, now)}</span>
      </>
    ) : (
      // CRITIQUE-01 m14: once claimed (by you, or by the keeper's claimFor), the row says so instead of "payouts open".
      <span className="fog">
        {p?.claimed && final
          ? m.state === MarketState.Voided
            ? 'Refunded to your balance'
            : belowMinimum
              ? 'Refunded: minimum not met'
              : 'Paid to your balance'
          : stateText(m, phase, why)}
      </span>
    );

  return (
    <tr>
      <td>
        <div className="mk">
          <MarketLogo m={m} size={36} />
          <div className="q">
            <Link to={`/market/${m.id}`} className="qlink">
              {m.question}
            </Link>
            <small>{m.category}</small>
          </div>
        </div>
      </td>
      <td data-k="Side">{p ? side : <Dots label="Loading" />}</td>
      <td data-k="Stake">
        <span className="cellsv">
          {yes !== undefined && no !== undefined ? (
            <>
              <RevealText className="val" text={formatAmount(yes + no)} animate />
              <SealedTag>Only you</SealedTag>
            </>
          ) : (
            <Dots label="Sealed. Only you can reveal it." />
          )}
        </span>
      </td>
      <td data-k="Status">{status}</td>
      <td data-k="Payout">
        {p?.claimed ? (
          pay !== undefined ? (
            <span className="cellsv">
              <RevealText className="val" text={formatAmount(pay)} animate />
              <SealedTag>Only you</SealedTag>
            </span>
          ) : (
            <span className="cellsv">
              <Dots label="Paid and sealed. Ready to reveal, only you can." />
              <span className="steel rdy">Ready to reveal</span>
            </span>
          )
        ) : final ? (
          <span className="fog">{m.state === MarketState.Voided ? 'Refund not paid yet' : 'Not paid yet'}</span>
        ) : (
          <span className="steel">After settlement</span>
        )}
      </td>
      <td>
        {items.length > 0 &&
          (open ? (
            <button type="button" className="txtbtn" onClick={() => forget(items.map((i) => i.handle))}>
              Hide
            </button>
          ) : (
            <button type="button" className="txtbtn" disabled={rev.busy || !ready || metQ.isLoading} onClick={() => void rev.reveal(items)}>
              {rev.busy ? 'Opening…' : 'Reveal'}
            </button>
          ))}
      </td>
    </tr>
  );
}
