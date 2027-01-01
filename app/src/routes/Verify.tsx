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
import { ADDRESSES, ADDRESS_SOURCE, CHAIN_ID, deployment, explorerAddress, MODE, MODE_LABEL, ZAMA_CONTRACTS, PERMIT_TTL_DAYS } from '../config/mode';
import { MARKETS_ADDRESS, reads, loadRoundReads, useActor, useMarkets, useMe, useParams, useRoundRules, useVaultBinding } from '../data/hooks';
import { P2_ROUND_RULE } from '../lib/privacy';
import { useProfile } from '../profile/store';
import { abiSource } from '../lib/abi';
import { shortHandle } from '../lib/format';
import {
  CANNOT_DECRYPT,
  FAILED_BET,
  KMS_THRESHOLD,
  MARKET_ROWS,
  MARKET_ROWS_P2,
  MONEY_ROWS_P2,
  BATCH_RULE,
  ONLY_PUBLIC_VALUE,
  ORACLE_TRUST,
  PERMIT_SCOPE_FOR,
  SIDE_HIDDEN,
  SMALL_MARKET_NOTE,
  USER_DECRYPTION,
  VAULT_BINDING_INTRO,
  VAULT_BINDING_WHY,
  type Who,
} from '../lib/privacy';
import { PHASE2 } from '../config/phase';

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
          <span className="steel">Not deployed on this network yet</span>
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
        </p>
        <div className="vtable-wrap">
          <table className="vtable">
            <tbody>
              <AddrRow name="CubraMarkets" role="Markets, odds, sealed batches, claims" address={ADDRESSES.markets} />
              <AddrRow name="CubraVault" role="Your sealed Cubra balance" address={ADDRESSES.vault} />
              <AddrRow name="cUSDC" role="Confidential USDC (ERC-7984 wrapper)" address={ADDRESSES.cusdc} />
              <AddrRow name="USDC" role="Public test USDC, used for bonds" address={ADDRESSES.usdc} />
              {p && <AddrRow name="Oracle" role="Proposes outcomes, closes early, decides challenges" address={p.oracle} />}
              {p && <AddrRow name="Admin" role="Owner: imports markets, can replace the oracle" address={p.admin} />}
              {(ZAMA_CONTRACTS[CHAIN_ID] ?? []).map((z) => (
                <AddrRow key={z.name} name={`Zama ${z.name}`} role="Zama protocol" address={z.address} />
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
              {(PHASE2 ? [...MARKET_ROWS_P2, ...MONEY_ROWS_P2] : [...MARKET_ROWS, ...MONEY_ROWS]).map((r) => (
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

      <NothingPublicCheck />

      <AclCheck />

      {PHASE2 && <RoundsCheck />}

      <section className="vsec" id="how" aria-labelledby="v-how">
        <h2 className="t-title" id="v-how">
          How it works
        </h2>
        <ol className="vlist">
          <li>{SIDE_HIDDEN}</li>
          <li>{FAILED_BET}</li>
          <li>{BATCH_RULE(3, '5 minutes')}</li>
          <li>{USER_DECRYPTION}</li>
        </ol>
        <h3 className="t-h vsub">Limits and trust, stated plainly</h3>
        <ul className="vlist">
          <li>{SMALL_MARKET_NOTE}</li>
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
            <span className="mono">contracts/</span> <span className="steel">npm test: the market maker, the vault, rounds and admin-power tests</span>
          </li>
          <li>
            <span className="mono">services/</span>{' '}
            <span className="steel">
              npm run verify:acl: the public ACL check from the command line, with no key: every grant the contracts ever made, from the ACL’s events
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
  const vault = ADDRESSES.vault;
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

type SweepRow = { id: bigint; q: string; n: number; pub: string[] };
type Sweep = { rows: SweepRow[] };

/**
 * H-02 and CONFIDENTIALITY §7 rule 4: no value is ever made publicly decryptable. Live, from views: every sealed
 * handle each market holds now, asked of Zama's ACL (isAllowedForDecryption). Where the RPC serves logs, also
 * every public-decryption grant the Cubra contracts ever made (the ACL's AllowedForDecryption events): there
 * should be none.
 */
function NothingPublicCheck() {
  const markets = useMarkets();
  const [res, setRes] = useState<Sweep | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const list = markets.data ?? [];
  const run = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      const rows = await Promise.all(
        list.map(async (m): Promise<SweepRow> => {
          const h = await reads.sealedHandles(m.id);
          const named: [string, Hex][] = [
            ['batch Yes total', h.batchYes],
            ['batch No total', h.batchNo],
            ['owed on Yes', h.owedYes],
            ['owed on No', h.owedNo],
            ['collected', h.collected],
          ];
          const live = named.filter(([, x]) => x !== zeroHash);
          const pubs = await Promise.all(live.map(([, x]) => reads.isPublic(x)));
          return { id: m.id, q: m.question, n: live.length, pub: live.filter((_, i) => pubs[i]).map(([k]) => k) };
        }),
      );
      setRes({ rows });
    } catch (e) {
      setErr(e instanceof Error ? e.message.split('\n')[0] : String(e));
    } finally {
      setBusy(false);
    }
  };
  const handles = res ? res.rows.reduce((a, r) => a + r.n, 0) : 0;
  const pubCount = res ? res.rows.reduce((a, r) => a + r.pub.length, 0) : 0;
  return (
    <section className="vsec" id="public" aria-labelledby="v-pub">
      <h2 className="t-title" id="v-pub">
        The maker’s book stays sealed
      </h2>
      <p className="vline">
        Asks Zama’s ACL whether any market’s raw batch totals or the market maker’s book are publicly decryptable. None
        should be: only the noisy totals of a priced batch and what bettors unveil are ever opened.
      </p>
      <div className="acl-ctl">
        <button type="button" className="btn btn-ghost" disabled={busy || !list.length} aria-busy={busy || undefined} onClick={() => void run()}>
          {busy ? 'Checking…' : res ? 'Check again' : list.length ? `Check all ${list.length} markets` : 'Check all markets'}
        </button>
      </div>
      {err && <p className="hint">Couldn’t finish: {err}</p>}
      {res && (
        <>
          <p className="vline vres pubsum">
            <StepIcon state={pubCount === 0 ? 'done' : 'err'} />
            {pubCount === 0
              ? `Pass: none of the ${handles} sealed values in ${res.rows.length} markets is publicly decryptable.`
              : `${pubCount} publicly decryptable value${pubCount === 1 ? '' : 's'} found. Tell the team.`}
          </p>
          <details className="vper" open={pubCount > 0}>
            <summary>Per market ({res.rows.length})</summary>
            <div className="vtable-wrap">
              <table className="vtable vbind">
                <thead>
                  <tr>
                    <th scope="col">Market</th>
                    <th scope="col">Sealed values read</th>
                    <th scope="col">Publicly decryptable</th>
                  </tr>
                </thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={String(r.id)}>
                      <th scope="row">
                        #{String(r.id)}
                        <small className="clamp1">{r.q}</small>
                      </th>
                      <td className="num">{r.n}</td>
                      <td className="res">
                        <span className="vres">
                          <StepIcon state={r.pub.length ? 'err' : 'done'} />
                          {r.pub.length ? r.pub.join(', ') : 'None'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

type Line = { k: string; h?: Hex; v: string; ok?: boolean };

function AclCheck() {
  const markets = useMarkets();
  const params = useParams();
  const me = useMe();
  const actor = useActor();
  // Phase 2: the open profile holds the stakes; the wallet never bets.
  const you = PHASE2 ? actor : me.address;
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
        ...(PHASE2 && me.address ? ([['your wallet', me.address]] as [string, Address][]) : []),
        ...(you ? ([[PHASE2 ? 'your profile' : 'you', you]] as [string, Address][]) : []),
      ];
      const lines: Line[] = [{ k: `market #${m.id}`, v: m.question }];
      const named: [string, Hex][] = [
        ['batch Yes total', h.batchYes],
        ['batch No total', h.batchNo],
        ['owed on Yes', h.owedYes],
        ['owed on No', h.owedNo],
        ['collected', h.collected],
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
      if (you) {
        const pos = await reads.position(m.id, you);
        for (const [k, handle] of [
          ['your Yes stake', pos.stakeYes],
          ['your No stake', pos.stakeNo],
        ] as [string, Hex][]) {
          if (handle === zeroHash) continue;
          const [mine, admin, oracle, pub] = await Promise.all([
            reads.isAllowed(handle, you),
            reads.isAllowed(handle, p.admin),
            reads.isAllowed(handle, p.oracle),
            reads.isPublic(handle),
          ]);
          // The connected wallet may itself be the admin or the oracle: that's you, not another party.
          const youAdmin = same(p.admin, you);
          const youOracle = same(p.oracle, you);
          const role = (allowed: boolean, isYou: boolean) => (isYou ? 'you' : allowed ? 'YES' : 'no');
          lines.push({
            k,
            h: handle,
            v: `${PHASE2 ? 'your profile' : 'you'}: ${mine ? 'yes' : 'no'} · admin: ${role(admin, youAdmin)} · oracle: ${role(oracle, youOracle)} · public: ${pub ? 'YES' : 'no'}`,
            ok: mine && (!admin || youAdmin) && (!oracle || youOracle) && !pub,
          });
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
        Reads Zama’s ACL contract at <span className="mono">{ADDRESSES.acl}</span>: who may decrypt each sealed value of a market. The raw
        batch totals and the market maker’s book should be decryptable by no wallet; the markets contract may compute on them.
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
          {pass !== undefined && (pass
              ? 'RESULT  no wallet can decrypt the batch totals or the maker’s book.'
              : 'RESULT  check the lines marked above.')}
        </pre>
      )}
    </section>
  );
}

/**
 * Phase 2 (VITE_PHASE2): the vault's deposit and withdrawal rounds. Sizes come from the vault's views. For each
 * closed round, the first slot's handles (encrypted profile or destination, and amount) must be allowed to the vault
 * and to nobody else, and never be publicly decryptable.
 */
function RoundsCheck() {
  const me = useMe();
  const actor = useActor();
  const profile = useProfile();
  const rules = useRoundRules();
  const [out, setOut] = useState<Line[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const vault = ADDRESSES.vault;
  const r = rules.data;

  const run = async () => {
    if (!vault) return;
    setBusy(true);
    setErr(undefined);
    try {
      const roundReads = await loadRoundReads();
      const counts = await roundReads.counts();
      const who: [string, Address][] = [
        ...(me.address ? ([['your wallet', me.address]] as [string, Address][]) : []),
        ...(actor ? ([[profile.name ?? 'your profile', actor]] as [string, Address][]) : []),
      ];
      const lines: Line[] = [];
      const check = async (kind: 'deposit' | 'withdrawal', count: bigint) => {
        const from = count > 8n ? count - 8n : 0n;
        for (let id = count - 1n; id >= from; id--) {
          const info = kind === 'deposit' ? await roundReads.depositRound(id) : await roundReads.withdrawalRound(id);
          const label = `${kind} #${id}`;
          if (!info.closed || info.slots === 0) {
            lines.push({ k: label, v: `open, ${info.slots} slot${info.slots === 1 ? '' : 's'}${kind === 'withdrawal' ? `, ${info.toUSDC ? 'USDC' : 'cUSDC'}` : ''}` });
            if (id === 0n) break;
            continue;
          }
          const slot = kind === 'deposit' ? await roundReads.depositSlot(id, 0) : await roundReads.withdrawalSlot(id, 0);
          const handles = [slot.who, slot.amount].filter((h) => h !== zeroHash);
          const res = await Promise.all(
            handles.map(async (h) => {
              const [pub, v, ...others] = await Promise.all([reads.isPublic(h), reads.isAllowed(h, vault), ...who.map(([, a]) => reads.isAllowed(h, a))]);
              return { pub, v, others };
            }),
          );
          const ok = res.every((x) => !x.pub && x.v && !x.others.some(Boolean));
          const anyOther = res.some((x) => x.others.some(Boolean));
          const anyPub = res.some((x) => x.pub);
          lines.push({
            k: label,
            h: slot.amount,
            v: `${info.slots} slots · slot handles: vault ${res.every((x) => x.v) ? 'yes' : 'NO'} · ${who.map(([n], i) => `${n}: ${res.some((x) => x.others[i]) ? 'YES' : 'no'}`).join(' · ')}${who.length ? ' · ' : ''}public: ${anyPub ? 'YES' : 'no'}`,
            ok: ok && !anyOther,
          });
          if (id === 0n) break;
        }
      };
      if (counts.deposit > 0n) await check('deposit', counts.deposit);
      if (counts.withdrawal > 0n) await check('withdrawal', counts.withdrawal);
      if (lines.length === 0) lines.push({ k: 'rounds', v: 'none yet' });
      setOut(lines);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split('\n')[0] : String(e));
    } finally {
      setBusy(false);
    }
  };
  const pass = out?.filter((l) => l.ok !== undefined).every((l) => l.ok);
  return (
    <section className="vsec" id="rounds" aria-labelledby="v-rounds">
      <h2 className="t-title" id="v-rounds">
        Deposit and withdrawal rounds
      </h2>
      <p className="vline">
        Reads the vault’s round views and Zama’s ACL. Each slot’s encrypted profile or destination and amount should be
        usable by the vault alone and never public. This checks the vault, your wallet and your open profile. {r ? P2_ROUND_RULE(r.min, r.max, r.window) : ''}
      </p>
      <div className="acl-ctl">
        <button type="button" className="btn btn-ghost" disabled={busy || !vault} aria-busy={busy || undefined} onClick={() => void run()}>
          {busy ? 'Reading the rounds' : 'Check the latest rounds'}
        </button>
      </div>
      {err && <p className="hint">{err}</p>}
      {out && (
        <pre className="acl-out" aria-live="polite">
          {out.map((l) => (
            <span key={l.k} className={l.ok === false ? 'bad' : undefined}>
              {l.k.padEnd(16)} {l.v}
              {'\n'}
            </span>
          ))}
          {pass !== undefined && (pass ? 'RESULT  every closed round’s slots are the vault’s alone, and none is public.' : 'RESULT  check the lines marked above.')}
        </pre>
      )}
    </section>
  );
}
