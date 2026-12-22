const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const W = '/assets/encrypt.worker-DNL0dSxA.js';
const T = '/assets/tfhe_bg.wasm.base64-BJ8HGyoL.js';
const profiles = { none: null, 'fast-4g (9 Mbps, 60 ms)': { d: 9e6 / 8, u: 1.5e6 / 8, l: 60 }, 'slow-4g (1.6 Mbps, 150 ms)': { d: 1.6e6 / 8, u: 0.75e6 / 8, l: 150 } };
(async () => {
  const browser = await chromium.launch();
  for (const [name, p] of Object.entries(profiles)) {
    for (const cpu of [1, 4]) {
      if (name !== 'none' && cpu !== 1) continue;
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      await page.goto(base + '/nope', { waitUntil: 'networkidle' });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      if (p) await cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: p.d, uploadThroughput: p.u, latency: p.l });
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      const r = await page.evaluate(async ([W, T]) => {
        const out = {};
        let t = performance.now();
        const res = await fetch(W, { cache: 'no-store' }); const txt = await res.text();
        out.worker_download_ms = Math.round(performance.now() - t);
        // decode + compile each inlined wasm (what the worker does before it can encrypt)
        const runs = [...txt.matchAll(/[A-Za-z0-9+/=]{1000000,}/g)].map((m) => m[0]);
        t = performance.now();
        const bins = runs.map((b) => { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; });
        out.base64_decode_ms = Math.round(performance.now() - t);
        out.wasm_mb = bins.map((b) => (b.length / 1e6).toFixed(2));
        t = performance.now(); const raw = new Uint8Array(await new Response(new Blob([bins[1]]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); out.gunzip_ms = Math.round(performance.now() - t); out.wasm_raw_mb = (raw.length/1e6).toFixed(2); t = performance.now(); await WebAssembly.compile(raw); out.wasm_compile_one_ms = Math.round(performance.now() - t);
        // worker boot: time until the module script is evaluated (ready to receive messages)
        t = performance.now();
        const w = new Worker(W + '?x=' + Math.random(), { type: 'module' });
        await new Promise((ok) => { w.onerror = (e) => { out.worker_err = String(e.message || e); ok(); }; setTimeout(ok, 0); });
        out.worker_spawn_queued_ms = Math.round(performance.now() - t); w.terminate();
        t = performance.now(); const r2 = await fetch(T, { cache: 'no-store' }); await r2.text(); out.main_tfhe_chunk_download_ms = Math.round(performance.now() - t);
        return out;
      }, [W, T]);
      console.log(name, 'cpu x' + cpu, JSON.stringify(r));
      await ctx.close();
    }
  }
  await browser.close();
})();
