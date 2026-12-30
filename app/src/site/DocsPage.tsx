import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import deployment from '../../../contracts/exports/deployments.97.json';
import { SitePage } from './SiteChrome';
import './docs.css';

/* /docs: how Cubra encrypts, who can decrypt what, and the stack. Static text, no wallet, chain or Zama code.
   Every privacy statement follows docs/CONFIDENTIALITY.md and the contracts; change them together. */

const EXPLORER = 'https://testnet.bscscan.com/address/';

const SECTIONS: [string, string][] = [
  ['overview', 'Overview'],
  ['markets', 'Our markets and Polymarket'],
  ['decrypt', 'Who can decrypt what'],
  ['roles', 'Who can do what'],
  ['encryption', 'How encryption works'],
  ['market', 'How a market runs'],
  ['limits', 'What can still be worked out'],
  ['trust', 'What you trust'],
  ['stack', 'Stack'],
  ['contracts', 'Contracts'],
  ['check', 'Check it yourself'],
];

type Seen = 'you' | 'nobody' | 'everyone' | 'bettors';
const SEEN: Record<Seen, string> = {
  you: 'Only you',
  nobody: 'Nobody',
  everyone: 'Everyone',
  bettors: 'Each bettor, after claiming',
};

const DATA: { what: string; sealed: boolean; who: Seen; note?: string }[] = [
  { what: 'Your cUSDC balance', sealed: true, who: 'you' },
  { what: 'Your Cubra balance', sealed: true, who: 'you' },
  { what: 'How much you deposit or withdraw', sealed: true, who: 'you' },
  { what: 'Your stake in a market', sealed: true, who: 'you' },
  { what: 'Your side, if hidden (the default)', sealed: true, who: 'you' },
  { what: 'Your side, if you choose to show it', sealed: false, who: 'everyone' },
  { what: 'Your payout or refund', sealed: true, who: 'you' },
  { what: 'Yes and No pool sizes', sealed: true, who: 'nobody', note: 'Not during betting and not after settlement.' },
  { what: 'The payout multiplier', sealed: true, who: 'nobody' },
  { what: 'How many bettors are on each side', sealed: true, who: 'nobody' },
  { what: 'Whether a market reached its minimum', sealed: true, who: 'bettors', note: 'Only the bettors in that market, each for themselves.' },
  { what: 'That your wallet bet, deposited or withdrew', sealed: false, who: 'everyone' },
  { what: 'USDC you shield into cUSDC or unshield', sealed: false, who: 'everyone', note: 'Normal USDC is always public.' },
  { what: 'Question, category, close time, outcome', sealed: false, who: 'everyone' },
  { what: 'Creator and challenger bonds', sealed: false, who: 'everyone' },
];

const ROLES: [string, string, string][] = [
  ['Other bettors and block explorers', 'Read the chain', 'No'],
  ['Market creator', 'Propose the outcome of their own market', 'No'],
  ['Keeper (anyone can be one)', 'Run settlement steps and claims', 'No'],
  ['Oracle (one team wallet)', 'Propose imported outcomes, close a market early, decide challenges', 'No'],
  ['Admin (one team wallet)', 'Add imported markets, replace the oracle, make settlement steps smaller', 'No'],
  ['Cubra team', 'Run this site and hold the oracle and admin wallets', 'No'],
  ['Zama key service', 'Performs the decryptions the permission list allows', 'Not by any single operator. See "What you trust"'],
];

const TYPES: [string, string][] = [
  ['euint64', 'Balances, stakes, pool sizes and payouts'],
  ['ebool', 'Your hidden side, and whether a market reached its minimum'],
  ['euint32', 'The count of bettors on each side'],
  ['euint128', 'The long division that works out the multiplier'],
];

