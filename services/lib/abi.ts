// Human-readable ABIs for what the services call, matching contracts/contracts/interfaces/*.sol
// (and docs/interfaces/CHANGES.md as of Dec 23, H-02). If contracts/exports/ ships full ABIs, these stay valid:
// viem only needs the fragments we use. Encrypted types (euint64, ebool, externalEuint64, ...) are bytes32.
import { parseAbi } from 'viem';

export const MarketKind = { Imported: 0, Community: 1 } as const;

/** Since H-02 (Dec 23): no CheckRequested; past closeTime an Open market reads as AwaitingOutcome (no transaction). */
export const MarketState = {
  Open: 0,
  Voided: 1,
  AwaitingOutcome: 2,
  Proposed: 3,
  Challenged: 4,
  Resolved: 5,
  Settling: 6,
  Settled: 7,
} as const;
export type MarketStateName = keyof typeof MarketState;
export const stateName = (s: number): MarketStateName =>
  (Object.keys(MarketState) as MarketStateName[]).find((k) => MarketState[k] === s) ?? (`Unknown(${s})` as MarketStateName);

export const marketsAbi = parseAbi([
  'struct MarketView { uint256 id; uint8 kind; uint8 state; string question; string category; string resolution; address creator; uint64 createdAt; uint64 closeTime; uint64 proposedAt; bool outcome; uint32 settleDone; uint32 settleTotal; }',
  'event MarketCreated(uint256 indexed id, uint8 kind, address indexed creator)',
  'event Bet(uint256 indexed id, address indexed account)',
  'event BetWithSide(uint256 indexed id, address indexed account, bool isYes)',
  'event Resolved(uint256 indexed id, bool outcome)',
  'event SettleProgress(uint256 indexed id, uint32 done, uint32 total)',
  'event Claimed(uint256 indexed id, address indexed account)',
  'event MarketVoided(uint256 indexed id)',
  'function createImported(string question, string category, uint64 closeTime, string sourceRef) returns (uint256 id)',
  'function createCommunity(string question, string category, uint64 closeTime, string criteria) returns (uint256 id)',
  'function betHidden(uint256 id, bytes32 isYes, bytes32 amount, bytes inputProof)',
  'function betPublic(uint256 id, bool isYes, bytes32 amount, bytes inputProof)',
  'function resolve(uint256 id, bool outcome)',
  'function closeNow(uint256 id)',
  'function withdrawBonds()',
  'function bondCreditOf(address account) view returns (uint256)',
  'event ClosedEarly(uint256 indexed id)',
  'event BondCredited(address indexed account)',
  'event BondWithdrawn(address indexed account)',
  'function proposeOutcome(uint256 id, bool outcome)',
  'function challenge(uint256 id)',
  'function decideChallenge(uint256 id, bool outcome)',
  'function finalize(uint256 id)',
  'function resolveOverdue(uint256 id, bool outcome)',
  'function settleStep(uint256 id, uint32 maxSteps)',
  'function claim(uint256 id)',
  'function claimFor(uint256 id, address account)', // anyone; the keeper claims every position (M-02)
  'function vault() view returns (address)',
  'function marketCount() view returns (uint256)',
  'function getMarket(uint256 id) view returns (MarketView)',
  'function getMarkets(uint256 offset, uint256 limit) view returns (MarketView[])',
  'function marketsOf(address account) view returns (uint256[])',
  // Every address that bet in a market, once each, first-bet order (public anyway through Bet events). The keeper
  // and verify:acl list positions with these, so neither needs eth_getLogs for it.
  'function bettorCount(uint256 id) view returns (uint256)',
  'function bettorsOf(uint256 id, uint256 offset, uint256 limit) view returns (address[])',
  'function positionOf(uint256 id, address account) view returns (bytes32 stakeYes, bytes32 stakeNo, bool claimed, bool publicYes, bool publicNo)',
  'function payoutOf(uint256 id, address account) view returns (bytes32)',
  // The sealed "minimum met" bit (0 until the first settleStep). Decryptable only by each account that has claimed
  // (user decryption, contract = markets); never public.
  'function minimumMetHandle(uint256 id) view returns (bytes32)',
  'function deadlines(uint256 id) view returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter)',
  'function sealedHandles(uint256 id) view returns (bytes32 poolYes, bytes32 poolNo, bytes32 qualYes, bytes32 qualNo, bytes32 multiplier)',
  'function oracle() view returns (address)',
  'function owner() view returns (address)',
  'function bondToken() view returns (address)',
  'function creatorBond() view returns (uint256)',
  'function challengeBond() view returns (uint256)',
  'function challengeWindow() view returns (uint64)',
  'function creatorDeadline() view returns (uint64)',
  'function feeBps() view returns (uint16)',
  'function minBettors() view returns (uint32)',
  'function minStake() view returns (uint64)',
  'function settleStepsPerTx() view returns (uint32)',
  'function resolutionTimeout() view returns (uint64)',
  'function settlementTimeout() view returns (uint64)',
  'function pendingOwner() view returns (address)',
  'event SettleStepsPerTxChanged(uint32 steps)',
  'error ReentrancyGuardReentrantCall()',
  'error SafeERC20FailedOperation(address token)',
  'function setOracle(address newOracle)',
  // custom errors (from contracts/exports/abi), so reverts decode to names in logs
  'error CubraAlreadyClaimed(uint256 id, address account)',
  'error CubraBettingClosed(uint256 id)',
  'error CubraBettingStillOpen(uint256 id)',
  'error CubraCreatorCannotChallenge()',
  'error CubraDeadlinePassed(uint256 id)',
  'error CubraInvalidParameter()',
  'error CubraNoPosition(uint256 id, address account)',
  'error CubraNotCreator(address caller)',
  'error CubraNotOracle(address caller)',
  'error CubraTooEarly(uint256 id)',
  'error CubraUnknownMarket(uint256 id)',
  'error CubraWrongKind(uint256 id)',
  'error CubraWrongState(uint256 id, uint8 state)',
  'error CubraZeroSteps()',
  'error OwnableUnauthorizedAccount(address account)',
  'error SenderNotAllowedToUseHandle(bytes32 handle, address sender)',
]);

