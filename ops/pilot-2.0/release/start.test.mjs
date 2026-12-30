import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

for (const mode of ['default', 'disabled', 'legacy-config']) {
  test('release launcher exports opening roster: ' + mode, async () => {
    const home = await mkdtemp(join(tmpdir(), 'aetherion-launch-roster-'));
    await mkdir(join(home, 'config'));
    await mkdir(join(home, 'lan'));
    await copyFile(new URL('./start.sh', import.meta.url), join(home, 'start.sh'));
    let profile = await readFile(new URL('./server.env', import.meta.url), 'utf8');
    if (mode === 'legacy-config') profile = profile.replace(/^AETHERION_OPENING_ROSTER=.*\n/mu, '');
    await writeFile(join(home, 'config/server.env'), profile + '\nAETHERION_JEV_ENABLED=0\n');
    await writeFile(join(home, 'release-version.txt'), 'launch-fixture\n');
    await writeFile(join(home, 'server-app.sha256'), 'fixture-checksum  server-app-2.0.0-dev.zip\n');
    // Only the LAN entrypoint is replaced: execute the real launcher, configuration and log path.
    await writeFile(join(home, 'lan/run.sh'), `printf '%s' "\${AETHERION_OPENING_ROSTER-unset}" > "$AETHERION_PREVIEW_HOME/captured-roster"\n`);
    const env = {...process.env, PATH:dirname(process.execPath) + ':' + process.env.PATH,
      AETHERION_PREVIEW_HOME:join(home, 'data')};
    delete env.AETHERION_OPENING_ROSTER;
    if (mode === 'disabled') env.AETHERION_OPENING_ROSTER = '0';
    await exec('/bin/bash', [join(home, 'start.sh'), 'fixture-interface'], {env, timeout:10000});
    assert.equal(await readFile(join(home, 'data/captured-roster'), 'utf8'), mode === 'disabled' ? '0' : '1');
  });
}

for (const [setting, expected] of [[undefined, '105000'], ['0','0'], ['120000','120000'], ['-1',null], ['120001',null], ['1.5',null]]) {
  test('launcher bounds the restart window before invoking LAN: ' + setting, async () => {
    const home = await mkdtemp(join(tmpdir(), 'aetherion-model-window-'));
    await mkdir(join(home, 'config'));
    await mkdir(join(home, 'lan'));
    await copyFile(new URL('./start.sh', import.meta.url), join(home, 'start.sh'));
    const profile = await readFile(new URL('./server.env', import.meta.url), 'utf8');
    await writeFile(join(home, 'config/server.env'), profile + '\nAETHERION_JEV_ENABLED=0\n');
    await writeFile(join(home, 'release-version.txt'), 'launch-fixture\n');
    await writeFile(join(home, 'server-app.sha256'), 'fixture  file\n');
    await writeFile(join(home, 'lan/run.sh'), 'printf "%s" "$AETHERION_MODEL_RECOVERY_MS" > "$AETHERION_PREVIEW_HOME/window"\n');
    const env = { PATH:dirname(process.execPath) + ':' + process.env.PATH, HOME:home, AETHERION_PREVIEW_HOME:join(home,'data') };
    if (setting !== undefined) env.AETHERION_MODEL_RECOVERY_MS = setting;
    const run = exec('/bin/bash', [join(home, 'start.sh'), 'fixture-interface'], {env, timeout:10000});
    if (expected === null) {
      await assert.rejects(run, { code:2, stderr:/AETHERION_MODEL_RECOVERY_MS/ });
      await assert.rejects(readFile(join(home,'data/window')), { code:'ENOENT' });
    } else {
      await run;
      assert.equal(await readFile(join(home,'data/window'),'utf8'), expected);
    }
  });
}

for (const mode of ['missing', 'installed', 'legacy-config', 'override', 'disabled', 'invalid-flag', 'empty-flag', 'relative-python', 'empty-python', 'newline-python']) {
  test('release optimizer configuration is explicit and startup never executes Python: ' + mode, async () => {
    const home = await mkdtemp(join(tmpdir(), 'aetherion-launch-optimizer-'));
    await mkdir(join(home, 'config'));
    await mkdir(join(home, 'lan'));
    await copyFile(new URL('./start.sh', import.meta.url), join(home, 'start.sh'));
    let profile = await readFile(new URL('./server.env', import.meta.url), 'utf8');
    if (mode === 'legacy-config') profile = profile.replace(/^AETHERION_OPTIMIZER=.*\n/mu, '');
    await writeFile(join(home, 'config/server.env'), profile + '\nAETHERION_JEV_ENABLED=0\n');
    await writeFile(join(home, 'release-version.txt'), 'launch-fixture\n');
    await writeFile(join(home, 'server-app.sha256'), 'fixture  file\n');
    await writeFile(join(home, 'lan/run.sh'), `printf '%s|%s' "\${AETHERION_OPTIMIZER-unset}" "\${AETHERION_ORTOOLS_PYTHON-unset}" > "$AETHERION_PREVIEW_HOME/optimizer-env"\n`);
    const env = {PATH:dirname(process.execPath) + ':' + process.env.PATH, HOME:home, AETHERION_PREVIEW_HOME:join(home,'data')};
    const expectedPython = join(home,'data/optimizer/venv/bin/python');
    if (mode === 'installed' || mode === 'override') {
      const interpreter = mode === 'override' ? join(home,'external optimizer/python') : expectedPython;
      await mkdir(dirname(interpreter), {recursive:true});
      await writeFile(interpreter, '#!/bin/sh\nprintf called > "' + join(home,'unexpected-python-call') + '"\nexit 99\n', {mode:0o700});
      if (mode === 'override') env.AETHERION_ORTOOLS_PYTHON = interpreter;
    }
    if (mode === 'disabled') Object.assign(env, {AETHERION_OPTIMIZER:'0', AETHERION_ORTOOLS_PYTHON:'relative-ignored-when-disabled'});
    if (mode === 'invalid-flag') env.AETHERION_OPTIMIZER = 'true';
    if (mode === 'empty-flag') env.AETHERION_OPTIMIZER = '';
    if (mode === 'relative-python') env.AETHERION_ORTOOLS_PYTHON = 'python3';
    if (mode === 'empty-python') env.AETHERION_ORTOOLS_PYTHON = '';
    if (mode === 'newline-python') env.AETHERION_ORTOOLS_PYTHON = '/invalid\npath';
    const run = exec('/bin/bash', [join(home, 'start.sh'), 'fixture-interface'], {env, timeout:10000});
    const rejected = ['invalid-flag','empty-flag','relative-python','empty-python','newline-python'].includes(mode);
    if (rejected) {
      await assert.rejects(run, {code:2, stderr:/OPTIMIZER level=ERROR stage=CONFIG reason=INVALID_/});
      await assert.rejects(readFile(join(home,'data/optimizer-env')), {code:'ENOENT'});
    } else {
      const {stderr} = await run;
      assert.equal(await readFile(join(home,'data/optimizer-env'),'utf8'), mode === 'disabled' ? '0|unset' :
        '1|' + (env.AETHERION_ORTOOLS_PYTHON ?? expectedPython));
      if (['missing','legacy-config'].includes(mode)) assert.match(stderr, /OPTIMIZER level=WARN stage=CONFIG reason=INTERPRETER_UNAVAILABLE outcome=OFFLINE/);
      else assert.doesNotMatch(stderr, /OPTIMIZER level=WARN/);
    }
    await assert.rejects(readFile(join(home,'unexpected-python-call')), {code:'ENOENT'});
  });
}
