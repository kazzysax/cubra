/** The Zama encryption worker's URL, owned by the app (vite.config.ts, plugin `cubra-zama-worker`). */
declare module 'virtual:cubra-zama-worker' {
  const url: string;
  export default url;
}
