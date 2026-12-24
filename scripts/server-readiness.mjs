import { setTimeout as delay } from 'node:timers/promises';

/** Attach immediately after spawn, before any await, so early output/exit is retained. */
export function monitorServer(child) {
  let stdout = '', stderr = '', announced = false, failure = null, ended = child.exitCode !== null || child.signalCode !== null;
  let resolveExit;
  const exited = new Promise(resolve => { resolveExit = resolve; });
  if (ended) resolveExit();
  child.stdout?.on('data', chunk => { stdout = (stdout + chunk).slice(-65_536); announced ||= stdout.includes('AETHERION http:'); });
  child.stderr?.on('data', chunk => { stderr = (stderr + chunk).slice(-65_536); });
  child.on('error', error => { failure = error; if (!child.pid) { ended = true; resolveExit(); } });
  child.once('exit', () => { ended = true; resolveExit(); });
  const diagnostics = () => `exit=${child.exitCode} signal=${child.signalCode}; stdout=${stdout}; stderr=${stderr}`;
  const assertRunning = () => {
    if (ended || failure) throw new Error(`Isolated server exited before readiness: ${failure?.message ?? diagnostics()}`);
  };
  return {
    diagnostics,
    /** @param {string | URL} url
     * @param {{timeoutMs?:number, requestTimeoutMs?:number, signal?:AbortSignal, validate?:(health:any)=>void}} options
     */
    async ready(url, { timeoutMs = 22_500, requestTimeoutMs = 1_000, signal, validate = () => {} } = {}) {
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(new Error('Server readiness deadline exceeded')), timeoutMs);
      const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      let lastFailure = 'waiting for AETHERION http: marker';
      try {
        while (true) {
          combined.throwIfAborted();
          assertRunning();
          if (announced) {
            try {
              const requestSignal = AbortSignal.any([combined, AbortSignal.timeout(requestTimeoutMs)]);
              const response = await fetch(url, { signal: requestSignal });
              if (!response.ok) throw new Error(`Health HTTP ${response.status}`);
              const health = await response.json();
              validate(health);
              combined.throwIfAborted();
              assertRunning();
              return health;
            } catch (error) { combined.throwIfAborted(); lastFailure = error.message; }
          }
          await delay(50, undefined, { signal: combined });
        }
      } catch (error) {
        throw new Error(`Server failed to become ready: ${combined.aborted ? combined.reason.message : error.message}; last probe=${lastFailure}; ${diagnostics()}`, { cause: error });
      } finally { clearTimeout(deadline); }
    },
    async stop({ timeoutMs = 2_000 } = {}) {
      if (ended) return;
      const wait = async () => {
        let timer;
        try { return await Promise.race([exited.then(() => true), new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); })]); }
        finally { clearTimeout(timer); }
      };
      child.kill('SIGTERM');
      if (await wait()) return;
      child.kill('SIGKILL');
      if (!await wait()) throw new Error(`Isolated server did not exit after SIGKILL: ${diagnostics()}`);
    }
  };
}
