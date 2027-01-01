import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const source = await readFile(new URL('./start-unreal-stream.sh', import.meta.url), 'utf8');
const configure = source.match(/^configure_render_args\(\) \{[\s\S]*?^\}/mu)?.[0];
assert.ok(configure, 'production render-argument owner must exist');
// Execute the actual shell argument builder only: never start UE, networking or services.
function render(overrides = {}) {
  return spawnSync('/bin/bash', ['-c', `set -euo pipefail\n${configure}\nconfigure_render_args\nprintf '%s\\n' "\${render_args[@]}"`], {
    env: overrides, encoding: 'utf8', timeout: 3000,
  });
}

test('one-phone default selects portrait render geometry', () => {
  const run = render();
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, '-RenderOffscreen\n-ResX=720\n-ResY=1280\n');
});

test('desktop and explicit phone geometry preserve mode and dimension overrides', () => {
  for (const [width, height, mode, flag] of [
    ['1280', '720', 'windowed', '-Windowed'],
    ['390', '844', 'offscreen', '-RenderOffscreen'],
    ['128', '4096', 'offscreen', '-RenderOffscreen'],
  ]) {
    const run = render({ AETHERION_UNREAL_WIDTH: width, AETHERION_UNREAL_HEIGHT: height, AETHERION_UNREAL_RENDER_MODE: mode });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, `${flag}\n-ResX=${width}\n-ResY=${height}\n`);
  }
  assert.equal(render({ AETHERION_UNREAL_WIDTH: '412' }).stdout, '-RenderOffscreen\n-ResX=412\n-ResY=1280\n');
});

test('invalid dimensions fail closed with a safe reason before producing arguments', () => {
  for (const key of ['AETHERION_UNREAL_WIDTH', 'AETHERION_UNREAL_HEIGHT']) {
    for (const value of ['', '0', '-1', '127', '4097', '1.5', '0720', '720\n', '999999999999999999999', '$(unsafe)']) {
      const run = render({ [key]: value });
      assert.equal(run.status, 1, `${key} invalid input must fail`);
      assert.equal(run.stdout, '');
      assert.match(run.stderr, /ERROR stage=unreal-render reason=invalid-dimensions outcome=not-started/);
      assert.equal(run.stderr.includes('$(unsafe)'), false);
    }
  }
});

test('empty or unknown render mode fails explicitly', () => {
  for (const mode of ['', 'headless']) {
    const run = render({ AETHERION_UNREAL_RENDER_MODE: mode });
    assert.equal(run.status, 1);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /reason=invalid-mode outcome=not-started/);
  }
});

test('launcher validates once before service side effects and sends the same array to UE', () => {
  assert.match(source, /source "\$root\/config\/server\.env"\nconfigure_render_args\n/u);
  assert.ok(source.indexOf('\nconfigure_render_args\n') < source.indexOf('address=$(node'));
  assert.match(source, /setsid "\$\{launch\[@\]\}" .*"\$\{render_args\[@\]\}"/u);
  assert.equal((source.match(/-ResX=/gu) ?? []).length, 1);
  assert.equal((source.match(/-ResY=/gu) ?? []).length, 1);
});