export const vaultAbi = parseAbi([
  'event Deposited(address indexed account)',
  'event Withdrew(address indexed account)',
  'event MarketsBound(address indexed markets)',
  'function token() view returns (address)',
  'function owner() view returns (address)',
  'function withdraw(bytes32 amount, bytes inputProof)',
  'function balanceOf(address account) view returns (bytes32)',
  // One-time binding (C-01): bindMarkets works once and renounces ownership; markets() is then fixed for good.
  'function bindMarkets(address markets_)',
  'function markets() view returns (address)',
  'function isMarket(address market) view returns (bool)',
  'function pendingOwner() view returns (address)',
  'error CubraVaultAlreadyBound(address markets)',
  'error CubraVaultRenounceByBinding()',
  'error CubraVaultWrongMarkets(address markets)',
  'error CubraVaultZeroAddress()',
  'error ReentrancyGuardReentrantCall()',
  // Phase 2 (ICubraVaultRounds, CHANGES.md Dec 23, incl. the Phase 2 fixes entry): deposit rounds and withdrawal
  // rounds. Events never carry an amount or a slot's address; slot handles are allowed to the vault only and never
  // public. `refundable`: the round is stuck (not closed, stuckTimeout passed since its first slot).
  'struct DepositRoundInfo { uint32 slots; uint64 openedAt; bool closed; bool closable; bool refundable; uint32 liveSlots; }',
  'struct WithdrawalRoundInfo { uint32 slots; uint64 openedAt; bool closed; bool closable; bool toUSDC; bool refundable; uint32 liveSlots; }',
  'event DepositedToRound(uint256 indexed round, address indexed wallet)',
  'event DepositRoundClosed(uint256 indexed round, uint256 slots)',
  'event DepositRoundClaimed(uint256 indexed round, address indexed profile)',
  'event WithdrawalRequested(uint256 indexed round, address indexed profile, bool toUSDC)',
  'event WithdrawalRoundClosed(uint256 indexed round, uint256 slots)',
  'event PaidOut(uint256 indexed round, address indexed destination, bool toUSDC)',
  'event DepositRefunded(uint256 indexed round, address indexed wallet)',
  'event WithdrawalCancelled(uint256 indexed round, address indexed profile)',
  'function closeDepositRound()',
  'function claimDepositRound(uint256 roundId)',
  'function claimDepositRounds(uint256[] roundIds)',
  'function requestWithdrawal(bytes32 amount, bytes32 destination, bool toUSDC, bytes inputProof)',
  'function closeWithdrawalRound(bool toUSDC)',
  'function payOut(uint256 roundId, address destination)',
  'function refundDeposit(uint256 roundId)',
  'function cancelWithdrawal(uint256 roundId)',
  'function stuckTimeout() view returns (uint256)',
  'function depositSlotOf(uint256 roundId, address wallet) view returns (bool hasSlot, bool refunded)',
  'function withdrawalSlotOf(uint256 roundId, address profile) view returns (bool hasSlot, bool cancelled)',
  'function unwrapRequestOf(uint256 roundId, address destination) view returns (bytes32)',
  'function maxRoundSize() view returns (uint256)',
  'function minRoundSize() view returns (uint256)',
  'function roundWindow() view returns (uint256)',
  'function depositRoundCount() view returns (uint256)',
  'function currentDepositRound() view returns (bool open, uint256 id)',
  'function depositRound(uint256 roundId) view returns (DepositRoundInfo)',
  'function hasClaimedDepositRound(uint256 roundId, address profile) view returns (bool)',
  'function withdrawalRoundCount() view returns (uint256)',
  'function currentWithdrawalRound(bool toUSDC) view returns (bool open, uint256 id)',
  'function withdrawalRound(uint256 roundId) view returns (WithdrawalRoundInfo)',
  'function hasBeenPaidOut(uint256 roundId, address destination) view returns (bool)',
  'function depositSlotHandles(uint256 roundId, uint256 index) view returns (bytes32 profile, bytes32 amount)',
  'function withdrawalSlotHandles(uint256 roundId, uint256 index) view returns (bytes32 destination, bytes32 amount)',
  'error CubraVaultRoundNotClosable()',
  'error CubraVaultBadRoundParams()',
  'error CubraVaultRoundNotClosed(uint256 roundId)',
  'error CubraVaultAlreadyInRound(uint256 roundId, address account)',
  'error CubraVaultAlreadyPaid(uint256 roundId, address destination)',
  'error CubraVaultNotStuck(uint256 roundId)',
  'error CubraVaultNoSlot(uint256 roundId, address account)',
  'error CubraVaultBatchTooLarge(uint256 slots, uint256 max)',
  // custom errors (from contracts/exports/abi), so reverts decode to names in logs
  'error CubraVaultHandleNotAllowed(address caller)',
  'error CubraVaultOnlyMarket(address caller)',
  'error CubraVaultOnlyToken(address caller)',
  'error OwnableUnauthorizedAccount(address account)',
  'error SenderNotAllowedToUseHandle(bytes32 handle, address sender)',
]);

