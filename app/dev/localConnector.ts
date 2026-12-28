/**
 * Local development only (chain 31337): a connector for the Hardhat node's unlocked test accounts, so every
 * flow can be run end to end without a browser wallet. Signing and sending go to the node itself
 * (`eth_sendTransaction`, `eth_signTypedData_v4` on unlocked accounts). No private key is used or stored.
 * Never enabled on BSC testnet.
 */
import { fromHex, getAddress, numberToHex, type Address, type EIP1193RequestFn } from 'viem';
import { createConnector } from 'wagmi';

/** Hardhat's well-known default accounts (mnemonic "test test ... junk"), addresses only. */
export const HARDHAT_ACCOUNTS: Address[] = [
  '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
  '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
  '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65',
  '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
  '0x976EA74026E726554dB657fA54763abd0C3a0aa9',
  '0x14dC79964da2C08b23698B3D3cc7Ca32193d9955',
  '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f',
  '0xa0Ee7A142d267C1f36714E4a8F75612F20a79720',
  '0xBcd4042DE499D14e55001CcbB24a551F3b954096',
  '0x71bE63f3384f5fb98995898A86B02Fb2426c5788',
];

const STORE_KEY = 'cubra.localAccount';

export function storedLocalAccount(): number {
  const n = Number(globalThis.localStorage?.getItem(STORE_KEY) ?? '0');
  return Number.isInteger(n) && n >= 0 && n < HARDHAT_ACCOUNTS.length ? n : 0;
}

export function localAccounts(rpcUrl: string) {
  return createConnector((config) => {
    let connected = false;
    let index = storedLocalAccount();
    const chainId = config.chains[0].id;
    let id = 0;
    const rpc = async (method: string, params: unknown) => {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: params ?? [] }),
      });
      const json = (await res.json()) as { result?: unknown; error?: { code: number; message: string; data?: unknown } };
      if (json.error) {
        const err = new Error(json.error.message) as Error & { code?: number; data?: unknown };
        err.code = json.error.code;
        err.data = json.error.data;
        throw err;
      }
      return json.result;
    };
    const request = (async ({ method, params }: { method: string; params?: unknown }) => {
      if (method === 'eth_chainId') return numberToHex(chainId);
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return connected ? [HARDHAT_ACCOUNTS[index]] : [];
      if (method === 'wallet_switchEthereumChain') return null;
      return rpc(method, params);
    }) as unknown as EIP1193RequestFn;
    const provider = { request, on: () => undefined, removeListener: () => undefined };

    return {
      id: 'cubra-local',
      name: 'Hardhat test account',
      type: 'cubra-local',
      async connect<withCapabilities extends boolean = false>(params?: { withCapabilities?: withCapabilities | boolean }) {
        connected = true;
        index = storedLocalAccount();
        const address = HARDHAT_ACCOUNTS[index];
        const accounts = params?.withCapabilities ? [{ address, capabilities: {} }] : [address];
        return { accounts, chainId } as never;
      },
      async disconnect() {
        connected = false;
      },
      async getAccounts() {
        return connected ? [getAddress(HARDHAT_ACCOUNTS[index])] : [];
      },
      async getChainId() {
        return fromHex(numberToHex(chainId), 'number');
      },
      async getProvider() {
        return provider;
      },
      async isAuthorized() {
        return globalThis.localStorage?.getItem(STORE_KEY + '.on') === '1' && (connected = true);
      },
      async switchChain() {
        return config.chains[0];
      },
      onAccountsChanged(accounts: string[]) {
        config.emitter.emit('change', { accounts: accounts.map((a) => getAddress(a)) });
      },
      onChainChanged() {},
      onDisconnect() {
        connected = false;
        config.emitter.emit('disconnect');
      },
      /** Switch to another Hardhat account without a page reload. */
      selectAccount(i: number) {
        index = i;
        globalThis.localStorage?.setItem(STORE_KEY, String(i));
        config.emitter.emit('change', { accounts: [getAddress(HARDHAT_ACCOUNTS[i])] });
      },
    };
  });
}

export function rememberLocal(on: boolean) {
  if (on) globalThis.localStorage?.setItem(STORE_KEY + '.on', '1');
  else globalThis.localStorage?.removeItem(STORE_KEY + '.on');
}
