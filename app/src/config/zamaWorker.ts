/**
 * The Zama encryption worker (2.9 MB gzip, testnet only). The app owns its URL so it loads on intent, never on load:
 * a connected wallet with a market ticket open, or Money (QUALITY_BAR 11). Prefetching only warms the HTTP cache;
 * the SDK still starts the worker itself, from this same URL, on the first encryption.
 */
import { useEffect } from 'react';
import url from 'virtual:cubra-zama-worker';
import { MODE } from './mode';

export const ZAMA_WORKER_URL: string = url;

let prefetched = false;

/** Add `<link rel="prefetch">` for the worker once per page load, when `intent` turns true on BSC testnet. */
export function usePrefetchEncryption(intent: boolean) {
  useEffect(() => {
    if (!intent || prefetched || MODE !== 'testnet' || !ZAMA_WORKER_URL) return;
    prefetched = true;
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = ZAMA_WORKER_URL;
    link.dataset.zama = 'encrypt-worker';
    document.head.appendChild(link);
  }, [intent]);
}

/** True until the first encryption of this page load has finished (the worker spawns and loads during it). */
let firstEncryption = true;
export const isFirstEncryption = () => firstEncryption;
export const markEncrypted = () => {
  firstEncryption = false;
};
