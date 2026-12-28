/** Stands in for dev/wallet.tsx in every build: no built-in accounts, only the visitor's own wallet. */
import type { CreateConnectorFn, useConnectors } from 'wagmi';

export const DEV_CONNECTOR_ID = 'none';
export const devConnectors = (_rpcUrl: string): CreateConnectorFn[] => [];
export const forgetDevAccount = () => {};

export function DevConnect(_: { connect: (c: ReturnType<typeof useConnectors>[number]) => Promise<void>; pending: boolean }) {
  return null;
}

export function DevAccountSwitch() {
  return null;
}
