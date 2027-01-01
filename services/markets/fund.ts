// Puts test USDC behind the team markets (`addLiquidity`): each market that gets an order draws marketLiquidity()
// (1,000 USDC) of it, once. Anyone can fund; the key used here is the admin's.
//
//   npm run markets:fund -- --amount 20000                                  # local node
//   npm run markets:fund -- --network bscTestnet --amount 20000 --yes       # testnet: needs CUBRA_ADMIN_KEY_FILE
//
// The test USDC mock only mints small amounts at a time, so it mints in pieces, halving a piece the token refuses.
import { formatUnits, parseAbi } from 'viem';
import { marketsAbi } from '../lib/abi.ts';
import { getNetwork, loadAddresses, publicClientFor, roleAccount, walletClientFor, LOCAL_ROLES } from '../lib/network.ts';
import { makeLogger, reason, send, type Sender } from '../lib/tx.ts';

const usdcAbi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
]);
const ONE = 1_000_000n;

async function main() {
  const argv = process.argv.slice(2);
  const log = makeLogger('fund');
  const net = getNetwork();
  const a = argv.indexOf('--amount');
  const amount = BigInt(a >= 0 ? argv[a + 1] : '10000') * ONE;
  if (net.name !== 'local' && !argv.includes('--yes'))
    throw new Error(`Funding on ${net.name} sends real transactions: rerun with --yes`);
  const addrs = loadAddresses(net);
  const account = roleAccount(net, 'CUBRA_ADMIN', LOCAL_ROLES.admin);
  const publicClient = publicClientFor(net);
  const sender: Sender = { publicClient, walletClient: walletClientFor(net, account), account };
  const balance = () => publicClient.readContract({ address: addrs.USDC, abi: usdcAbi, functionName: 'balanceOf', args: [account.address] });

  let piece = 10_000n * ONE;
  for (let have = await balance(); have < amount; have = await balance()) {
    const next = amount - have < piece ? amount - have : piece;
    try {
      await send(sender, { address: addrs.USDC, abi: usdcAbi, functionName: 'mint', args: [account.address, next] });
    } catch (e) {
      if (piece <= ONE) throw e;
      piece /= 2n;
    }
  }
  await send(sender, { address: addrs.USDC, abi: usdcAbi, functionName: 'approve', args: [addrs.markets, amount] });
  await send(sender, { address: addrs.markets, abi: marketsAbi, functionName: 'addLiquidity', args: [amount] });
  const free = await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'freeLiquidity' });
  log.info(`added ${formatUnits(amount, 6)} USDC; ${formatUnits(free, 6)} waiting for markets`);
}

main().catch((e) => {
  console.error(`markets:fund: ${reason(e)}`);
  process.exit(1);
});
