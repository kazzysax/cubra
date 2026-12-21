# BSC testnet checks (Dec 21, 2026)

Read-only checks behind section 7 of the architecture doc. They use a throwaway
random key, hold no funds and send no transactions (dry runs use eth_call).

| Script | What it checks |
|---|---|
| read.mjs | HCU limits, cUSDCMock settings and observers, USDCMock mint |
| read2.mjs | USDCMock mint from any address; Zama host contract versions |
| enc.mjs | An SDK encrypts for cUSDCMock; the input passes a dry run; the same input from another address, or with a changed proof, is rejected |
| pubdec.mjs | Public decryption through the Zama relayer (needs a value marked public) |

Setup: install each SDK line in its own folder, then pass that folder.

    npm i @zama-fhe/sdk@3.10.0 viem@2              # stable
    npm i @zama-fhe/sdk@4.0.0-alpha.20 viem@2      # alpha
    NODE_USE_ENV_PROXY=1 node enc.mjs <sdk-folder>

read.mjs and read2.mjs import viem from the Zama Hardhat template's
node_modules; change the import path to any viem 2 install.

Results on Dec 21: both SDK lines encrypt (about 9 s); both negative controls
revert with InvalidSigner; HCU 20,000,000 per tx, 5,000,000 depth; no
observers on cUSDCMock; host contracts match FHEVM v0.14.1. The public BNB
testnet RPC refuses eth_getLogs, so pubdec.mjs found no public value to test.
