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
 * - testnet build: the SDK file is emitted unchanged as a hashed asset (`assets/encrypt.worker-[hash].js`), so
 *   anyone can check it byte for byte against the published `@zama-fhe/sdk` (sha256 in STATUS.md).
 * Other builds (demo, local node) never encrypt with FHE in the browser and export an empty URL.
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
  let testnet = false;
  return {
    name: 'cubra-zama-worker',
    configResolved(config) {
      serve = config.command === 'serve';
      testnet = config.env.VITE_CUBRA_MODE === 'testnet';
    },
    resolveId(source) {
      return source === id ? `\0${id}` : undefined;
    },
    load(resolved) {
      if (resolved !== `\0${id}`) return undefined;
      if (serve) return `export default ${JSON.stringify(route)};`;
      if (!testnet) return `export default '';`;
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

export default defineConfig({
  plugins: [react(), zamaWorker()],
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