const STACK: [string, string][] = [
  ['Chain', 'BNB Smart Chain testnet (chain 97)'],
  ['Encryption', 'Zama Protocol: fully homomorphic encryption (TFHE) through @fhevm/solidity 0.14.9'],
  ['Access control', 'Zama ACL, an on-chain list of who may use or decrypt each value'],
  ['Confidential money', 'ERC-7984 confidential USDC (cUSDC), OpenZeppelin Confidential Contracts 0.5.3'],
  ['Contracts', 'Solidity 0.8.27, OpenZeppelin Contracts 5.6.1: CubraVault and CubraMarkets'],
  ['Contract tooling', 'Hardhat 3, Hardhat Ignition, FHEVM Hardhat plugin'],
  ['Browser encryption', 'Zama SDK 4.0.0-alpha.20, running in a web worker'],
  ['Web app', 'React 19, Vite 8, wagmi 3, viem 2, TanStack Query, React Router'],
  ['Services', 'Node: keeper, market importer, oracle script, permission audit'],
  ['Market data', "Imported questions and results from Polymarket's public API (not affiliated)"],
  ['Hosting', 'Vercel'],
];

const CONTRACTS: [string, string, string][] = [
  ['CubraVault', deployment.contracts.CubraVault.address, 'Holds your encrypted balance'],
  ['CubraMarkets', deployment.contracts.CubraMarkets.address, 'Markets, sealed pools, settlement'],
  ['cUSDC (test)', deployment.contracts.CUSDCMock.address, "Zama's confidential test token"],
  ['USDC (test)', deployment.contracts.USDCMock.address, 'Plain test USDC, also used for bonds'],
  ['Zama ACL', deployment.zama.acl, 'Who may decrypt what'],
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{title}</h2>
      {children}
    </section>
  );
}

