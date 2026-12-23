import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
// @ts-ignore browser module exercised directly by Node
import { createD20Manifest, createPolyhedralManifest, polyhedralGeometry, orientationForValue, faceUp, createFaceRemap, preSimulateDice, sampleDiceReplay, dicePhysicsDiagnostics, normalizePolyhedralResults, expandPolyhedralResults, diceResultBatches, engravedFaceLabel } from '../web/dice.js';

for (const [sides, vertexCount, corners] of [[4, 4, 3], [6, 8, 4], [8, 6, 3], [10, 12, 4], [12, 20, 5]]) {
  test(`d${sides} has exact closed convex topology, planar faces and exhaustive rigid label symmetry`, () => {
    const m = createPolyhedralManifest(sides);
    assert.equal(m.vertices.length, vertexCount); assert.equal(m.faces.length, sides);
    assert.deepEqual(m.faces.map((face: any) => face.value).sort((a: number, b: number) => a - b), Array.from({ length: sides }, (_, i) => i + 1));
    const edges = new Map<string, number>();
    for (const face of m.faces) {
      assert.equal(face.ids.length, corners); assert.ok(face.normal.dot(face.center) > 0);
      for (const vertex of m.vertices) assert.ok(vertex.clone().sub(face.center).dot(face.normal) < 1e-6, 'all vertices inside face plane');
      for (const id of face.ids) assert.ok(Math.abs(m.vertices[id].clone().sub(face.center).dot(face.normal)) < 1e-6, 'face is planar');
      for (let i = 0; i < face.ids.length; i++) { const key = [face.ids[i], face.ids[(i + 1) % face.ids.length]].sort((a: number, b: number) => a - b).join(','); edges.set(key, (edges.get(key) ?? 0) + 1); }
      if (sides !== 4) assert.equal(face.value + m.faces.find((other: any) => other.normal.dot(face.normal) < -.99999).value, sides + 1);
    }
    assert.ok([...edges.values()].every(count => count === 2), 'closed manifold with exactly two faces per edge');
    assert.equal(m.vertices.length - edges.size + m.faces.length, 2);
    const canonical = polyhedralGeometry(m);
    for (let landing = 1; landing <= sides; landing++) {
      const q = orientationForValue(m, landing);
      assert.equal(faceUp(m, q), landing);
      if (sides === 4) {
        const base = m.faces.find((face: any) => face.value === landing), apex = m.vertices.find((_: any, id: number) => !base.ids.includes(id));
        assert.ok(apex.clone().applyQuaternion(q).y > .63, 'd4 reads the upward apex and resting base');
      }
      for (let value = 1; value <= sides; value++) {
        const remap = createFaceRemap(m, q, value), geometry = polyhedralGeometry(m, remap);
        assert.equal(remap.values[remap.topFaceIndex], value);
        assert.deepEqual([...remap.values].sort((a: number, b: number) => a - b), Array.from({ length: sides }, (_, i) => i + 1));
        assert.deepEqual(geometry.attributes.position.array, canonical.attributes.position.array, 'numbering cannot alter physics vertices');
        const p = geometry.attributes.position, uv = geometry.attributes.uv;
        for (let i = 0; i < p.count; i += 3) {
          const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
          const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
          const physical = m.faces.findIndex((face: any) => face.normal.dot(normal) > .99999);
          const u = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, v = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3;
          const tile = Math.floor((1 - v) * m.atlasRows) * m.atlasColumns + Math.floor(u * m.atlasColumns);
          assert.equal(m.faces[tile].value, remap.values[physical], 'actual GPU UV triangle maps to the declared numbered face');
          const determinant = (uv.getX(i + 1) - uv.getX(i)) * (uv.getY(i + 2) - uv.getY(i)) - (uv.getX(i + 2) - uv.getX(i)) * (uv.getY(i + 1) - uv.getY(i));
          assert.ok(determinant > 0, 'outward face must preserve UV handedness so engravings cannot mirror');
        }
        geometry.dispose();
      }
    }
    canonical.dispose();
  });
}

test('all percentile results expand to standard tens/units and zero-zero means 100', () => {
  for (let value = 1; value <= 100; value++) {
    const pair = expandPolyhedralResults([{ sides: 100, value }]);
    assert.equal(pair.length, 2); assert.deepEqual(pair.map((die: any) => die.percentile), ['tens', 'units']);
    const labels = pair.map((die: any) => engravedFaceLabel(die.value, die.percentile));
    assert.equal((Number(labels[0]) + Number(labels[1])) || 100, value);
    assert.equal(labels[0].length, 2);
  }
  assert.deepEqual(expandPolyhedralResults({ sides: 100, results: [100] }).map((die: any) => engravedFaceLabel(die.value, die.percentile)), ['00', '0']);
});

test('large mixed committed pools batch losslessly, keep percentile partners and reject invalid input', () => {
  const values = [...Array.from({ length: 20 }, (_, i) => ({ sides: 6, value: i % 6 + 1 })), { sides: 100, value: 100 }];
  const batches = diceResultBatches(values);
  assert.deepEqual(batches.flat(), values); assert.equal(batches.length, 3);
  for (const batch of batches) assert.ok(expandPolyhedralResults(batch).length <= 8);
  assert.throws(() => expandPolyhedralResults(values), RangeError);
  for (const bad of [[], undefined, [{ sides: 3, value: 1 }], [{ sides: 6, value: 0 }], [{ sides: 6, value: 7 }], [{ sides: 100, value: 0 }], [{ sides: 8, value: 1.1 }]]) assert.throws(() => normalizePolyhedralResults(bad), RangeError);
  assert.deepEqual(normalizePolyhedralResults([1, 20]), [{ sides: 20, value: 1 }, { sides: 20, value: 20 }]);
});

test('Rapier mixed eight-body pool settles every genuine hull and retains authoritative labels and terminal poses', async () => {
  const entries = [{ sides: 4, value: 4 }, { sides: 6, value: 6 }, { sides: 8, value: 8 }, { sides: 10, value: 10 }, { sides: 12, value: 12 }, { sides: 20, value: 20 }, { sides: 100, value: 100 }];
  const physical = expandPolyhedralResults(entries), manifests = physical.map((die: any) => die.sides === 20 ? createD20Manifest(.43) : createPolyhedralManifest(die.sides, .43));
  const replay = await preSimulateDice(manifests, physical.map((die: any) => die.value));
  assert.equal(replay.remaps.length, 8); assert.ok(replay.metrics.settledDots.every((dot: number) => dot >= .96));
  assert.deepEqual(replay.remaps.map((remap: any) => remap.values[remap.topFaceIndex]), physical.map((die: any) => die.value));
  assert.deepEqual(sampleDiceReplay(replay, replay.duration), sampleDiceReplay(replay, replay.duration + 20));
  assert.ok(replay.metrics.impacts > 0); assert.ok(replay.metrics.maxLinearSpeed <= 18);
  assert.deepEqual(dicePhysicsDiagnostics(), { liveWorlds: 0, pendingWorlds: 0 });
});

test('polyhedral pre-sim physical trajectory is independent of committed values', async () => {
  for (const sides of [4, 6, 8, 10, 12]) {
    const m = createPolyhedralManifest(sides), low = await preSimulateDice(m, [1]), high = await preSimulateDice(m, [sides]);
    assert.deepEqual(low.frames, high.frames);
    assert.equal(low.remaps[0].values[low.remaps[0].topFaceIndex], 1); assert.equal(high.remaps[0].values[high.remaps[0].topFaceIndex], sides);
  }
});
