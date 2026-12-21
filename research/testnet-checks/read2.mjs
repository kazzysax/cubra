import { createPublicClient, http, parseAbi } from '/tmp/claude-0/s/556724460679/scratchpad/tpl/node_modules/viem/_esm/index.js';
import { bscTestnet } from '/tmp/claude-0/s/556724460679/scratchpad/tpl/node_modules/viem/_esm/chains/index.js';
const c = createPublicClient({ chain: bscTestnet, transport: http('https://bsc-testnet.bnbchain.org') });
const USDC='0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const anyone='0x000000000000000000000000000000000000dEaD';
try { const r = await c.simulateContract({ account: anyone, address: USDC, abi: parseAbi(['function mint(address to, uint256 amount)']), functionName: 'mint', args: [anyone, 1000000n] }); console.log('mint from random address: simulates OK'); } catch(e) { console.log('mint from random address: REVERTS', (e.shortMessage||'').split('\n')[0], (e.metaMessages||[]).slice(0,2).join(' | ')); }
try { const r = await c.simulateContract({ account: anyone, address: USDC, abi: parseAbi(['function mint(address to, uint256 amount)']), functionName: 'mint', args: [anyone, 10n**15n] }); console.log('mint 1e9 USDC: simulates OK'); } catch(e) { console.log('mint big: REVERTS', (e.shortMessage||'').split('\n')[0]); }
const V = { ACL:'0x9Adac873Ae2f737AF011f0778305Cff0B220ac36', Executor:'0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08', HCULimit:'0x7bDfa66E82659de3e47C6bc69E97B82f7142441E', KMSVerifier:'0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB', InputVerifier:'0xDd378841F0125656b97818d9d371e1027Df4c424' };
for (const [k,a] of Object.entries(V)) { try { const r = await c.readContract({ address:a, abi: parseAbi(['function getVersion() pure returns (string)']), functionName:'getVersion' }); console.log(k, r); } catch(e) { console.log(k, 'getVersion ERR'); } }
