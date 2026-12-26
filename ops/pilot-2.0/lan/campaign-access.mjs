// HTTP owns the browser boundary; strict Kotlin parsing owns campaign commands.
import { createHash } from 'node:crypto';
import { mkdir, lstat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { jvmEnvironment } from './boundary.mjs';
import { RequestError } from './access.mjs';

// A confirmed SPEAK can make two sequential model calls (240s read + 3s connect each).
export const campaignLimits = Object.freeze({ body: 16384, pending: 4, timeout: 500000, output: 262144 });
const requireThat = (ok, status = 503) => { if (!ok) throw new RequestError(status); };

export function campaignEnvironment(source) {
  const environment = jvmEnvironment(source);
  for (const name of ['AETHERION_AI_PORT', 'AETHERION_AI_MODEL', 'AETHERION_AI_KEY_FILE', 'AETHERION_RECALL']) {
    if (source[name] !== undefined) environment[name] = source[name];
  }
  return environment;
}

export function campaignEnvelope(stdout) {
  requireThat(typeof stdout === 'string' && /^[^\r\n]+\n?$/.test(stdout));
  const value = JSON.parse(stdout);
  requireThat(value && typeof value === 'object' && !Array.isArray(value));
  const bound = Object.hasOwn(value, 'gameId');
  requireThat(Object.keys(value).length === (bound ? 3 : 2) && Object.hasOwn(value, 'view'));
  requireThat([200, 400, 409, 503].includes(value.status));
  requireThat(value.status === 200
    ? value.view === null || typeof value.view === 'object' && !Array.isArray(value.view)
    : value.view === null);
  requireThat(!bound || value.status === 200 && value.view !== null
    && typeof value.gameId === 'string' && /^[a-f0-9]{32}$/.test(value.gameId));
  return value;
}

export function campaignRunner(home, source = process.env, limits = campaignLimits) {
  const env = campaignEnvironment(source);
  return (dir, bytes) => new Promise((resolve, reject) => {
    const args = ['bin/server-app', '--campaign', 'data/catalog-v2.sqlite', dir];
    let inputError;
    const child = execFile('/bin/bash', args, {
      cwd: home, env, timeout: limits.timeout, maxBuffer: limits.output, killSignal: 'SIGKILL',
    }, (error, stdout) => {
      if (error || inputError) return reject(new RequestError(503));
      try { resolve(campaignEnvelope(stdout)); }
      catch { reject(new RequestError(503)); }
    });
    child.stdin.on('error', error => { inputError = error; });
    // A lost HTTP response must not cancel an accepted operation in this independent child.
    child.stdin.end(bytes);
  });
}

async function privateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  requireThat(info.isDirectory() && !info.isSymbolicLink() && (info.mode & 0o077) === 0);
  requireThat(typeof process.getuid !== 'function' || info.uid === process.getuid());
}

export class CampaignAccess {
  #tail = Promise.resolve();
  #pending = 0;
  constructor(root, run) { this.root = join(root, 'campaigns'); this.run = run; }
  async request(token, bytes) {
    requireThat(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), 403);
    requireThat(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= campaignLimits.body, 400);
    requireThat(this.#pending < campaignLimits.pending);
    this.#pending++;
    const previous = this.#tail;
    let release;
    this.#tail = new Promise(resolve => { release = resolve; });
    try {
      await previous;
      await privateDirectory(this.root);
      const hash = createHash('sha256').update(token).digest('hex');
      const dir = join(this.root, hash);
      await privateDirectory(dir);
      return await this.run(dir, bytes);
    } finally { this.#pending--; release(); }
  }
}

// Reject framing before reading, bound bytes while reading, and never reserialize input.
export async function campaignBody(req) {
  const length = Number(req.headers['content-length']);
  requireThat(!req.headers['transfer-encoding'] && !req.headers['content-encoding'], 400);
  requireThat(req.headers['content-type'] === 'application/json', 400);
  requireThat(Number.isSafeInteger(length) && length > 0 && length <= campaignLimits.body, 400);
  const chunks = [];
  let received = 0;
  for await (const chunk of req) {
    received += chunk.length;
    requireThat(received <= length && received <= campaignLimits.body, 400);
    chunks.push(chunk);
  }
  requireThat(received === length, 400);
  return Buffer.concat(chunks);
}
