import { createReadStream, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);

/**
 * Zama's browser encryption runs in a Web Worker (`encrypt.worker.js`, self-contained, WASM inlined as base64).
 * The app owns the worker's URL and passes it to `web({ offloadWorker })` (src/chain/zama.ts), so it can prefetch
 * it on intent (QUALITY_BAR 11, CRITIQUE-01 M5). The URL comes from `virtual:cubra-zama-worker`:
 * - dev: the SDK file is served as-is from a fixed path (dependency pre-bundling breaks the SDK's relative URL);
 * - build: the SDK file is emitted unchanged as a hashed asset (`assets/encrypt.worker-[hash].js`), so
 *   anyone can check it byte for byte against the published `@zama-fhe/sdk` (sha256 in STATUS.md).
 * The SDK file itself is never modified.
 */
function zamaWorker(): Plugin {
  const sdkDir = dirname(require.resolve('@zama-fhe/sdk'));
  const candidates = [join(sdkDir, 'encrypt.worker.js'), join(sdkDir, '..', 'esm', 'encrypt.worker.js')];
  const workerPath = candidates.find((p) => existsSync(p));
  if (!workerPath) throw new Error(`Zama encrypt.worker.js not found near ${sdkDir}`);
  const route = '/zama/encrypt.worker.js';
  const id = 'virtual:cubra-zama-worker';
  let serve = false;
  return {
    name: 'cubra-zama-worker',
    configResolved(config) {
      serve = config.command === 'serve';
    },
    resolveId(source) {
      return source === id ? `\0${id}` : undefined;
    },
    load(resolved) {
      if (resolved !== `\0${id}`) return undefined;
      if (serve) return `export default ${JSON.stringify(route)};`;
      return `import url from ${JSON.stringify(`${workerPath}?url`)};\nexport default url;`;
    },
    configureServer(server) {
      server.middlewares.use(route, (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        createReadStream(workerPath).pipe(res);
      });
    },
  };
}

const nodeOnly = join(import.meta.dirname, 'shims/node-only.js');

/**
 * P2-L-01: Phase 2 stays out of a flag-off build. With VITE_PHASE2 not "on", the profile store and its opener resolve
 * to src/profile/off/* (typed against the real modules), so the private profile, its key derivation, the relayer
 * client and their strings aren't in the bundle at all; the rest of Phase 2 sits behind the PHASE2 constant and
 * dynamic imports, which the bundler drops. scripts/check-phase2-off.mjs checks the built files.
 */
function phase2Gate(): Plugin {
  const src = join(import.meta.dirname, 'src');
  const off = (f: string) => join(src, 'profile', 'off', f);
  const swap: Record<string, string> = {
    [join(src, 'profile', 'store.ts')]: off('store.ts'),
    [join(src, 'profile', 'useOpenProfile.ts')]: off('useOpenProfile.ts'),
    [join(src, 'lib', 'roundsAbi.ts')]: off('roundsAbi.ts'),
    [join(src, 'chain', 'rounds.ts')]: off('none.ts'),
    [join(src, 'chain', 'relayer.ts')]: off('none.ts'),
    [join(src, 'chain', 'profileChain.ts')]: off('none.ts'),
    [join(src, 'chain', 'profileRpc.ts')]: off('none.ts'),
  };
  let on = false;
  return {
    name: 'cubra-phase2-gate',
    enforce: 'pre',
    configResolved(config) {
      on = config.env.VITE_PHASE2 === 'on';
    },
    async resolveId(source, importer, options) {
      // join() normalises Vite's forward slashes, which otherwise never match these paths on Windows.
      if (on || !importer || !/(^|\/)(store|useOpenProfile|roundsAbi|rounds|relayer|profileChain|profileRpc)$/.test(source) || join(importer).includes(join('profile', 'off'))) return undefined;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      return r ? swap[join(r.id)] : undefined;
    },
  };
}

/** The Hardhat test-account wallet (dev/wallet.tsx) exists only in the dev server's local-node mode. */
function devWallet(): Plugin {
  const stub = join(import.meta.dirname, 'src', 'dev-wallet.tsx');
  const real = join(import.meta.dirname, 'dev', 'wallet.tsx');
  let on = false;
  return {
    name: 'cubra-dev-wallet',
    enforce: 'pre',
    configResolved(config) {
      on = config.command === 'serve' && config.mode === 'local-node';
    },
    async resolveId(source, importer, options) {
      if (!on || !importer || !source.endsWith('/dev-wallet')) return undefined;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      return r && join(r.id) === stub ? real : undefined;
    },
  };
}

export default defineConfig({
  plugins: [devWallet(), phase2Gate(), react(), zamaWorker()],
  resolve: {
    alias: { 'node:url': nodeOnly, 'node:worker_threads': nodeOnly },
  },
  server: {
    port: 5174,
    strictPort: true,
    // The app reads ABIs and addresses from ../contracts/exports (published by the contracts agent).
    fs: { allow: ['..'] },
  },
  preview: { port: 5174, strictPort: true },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: false,
    // The Zama SDK's WASM (tfhe, kms) and its encryption worker are 1.7 to 4.9 MB each. They load lazily, only
    // when encrypting on BSC testnet. The app's own chunks stay well under 900 kB.
    chunkSizeWarningLimit: 5000,
  },
});
