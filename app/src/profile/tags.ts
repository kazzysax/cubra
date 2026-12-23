/** Light profile helpers kept out of the key module, so the main bundle carries no key derivation (Phase 2). */
import { encodePacked, getAddress, keccak256, type Address } from 'viem';
import { PHASE2 } from '../config/phase';

/** The exact message (PHASE2 §2). Changing a single character changes every profile. Empty with the flag off. */
export const PROFILE_MESSAGE = PHASE2
  ? "Cubra profile v1\n\nSign to open your private Cubra profile. This doesn't send a transaction or cost anything. Only sign this on the Cubra app."
  : '';

/** A short, non-reversible tag for local flags: never the wallet or profile address itself. */
export function localTag(address: Address, purpose: string): string {
  return keccak256(encodePacked(['string', 'address'], [`cubra.${purpose}`, getAddress(address)])).slice(2, 18);
}
