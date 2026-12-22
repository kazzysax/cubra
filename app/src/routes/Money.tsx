/**
 * Money: "Add funds privately" (USDC → cUSDC → Cubra) and "Cash out" (Cubra → cUSDC → USDC).
 * Each step says exactly what the public sees (CONFIDENTIALITY §3 and §4). Shield and unshield amounts are public.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Dots, SEAL_HOLD_MS, SealedAmount, SealedTag, SealingText, WhoTag } from '../components/Sealed';
import { Empty, NotDeployed } from '../components/States';
import { OkLine, Steps, type StepDef } from '../components/Steps';
import { CONTRACTS_READY, IS_DEMO, MODE, ON_CHAIN } from '../config/mode';
import { isFirstEncryption, usePrefetchEncryption } from '../config/zamaWorker';
import { useActions } from '../data/actionsContext';
import { useBalances, useMe, useReveal, useRun, valueOf } from '../data/hooks';
import { forget } from '../data/session';
import { openConnect } from '../data/ui';
import type { OnStage, Sealed } from '../data/types';
import { formatAmount, parseAmount } from '../lib/format';
import { CASH_OUT_TIP, TIMING_TIP } from '../lib/privacy';
import { busyLabel, TX_STEPS } from '../lib/stages';

const TEST_MINT = 100_000_000n; // 100 USDC: the testnet mock mints small amounts

const SEAL = { stage: 'encrypting', label: 'Seal the amount', done: 'Amount sealed' } as const;
const WALLET = { stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' } as const;
const REC = { stage: 'confirming', label: `Recorded on ${ON_CHAIN}` } as const;

const PLANS: Record<'shield' | 'deposit' | 'withdraw' | 'unshield', readonly StepDef[]> = {
  shield: [WALLET, REC],
  deposit: [SEAL, WALLET, REC],
  withdraw: [SEAL, WALLET, REC],
  unshield: [
    SEAL,
    WALLET,
    REC,
    { stage: 'proof', label: 'Get the public proof of the amount', done: 'Public proof ready' },
    { stage: 'finalizing', label: 'Confirm the USDC payout', done: 'USDC paid out' },
  ],
};

export default function MoneyPage() {
  const me = useMe();
  const bal = useBalances();
  const rev = useReveal();
  const { actions, ready } = useActions();
  const mint = useRun();
  const { hash } = useLocation();
  const b = bal.data;
  // QUALITY_BAR 11: Money with a connected wallet is an intent to encrypt; warm the worker (testnet only).
  usePrefetchEncryption(me.isConnected);

  useEffect(() => {
    if (!hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);

  const usdc = b?.usdc;
  const cusdc = b ? valueOf(rev.revealed, b.cusdc.handle) : undefined;
  const vault = b ? valueOf(rev.revealed, b.vault.handle) : undefined;
  const reveal = (s: Sealed | undefined) => s && void rev.reveal([s]);

  const head = (
    <div className="ph">
      <div>
        <h1 className="d-l">Money</h1>
        <p className="ph-sub">Move funds into Cubra and back. Inside Cubra, only you can see your balance.</p>
      </div>
      {me.isConnected && (
        <button
          type="button"
          className="btn btn-quiet sm"
          id="get"
          disabled={mint.busy || !ready}
          aria-busy={mint.busy || undefined}
          onClick={() =>
            void mint.run((on) => actions.mintUsdc(TEST_MINT, on), { title: 'Test USDC', success: 'Test USDC received', to: '/money', toLabel: 'Open Money' })
          }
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
          Add funds privately, then bet from your sealed Cubra balance.
        </Empty>
      </div>
    );
  }

  return (
    <div className="wrap pb">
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
            <SealedAmount handle={b?.cusdc.handle} unit="cUSDC" />
            {b && (
              <button
                type="button"
                className="txtbtn"
                disabled={rev.busy || !ready}
                onClick={() => (cusdc !== undefined ? forget([b.cusdc.handle]) : reveal(b.cusdc))}
              >
                {cusdc !== undefined ? 'Hide' : 'Reveal'}
              </button>
            )}
          </div>
        </div>
        <Icon name="arrowright" className="fl-ar" />
        <div className="node">
          <div className="k">
            <span>Cubra balance</span>
            <SealedTag>{vault !== undefined ? 'Only you' : 'Sealed'}</SealedTag>
          </div>
          <div className="v num">
            <SealedAmount handle={b?.vault.handle} unit="cUSDC" />
            {b && (
              <button
                type="button"
                className="txtbtn"
                disabled={rev.busy || !ready}
                onClick={() => (vault !== undefined ? forget([b.vault.handle]) : reveal(b.vault))}
              >
                {vault !== undefined ? 'Hide' : 'Reveal'}
              </button>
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
            <p>USDC → cUSDC → Cubra. Two steps; skip the first if you already hold cUSDC.</p>
          </header>
          <MoneyStep
            n={1}
            title="Shield USDC into cUSDC"
            sub="Zama’s wrapper turns public USDC into confidential cUSDC, 1 to 1."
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
            title="Deposit cUSDC into Cubra"
            sub="Sealed in this browser, sent in one transaction."
            who={() => (
              <>
                <WhoTag all>Public</WhoTag>
                <span>
                  Your wallet deposited into Cubra · Amount <Dots label="Sealed" />
                </span>
              </>
            )}
            max={cusdc}
            maxHint="Reveal your cUSDC to use Max"
            unit="cUSDC"
            label="Deposit"
            gold
            plan={PLANS.deposit}
            seal
            toast={{ title: 'Your private deposit', success: 'Deposited into Cubra', to: '/money#add' }}
            done="Deposited. Your Cubra balance is ready to bet, sealed."
            check={(a) => (cusdc !== undefined && a > cusdc ? 'That’s more than your cUSDC. It would go through as 0.' : undefined)}
            act={(a, on) => actions.deposit(a, on)}
            ready={ready}
          />
          <p className="hint tip">
            <Icon name="info" />
            {TIMING_TIP}
          </p>
        </section>

        <section className="mcard2" id="out" aria-labelledby="out-h">
          <header>
            <h2 className="t-title" id="out-h">
              Cash out
            </h2>
            <p>Cubra → cUSDC → USDC. Stop after the first step to stay shielded.</p>
          </header>
          <MoneyStep
            n={1}
            title="Withdraw from Cubra to cUSDC"
            sub="Back to your wallet as confidential cUSDC."
            who={() => (
              <>
                <WhoTag all>Public</WhoTag>
                <span>
                  Your wallet withdrew from Cubra · Amount <Dots label="Sealed" />
                </span>
              </>
            )}
            max={vault}
            maxHint="Reveal your Cubra balance to use Max"
            unit="cUSDC"
            label="Withdraw"
            plan={PLANS.withdraw}
            seal
            toast={{ title: 'Your withdrawal', success: 'Withdrawn to cUSDC', to: '/money#out' }}
            done="Withdrawn. It’s cUSDC in your wallet, still sealed."
            check={(a) => (vault !== undefined && a > vault ? 'That’s more than your Cubra balance. It would go through as 0.' : undefined)}
            act={(a, on) => actions.withdraw(a, on)}
            ready={ready}
          />
          <MoneyStep
            n={2}
            title="Unshield cUSDC into USDC"
            sub="Two transactions: the burn, then the payout with a public proof of the amount."
            who={(a) => (
              <>
                <WhoTag all>Public</WhoTag>
                <span>Your wallet received {a ? `${formatAmount(a)} USDC` : 'this amount of USDC'}. Normal USDC is always public.</span>
              </>
            )}
            max={cusdc}
            maxHint="Reveal your cUSDC to use Max"
            unit="cUSDC"
            label="Unshield"
            plan={PLANS.unshield}
            toast={{ title: 'Unshielding cUSDC', success: 'Unshielded into USDC', to: '/money#out' }}
            done="Unshielded. Public USDC is in your wallet."
            check={(a) => (cusdc !== undefined && a > cusdc ? 'That’s more than your cUSDC.' : undefined)}
            act={(a, on) => actions.unshield(a, on)}
            ready={ready}
          />
          <p className="hint tip">
            <Icon name="info" />
            {CASH_OUT_TIP}
          </p>
        </section>
      </div>
    </div>
  );
}

function MoneyStep({
  n,
  title,
  sub,
  who,
  max,
  maxHint,
  unit,
  label,
  gold,
  plan,
  seal,
  toast,
  done,
  check,
  act,
  ready,
}: {
  n: number;
  title: string;
  sub: string;
  who: (amount: bigint | undefined) => ReactNode;
  max: bigint | undefined;
  maxHint?: string;
  unit: string;
  label: string;
  gold?: boolean;
  plan: readonly StepDef[];
  /** Encrypted in the browser like a bet: the amount seals on screen (QUALITY_BAR 8.4). */
  seal?: boolean;
  /** How this run reads in a toast if the user leaves the page mid-way (QUALITY_BAR 5.10). */
  toast: { title: string; success: string; to: string };
  done: string;
  check: (amount: bigint) => string | undefined;
  act: (amount: bigint, on: OnStage) => Promise<void>;
  ready: boolean;
}) {
  const id = useId();
  const run = useRun();
  const [text, setText] = useState('');
  const [sent, setSent] = useState<bigint>();
  const amount = parseAmount(text);
  const bad = text !== '' && amount === undefined;
  const warn = bad ? 'Use a number with up to 6 decimals.' : amount ? check(amount) : undefined;
  const ok = run.stage === 'done' && !run.error && !run.busy;
  const [hold, setHold] = useState(false);
  const [loadingEnc, setLoadingEnc] = useState(false);
  useEffect(() => {
    if (!hold) return;
    const t = setTimeout(() => setHold(false), SEAL_HOLD_MS);
    return () => clearTimeout(t);
  }, [hold]);
  const encrypts = plan.some((p) => p.stage === 'encrypting');
  const sealView = Boolean(seal) && sent !== undefined && (run.busy || hold) && !run.error;
  const loading = loadingEnc && run.stage === 'encrypting';
  const steps = loading ? plan.map((p) => (p.stage === 'encrypting' ? { ...p, label: 'Loading encryption, once per browser' } : p)) : plan;
  const go = () => {
    if (!amount) return;
    setSent(amount);
    setLoadingEnc(encrypts && MODE === 'testnet' && isFirstEncryption());
    if (seal) {
      setHold(true);
    }
    void run.run((on) => act(amount, on), { ...toast, failure: 'That didn’t go through', toLabel: 'Open Money' }).then((fine) => fine && setText(''));
  };
  return (
    <div className="mstep">
      <div className="mstep-h">
        <span className="n" aria-hidden="true">
          {n}
        </span>
        <div>
          <h3>{title}</h3>
          <p>{sub}</p>
        </div>
      </div>
      <div className="mstep-b">
        <div className="mrow">
          <label className="sr" htmlFor={id}>
            {title}, amount in {unit}
          </label>
          {sealView && sent !== undefined ? (
            <div className="min sealing-on" aria-label={`${title}: amount sealed in this browser`} role="group">
              <span className="seal-v">
                <SealingText text={formatAmount(sent)} size="sm" />
              </span>
              <SealedTag>Sealed in this browser</SealedTag>
              <span className="u">{unit}</span>
            </div>
          ) : (
            <div className="min">
              <input
                id={id}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={text}
                disabled={run.busy}
                aria-invalid={bad || undefined}
                onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, ''))}
              />
              <span className="u">{unit}</span>
              <button
                type="button"
                className="mx"
                aria-disabled={max === undefined}
                title={max === undefined ? maxHint : undefined}
                onClick={() => max !== undefined && setText(formatAmount(max).replace(/,/g, ''))}
              >
                Max
              </button>
            </div>
          )}
          <button
            type="button"
            className={gold ? 'btn btn-gold' : 'btn btn-ghost'}
            disabled={!amount || !ready || (warn !== undefined && bad)}
            aria-busy={run.busy || undefined}
            onClick={run.busy ? undefined : go}
          >
            {run.busy ? (loading ? 'Loading encryption' : busyLabel(run.stage, 'Sealing')) : label}
          </button>
        </div>
        <p className="who-line">{who(run.busy || ok ? sent : amount)}</p>
        {warn && !run.busy && (
          <p className="hint warn" role="status">
            <Icon name="info" />
            {warn}
          </p>
        )}
        {(run.busy || run.error) && <Steps run={run} plan={steps} />}
        {run.error && (
          <OkLine ok={false} title={run.declined ? 'You declined in your wallet' : 'That didn’t go through'}>
            {run.declined ? 'Nothing was sent.' : run.error}
          </OkLine>
        )}
        {ok && !hold && <OkLine ok title={done} />}
      </div>
    </div>
  );
}
