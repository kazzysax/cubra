/**
 * Money, Phase 2 (docs/PHASE2.md §5, CONFIDENTIALITY §5). Rendered only when VITE_PHASE2 is on.
 * In:  Shield (wallet) → Deposit into a round (wallet, the profile encrypted) → Claim from the round (profile).
 * Out: Withdraw into a round (profile; amount and destination encrypted) → Pay out (the relayer, after close).
 * The wallet never bets and never holds a Cubra balance. Each step says what the public sees.
 */
import { useEffect, useId, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getAddress, isAddress, type Address } from 'viem';
import { Icon } from '../components/Icon';
import { MoneyStep } from '../components/MoneyStep';
import { ProfilePanel } from '../components/Profile';
import { Dots, SealedAmount, SealedTag, WhoTag } from '../components/Sealed';
import { Empty, NotDeployed } from '../components/States';
import { OkLine, Steps, type StepDef } from '../components/Steps';
import { CHAIN_ID, CONTRACTS_READY, IS_DEMO } from '../config/mode';
import { usePrefetchEncryption } from '../config/zamaWorker';
import { useActions } from '../data/actionsContext';
import {
  useActor,
  useBalances,
  useMe,
  useFreeOneTime,
  useMyDepositRounds,
  useMyWithdrawals,
  useOpenDepositRound,
  useOpenWithdrawalRound,
  useReveal,
  useRoundRules,
  useRun,
  useWalletBalances,
  valueOf,
  friendlyError,
} from '../data/hooks';
import { forget } from '../data/session';
import { openConnect } from '../data/ui';
import type { RoundInfo, Sealed } from '../data/types';
import { formatAmount, shortAddress } from '../lib/format';
import { PLANS, REC, SEAL, TEST_MINT } from '../lib/moneyPlans';
import { P2, P2_ROUND_RULE } from '../lib/privacy';
import { chainNow } from '../lib/time';
import { claimBatches } from '../profile/shared/claims';
import { closePolicyFor, shouldClose } from '../profile/shared/closePolicy';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { noteDepositRound, noteWithdrawal, oneTimeKeyFile, spendOneTime, useProfile, withdrawalsOf, type PendingWithdrawal } from '../profile/store';

const SIGN = { stage: 'signing', label: 'Your profile signs in this browser', done: 'Signed by your profile' } as const;
const PROFILE_TX: readonly StepDef[] = [SIGN, REC];
const PROFILE_SEALED_TX: readonly StepDef[] = [SEAL, SIGN, REC];
const RELAYED: readonly StepDef[] = [{ stage: 'relayer', label: 'The relayer sends the payout and pays its gas', done: 'Sent by the relayer' }, REC];