export default function DocsPage() {
  return (
    <SitePage className="s-docs">
      <div className="wrap d-in">
        <nav className="d-toc" aria-label="On this page">
          <p>Docs</p>
          {SECTIONS.map(([id, label]) => (
            <Link key={id} to={`#${id}`}>
              {label}
            </Link>
          ))}
        </nav>

        <article className="d-body">
          <header>
            <p className="s-label">Documentation</p>
            <h1>
              How your bet stays <span className="dim">private.</span>
            </h1>
            <p className="s-lead">What Cubra encrypts, who can decrypt it, what stays public, and what it is built with.</p>
          </header>

          <Section id="overview" title="Overview">
            <p>
              Cubra is a yes or no prediction market on BNB Chain. On most prediction markets everyone sees each bet, the pools and the live
              odds. On Cubra your amounts are encrypted with Zama's fully homomorphic encryption, which lets a contract add and compare
              numbers it cannot read.
            </p>
            <ul>
              <li><b>Only you</b> can read your balance, stake, payout and hidden side.</li>
              <li><b>Nobody</b> is allowed to read the pool sizes, the bettor counts or the multiplier.</li>
              <li><b>Everyone</b> can see that your wallet bet in a market, the question and the outcome.</li>
            </ul>
            <p>Cubra is in a private beta on testnet. All tokens are test tokens.</p>
          </Section>

          <Section id="markets" title="Our markets and Polymarket">
            <p>
              Cubra is its own prediction market, with its own contracts, pools and payouts on BNB Chain. There are two kinds of market:
              community markets, which anyone can open, and imported markets, which the team adds.
            </p>
            <ul>
              <li>
                <b>What we import.</b> The question, in our own words, with its category, dates and a link to the Polymarket market it
                mirrors. Cubra sets its own closing time. No prices, odds or volume come across.
              </li>
              <li>
                <b>No trade on Polymarket.</b> We do not buy shares there or route orders to it. Your bet goes into Cubra's sealed pool
                and is not sent to Polymarket.
              </li>
              <li>
                <b>Results.</b> Once Polymarket has a final, undisputed result, Cubra's oracle proposes it on our contract. It can be
                challenged for 24 hours like any other outcome.
              </li>
              <li>
                <b>Same encryption.</b> Imported and community markets run through the same contract functions, so stakes, sides, pools and
                payouts are sealed the same way. The question, dates and outcome are public for both.
              </li>
            </ul>
            <p>Cubra is not affiliated with Polymarket.</p>
          </Section>

          <Section id="decrypt" title="Who can decrypt what">
            <table>
              <thead>
                <tr><th>Data</th><th>Encrypted</th><th>Who can read it</th></tr>
              </thead>
              <tbody>
                {DATA.map((r) => (
                  <tr key={r.what}>
                    <td data-l="Data">{r.what}{r.note && <small>{r.note}</small>}</td>
                    <td data-l="Encrypted">{r.sealed ? 'Yes' : 'No'}</td>
                    <td data-l="Who can read it"><span className={`d-who ${r.who}`}>{SEEN[r.who]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>"Nobody" means no wallet is ever given permission. Cubra's contracts never make a value publicly decryptable.</p>
          </Section>

          <Section id="roles" title="Who can do what">
            <table>
              <thead>
                <tr><th>Party</th><th>What they can do</th><th>Can they decrypt your bet?</th></tr>
              </thead>
              <tbody>
                {ROLES.map(([who, can, dec]) => (
                  <tr key={who}>
                    <td data-l="Party">{who}</td>
                    <td data-l="Can do">{can}</td>
                    <td data-l="Decrypt your bet">{dec}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              The vault has one job for one contract: only CubraMarkets can move a balance for bets, payouts and refunds. That link is set
              once, and setting it removes the vault's owner. Neither Cubra contract has an upgrade function.
            </p>
          </Section>

          <Section id="encryption" title="How encryption works">
            <ol>
              <li>
                <b>Your browser encrypts.</b> The app encrypts your amount, and your side if hidden, with the Zama network's public key.
                It adds a zero-knowledge proof that ties the ciphertext to your wallet and the contract, so nobody else can reuse it.
              </li>
              <li>
                <b>The chain holds references.</b> Your transaction carries the encrypted input and its proof. The contract stores a
                32-byte handle for each value. The ciphertexts are kept by Zama's coprocessors.
              </li>
              <li>
                <b>The math runs on ciphertext.</b> Coprocessors add, compare and select without decrypting. The contract never takes an
                if/else branch on a secret, so a transaction does not reveal the answer.
              </li>
              <li>
                <b>Permissions are explicit.</b> A new value can be decrypted by no one. The contract keeps the right to compute on it, and
                gives you the right to decrypt only your own values.
              </li>
              <li>
                <b>Reading yours.</b> You sign a permit in your wallet. Zama's key service checks the permission list, then re-encrypts the
                value to a key held only in your browser. The permit covers the two Cubra contracts and your cUSDC, lasts one day, and
                resets when you switch account or network.
              </li>
            </ol>
            <h3>Encrypted types</h3>
            <table className="d-two">
              <tbody>
                {TYPES.map(([t, use]) => (
                  <tr key={t}><td><code>{t}</code></td><td>{use}</td></tr>
                ))}
              </tbody>
            </table>
            <h3>How a hidden side stays hidden</h3>
            <p>
              Your amount is added to one pool and an encrypted zero to the other. Both pools change on every hidden bet, so the chain
              cannot tell which side you took. If you choose to show your side, it appears in the bet's public event. Your amount stays
              encrypted either way.
            </p>
            <h3>A bet you cannot cover</h3>
            <p>
              It becomes an encrypted zero. It does not fail, and it emits the same events as a real bet, so it says nothing about your
              balance. Equal gas has not yet been measured on testnet.
            </p>
          </Section>

          <Section id="market" title="How a market runs">
            <ol>
              <li><b>Create.</b> The admin imports a question, or anyone opens a community market with a 10 test USDC bond.</li>
              <li><b>Deposit.</b> You shield test USDC into cUSDC and deposit it into the vault.</li>
              <li><b>Bet.</b> Betting opens one block after creation and stops at the close time. The oracle can close it earlier.</li>
              <li>
                <b>Outcome.</b> The oracle proposes it for imported markets. A creator has 48 hours to propose it for their own market,
                after which the oracle does and the creator loses the bond.
              </li>
              <li><b>Challenge.</b> For 24 hours the outcome can be challenged with a 10 test USDC bond. The oracle decides challenges.</li>
              <li>
                <b>Settle.</b> The contract divides the total pool by the winning pool on encrypted data, over 5 transactions. Anyone can
                send them.
              </li>
              <li>
                <b>Claim.</b> Your payout is your winning stake times total pool divided by winning pool, rounded down. A keeper can claim
                for everyone, so claiming does not single out winners. There is no fee on testnet.
              </li>
            </ol>
            <h3>Refunds</h3>
            <p>
              A market needs at least 3 bettors on each side, each with at least 1 cUSDC. If it does not get them, every claim returns the
              exact stake, sealed. A market with no outcome 30 days after closing, or stuck in settlement for 30 days, can be cancelled by
              anyone, and everyone gets their stake back.
            </p>
          </Section>

          <Section id="limits" title="What can still be worked out">
            <ul>
              <li><b>That you took part.</b> Your wallet's bet, deposit and withdrawal transactions are public. The amounts are not.</li>
              <li><b>The pool ratio.</b> A winner can work it out from their own stake and payout. It does not give the pool sizes.</li>
              <li>
                <b>Thin markets.</b> Someone holding every other stake, with one wallet or many, may work out yours from their own payouts.
                Large markets are the real protection.
              </li>
              <li>
                <b>Timing and amounts.</b> Shield and unshield amounts are public. Shield ahead of time, and do not bet or cash out the
                exact amount you just moved.
              </li>
              <li><b>Claiming early yourself.</b> Only winners have a reason to, so it can hint at your side.</li>
              <li>
                <b>Network details.</b> The RPC provider and Zama's relayer can see your network address and which wallet is asking. That is
                not the value itself.
              </li>
            </ul>
          </Section>

          <Section id="trust" title="What you trust">
            <ul>
              <li>
                <b>Zama.</b> Its coprocessors must compute honestly. The decryption key is split across a threshold group of nodes (Zama
                describes 13, run by separate organisations), so no single party holds it. A large enough group acting together could
                break privacy. Zama can also upgrade its protocol contracts.
              </li>
              <li>
                <b>The oracle.</b> It has the final word on every challenge, and an unchallenged wrong outcome also becomes final. The
                admin can replace it at once. It can bet, and sealed pools hide that. It cannot see any stake.
              </li>
              <li>
                <b>This website.</b> Encryption happens in your browser, so a fake or altered site could read what you type. Check the
                address before you sign.
              </li>
            </ul>
          </Section>

          <Section id="stack" title="Stack">
            <table className="d-two">
              <tbody>
                {STACK.map(([k, v]) => (
                  <tr key={k}><td>{k}</td><td>{v}</td></tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section id="contracts" title="Contracts">
            <p>On BNB Chain testnet:</p>
            <table className="d-two">
              <tbody>
                {CONTRACTS.map(([name, address, note]) => (
                  <tr key={name}>
                    <td>{name}<small>{note}</small></td>
                    <td><a className="s-link d-addr" href={EXPLORER + address} target="_blank" rel="noreferrer">{address}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section id="check" title="Check it yourself">
            <ul>
              <li>Open <Link className="s-link" to="/verify">Verify</Link>. It reads the contracts directly and shows who holds permission.</li>
              <li>Open a hidden bet on the block explorer. You will see encrypted handles and a proof, with no amount and no side.</li>
              <li>Press Reveal on your own position. Only your wallet can.</li>
            </ul>
          </Section>
        </article>
      </div>
    </SitePage>
  );
}
