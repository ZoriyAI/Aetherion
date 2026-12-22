/** The private kit supplies the full design corpus to the author's simulation. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const kit = resolve(process.env.AETHERION_KIT ?? root + '.local/kit-v15/aetherion_pilot_master_kit_v15');
const pins = {
  "docs/22_world_first_diegetic_metamorphosis_classes_species_and_morality.md": "543f0be7fb302362af5ed63d4044c9b084aa5a43c0f82b42cf50793f8406c73a",
  "engine/damage_pipeline_2024.ts": "856214395e1297243bf9bf4c1ba23a4d64289eb2cf32d50c1af4abc53871d040",
  "engine/diegetic_world_metamorphosis_v15.ts": "215179a19bdc091f225e7cc9823a1f3c203744cba6453980896cd76f45076e4e",
  "engine/dnd2024_core_mechanics_v13.ts": "6c32307d35ebc3e0747146e1c65ef0e0041b01062176e1634ac5fc31107cdde7",
  "engine/encounter_director_v10.ts": "35aeab0e0c74d6d03a4d8766018dfd4100525591697d8621ad8c9c51c469f203",
  "engine/social_alignment_factions_v12.ts": "18b7ed70248803247375fb4e78937a1468d9cd87bffb40a8ad107a6410af3a8b",
  "engine/world_economy_and_allies_v11.ts": "8fa5915dae930b803a59bd988a790ba655981e018767fbacd94ac81296ab67fb",
  "engine/world_physics_environment_v14.ts": "dbc57083607e390c7362dff4160e7103a8519fb09ae19f38fc0dfc9ca6e6b2f4",
  "scripts/v15_master_dnd2024_diegetic_world_sim.py": "1812c9fb7566d098a71f021fe286f152c2f95ba30f8259832818a1cd30543a9c"
};
// The pilot evaluates an object's threshold before vulnerability. Keep that
// correction visible, without changing the archived simulation or its input.
const overrides = {
  'engine/dnd2024_core_mechanics_v13.ts': '8ea16b988087928803c900729a12052ca1fcbc5a08ab2518cea11c64880362a0'
};
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [path, expected] of Object.entries(pins)) {
  assert.equal(sha(resolve(root, path)), overrides[path] ?? expected, 'pilot drift: ' + path);
}
console.log('Pilot reference pins verified. The object damage correction is tracked separately.');
if (!process.argv.includes('--public-only')) {
  for (const [path, expected] of Object.entries(pins)) {
    assert.equal(sha(resolve(kit, path)), expected, 'kit drift: ' + path);
  }
  const simulator = resolve(kit, 'scripts/v15_master_dnd2024_diegetic_world_sim.py');
  execFileSync('python3', ['-IB', simulator], {cwd: kit, stdio: 'inherit'});
  // Prove that a failing authentic-rules gate fails the entire CI entry point.
  const negative = spawnSync('python3', ['-IB', '-c', [
    'import runpy,sys',
    'main=runpy.run_path(sys.argv[1])["main"]',
    'main.__globals__["verify_15_authentic_dnd_gates"]=lambda: ["INJECTED_GATE_15"]',
    'main()'
  ].join('\n'), simulator], {cwd: kit, encoding: 'utf8'});
  if (negative.error) throw negative.error;
  assert.equal(negative.status, 1, negative.stderr);
  assert.match(negative.stdout, /FAIL: INJECTED_GATE_15/, negative.stderr || "Missing injected gate failure");
  console.log('Negative control passed. An injected gate failure stops the v15 simulation.');
}