/** Amounts deposited from this tab, in memory only, for the "don't withdraw exactly what you deposited" warning. */
const depositedHere = new Set<string>();

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Live slots (vault round 2: taken-back slots don't count). "Ready to close" only once the services would close it. */
function roundState(r: RoundInfo, min: number | undefined, noun: string): string {
  const n = r.live;
  const s = n === 1 ? '' : 's';
  if (r.closed) return `closed with ${n} ${noun}${s}`;
  if (canClose(r)) return `${n} ${noun}${s}, ready to close`;
  if (r.closable) return `open, ${n} ${noun}${s} so far, closing at ${CLOSE_POLICY.targetSize} or ${policyWait()} after it opened`;
  if (min !== undefined && n < min) return `open, ${n} of ${min} ${noun}s so far`;
  return `open, ${n} ${noun}${s} so far`;
}

/**
 * P2-L-04: the app closes a round only when the services' close policy would (target size in live slots, or the
 * maximum wait): profile/shared/closePolicy.ts, a byte-for-byte copy of services/lib/closePolicy.ts. Demo: local.
 */
const CLOSE_POLICY = closePolicyFor(IS_DEMO ? 31337 : CHAIN_ID);
const canClose = (r: RoundInfo) => shouldClose({ ...r, liveSlots: r.live, openedAt: BigInt(r.openedAt) }, CLOSE_POLICY, BigInt(chainNow()));
const policyWait = () => {
  const h = CLOSE_POLICY.maxWaitSeconds / 3600;
  return Number.isInteger(h) ? `${h} ${h === 1 ? 'hour' : 'hours'}` : `${Math.round(CLOSE_POLICY.maxWaitSeconds / 60)} minutes`;
};

export default function MoneyPhase2() {
  const me = useMe();
  const profile = useProfile();
  const actor = useActor();
  const wb = useWalletBalances();
  const bal = useBalances();
  const rev = useReveal();
  const { actions, ready } = useActions();
  const mint = useRun();
  const rules = useRoundRules();
  const dround = useOpenDepositRound();
  const { hash } = useLocation();
  usePrefetchEncryption(me.isConnected);

  useEffect(() => {
    if (!hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);

  const usdc = wb.data?.usdc;
  const cusdcS = wb.data?.cusdc;
  const vaultS = bal.data?.vault;
  const cusdc = cusdcS ? valueOf(rev.revealed, cusdcS.handle) : undefined;
  const vault = vaultS ? valueOf(rev.revealed, vaultS.handle) : undefined;
  const reveal = (s: Sealed | undefined) => s && void rev.reveal([s]);
  const name = profile.name ?? 'Your profile';
  const needBackup = profile.status === 'open' && profile.determinism === 'differs' && !profile.backedUp;
  const r = rules.data;
  const rule = r ? P2_ROUND_RULE(r.min, r.max, r.window) : undefined;
  const dr = dround.data;

  const head = (
    <div className="ph">
      <div>
        <h1 className="d-l">Money</h1>
        <p className="ph-sub">Your wallet shields and deposits. Your private profile bets, claims and withdraws. Nobody can link the two.</p>
      </div>
      {me.isConnected && (
        <button
          type="button"
          className="btn btn-quiet sm"
          id="get"
          disabled={mint.busy || !ready}
          aria-busy={mint.busy || undefined}
          onClick={() => void mint.run((on) => actions.mintUsdc(TEST_MINT, on), { title: 'Test USDC', success: 'Test USDC received', to: '/money', toLabel: 'Open Money' })}
        >
          {mint.busy ? busyLabel(mint.stage) : `Get ${formatAmount(TEST_MINT).replace(/\.00$/, '')} test USDC`}
        </button>
      )}
    </div>
  );

  if (!me.isConnected) {
    return (
      <div className="wrap pb">
        {head}
        <Empty
          title="Connect to move funds"
          action={
            <button type="button" className="btn btn-gold" onClick={openConnect}>
              Connect wallet
            </button>
          }
        >
          Add funds privately into a deposit round, then bet from your private profile.
        </Empty>
      </div>
    );
  }

  return (
    <div className="wrap pb p2">
      {head}
      {!IS_DEMO && !CONTRACTS_READY && <NotDeployed />}
      {(mint.busy || mint.error || mint.stage === 'done') && (
        <div className="mint-st">
          {mint.stage === 'done' && !mint.error ? (
            <OkLine ok title="Test USDC received">Public: your wallet received {formatAmount(TEST_MINT)} USDC. Normal USDC is always public.</OkLine>
          ) : (
            <>
              <Steps run={mint} plan={TX_STEPS} />
              {mint.error && <p className="hint">{mint.error}</p>}
            </>
          )}
        </div>
      )}

      <ProfilePanel />

      <div className="flow" aria-label="Where your funds are">
        <div className="node">
          <div className="k">
            <span>Wallet, public</span>
            <WhoTag all>Everyone</WhoTag>
          </div>
          <div className="v fog num">
            {usdc !== undefined ? formatAmount(usdc) : <span className="sk" style={{ display: 'inline-block', width: 90, height: 22 }} />}
            <span className="u">USDC</span>
          </div>
        </div>
        <Icon name="arrowright" className="fl-ar" />
        <div className="node">
          <div className="k">
            <span>Wallet, confidential</span>
            <SealedTag>{cusdc !== undefined ? 'Only you' : 'Sealed'}</SealedTag>
          </div>
          <div className="v num">
            <SealedAmount handle={cusdcS?.handle} unit="cUSDC" />
            {cusdcS && (
              <button type="button" className="txtbtn" disabled={rev.busy || !ready} onClick={() => (cusdc !== undefined ? forget([cusdcS.handle]) : reveal(cusdcS))}>
                {cusdc !== undefined ? 'Hide' : 'Reveal'}
              </button>
            )}
          </div>
        </div>
        <Icon name="arrowright" className="fl-ar" />
        <div className="node node-p">
          <div className="k">
            <span>Profile, Cubra balance</span>
            <SealedTag>{vault !== undefined ? 'Only your profile' : 'Sealed'}</SealedTag>
          </div>
          <div className="v num">
            {actor ? (
              <>
                <SealedAmount handle={vaultS?.handle} unit="cUSDC" />
                {vaultS && (
                  <button type="button" className="txtbtn" disabled={rev.busy || !ready} onClick={() => (vault !== undefined ? forget([vaultS.handle]) : reveal(vaultS))}>
                    {vault !== undefined ? 'Hide' : 'Reveal'}
                  </button>
                )}
              </>
            ) : (
              <span className="fine">Open your profile to see it</span>
            )}
          </div>
        </div>
      </div>
      {rev.error && <p className="hint">{rev.error}</p>}

      <div className="money">
        <section className="mcard2" id="add" aria-labelledby="add-h">
          <header>
            <h2 className="t-title" id="add-h">
              Add funds privately
            </h2>
            <p>USDC → cUSDC → a deposit round → your profile. Your wallet sends the first two, your profile claims.</p>
          </header>
          <MoneyStep
            n={1}
            title="Shield USDC into cUSDC"
            sub="Zama’s wrapper turns public USDC into confidential cUSDC, 1 to 1. Skip it if you hold cUSDC."
            who={(a) => (
              <>
                <WhoTag all>Public</WhoTag>
                <span>Your wallet shielded {a ? `${formatAmount(a)} USDC` : 'this amount of USDC'}. Normal USDC is always public.</span>
              </>
            )}
            max={usdc}
            unit="USDC"
            label="Shield"
            plan={PLANS.shield}
            toast={{ title: 'Shielding USDC', success: 'Shielded into cUSDC', to: '/money#add' }}
            done="Shielded. It’s now cUSDC in your wallet, sealed."
            check={(a) => (usdc !== undefined && a > usdc ? 'That’s more than the USDC in your wallet.' : undefined)}
            act={(a, on) => actions.shield(a, on)}
            ready={ready}
          />
          <MoneyStep
            n={2}
            title="Deposit into a round"
            sub={dr ? `Round #${dr.id}: ${dr.slots === 0 ? 'opens with your deposit' : roundState(dr, r?.min, 'deposit')}. ${rule ?? ''}` : 'Your deposit joins the open round with everyone else’s.'}
            who={() => (
              <>
                <WhoTag all>Public</WhoTag>
                <span>
                  {P2.deposit(dr ? String(dr.id) : '…')} · Amount <Dots label="Sealed" /> · For which profile <Dots label="Sealed" />
                </span>
              </>
            )}
            max={cusdc}
            maxHint="Reveal your cUSDC to use Max"
            unit="cUSDC"
            label="Deposit"
            gold={Boolean(actor)}
            plan={PLANS.deposit}
            seal
            toast={{ title: 'Your private deposit', success: 'Deposited into a round', to: '/money#add' }}
            done="Deposited. Once the round closes, claim it from your profile."
            check={(a) => (cusdc !== undefined && a > cusdc ? 'That’s more than your cUSDC. It would go through as 0.' : undefined)}
            blocked={!actor ? 'Open your private profile first: the deposit is encrypted for it.' : needBackup ? 'Download your profile backup first. Your wallet doesn’t sign the same way twice.' : undefined}
            act={async (a, on) => {
              const id = await actions.depositToRound(a, actor as Address, on);
              noteDepositRound(me.address as Address, id);
              depositedHere.add(a.toString());
            }}
            ready={ready}
          />
          <ClaimStep name={name} min={r?.min} next={dr?.id} />
          <p className="hint tip">
            <Icon name="info" />
            {P2.timing}
          </p>
        </section>

        <section className="mcard2" id="out" aria-labelledby="out-h">
          <header>
            <h2 className="t-title" id="out-h">
              Cash out privately
            </h2>
            <p>Your profile → a withdrawal round → any address. Take cUSDC to stay shielded, or USDC.</p>
          </header>
          <WithdrawStep name={name} vault={vault} rule={rule} />
          <PayOutStep min={r?.min} />
          <p className="hint tip">
            <Icon name="info" />
            {P2.gas}
          </p>
        </section>
      </div>
      <p className="fine p2-policy">{P2.relayerPolicy}</p>
    </div>
  );
}

function StepHead({ n, title, sub }: { n: number; title: string; sub: string }) {
  return (
    <div className="mstep-h">
      <span className="n" aria-hidden="true">
        {n}
      </span>
      <div>
        <h3>{title}</h3>
        <p>{sub}</p>
      </div>
    </div>
  );
}

function ClaimStep({ name, min, next }: { name: string; min: number | undefined; next: bigint | undefined }) {
  const q = useMyDepositRounds();
  const actor = useActor();
  const { actions, ready } = useActions();
  const run = useRun();
  const rules = useRoundRules();
  const [results, setResults] = useState<{ id: bigint; ok: boolean; note?: string }[]>([]);
  const rows = [...(q.data?.mine ?? [])].sort((a, b) => Number(b.id - a.id));
  const toClaim = q.data?.toClaim ?? [];
  // P2-H-01, P2-R-02: claim every closed round since the profile's first. Rounds go in batches of at most
  // maxRoundSize slots (claimDepositRounds, one transaction each); a batch that fails is retried round by round,
  // and a round that still fails doesn't stop the rest. Each round's result is listed.
  const claimAll = () => {
    setResults([]);
    void run.run(
      async (on) => {
        // profile/shared/claims.ts, a byte-for-byte copy of services/lib/claims.ts.
        const batches = claimBatches(toClaim, rules.data?.max ?? 40);
        const out: { id: bigint; ok: boolean; note?: string }[] = [];
        const note = (x: { id: bigint; ok: boolean; note?: string }) => {
          out.push(x);
          setResults([...out]);
        };
        for (const b of batches) {
          try {
            await actions.claimDepositRounds(b, on);
            for (const id of b) note({ id, ok: true });
          } catch (e) {
            if (b.length === 1) {
              note({ id: b[0], ok: false, note: friendlyError(e) });
              continue;
            }
            for (const id of b)
              try {
                await actions.claimDepositRound(id, on);
                note({ id, ok: true });
              } catch (e2) {
                note({ id, ok: false, note: friendlyError(e2) });
              }
          }
        }
        const failed = out.filter((x) => !x.ok).length;
        if (failed) throw new Error(`${failed} of ${out.length} ${out.length === 1 ? 'round' : 'rounds'} couldn’t be claimed yet. The rest are in your profile. Try again later.`);
      },
      { title: toClaim.length === 1 ? `Claim from round #${toClaim[0].id}` : `Claim from ${toClaim.length} rounds`, success: 'Claimed into your profile', to: '/money#claim', toLabel: 'Open Money' },
    );
  };
  return (
    <div className="mstep" id="claim">
      <StepHead n={3} title="Claim from the round" sub="After the round closes, your profile claims what your wallet put in. The vault matches it on encrypted data." />
      <div className="mstep-b">
        {rows.length === 0 ? (
          <p className="fine">Nothing to claim yet. After you deposit, the round closes, then your profile claims.</p>
        ) : (
          <ul className="rounds">
            {rows.map((r) => (
              <DepositRow key={String(r.id)} r={r} min={min} />
            ))}
          </ul>
        )}
        {actor && toClaim.length > 0 && (
          <div className="claim-all">
            <p className="fine">{P2.claimAll(toClaim.length)}</p>
            <button type="button" className="btn btn-ghost sm" disabled={!ready || run.busy} aria-busy={run.busy || undefined} onClick={claimAll}>
              {run.busy ? busyLabel(run.stage) : toClaim.length === 1 ? 'Claim' : `Claim all ${toClaim.length}`}
            </button>
          </div>
        )}
        {(run.busy || run.error) && <Steps run={run} plan={PROFILE_TX} />}
        {results.length > 0 && (
          <ul className="claim-res" aria-live="polite">
            {results.map((x) => (
              <li key={String(x.id)} className={x.ok ? 'ok' : 'no'}>
                <Icon name={x.ok ? 'check' : 'alert'} />
                <span>
                  Round #{String(x.id)}: {x.ok ? 'claimed' : x.note}
                </span>
              </li>
            ))}
          </ul>
        )}
        {run.error && <p className="hint">{run.error}</p>}
        {!actor && rows.some((r) => r.closed && !r.claimed) && <p className="fine">Open your profile to claim.</p>}
        <p className="who-line">
          <WhoTag all>Public</WhoTag>
          <span>
            {P2.claim(name, rows[0] ? String(rows[0].id) : next !== undefined ? String(next) : '…')} · Amount <Dots label="Sealed" /> · Which deposits <Dots label="Sealed" />
          </span>
        </p>
      </div>
    </div>
  );
}

type MyDeposit = RoundInfo & { claimed: boolean; back: boolean; hasSlot: boolean };

function DepositRow({ r, min }: { r: MyDeposit; min: number | undefined }) {
  const { actions, ready } = useActions();
  const close = useRun();
  const back = useRun();
  const busy = close.busy || back.busy;
  return (
    <li className="round">
      <div className="round-l">
        <b className="num">Round #{String(r.id)}</b>
        <span>{r.back ? 'taken back to your wallet' : r.claimed ? 'claimed by your profile' : r.closed ? 'closed, ready to claim' : roundState(r, min, 'deposit')}</span>
        {r.closed && !r.claimed && <small>{P2.roundHides(r.live - 1)}</small>}
        {!r.closed && r.refundable && r.hasSlot && !r.back && <small>{P2.stuck}</small>}
      </div>
      {r.back ? (
        <span className="round-ok">
          <Icon name="check" />
          Taken back
        </span>
      ) : r.claimed ? (
        <span className="round-ok">
          <Icon name="check" />
          Claimed
        </span>
      ) : r.closed ? (
        <span className="round-wait">To claim</span>
      ) : r.refundable && r.hasSlot ? (
        <button
          type="button"
          className="btn btn-quiet sm"
          disabled={!ready || busy}
          aria-busy={back.busy || undefined}
          onClick={() => void back.run((on) => actions.refundDeposit(r.id, on), { title: `Take back round #${r.id}`, success: 'Back in your wallet as cUSDC', to: '/money#claim', toLabel: 'Open Money' })}
        >
          {back.busy ? busyLabel(back.stage) : 'Get it back'}
        </button>
      ) : canClose(r) ? (
        <button
          type="button"
          className="btn btn-quiet sm"
          disabled={!ready || busy}
          aria-busy={close.busy || undefined}
          onClick={() => void close.run((on) => actions.closeDepositRound(on), { title: `Close round #${r.id}`, success: 'Round closed', to: '/money#claim', toLabel: 'Open Money' })}
        >
          {close.busy ? busyLabel(close.stage) : 'Close round'}
        </button>
      ) : (
        <span className="round-wait">Waiting to close</span>
      )}
      {(close.busy || close.error) && <Steps run={close} plan={TX_STEPS} />}
      {(back.busy || back.error) && <Steps run={back} plan={TX_STEPS} />}
      {(close.error || back.error) && <p className="hint">{close.error ?? back.error}</p>}
    </li>
  );
}

function WithdrawStep({ name, vault, rule }: { name: string; vault: bigint | undefined; rule: string | undefined }) {
  const me = useMe();
  const actor = useActor();
  const free = useFreeOneTime();
  const { actions, ready } = useActions();
  const [kind, setKind] = useState<'onetime' | 'other'>('onetime');
  const [toUSDC, setToUSDC] = useState(false);
  const [typed, setTyped] = useState('');
  const wround = useOpenWithdrawalRound(toUSDC);
  const id = useId();
  // P2-M-01, P2-M-02: each withdrawal gets the next one-time address nobody has used on-chain.
  const ot = actor ? (free.data ?? undefined) : undefined;
  const typedOk = isAddress(typed.trim());
  const dest: Address | undefined = kind === 'onetime' ? ot?.address : typedOk ? getAddress(typed.trim()) : undefined;
  const isWallet = kind === 'other' && dest !== undefined && me.address !== undefined && dest === getAddress(me.address);
  // P2-M-01: a second withdrawal to the same typed address links the two.
  const splitSame = kind === 'other' && dest !== undefined && actor !== undefined && withdrawalsOf(actor).some((x) => x.to && getAddress(x.to) === dest);
  const w = wround.data;
  const blocked = !actor ? 'Open your private profile first.' : !dest ? 'Enter the address to pay out to.' : undefined;
  const sub = w ? `${toUSDC ? 'USDC' : 'cUSDC'} round #${w.id}: ${w.slots === 0 ? 'opens with your request' : roundState(w, undefined, 'request')}. ${rule ?? ''}` : 'Your request joins the open withdrawal round.';
  const extra = (
    <div className="wd-ctl">
      <fieldset className="wd-dest">
        <legend className="sr">Pay out to</legend>
        <label className={kind === 'onetime' ? 'opt on' : 'opt'}>
          <input type="radio" name={`${id}-d`} checked={kind === 'onetime'} onChange={() => setKind('onetime')} />
          <span>
            <b>A one-time address</b>
            <small>{ot ? <span className="mono">{shortAddress(ot.address, 8, 6)}</span> : 'Made from your profile once it’s open'} · recommended</small>
          </span>
        </label>
        <label className={kind === 'other' ? 'opt on' : 'opt'}>
          <input type="radio" name={`${id}-d`} checked={kind === 'other'} onChange={() => setKind('other')} />
          <span>
            <b>Another address</b>
            <small>Any address you choose</small>
          </span>
        </label>
      </fieldset>
      {kind === 'other' && (
        <>
          <label className="sr" htmlFor={`${id}-a`}>
            Destination address
          </label>
          <input
            id={`${id}-a`}
            className="inp mono"
            placeholder="0x…"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            aria-invalid={(typed !== '' && !typedOk) || undefined}
            onChange={(e) => setTyped(e.target.value)}
          />
        </>
      )}
      {kind === 'onetime' && <p className="fine">{P2.oneTime}</p>}
      {isWallet && (
        <p className="hint warn" role="alert">
          <Icon name="alert" />
          {P2.warnWallet}
        </p>
      )}
      {splitSame && (
        <p className="hint warn" role="alert">
          <Icon name="alert" />
          {P2.warnSplit}
        </p>
      )}
      <div className="wd-mode">
        <span className="fine">Paid out as</span>
        <div className="seg" role="tablist" aria-label="Paid out as">
          <button type="button" role="tab" aria-selected={!toUSDC} onClick={() => setToUSDC(false)}>
            cUSDC, shielded
          </button>
          <button type="button" role="tab" aria-selected={toUSDC} onClick={() => setToUSDC(true)}>
            USDC, public
          </button>
        </div>
      </div>
    </div>
  );
  return (
    <MoneyStep
      n={1}
      title="Withdraw into a round"
      sub={sub}
      extra={extra}
      who={() => (
        <>
          <WhoTag all>Public</WhoTag>
          <span>
            {P2.withdraw(name, w ? String(w.id) : '…')}
            {toUSDC ? ', for USDC' : ''} · Amount <Dots label="Sealed" /> · Destination <Dots label="Sealed" />
          </span>
        </>
      )}
      max={vault}
      maxHint="Reveal your profile’s balance to use Max"
      unit="cUSDC"
      label="Withdraw"
      plan={PROFILE_SEALED_TX}
      seal
      toast={{ title: 'Your private withdrawal', success: 'Filed in a withdrawal round', to: '/money#out' }}
      done="Filed. Once the round closes, pay it out below."
      check={(a) =>
        depositedHere.has(a.toString()) ? P2.warnExact : vault !== undefined && a > vault ? 'That’s more than your profile’s balance. It would go through as 0.' : undefined
      }
      blocked={blocked}
      act={async (a, on) => {
        const to = dest as Address;
        const round = await actions.requestWithdrawal(a, to, toUSDC, on);
        const pending: PendingWithdrawal = kind === 'onetime' && ot ? { round: round.toString(), toUSDC, index: ot.index } : { round: round.toString(), toUSDC, to };
        noteWithdrawal(actor as Address, pending);
        if (kind === 'onetime' && ot) spendOneTime(ot.index);
      }}
      ready={ready}
    />
  );
}

function PayOutStep({ min }: { min: number | undefined }) {
  const mine = useMyWithdrawals();
  const actor = useActor();
  const rows = [...(mine.data ?? [])].reverse();
  return (
    <div className="mstep" id="payout">
      <StepHead n={2} title="Pay out" sub="After the round closes, the relayer pays each destination and covers the gas, so a one-time address needs nothing from you." />
      <div className="mstep-b">
        {!actor ? (
          <p className="fine">Open your profile to see its withdrawals.</p>
        ) : rows.length === 0 ? (
          <p className="fine">No withdrawals yet. File one above, then pay it out once its round closes.</p>
        ) : (
          <ul className="rounds">
            {rows.map((x, i) => (
              <PayRow key={`${x.w.round}-${i}`} w={x.w} to={x.to} r={x.round} paid={x.paid} unwrapping={x.unwrapping} cancelled={x.cancelled} min={min} />
            ))}
          </ul>
        )}
        <p className="who-line">
          <WhoTag all>Public</WhoTag>
          <span>
            {rows[0]?.w.toUSDC ? (
              <>
                {P2.paid('This address', true)} · From which profile <Dots label="Sealed" />
              </>
            ) : (
              <>
                {P2.paid('This address', false)} · Amount <Dots label="Sealed" /> · From which profile <Dots label="Sealed" />
              </>
            )}
          </span>
        </p>
        <p className="hint warn">
          <Icon name="info" />
          {P2.warnBack}
        </p>
      </div>
    </div>
  );
}

function PayRow({
  w,
  to,
  r,
  paid,
  unwrapping,
  cancelled,
  min,
}: {
  w: PendingWithdrawal;
  to: Address | undefined;
  r: RoundInfo;
  paid: boolean;
  unwrapping: boolean;
  cancelled: boolean;
  min: number | undefined;
}) {
  const { actions, ready } = useActions();
  const run = useRun();
  const close = useRun();
  const more = useRun();
  const busy = run.busy || close.busy || more.busy;
  const oneTime = w.index !== undefined;
  const exportKey = () => {
    const f = w.index !== undefined ? oneTimeKeyFile(w.index) : undefined;
    if (f) download(f.name, f.text);
  };
  const toast = (title: string, success: string) => ({ title, success, to: '/money#payout', toLabel: 'Open Money' });
  return (
    <li className="round">
      <div className="round-l">
        <b className="num">
          Round #{String(r.id)} · {w.toUSDC ? 'USDC' : 'cUSDC'}
        </b>
        <span>
          to <span className="mono">{to ? shortAddress(to) : 'a one-time address'}</span>
          {oneTime ? ' (one-time)' : ''} · {cancelled ? 'taken back to your profile' : paid ? 'paid out' : roundState(r, min, 'request')}
        </span>
        {!r.closed && r.refundable && !cancelled && <small>{P2.stuck}</small>}
      </div>
      {cancelled ? (
        <span className="round-ok">
          <Icon name="check" />
          Taken back
        </span>
      ) : paid ? (
        <span className="round-acts">
          {unwrapping && (
            <button
              type="button"
              className="btn btn-ghost sm"
              disabled={!ready || busy || !to}
              aria-busy={more.busy || undefined}
              onClick={() => to && void more.run((on) => actions.finishPayout(r.id, to, on), toast(`Finish payout of round #${r.id}`, 'USDC paid out'))}
            >
              {more.busy ? busyLabel(more.stage) : 'Finish payout'}
            </button>
          )}
          {oneTime && !unwrapping && (
            <button
              type="button"
              className="btn btn-quiet sm"
              disabled={!ready || busy || !to}
              aria-busy={more.busy || undefined}
              onClick={() => to && void more.run((on) => actions.oneTimeGas(r.id, to, on), toast('Gas for your one-time address', 'Gas received'))}
            >
              {more.busy ? busyLabel(more.stage) : 'Get gas'}
            </button>
          )}
          {oneTime ? (
            <button type="button" className="btn btn-quiet sm" onClick={exportKey}>
              <Icon name="key" />
              Export key
            </button>
          ) : (
            !unwrapping && (
              <span className="round-ok">
                <Icon name="check" />
                Paid out
              </span>
            )
          )}
        </span>
      ) : r.closed ? (
        <button
          type="button"
          className="btn btn-ghost sm"
          disabled={!ready || busy || !to}
          aria-busy={run.busy || undefined}
          onClick={() => to && void run.run((on) => actions.payOut(r.id, to, on), toast(`Pay out of round #${r.id}`, 'Paid out'))}
        >
          {run.busy ? busyLabel(run.stage) : 'Pay out'}
        </button>
      ) : r.refundable ? (
        <button
          type="button"
          className="btn btn-quiet sm"
          disabled={!ready || busy}
          aria-busy={more.busy || undefined}
          onClick={() => void more.run((on) => actions.cancelWithdrawal(r.id, on), toast(`Take back round #${r.id}`, 'Back in your profile’s balance'))}
        >
          {more.busy ? busyLabel(more.stage) : 'Get it back'}
        </button>
      ) : canClose(r) ? (
        <button
          type="button"
          className="btn btn-quiet sm"
          disabled={!ready || busy}
          aria-busy={close.busy || undefined}
          onClick={() => void close.run((on) => actions.closeWithdrawalRound(w.toUSDC, on), toast(`Close round #${r.id}`, 'Round closed'))}
        >
          {close.busy ? busyLabel(close.stage) : 'Close round'}
        </button>
      ) : (
        <span className="round-wait">Waiting to close</span>
      )}
      {(run.busy || run.error) && <Steps run={run} plan={RELAYED} />}
      {(close.busy || close.error) && <Steps run={close} plan={PROFILE_TX} />}
      {(more.busy || more.error) && <Steps run={more} plan={PROFILE_TX} />}
      {(run.error || close.error || more.error) && <p className="hint">{run.error ?? close.error ?? more.error}</p>}
      {unwrapping && <small className="round-note">{P2.unwrapping}</small>}
      {paid && oneTime && !unwrapping && (
        <small className="round-note">
          Paid to your one-time address. Export its key to move the funds{w.toUSDC ? '' : ' or keep them shielded'}. {P2.warnFund}
        </small>
      )}
    </li>
  );
}
