// Vite config for the app dev server that `npm run dev:stack` starts on 5173. It is the app's own
// app/vite.config.ts, unchanged, with one difference: a cache directory of its own (services/dev/.run/vite-cache).
// Vite locks its cache directory to one dev server per project, so without this the stack's server could not run
// next to the frontend agent's (5174), and the two would share pre-bundled dependencies.
// Loaded with `--configLoader native`, so app/vite.config.ts runs from its own folder (its paths stay right).
import { fileURLToPath } from 'node:url';
import base from '../../app/vite.config.ts';

const appDir = fileURLToPath(new URL('../../app/', import.meta.url));
const cacheDir = process.env.CUBRA_VITE_CACHE_DIR ?? fileURLToPath(new URL('./.run/vite-cache', import.meta.url));

export default async (env) => {
  const cfg = typeof base === 'function' ? await base(env) : await base;
  return { ...cfg, root: appDir, cacheDir };
};
