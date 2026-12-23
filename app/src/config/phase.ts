/**
 * Phase 2 flag (docs/PHASE2.md §5). Off unless VITE_PHASE2 is exactly "on": the default here, in .env.example and in
 * every mode file until the founder's reveal. With it off, no Phase 2 route, nav item, copy or hint renders: every
 * Phase 2 component checks this first.
 */
import { MODE } from './mode';

// A build-time constant (Vite inlines the env value), so with the flag off the bundler drops Phase 2 screens and copy
// from the build: a deployed build doesn't show the reveal in its JavaScript either.
export const PHASE2: boolean = import.meta.env.VITE_PHASE2 === 'on';

/** Thrown by profile actions while the profile is locked (empty when the flag is off: never reached then). */
export const PROFILE_LOCKED = PHASE2 ? 'Open your private profile first.' : '';

/**
 * The Phase 2 relayer (services/relayer): POST /gas {address} and POST /payout {round, destination}. Default: the local
 * relayer (services' dev:stack runs it on node port + 45, so 8590 for a node on 8545). No default on testnet.
 */
const LOCAL_RELAYER = 'http://127.0.0.1:8590';
export const RELAYER_URL = String(import.meta.env.VITE_RELAYER_URL ?? (MODE === 'testnet' ? '' : LOCAL_RELAYER)).replace(/\/+$/, '');
