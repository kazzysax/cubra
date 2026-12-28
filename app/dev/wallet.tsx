/**
 * Local development only: the Hardhat node's unlocked test accounts as a wallet. The dev server swaps this in for
 * src/dev-wallet.tsx in `--mode local-node` (vite.config.ts). It is never part of a build.
 */
import { useState } from 'react';
import { useConnection, useConnectors } from 'wagmi';
import { Identicon } from '../src/components/Identicon';
import { shortAddress } from '../src/lib/format';
import { HARDHAT_ACCOUNTS, localAccounts, rememberLocal, storedLocalAccount } from './localConnector';

export const DEV_CONNECTOR_ID = 'cubra-local';
export const devConnectors = (rpcUrl: string) => [localAccounts(rpcUrl)];
export const forgetDevAccount = () => rememberLocal(false);

type Connector = ReturnType<typeof useConnectors>[number];

export function DevConnect({ connect, pending }: { connect: (c: Connector) => Promise<void>; pending: boolean }) {
  const [acct, setAcct] = useState(storedLocalAccount());
  const local = useConnectors().find((c) => c.id === DEV_CONNECTOR_ID);
  if (!local) return null;
  return (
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
        <button
          type="button"
          className="btn btn-ghost sm"
          disabled={pending}
          onClick={() => {
            localStorage.setItem('cubra.localAccount', String(acct));
            rememberLocal(true);
            void connect(local);
          }}
        >
          Use
        </button>
      </div>
    </div>
  );
}

export function DevAccountSwitch() {
  const conn = useConnection();
  if (conn.connector?.id !== DEV_CONNECTOR_ID) return null;
  const idx = HARDHAT_ACCOUNTS.findIndex((a) => a.toLowerCase() === conn.address?.toLowerCase());
  const select = (i: number) => (conn.connector as unknown as { selectAccount?: (i: number) => void }).selectAccount?.(i);
  return (
    <div className="row">
      <label className="t-label" htmlFor="acct2">
        Test account
      </label>
      <select id="acct2" className="select grow" value={idx} onChange={(e) => select(Number(e.target.value))}>
        {HARDHAT_ACCOUNTS.map((a, i) => (
          <option key={a} value={i}>
            Account {i}: {shortAddress(a)}
          </option>
        ))}
      </select>
    </div>
  );
}
