/** Full upstream audit requires the 23 original design documents in a private kit. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const kit = resolve(process.env.AETHERION_KIT ?? root + '.local/v14/aetherion_pilot_master_kit_v14');
const simulator = 'scripts/v14_master_dnd2024_world_physics_sim.py';
const pins = {
 'engine/social_alignment_factions_v12.ts': '18b7ed70248803247375fb4e78937a1468d9cd87bffb40a8ad107a6410af3a8b',
 'engine/dnd2024_core_mechanics_v13.ts': 'e40f3aec92a8bd032160d4c728560cd3ec7588f79bb79c25dcc5525fa7c82432',
 'engine/world_economy_and_allies_v11.ts': '8fa5915dae930b803a59bd988a790ba655981e018767fbacd94ac81296ab67fb',
 'engine/world_physics_environment_v14.ts': 'dbc57083607e390c7362dff4160e7103a8519fb09ae19f38fc0dfc9ca6e6b2f4',
 [simulator]: '3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9',
 'engine/encounter_director_v10.ts': '35aeab0e0c74d6d03a4d8766018dfd4100525591697d8621ad8c9c51c469f203',
 'engine/damage_pipeline_2024.ts': '856214395e1297243bf9bf4c1ba23a4d64289eb2cf32d50c1af4abc53871d040',
};
// The active core contains documented corrections. Audit the byte-identical
// legacy author snapshot against its original kit path, never the active API.
const localReferences = {
 'engine/dnd2024_core_mechanics_v13.ts': 'engine/reference/dnd2024_core_mechanics_v13.v14-original.ts',
};
for (const dir of [root,kit]) for (const [file,signature] of Object.entries(pins)) {
 const actualFile = dir === root ? localReferences[file] ?? file : file;
 const data = readFileSync(resolve(dir,actualFile));
 if (createHash('sha256').update(data).digest('hex') !== signature) throw Error('v14 reference source changed: ' + actualFile);
}
const run = (cwd,command,args) => execFileSync(command,args,{cwd,stdio:'inherit'});
run(kit,'python3',['-IB',simulator]);
run(root,'npm',['run','verify:parity']);
run(root,'python3',['-IB','scripts/matrix-report.py']);
