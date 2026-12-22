// Critic's own Vite config: the app's config unchanged, with a cache dir and outDir outside the repo.
import base from '/home/user/veilcast/app/vite.config.ts';
const appDir = '/home/user/veilcast/app/';
const cacheDir = '/tmp/claude-0/s/556724460679/scratchpad/ui/b/vite-cache';
export default async (env) => {
  const cfg = typeof base === 'function' ? await base(env) : await base;
  const outDir = process.env.CRITIC_OUT ?? '/tmp/claude-0/s/556724460679/scratchpad/ui/b/dist';
  return { ...cfg, root: appDir, cacheDir, build: { ...cfg.build, outDir, emptyOutDir: true }, preview: { port: 5199, strictPort: true } };
};
