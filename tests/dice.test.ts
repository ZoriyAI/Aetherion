import { test } from 'node:test';
import assert from 'node:assert/strict';
// Browser-free math and topology are the same implementation used by the renderer.
// @ts-ignore checked by runtime node tests
import { createD20Manifest, orientationForValue, faceUp } from '../web/dice.js';

test('d20 has 12 vertices, 20 unique numbers and opposite faces sum to 21', () => {
  const m = createD20Manifest();
  assert.equal(m.vertices.length, 12);
  assert.equal(m.faces.length, 20);
  assert.deepEqual(m.faces.map((f: any) => f.value).sort((a: number, b: number) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
  for (const face of m.faces) {
    assert.ok(face.center.dot(face.normal) > 0);
    const opposite = m.faces.find((f: any) => f.normal.dot(face.normal) < -.999);
    assert.ok(opposite);
    assert.equal(face.value + opposite.value, 21);
  }
});

test('each server result lands on its exact numbered face with a normalized pose', () => {
  const m = createD20Manifest();
  for (let value = 1; value <= 20; value++) {
    const q = orientationForValue(m, value);
    assert.equal(faceUp(m, q), value);
    assert.ok(Math.abs(q.length() - 1) < 1e-10);
    const face = m.faces.find((f: any) => f.value === value);
    assert.ok(face);
    const normal = face.normal.clone().applyQuaternion(q);
    assert.ok(normal.y > .99999999);
    const top = m.vertices[face.ids[0]].clone().sub(face.center).applyQuaternion(q);
    assert.ok(Math.abs(top.x) < 1e-8);
    assert.ok(top.z < 0);
    const bottom = Math.min(...m.vertices.map((v: any) => v.clone().applyQuaternion(q).y));
    assert.ok(Math.abs(bottom + m.inradius) < 1e-8, 'die rests exactly on the tray');
  }
});

test('invalid server result is explicit', () => {
  assert.throws(() => orientationForValue(createD20Manifest(), 21), RangeError);
});

test('actual Blender GLB preserves20 faces, coordinate basis and engraving UV identities', async () => {
  const { readFile } = await import('node:fs/promises');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const THREE = await import('three');
  const bytes = await readFile(new URL('../web/assets/dice-body.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  const mesh = gltf.scene.getObjectByName('AETHERION_D20_BlenderBody');
  assert.ok(mesh && 'geometry' in mesh);
  const geometry = (mesh as any).geometry.toNonIndexed().applyMatrix4(mesh.matrixWorld);
  const m = createD20Manifest(), p = geometry.attributes.position, uv = geometry.attributes.uv;
  assert.equal(p.count / 3, 20);
  const mapped = new Set();
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const face = m.faces.find((f: any) => f.center.distanceTo(center) < 1e-5);
    assert.ok(face, 'GLB triangle matches exact runtime face');
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    assert.ok(normal.dot(face.normal) > .99999, 'face winding and Y-up basis match');
    const u = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3;
    const v = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
    const tile = Math.floor((1 - v) * 4) * 5 + Math.floor(u * 5);
    assert.equal(m.faces[tile].value, face.value, 'atlas number is on the correct physical face');
    mapped.add(face.value);
  }
  assert.equal(mapped.size, 20);
  geometry.dispose();
});

test('Rapier exact d20 hull uses CCD, contains fast throws and releases its WASM world', async () => {
  const { createDicePhysics, dicePhysicsDiagnostics } = await import('../web/dice.js');
  const physics = await createDicePhysics(createD20Manifest());
  assert.equal(physics.body.isCcdEnabled(), true);
  let impacts = 0;
  for (let i = 0; i < 240; i++) physics.step(1 / 120, () => impacts++);
  assert.ok(impacts > 0, 'contact-force events drive impact feedback');
  assert.ok(physics.body.translation().y > .4, 'die remains above the floor');
  assert.ok(Math.abs(physics.body.translation().x) < 2.1);
  for (const axis of ['x', 'z'] as const) {
    physics.body.setTranslation({ x: 0, y: .8, z: 0 }, true);
    physics.body.setLinvel({ x: axis === 'x' ? 180 : 0, y: -50, z: axis === 'z' ? 180 : 0 }, true);
    for (let i = 0; i < 120; i++) {
      physics.step(1 / 120);
      const p = physics.body.translation();
      assert.ok(p.y > -.05, `CCD contains high-speed floor impact (${axis})`);
      assert.ok(Math.abs(p.x) < 2.2 && Math.abs(p.z) < 2.2, `CCD contains high-speed wall impact (${axis})`);
    }
  }
  assert.equal(dicePhysicsDiagnostics().liveWorlds, 1);
  const steps = physics.metrics.steps;
  physics.dispose(); physics.dispose(); physics.step(1 / 60);
  assert.equal(physics.metrics.steps, steps, 'disposer is idempotent and post-dispose stepping is inert');
  assert.deepEqual(dicePhysicsDiagnostics(), { liveWorlds: 0, pendingWorlds: 0 });
});

test('v6 pre-simulation preserves the same physical trajectory for different server values', async () => {
  const { preSimulateDice, sampleDiceReplay, dicePhysicsDiagnostics } = await import('../web/dice.js');
  const manifest = createD20Manifest();
  const one = await preSimulateDice(manifest, [1]);
  const twenty = await preSimulateDice(manifest, [20]);
  assert.deepEqual(one.frames, twenty.frames, 'server outcome never changes the recorded physical trajectory');
  assert.equal(one.remaps[0].values[one.remaps[0].topFaceIndex], 1);
  assert.equal(twenty.remaps[0].values[twenty.remaps[0].topFaceIndex], 20);
  assert.ok(Math.min(...one.metrics.settledDots) >= .96, 'cocked dice must not be shown as settled');
  const final = sampleDiceReplay(one, one.duration);
  const muchLater = sampleDiceReplay(one, one.duration + 30);
  assert.deepEqual(final, muchLater, 'terminal replay pose never rotates or recenters');
  assert.deepEqual(final.poses[0].position.toArray(), Object.values(one.frames.at(-1)!.poses[0].position));
  assert.deepEqual(final.poses[0].quaternion.toArray(), Object.values(one.frames.at(-1)!.poses[0].quaternion));
  assert.deepEqual(dicePhysicsDiagnostics(), { liveWorlds: 0, pendingWorlds: 0 });
});

test('v6 rigid marking remap preserves all20 unique numbers and opposing sums on actual Blender geometry', async () => {
  const { preSimulateDice, createFaceRemap, remapDieGeometry } = await import('../web/dice.js');
  const { readFile } = await import('node:fs/promises');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const THREE = await import('three');
  const bytes = await readFile(new URL('../web/assets/dice-body.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  const body = gltf.scene.getObjectByName('AETHERION_D20_BlenderBody') as any;
  const source = body.geometry.clone().applyMatrix4(body.matrixWorld);
  const m = createD20Manifest(), replay = await preSimulateDice(m, [20]);
  const q = new THREE.Quaternion().copy(replay.frames.at(-1)!.poses[0].quaternion);
  const canonical = source.toNonIndexed();
  for (let value = 1; value <= 20; value++) {
    const remap = createFaceRemap(m, q, value), geometry = remapDieGeometry(source, m, remap);
    assert.deepEqual([...remap.values].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
    assert.equal(remap.values[remap.topFaceIndex], value);
    assert.deepEqual(geometry.attributes.position.array, canonical.attributes.position.array, 'UV remap cannot move any physical vertex');
    for (let i = 0; i < m.faces.length; i++) {
      const opposite = m.faces.findIndex((f: any) => f.normal.dot(m.faces[i].normal) < -.999);
      assert.equal(remap.values[i] + remap.values[opposite], 21);
    }
    const p = geometry.attributes.position, uv = geometry.attributes.uv;
    for (let i = 0; i < p.count; i += 3) {
      const center = new THREE.Vector3(); for (let j = 0; j < 3; j++) center.add(new THREE.Vector3().fromBufferAttribute(p, i + j)); center.multiplyScalar(1 / 3);
      const physical = m.faces.findIndex((f: any) => f.center.distanceTo(center) < 1e-5);
      const u = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, v = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
      const tile = Math.floor((1 - v) * 4) * 5 + Math.floor(u * 5);
      assert.equal(m.faces[tile].value, remap.values[physical], 'actual remapped atlas tile equals declared physical-face label');
    }
    geometry.dispose();
  }
  source.dispose(); canonical.dispose();
});

test('v6 two d20 share a world, spawn apart, settle flat and keep independent server results', async () => {
  const { preSimulateDice, normalizeDiceResults } = await import('../web/dice.js');
  const THREE = await import('three');
  const m = createD20Manifest(), values = [4, 17], replay = await preSimulateDice(m, values);
  assert.deepEqual(normalizeDiceResults(20), [20]); assert.deepEqual(normalizeDiceResults(null), null);
  assert.throws(() => normalizeDiceResults([1, 2, 3]), RangeError);
  const distance = (poses: any[]) => new THREE.Vector3().copy(poses[0].position).distanceTo(new THREE.Vector3().copy(poses[1].position));
  assert.ok(distance(replay.frames[0].poses) > 2 * m.radius, 'initial d20 volumes do not overlap');
  assert.ok(distance(replay.frames.at(-1)!.poses) > 2 * m.inradius - .02, 'settled solids are separated');
  assert.ok(replay.metrics.settledDots.every(dot => dot >= .96));
  assert.deepEqual(replay.remaps.map(remap => remap.values[remap.topFaceIndex]), [4, 17]);
  assert.deepEqual(values, [4, 17]); assert.ok(replay.metrics.maxLinearSpeed <= 18);
});
