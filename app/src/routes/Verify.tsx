/**
 * Verify: for judges and anyone checking Cubra's claims. Precise before pretty. Every address is copyable, every
 * claim links to where it can be checked, and the ACL check reads Zama's ACL contract directly.
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isAddressEqual, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import { Icon } from '../components/Icon';
import { SealedTag, WhoTag } from '../components/Sealed';
import { StepIcon } from '../components/Steps';
import { DEMO_VAULT } from '../demo/store';
import { ADDRESSES, ADDRESS_SOURCE, CHAIN_ID, deployment, explorerAddress, IS_DEMO, MODE, MODE_LABEL, ZAMA_CONTRACTS, PERMIT_TTL_DAYS } from '../config/mode';
import { MARKETS_ADDRESS, reads, useMarkets, useMe, useParams, useVaultBinding } from '../data/hooks';
import { abiSource } from '../lib/abi';
import { shortHandle } from '../lib/format';
import {
  CANNOT_DECRYPT,
  FAILED_BET,
  KMS_THRESHOLD,
  MARKET_ROWS,
  MINIMUM_RULE,
  NEAR_MINIMUM,
  ONLY_PUBLIC_VALUE,
  ORACLE_TRUST,
  PERMIT_SCOPE_FOR,
  SETTLEMENT,
  SIDE_HIDDEN,
  USER_DECRYPTION,
  VAULT_BINDING_INTRO,
  VAULT_BINDING_WHY,
  WINNER_MATH,
  type Who,
} from '../lib/privacy';

const MONEY_ROWS: { what: string; who: Who; whoLabel: string; note: string }[] = [
  { what: 'Your cUSDC balance and your Cubra balance', who: 'you', whoLabel: 'Only you', note: 'Never made public, in any phase.' },
  { what: 'That your wallet deposited into or withdrew from Cubra', who: 'everyone', whoLabel: 'Everyone', note: 'The amounts are encrypted.' },
  { what: 'Shield and unshield amounts (USDC ↔ cUSDC)', who: 'everyone', whoLabel: 'Everyone', note: 'Normal USDC is always public.' },
  { what: 'Creator and challenger bonds on community markets', who: 'everyone', whoLabel: 'Everyone', note: 'Public, fixed amounts.' },
];

function WhoCell({ who, label }: { who: Who; label: string }) {
  return who === 'everyone' ? <WhoTag all>{label}</WhoTag> : <SealedTag>{label}</SealedTag>;
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="iconbtn cp"
      aria-label={done ? 'Copied' : `Copy ${text}`}
      title={done ? 'Copied' : 'Copy'}
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      <Icon name={done ? 'check' : 'copy'} />
    </button>
  );
}

function AddrRow({ name, role, address }: { name: string; role: string; address?: Address }) {
  const scan = address && explorerAddress(address);
  return (
    <tr>
      <th scope="row">
        {name}
        <small>{role}</small>
      </th>
      <td>
        {address ? (
          <span className="addr">
            <span className="mono">{address}</span>
            <Copy text={address} />
          </span>
        ) : (
          <span className="steel">{IS_DEMO ? 'Not used in demo mode' : 'Not deployed on this network yet'}</span>
        )}
      </td>
      <td className="links">
        {scan && (
          <>
            <a className="link" href={scan} target="_blank" rel="noreferrer">
              BscScan
            </a>
            <a className="link" href={`https://sourcify.dev/#/lookup/${address}`} target="_blank" rel="noreferrer">
              Sourcify
            </a>
          </>
        )}
      </td>
    </tr>
  );
}

export default function VerifyPage() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash]);
  const params = useParams();
  const p = params.data;

  return (
    <div className="wrap pb verify">
      <div className="ph">
        <div>
          <h1 className="d-l">Verify</h1>
          <p className="ph-sub">Every claim Cubra makes, and where to check it. This page reads the contracts directly.</p>
        </div>
      </div>

      <section className="vsec" aria-labelledby="v-net">
        <h2 className="t-title" id="v-net">
          Network and contracts
        </h2>
        <p className="vline">
          {IS_DEMO ? (
            <>
              <span className="demo-pill">Demo data</span> Sample data in this tab. Nothing below is on a chain; build with <span className="mono">--mode local-node</span>{' '}
              or <span className="mono">testnet</span> to check real contracts.
            </>
          ) : (
            <>
              {MODE_LABEL[MODE]}, chain id <span className="mono">{CHAIN_ID}</span>. Addresses from <span className="mono">{ADDRESS_SOURCE ?? 'built-in token list'}</span>
              {deployment?.commit && (
                <>
                  , commit <span className="mono">{deployment.commit.slice(0, 10)}</span>
                </>
              )}
              {deployment?.compiler && (
                <>
                  , solc <span className="mono">{deployment.compiler}</span>
                </>
              )}
              . ABIs: markets from <span className="mono">{abiSource.markets}</span>, vault from <span className="mono">{abiSource.vault}</span>.
            </>
          )}
        </p>
        <div className="vtable-wrap">
          <table className="vtable">
            <tbody>
              <AddrRow name="CubraMarkets" role="Markets, sealed pools, settlement, claims" address={IS_DEMO ? undefined : ADDRESSES.markets} />
              <AddrRow name="CubraVault" role="Your sealed Cubra balance" address={IS_DEMO ? undefined : ADDRESSES.vault} />
              <AddrRow name="cUSDC" role="Confidential USDC (ERC-7984 wrapper)" address={IS_DEMO ? undefined : ADDRESSES.cusdc} />
              <AddrRow name="USDC" role="Public test USDC, used for bonds" address={IS_DEMO ? undefined : ADDRESSES.usdc} />
              {p && !IS_DEMO && <AddrRow name="Oracle" role="Posts imported outcomes (team multisig)" address={p.oracle} />}
              {p && !IS_DEMO && <AddrRow name="Admin" role="Owner: imports markets, decides challenges" address={p.admin} />}
              {(ZAMA_CONTRACTS[CHAIN_ID] ?? []).map((z) => (
                <AddrRow key={z.name} name={`Zama ${z.name}`} role="Zama protocol" address={IS_DEMO ? undefined : z.address} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <VaultBindingCheck />

      <section className="vsec" id="who" aria-labelledby="v-who">
        <h2 className="t-title" id="v-who">
          Who can see what, Phase 1
        </h2>
        <p className="vline">From docs/CONFIDENTIALITY.md. Phase 1 is what runs today.</p>
        <div className="vtable-wrap">
          <table className="vtable wcs-t">
            <thead>
              <tr>
                <th scope="col">What</th>
                <th scope="col">Who can see it</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {[...MARKET_ROWS, ...MONEY_ROWS].map((r) => (
                <tr key={r.what}>
                  <th scope="row">{r.what}</th>
                  <td>
                    <WhoCell who={r.who} label={r.whoLabel} />
                  </td>
                  <td className="note">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="vline">{CANNOT_DECRYPT}</p>
        <p className="vline">{ONLY_PUBLIC_VALUE}</p>
      </section>

      <AclCheck />

      <section className="vsec" id="how" aria-labelledby="v-how">
        <h2 className="t-title" id="v-how">
          How it works
        </h2>
        <ol className="vlist">
          <li>{SIDE_HIDDEN}</li>
          <li>{FAILED_BET}</li>
          <li>{MINIMUM_RULE}</li>
          {SETTLEMENT.map((s) => (
            <li key={s}>{s}</li>
          ))}
          <li>{WINNER_MATH}</li>
          <li>{USER_DECRYPTION}</li>
        </ol>
        <h3 className="t-h vsub">Limits and trust, stated plainly</h3>
        <ul className="vlist">
          <li>{NEAR_MINIMUM}</li>
          <li>{ORACLE_TRUST}</li>
          <li>{KMS_THRESHOLD}</li>
          <li>{PERMIT_SCOPE_FOR(PERMIT_TTL_DAYS)}</li>
        </ul>
      </section>

      <section className="vsec" aria-labelledby="v-repro">
        <h2 className="t-title" id="v-repro">
          Reproduce it
        </h2>
        <ul className="vlist mono-list">
          <li>
            <span className="mono">contracts/</span> <span className="steel">npm test: unit, randomized reference model, ACL and privacy, HCU tests</span>
          </li>
          <li>
            <span className="mono">contracts/HCU_REPORT.md</span> <span className="steel">FHE cost per action</span>
          </li>
          <li>
            <span className="mono">app/scripts/e2e-local.mjs</span>{' '}
            <span className="steel">
              the whole Phase 1 flow through this app on a local node: deposit, hidden and public bets, reveal, minimum check, settlement, claims by you and by
              the keeper, a settlement-timeout refund, and the vault binding checks above
            </span>
          </li>
          <li>
            <span className="mono">docs/CONFIDENTIALITY.md</span> <span className="steel">the source of every privacy sentence in this app</span>
          </li>
        </ul>
      </section>
    </div>
  );
}

const same = (a: Address | undefined, b: Address | undefined) => Boolean(a && b && isAddressEqual(a, b));

/** Challenger C-01: the vault is bound once to CubraMarkets and has no owner. Read live, every 30 s. */
function VaultBindingCheck() {
  const q = useVaultBinding();
  const b = q.data;
  const vault = IS_DEMO ? DEMO_VAULT : ADDRESSES.vault;
  const rows: { k: string; call: string; value?: Address; ok?: boolean; want: string }[] = [
    { k: 'Bound to CubraMarkets', call: 'vault.markets()', value: b?.markets, ok: b && same(b.markets, MARKETS_ADDRESS), want: 'the CubraMarkets address above' },
    { k: 'No owner', call: 'vault.owner()', value: b?.owner, ok: b && b.owner === zeroAddress, want: '0x0' },
    ...(b?.pendingOwner !== undefined
      ? [{ k: 'No pending owner', call: 'vault.pendingOwner()', value: b.pendingOwner, ok: b.pendingOwner === zeroAddress, want: '0x0' }]
      : []),
    { k: 'CubraMarkets uses this vault', call: 'markets.vault()', value: b?.marketsVault, ok: b && same(b.marketsVault, vault), want: 'the CubraVault address above' },
  ];
  const pass = b ? rows.every((r) => r.ok) : undefined;
  return (
    <section className="vsec" id="binding" aria-labelledby="v-bind">
      <h2 className="t-title" id="v-bind">
        Vault binding
      </h2>
      <p className="vline">
        {VAULT_BINDING_INTRO}
        {IS_DEMO && ' Simulated in demo mode.'}
      </p>
      {q.isError ? (
        <p className="hint">Couldn’t read the vault: {q.error instanceof Error ? q.error.message.split('\n')[0] : String(q.error)}</p>
      ) : (
        <div className="vtable-wrap">
          <table className="vtable vbind">
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Reads</th>
                <th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.call}>
                  <th scope="row">
                    {r.k}
                    <small>
                      Expect <span className="mono">{r.want}</span>
                    </small>
                  </th>
                  <td>
                    <span className="mono call">{r.call}</span>
                    {r.value ? (
                      <span className="addr">
                        <span className="mono">{r.value}</span>
                        <Copy text={r.value} />
                      </span>
                    ) : (
                      <span className="steel">{q.isLoading ? 'Reading…' : 'Not read'}</span>
                    )}
                  </td>
                  <td className="res">
                    {r.ok === undefined ? (
                      <span className="steel">…</span>
                    ) : (
                      <span className="vres">
                        <StepIcon state={r.ok ? 'done' : 'err'} />
                        {r.ok ? 'Pass' : 'Doesn’t match'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pass === false && <p className="hint">One check doesn’t match. Don’t deposit until it does, and tell the team.</p>}
      <p className="vline">{VAULT_BINDING_WHY}</p>
    </section>
  );
}

type Line = { k: string; h?: Hex; v: string; ok?: boolean };

function AclCheck() {
  const markets = useMarkets();
  const params = useParams();
  const me = useMe();
  const [id, setId] = useState<string>('');
  const [out, setOut] = useState<Line[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const list = markets.data ?? [];
  const chosen = id || (list[0] ? String(list[0].id) : '');

  const run = async () => {
    const m = list.find((x) => String(x.id) === chosen);
    const p = params.data;
    if (!m || !p || !MARKETS_ADDRESS) return;
    setBusy(true);
    setErr(undefined);
    try {
      const h = await reads.sealedHandles(m.id);
      const who: [string, Address][] = [
        ['admin', p.admin],
        ['oracle', p.oracle],
        ['creator', m.creator],
        ...(me.address ? ([['you', me.address]] as [string, Address][]) : []),
      ];
      const lines: Line[] = [{ k: `market #${m.id}`, v: m.question }];
      const named: [string, Hex][] = [
        ['Yes pool', h.poolYes],
        ['No pool', h.poolNo],
        ['Yes bettors (count)', h.qualYes],
        ['No bettors (count)', h.qualNo],
        ['multiplier', h.multiplier],
      ];
      for (const [k, handle] of named) {
        if (handle === zeroHash) {
          lines.push({ k, v: 'not created yet (0x0)' });
          continue;
        }
        const [pub, contract, ...others] = await Promise.all([
          reads.isPublic(handle),
          reads.isAllowed(handle, MARKETS_ADDRESS),
          ...who.map(([, a]) => reads.isAllowed(handle, a)),
        ]);
        const anyone = others.some(Boolean);
        lines.push({
          k,
          h: handle,
          v: `public: ${pub ? 'YES' : 'no'} · markets contract: ${contract ? 'yes' : 'no'} · ${who.map(([n], i) => `${n}: ${others[i] ? 'YES' : 'no'}`).join(' · ')}`,
          ok: !pub && !anyone,
        });
      }
      if (m.state >= 1) {
        const mc = await reads.minimumCheck(m.id).catch(() => zeroHash);
        if (mc !== zeroHash) {
          const pub = await reads.isPublic(mc);
          lines.push({ k: 'minimum met (bit)', h: mc, v: `public: ${pub ? 'yes, by design: the one public value' : 'no'}`, ok: true });
        }
      }
      if (me.address) {
        const pos = await reads.position(m.id, me.address);
        for (const [k, handle] of [
          ['your Yes stake', pos.stakeYes],
          ['your No stake', pos.stakeNo],
        ] as [string, Hex][]) {
          if (handle === zeroHash) continue;
          const [you, admin, oracle, pub] = await Promise.all([
            reads.isAllowed(handle, me.address),
            reads.isAllowed(handle, p.admin),
            reads.isAllowed(handle, p.oracle),
            reads.isPublic(handle),
          ]);
          lines.push({ k, h: handle, v: `you: ${you ? 'yes' : 'no'} · admin: ${admin ? 'YES' : 'no'} · oracle: ${oracle ? 'YES' : 'no'} · public: ${pub ? 'YES' : 'no'}`, ok: you && !admin && !oracle && !pub });
        }
      }
      setOut(lines);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split('\n')[0] : String(e));
    } finally {
      setBusy(false);
    }
  };

  const pass = out?.filter((l) => l.ok !== undefined).every((l) => l.ok);
  return (
    <section className="vsec" id="acl" aria-labelledby="v-acl">
      <h2 className="t-title" id="v-acl">
        ACL check
      </h2>
      <p className="vline">
        Reads Zama’s ACL contract{IS_DEMO ? ' (simulated in demo mode)' : <> at <span className="mono">{ADDRESSES.acl}</span></>}: who may decrypt each sealed value of a market. Pools,
        counts and the multiplier should be decryptable by no wallet; the markets contract may compute on them.
      </p>
      <div className="acl-ctl">
        <label className="sr" htmlFor="acl-m">
          Market
        </label>
        <select id="acl-m" className="select inp" value={chosen} onChange={(e) => setId(e.target.value)}>
          {list.map((m) => (
            <option key={String(m.id)} value={String(m.id)}>
              #{String(m.id)} {m.question}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-gold" disabled={busy || !chosen || !params.data} aria-busy={busy || undefined} onClick={() => void run()}>
          {busy ? 'Reading the ACL' : 'Run the ACL check'}
        </button>
      </div>
      {err && <p className="hint">{err}</p>}
      {out && (
        <pre className="acl-out" aria-live="polite">
          {out.map((l) => (
            <span key={l.k} className={l.ok === false ? 'bad' : undefined}>
              {l.k.padEnd(20)} {l.h ? `${shortHandle(l.h)}  ` : ''}
              {l.v}
              {'\n'}
            </span>
          ))}
          {pass !== undefined && (pass ? 'RESULT  no wallet can decrypt the pools, counts or multiplier.' : 'RESULT  check the lines marked above.')}
        </pre>
      )}
    </section>
  );
}
