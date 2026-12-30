// ADR-0066: private framed stdin/stdout, one process and one directory at a time.
import {operatorError,loggedOperation} from './operator-log.mjs';
import { spawn } from 'node:child_process';
import { isUtf8 } from 'node:buffer';

const maxSequence = 0x7fffffff;
const unavailable = (cause='UNAVAILABLE') => operatorError(503,cause);

// Only one bounded response is retained; never concatenate an untrusted stream.
class ResponseFrame {
  #header = Buffer.alloc(8);
  #received = 0;
  #body = null;
  constructor(sequence, limit) { this.sequence = sequence; this.limit = limit; }
  consume(chunk) {
    let offset = 0;
    if (this.#received < 8) {
      const size = Math.min(8 - this.#received, chunk.length);
      chunk.copy(this.#header, this.#received, 0, size);
      this.#received += size;
      offset = size;
      if (this.#received < 8) return null;
      const length = this.#header.readInt32BE(4);
      if (this.#header.readInt32BE(0) !== this.sequence || length < 1 || length > this.limit) throw unavailable();
      this.#body = Buffer.alloc(length);
    }
    const size = chunk.length - offset, remaining = this.#body.length - (this.#received - 8);
    if (size > remaining) throw unavailable();
    chunk.copy(this.#body, this.#received - 8, offset);
    this.#received += size;
    return size === remaining ? this.#body : null;
  }
}

// Ignore overlong/private stderr lines, retaining only a fixed-size candidate.
function stderrLines(limit, emit) {
  const line = Buffer.alloc(limit);
  let used = 0, overflow = false;
  return chunk => {
    for (const byte of chunk) {
      if (byte === 10) {
        if (!overflow && isUtf8(line.subarray(0, used))) emit(line.subarray(0, used).toString('utf8').replace(/\r$/u, ''));
        used = 0; overflow = false;
      } else if (used < limit) line[used++] = byte;
      else overflow = true;
    }
  };
}

class CampaignProcess {
  #active = null;
  #idle;
  #shutdown;
  #finished = false;
  #stopping = false;
  #sequence = 0;
  #stderrBytes = 0;
  #reaped;
  constructor(options, dir) {
    this.options = options; this.dir = dir;
    this.child = spawn('/bin/bash', ['bin/server-app', '--campaign-stream', 'data/catalog-v2.sqlite', dir],
      { cwd: options.home, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.closed = new Promise(resolve => { this.#reaped = resolve; });
    this.#wire();
  }
  get reusable() { return !this.#finished && !this.#stopping && this.#sequence < maxSequence; }
  #settle(error, result) {
    const pending = this.#active;
    this.#active = null;
    if (!pending) return;
    clearTimeout(pending.timer);
    if (error) pending.reject(error); else pending.resolve(result);
  }
  stop(force = false) {
    clearTimeout(this.#idle);
    if (!this.#finished && !this.#stopping) {
      this.#stopping = true;
      this.child.stdin.end();
      this.#shutdown = setTimeout(() => this.child.kill('SIGKILL'), this.options.limits.shutdown);
      this.#shutdown.unref();
    }
    if (!this.#finished && force) this.child.kill('SIGKILL');
    return this.closed;
  }
  #fail(cause='CHILD_IO') { this.#settle(unavailable(cause)); void this.stop(true); }
  #wire() {
    const fail = () => this.#fail('CHILD_IO');
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr, this.child]) stream.on('error', fail);
    this.child.on('exit', () => { this.#finished = true; clearTimeout(this.#idle); this.#settle(unavailable('CHILD_EXIT')); });
    this.child.on('close', () => {
      this.#finished = true; clearTimeout(this.#idle); clearTimeout(this.#shutdown);
      this.#settle(unavailable('CHILD_EXIT')); this.#reaped();
    });
    const diagnostics = stderrLines(this.options.limits.stderrLine, this.options.onStderr);
    this.child.stderr.on('data', chunk => {
      this.#stderrBytes += chunk.length;
      if (this.#stderrBytes > this.options.limits.output) return this.#fail('CHILD_OUTPUT');
      diagnostics(chunk);
    });
    this.child.stdout.on('data', chunk => this.#response(chunk));
  }
  #response(chunk) {
    if (!this.#active || this.#stopping) return this.#fail('CHILD_PROTOCOL');
    try {
      const body = this.#active.frame.consume(chunk);
      if (!body) return;
      if (!isUtf8(body) || body.includes(10) || body.includes(13)) throw unavailable();
      const result = this.options.decode(body.toString('utf8'));
      this.#settle(null, result);
      this.#idle = setTimeout(() => { void this.stop(); }, this.options.limits.idle);
      this.#idle.unref();
    } catch { this.#fail('CHILD_PROTOCOL'); }
  }
  request(bytes) {
    if (this.#active || !this.reusable) return Promise.reject(unavailable());
    clearTimeout(this.#idle); this.#stderrBytes = 0;
    return new Promise((resolve, reject) => {
      const header = Buffer.alloc(8);
      header.writeInt32BE(++this.#sequence, 0); header.writeInt32BE(bytes.length, 4);
      this.#active = { resolve, reject, frame: new ResponseFrame(this.#sequence, this.options.limits.output),
        timer: setTimeout(() => this.#fail('TIMEOUT'), this.options.limits.timeout) };
      this.child.stdin.write(Buffer.concat([header, bytes]), error => { if (error) this.#fail(); });
    });
  }
}

export function createCampaignStream(options) {
  let session = null, busy = false;
  const run = (dir, bytes) => loggedOperation('CAMPAIGN','PROCESS',async () => {
    if (busy || !Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > options.limits.body) throw unavailable();
    busy = true;
    try {
      if (session && (session.dir !== dir || !session.reusable)) { await session.stop(); session = null; }
      session ??= new CampaignProcess(options, dir);
      return await session.request(bytes);
    } catch (error) {
      if (session) await session.stop(true);
      session = null;
      throw error;
    } finally { busy = false; }
  });
  run.close = async () => { if (session) await session.stop(); session = null; };
  return run;
}
