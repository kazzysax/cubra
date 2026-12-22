import { createReadStream, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);

/**
 * Zama's browser encryption runs in a Web Worker (`encrypt.worker.js`, self-contained, WASM inlined).
 * In a build, Vite bundles it from the SDK's own `new Worker(new URL('./encrypt.worker.js', import.meta.url))`.
 * In dev, dependency pre-bundling breaks that relative URL, so we serve the worker from a fixed path and the
 * app passes it to `web({ offloadWorker })` in dev only (src/chain/zama.ts).
 */
function zamaWorker(): Plugin {
  const sdkDir = dirname(require.resolve('@zama-fhe/sdk'));
  const candidates = [join(sdkDir, 'encrypt.worker.js'), join(sdkDir, '..', 'esm', 'encrypt.worker.js')];
  const workerPath = candidates.find((p) => existsSync(p));
  if (!workerPath) throw new Error(`Zama encrypt.worker.js not found near ${sdkDir}`);
  const route = '/zama/encrypt.worker.js';
  return {
    name: 'cubra-zama-worker',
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