/** OpenZeppelin ERC-7984 + ERC7984ERC20Wrapper (cUSDC). */
export const cTokenAbi = parseAbi([
  'function confidentialBalanceOf(address account) view returns (bytes32)',
  'function confidentialTransferAndCall(address to, bytes32 encryptedAmount, bytes inputProof, bytes data) returns (bytes32)',
  'function confidentialTransfer(address to, bytes32 encryptedAmount, bytes inputProof) returns (bytes32)',
  'function wrap(address to, uint256 amount)',
  'function underlying() view returns (address)',
  'function decimals() view returns (uint8)',
  // ERC7984ERC20Wrapper 0.5.3 unshield: unwrap burns and makes the burnt amount publicly decryptable; anyone then
  // finalizes with Zama's public decryption (cleartext + KMS proof) and the USDC reaches the receiver.
  'event UnwrapRequested(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 amount)',
  'event UnwrapFinalized(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 encryptedAmount, uint64 cleartextAmount)',
  'function unwrap(address from, address to, bytes32 encryptedAmount, bytes inputProof) returns (bytes32)',
  'function finalizeUnwrap(bytes32 unwrapRequestId, uint64 unwrapAmountCleartext, bytes decryptionProof)',
  'function unwrapRequester(bytes32 unwrapRequestId) view returns (address)',
  'function unwrapAmount(bytes32 unwrapRequestId) view returns (bytes32)',
  'error InvalidUnwrapRequest(bytes32 unwrapRequestId)',
  // custom errors (from contracts/exports/abi), so reverts decode to names in logs
  'error ERC7984InvalidReceiver(address receiver)',
  'error ERC7984UnauthorizedCaller(address caller)',
  'error ERC7984UnauthorizedUseOfEncryptedAmount(bytes32 amount, address user)',
  'error SenderNotAllowedToUseHandle(bytes32 handle, address sender)',
]);

export const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function mint(address to, uint256 amount)',
  'function decimals() view returns (uint8)',
]);

/** Zama ACL: who may decrypt a handle. */
/** Zama's ACL (host contracts v0.14.1, ACLEvents.sol): every persistent grant and every public grant is an event. */
export const aclAbi = parseAbi([
  'function isAllowed(bytes32 handle, address account) view returns (bool)',
  'function isAllowedForDecryption(bytes32 handle) view returns (bool)',
  'event Allowed(address indexed caller, address indexed account, bytes32 handle)',
  'event AllowedForDecryption(address indexed caller, bytes32[] handlesList)',
  'event DelegatedForUserDecryption(address indexed delegator, address indexed delegate, address contractAddress, uint64 delegationCounter, uint64 oldExpirationDate, uint64 newExpirationDate)',
]);

