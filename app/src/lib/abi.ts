/**
 * ABIs. The contracts agent's exports win when present (`config/exports.ts`); until then these are parsed
 * from `contracts/contracts/interfaces/ICubraMarkets.sol` and `ICubraVault.sol`, signature for signature.
 * Encrypted types are bytes32 handles on the ABI level (euint64, ebool, externalEuint64, externalEbool).
 * Keep this file in step with `docs/interfaces/CHANGES.md`.
 */
import { parseAbi, type Abi } from 'viem';
import { exportedAbi } from '../config/exports';

export const marketsAbi = parseAbi([
  'struct MarketView { uint256 id; uint8 kind; uint8 state; string question; string category; string resolution; address creator; uint64 createdAt; uint64 closeTime; uint64 proposedAt; bool outcome; uint32 settleDone; uint32 settleTotal; }',
  'event MarketCreated(uint256 indexed id, uint8 kind, address indexed creator)',
  'event Bet(uint256 indexed id, address indexed account)',
  'event BetWithSide(uint256 indexed id, address indexed account, bool isYes)',
  'event MinimumCheckRequested(uint256 indexed id, bytes32 handle)',
  'event MinimumCheckFinalized(uint256 indexed id, bool met)',
  'event OutcomeProposed(uint256 indexed id, bool outcome)',
  'event Challenged(uint256 indexed id, address indexed challenger)',
  'event Resolved(uint256 indexed id, bool outcome)',
  'event SettleProgress(uint256 indexed id, uint32 done, uint32 total)',
  'event Claimed(uint256 indexed id, address indexed account)',
  'event MarketVoided(uint256 indexed id)',
  'event OracleChanged(address indexed oracle)',
  'function createImported(string question, string category, uint64 closeTime, string sourceRef) returns (uint256 id)',
  'function createCommunity(string question, string category, uint64 closeTime, string criteria) returns (uint256 id)',
  'function betHidden(uint256 id, bytes32 isYes, bytes32 amount, bytes inputProof)',
  'function betPublic(uint256 id, bool isYes, bytes32 amount, bytes inputProof)',
  'function requestMinimumCheck(uint256 id)',
  'function finalizeMinimumCheck(uint256 id, bytes abiEncodedCleartexts, bytes decryptionProof)',
  'function resolve(uint256 id, bool outcome)',
  'function proposeOutcome(uint256 id, bool outcome)',
  'function challenge(uint256 id)',
  'function decideChallenge(uint256 id, bool outcome)',
  'function finalize(uint256 id)',
  'function resolveOverdue(uint256 id, bool outcome)',
  'function settleStep(uint256 id, uint32 maxSteps)',
  'function claim(uint256 id)',
  'function vault() view returns (address)',
  'function marketCount() view returns (uint256)',
  'function getMarket(uint256 id) view returns (MarketView)',
  'function getMarkets(uint256 offset, uint256 limit) view returns (MarketView[])',
  'function marketsOf(address account) view returns (uint256[])',
  'function positionOf(uint256 id, address account) view returns (bytes32 stakeYes, bytes32 stakeNo, bool claimed, bool publicYes, bool publicNo)',
  'function payoutOf(uint256 id, address account) view returns (bytes32)',
  'function minimumCheckHandle(uint256 id) view returns (bytes32)',
  'function oracle() view returns (address)',
  'function owner() view returns (address)',
  'function bondToken() view returns (address)',
  'function creatorBond() view returns (uint256)',
  'function challengeBond() view returns (uint256)',
  'function challengeWindow() view returns (uint64)',
  'function creatorDeadline() view returns (uint64)',
  'function feeBps() view returns (uint16)',
  // Added 2026-12-21 (docs/interfaces/CHANGES.md): deadlines, sealed handles for the ACL check, rule params.
  'function setOracle(address oracle)',
  'function deadlines(uint256 id) view returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter)',
  'function sealedHandles(uint256 id) view returns (bytes32 poolYes, bytes32 poolNo, bytes32 qualYes, bytes32 qualNo, bytes32 multiplier)',
  'function minBettors() view returns (uint32)',
  'function minStake() view returns (uint64)',
  'function settleStepsPerTx() view returns (uint32)',
  'function resolutionTimeout() view returns (uint64)',
]);

export const vaultAbi = parseAbi([
  'event Deposited(address indexed account)',
  'event Withdrew(address indexed account)',
  'function token() view returns (address)',
  'function withdraw(bytes32 amount, bytes inputProof)',
  'function balanceOf(address account) view returns (bytes32)',
  'function setMarket(address market, bool allowed)',
  'function isMarket(address market) view returns (bool)',
]);

/** USDCMock: plain ERC-20 with an open `mint` for small amounts (testnet faucet). */
export const usdcAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function mint(address to, uint256 amount)',
]);

/** cUSDCMock: ERC-7984 wrapper. Only what the app calls directly; the Zama SDK covers the rest. */
export const cusdcAbi = parseAbi([
  'function confidentialBalanceOf(address account) view returns (bytes32)',
  'function confidentialTransferAndCall(address to, bytes32 encryptedAmount, bytes inputProof, bytes data) returns (bytes32)',
  'function underlying() view returns (address)',
]);

/** Zama ACL: who may decrypt a handle. Used by the Verify page. */
export const aclAbi = parseAbi([
  'function isAllowed(bytes32 handle, address account) view returns (bool)',
  'function isAllowedForDecryption(bytes32 handle) view returns (bool)',
]);

/** Runtime ABIs: exported ones when the contracts agent has published them. Types come from the fallback. */
export const runtimeAbi = {
  markets: (exportedAbi(/^CubraMarkets$/i, /markets/i) ?? marketsAbi) as typeof marketsAbi,
  vault: (exportedAbi(/^CubraVault$/i, /vault/i) ?? vaultAbi) as typeof vaultAbi,
  usdc: (exportedAbi(/^USDCMock$/i) ?? usdcAbi) as typeof usdcAbi,
  cusdc: (exportedAbi(/^cUSDCMock$/i, /^ConfidentialUSDC/i) ?? cusdcAbi) as typeof cusdcAbi,
};

export const abiSource = {
  markets: exportedAbi(/^CubraMarkets$/i, /markets/i) ? 'contracts/exports' : 'interface (parseAbi)',
  vault: exportedAbi(/^CubraVault$/i, /vault/i) ? 'contracts/exports' : 'interface (parseAbi)',
};

export type { Abi };
