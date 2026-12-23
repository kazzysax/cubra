/** Light profile helpers kept out of the key module, so the main bundle carries no key derivation (Phase 2). */
import { encodePacked, getAddress, keccak256, type Address } from 'viem';

/** A short, non-reversible tag for local flags: never the wallet or profile address itself. */
export function localTag(address: Address, purpose: string): string {
  return keccak256(encodePacked(['string', 'address'], [`cubra.${purpose}`, getAddress(address)])).slice(2, 18);
}
