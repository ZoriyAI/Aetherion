// Utilities for isolated HTTP contract/integration probes; no existing service is selected.
import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { once } from 'node:events';

export async function unusedPort(address) {
  const server = createServer();
  server.listen(0, address);
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

export function http(url, {method = 'GET', body, headers = {}, localAddress} = {}) {
  const bytes = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(body);
  return new Promise((resolve, reject) => {
    const req = request(url, {method, localAddress, headers:{
      ...(bytes ? {'Content-Length':bytes.length} : {}), ...headers,
    }}, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({status:res.statusCode, headers:res.headers, text:Buffer.concat(chunks).toString('utf8')}));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(520000, () => req.destroy(new Error('isolated HTTP probe timed out')));
    req.end(bytes);
  });
}

export async function startPreview(command, args, env, origin, log) {
  const file = await open(log, 'a', 0o600);
  const child = spawn(command, args, {env, stdio:['ignore', file.fd, file.fd]});
  await file.close();
  let spawnError;
  child.on('error', error => { spawnError = error; });
  for (let i = 0; i < 100; i++) {
    if (spawnError || child.exitCode !== null || child.signalCode) break;
    const response = await http(origin + '/health').catch(() => null);
    if (response?.status === 200) return child;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  await stopPreview(child);
  throw new Error('isolated preview unavailable; inspect retained server.log');
}

export async function stopPreview(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const closed = once(child, 'exit');
  child.kill('SIGTERM');
  await closed;
}
