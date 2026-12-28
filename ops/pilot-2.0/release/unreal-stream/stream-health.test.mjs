import test from 'node:test';
import assert from 'node:assert/strict';
import { installStreamHealth, streamHealth } from './stream-health.mjs';

test('video health requires an attached visible stream and a full timeout without frames', () => {
  const state = { attached: true, hidden: false, lastFrameAt: 1000, now: 12999 };
  assert.equal(streamHealth(state), 'normal');
  assert.equal(streamHealth({ ...state, now: 13000 }), 'stalled');
  assert.equal(streamHealth({ ...state, now: 13000, hidden: true }), 'normal');
  assert.equal(streamHealth({ ...state, now: 13000, attached: false }), 'normal');
  assert.equal(streamHealth({ ...state, now: 13000, lastFrameAt: 12500 }), 'normal');
});

test('stalled viewer offers explicit reconnect and clears the warning when frames return', () => {
  let now = 0, tick, frame, clicked, reloaded = 0, removed = false;
  const nodes = [];
  const element = () => ({
    style: {}, setAttribute() {}, append() {},
    addEventListener(_, fn) { clicked = fn; },
    remove() { removed = true; },
  });
  const video = {
    srcObject: {}, requestVideoFrameCallback(fn) { frame = fn; return 1; },
    cancelVideoFrameCallback() {},
  };
  const document = {
    hidden: false, createElement() { const node = element(); nodes.push(node); return node; },
    body: { append() {} }, querySelector() { return video; },
  };
  const window = {
    performance: { now: () => now }, setInterval(fn) { tick = fn; return 1; },
    clearInterval() {}, location: { reload() { reloaded++; } },
  };
  const dispose = installStreamHealth({ document, window, language: 'ru' });
  tick();
  now = 13000; tick();
  assert.equal(nodes[0].style.display, 'block');
  assert.equal(reloaded, 0);
  frame(); tick();
  assert.equal(nodes[0].style.display, 'none');
  clicked();
  assert.equal(reloaded, 1);
  dispose();
  assert.equal(removed, true);
});
