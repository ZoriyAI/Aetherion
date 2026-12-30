// HTTP owns the browser boundary; strict Kotlin parsing owns campaign commands.
import { createHash } from 'node:crypto';
import { mkdir, lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { execFile } from 'node:child_process';
import { join, resolve } from 'node:path';
import { jvmEnvironment } from './boundary.mjs';
import { RequestError } from './access.mjs';
import { createCampaignStream } from './campaign-stream.mjs';

// A confirmed SPEAK can make two sequential model calls (240s read + 3s connect each).
export const campaignLimits = Object.freeze({ body: 65536, pending: 4, timeout: 500000, output: 262144,
  idle: 60000, shutdown: 1000, stderrLine: 256 });
const requireThat = (ok, status = 503) => { if (!ok) throw new RequestError(status); };

export function campaignEnvironment(source) {
  const environment = jvmEnvironment(source);
  for (const name of ['AETHERION_AI_PORT', 'AETHERION_AI_MODEL', 'AETHERION_AI_KEY_FILE',
    'AETHERION_ARCHITECT_AI_PORT', 'AETHERION_ARCHITECT_AI_MODEL', 'AETHERION_ARCHITECT_AI_KEY_FILE', 'AETHERION_RECALL',
    'AETHERION_JEV_CONFIG', 'AETHERION_REFERENCE_CONFIG', 'AETHERION_KNOWLEDGE_CONFIG', 'AETHERION_OPENING_ROSTER']) {
    if (source[name] !== undefined) environment[name] = source[name];
  }
  if (source.AETHERION_STORY_METRICS === "1") environment.AETHERION_STORY_METRICS = "1";
  return environment;
}

// Optional features may report fixed status codes only. Never forward private JVM stderr.
export function recallDiagnostics(stderr) {
  const degraded = /^EPISODE_RECALL status=DEGRADED reason=(?:VECTOR_LIBRARY_UNAVAILABLE|PYTHON_UNAVAILABLE|MODEL_UNAVAILABLE|TOKENIZER_UNAVAILABLE|SEARCH_FAILED)$/u;
  const reference = /^(?:REFERENCE|GM_REFERENCE|KNOWLEDGE) status=DISABLED reason=(?:INVALID_CONFIG|LOOKUP_FAILED)$/u;
  return stderr.split(/\r?\n/u).filter(line => degraded.test(line) || reference.test(line));
}

// Forward only a fixed vocabulary and decimal counts. Arbitrary JVM stderr stays private.
export function campaignMetrics(stderr) {
  const tool = /^KNOWLEDGE_TOOL role=(?:GM|ARCHITECT) tool=(?:MCP_RULES|MCP_CATALOG|LOCAL_IDEAS|OPEN5E|DND5E_API|NONE|SKIP) status=(?:OK|UNKNOWN|INVALID|SKIPPED|UNAVAILABLE)$/u;
  const sample = /^STORY_METRICS role=(?:GM|ARCHITECT|ACTIVITY|CHECK|TACTIC|ADVANCEMENT|SERVICE_INTENT|ACCOUNT_REVIEW) calls=1 transportRetries=0 ms=[0-9]{1,19} completed=(?:true|false) input=(?:null|[0-9]{1,19}) output=(?:null|[0-9]{1,19})$/;
  const review = /^NARRATION_REJECT attempt=[12] reason=(?:REPLY_LIMIT|DEVELOPMENT_LIMIT|REPLY_FORMAT|DEVELOPMENT_FORMAT|MIXED_OFFER|HERO_ACTION|REPEATED_EXCHANGE|INVALID_PROPOSAL)$/u;
  return stderr.split(/\r?\n/u).filter(line => sample.test(line) || jevMetric(line) || tool.test(line) || review.test(line));
}

// Transport and acceptance are separate. An unavailable provider can leave usage unknown.
function jevMetric(line) {
  if (line.length > 220) return false;
  if (/^JEV_ADVICE (?:accepted|abstained|unavailable)$/u.test(line)) return true;
  const fields = /^JEV_METRIC calls=1 outcome=(success|transport_failure) latencyMs=(0|[1-9]\d{0,7}) inputTokens=(null|0|[1-9]\d{0,9}) outputTokens=(null|0|[1-9]\d{0,9}) cost=(null|(?:0|[1-9]\d{0,6})(?:\.\d{1,18})?) noulAnswers=(null|0|[1-9]\d{0,3})$/u.exec(line);
  if (!fields) return false;
  const [, outcome, latency, input, output, cost, answers] = fields;
  const bounded = (value, max) => value === 'null' || Number(value) <= max;
  if (Number(latency) > 86400000 || !bounded(input, 1e9) || !bounded(output, 1e9) || !bounded(answers, 1024)) return false;
  if (cost !== 'null' && (Number(cost) > 1e6 || cost.startsWith('1000000.'))) return false;
  return outcome === 'success' || [input, output, cost, answers].every(value => value === 'null');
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

// Gradle's launcher parses JAVA_OPTS with xargs. Only insert a server-owned, single quoted argument.
export async function campaignRuntime(home, sampleRoot, source = process.env, limits = campaignLimits) {
  const scratch = resolve(sampleRoot, 'jvm-tmp');
  requireThat(!/[\r\n']/.test(scratch), 503);
  await privateDirectory(scratch);
  return await campaignStreamSupported(home, source)
    ? campaignStreamRunner(home, source, limits, scratch) : campaignRunner(home, source, limits, scratch);
}

// A bounded, exact marker from the verified distribution is the only opt-in.
export async function campaignStreamSupported(home, source = process.env) {
  if (source.AETHERION_CAMPAIGN_STREAM === '0') return false;
  let file;
  try {
    file = await open(join(home, 'protocol/campaign-stream-v1'),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const expected = Buffer.from('campaign-stream-v1\n'), info = await file.stat();
    requireThat(info.isFile() && info.size === expected.length);
    const buffer = Buffer.alloc(expected.length + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    requireThat(bytesRead === expected.length && buffer.subarray(0, bytesRead).equals(expected));
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw new RequestError(503);
  } finally { await file?.close(); }
}

export function campaignStreamRunner(home, source = process.env, limits = campaignLimits, scratch = null) {
  const env = campaignEnvironment(source);
  if (scratch) env.JAVA_OPTS += " '-Djava.io.tmpdir=" + scratch + "'";
  return createCampaignStream({ home, env, limits, decode: campaignEnvelope, onStderr: stderr => {
    for (const issue of recallDiagnostics(stderr)) console.error(issue);
    if (env.AETHERION_STORY_METRICS === '1') {
      for (const sample of campaignMetrics(stderr)) console.error(sample);
    }
  } });
}

export function campaignRunner(home, source = process.env, limits = campaignLimits, scratch = null) {
  const env = campaignEnvironment(source);
  if (scratch) env.JAVA_OPTS += " '-Djava.io.tmpdir=" + scratch + "'";
  return (dir, bytes) => new Promise((resolve, reject) => {
    const args = ['bin/server-app', '--campaign', 'data/catalog-v2.sqlite', dir];
    let inputError;
    const child = execFile('/bin/bash', args, {
      cwd: home, env, timeout: limits.timeout, maxBuffer: limits.output, killSignal: 'SIGKILL',
    }, (error, stdout, stderr) => {
      for (const issue of recallDiagnostics(stderr)) console.error(issue);
      if (env.AETHERION_STORY_METRICS === '1') {
        for (const sample of campaignMetrics(stderr)) console.error(sample);
      }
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
