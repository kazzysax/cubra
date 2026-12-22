// Browser stand-ins for Node built-ins that the Zama SDK's dependencies reference only on Node code paths
// (@fhevm/sdk wasmBaseUrl under CommonJS, ox's worker_threads pool). The browser never reaches them.
const nodeOnly = () => {
  throw new Error('Node.js only');
};
export const pathToFileURL = nodeOnly;
export const fileURLToPath = nodeOnly;
export class Worker {
  constructor() {
    nodeOnly();
  }
}
export const parentPort = null;
export const workerData = null;
export default { pathToFileURL, fileURLToPath, Worker, parentPort, workerData };
