import * as THREE from 'three';

export const DICE_BATCH_SIZE = 8;
const SIDES = [4, 6, 8, 10, 12, 20, 100];

/** Only committed faces enter this adapter; it never draws a random result. */
export function normalizePolyhedralResults(input) {
  if (input === null) return null;
  const entries = typeof input === 'number' ? [{ sides: 20, value: input }]
    : Array.isArray(input) ? input.map(entry => typeof entry === 'number' ? { sides: 20, value: entry } : entry)
      : input && Array.isArray(input.results) ? input.results.map(value => ({ sides: input.sides, value })) : [input];
  if (!entries.length || entries.some(entry => !entry || !SIDES.includes(entry.sides) || !Number.isInteger(entry.value) || entry.value < 1 || entry.value > entry.sides)) {
    throw new RangeError('Committed dice require supported sides and integer values within 1..sides');
  }
  return entries.map(({ sides, value }) => ({ sides, value }));
}

/** Split large damage pools without dropping a die or separating percentile partners. */
export function diceResultBatches(input) {
  const entries = normalizePolyhedralResults(input);
  if (entries === null) return [null];
  const batches = []; let batch = [], count = 0;
  for (const entry of entries) {
    const bodies = entry.sides === 100 ? 2 : 1;
    if (count + bodies > DICE_BATCH_SIZE) { batches.push(batch); batch = []; count = 0; }
    batch.push(entry); count += bodies;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

const activeSequences = new WeakMap();
const sequenceAttributes = ['diceAllResults', 'diceCurrentResults', 'diceBatchIndex', 'diceBatchCount', 'diceComplete', 'diceAnimationState'];

/** Own every batch, pending frame and fallback observation for one mounted tray. */
export function mountDiceBatches(host, input, roll, { mountDice, onPose, onComplete, onDispose } = {}) {
  const entries = normalizePolyhedralResults(input), batches = diceResultBatches(entries);
  if (typeof mountDice !== 'function') throw new TypeError('Dice sequence requires the scene renderer');
  activeSequences.get(host)?.();
  let disposed = false, index = 0, sceneDispose, advanceFrame = 0, batchDone = false, observer;
  const active = () => !disposed && activeSequences.get(host) === dispose;
  const advance = () => {
    if (!active() || batchDone) return;
    batchDone = true;
    if (index === batches.length - 1) {
      host.dataset.diceComplete = 'true';
      host.dataset.diceAnimationState = host.dataset.diceRenderer === 'static' ? 'fallback' : 'complete';
      onComplete?.(entries);
      return;
    }
    // Let the terminal physical pose paint before replacing its scene.
    advanceFrame = requestAnimationFrame(() => {
      if (!active()) return;
      advanceFrame = requestAnimationFrame(() => {
        advanceFrame = 0;
        if (!active()) return;
        sceneDispose?.(); sceneDispose = undefined; index++;
        try { mountBatch(); } catch (error) { dispose(); throw error; }
      });
    });
  };
  const fallback = () => { if (active() && host.dataset.diceRenderer === 'static') advance(); };
  const mountBatch = () => {
    batchDone = false;
    host.dataset.diceCurrentResults = JSON.stringify(batches[index]);
    host.dataset.diceBatchIndex = String(index + 1);
    const batchIndex = index;
    sceneDispose = mountDice(host, batches[index], roll, (position, settled) => {
      if (!active() || batchIndex !== index || batchDone) return;
      onPose?.(position, settled, { batchIndex: index, batchCount: batches.length, entries: batches[index] });
      if (settled && entries !== null) advance();
    });
    fallback();
  };
  function dispose() {
    if (disposed) return;
    disposed = true; cancelAnimationFrame(advanceFrame); observer?.disconnect(); sceneDispose?.();
    if (activeSequences.get(host) === dispose) {
      activeSequences.delete(host);
      for (const key of sequenceAttributes) delete host.dataset[key];
    }
    onDispose?.();
  }
  activeSequences.set(host, dispose);
  host.dataset.diceAllResults = JSON.stringify(entries);
  host.dataset.diceBatchCount = String(batches.length);
  host.dataset.diceComplete = String(entries === null);
  host.dataset.diceAnimationState = entries === null ? 'preview' : 'playing';
  observer = new MutationObserver(fallback);
  observer.observe(host, { attributes: true, attributeFilter: ['data-dice-renderer'] });
  try { mountBatch(); } catch (error) { dispose(); throw error; }
  return dispose;
}

export function expandPolyhedralResults(input) {
  const entries = normalizePolyhedralResults(input);
  if (!entries) return null;
  const bodies = entries.flatMap((entry, logicalIndex) => entry.sides === 100
    ? [{ sides: 10, value: Math.floor(entry.value % 100 / 10) || 10, percentile: 'tens', logicalIndex },
      { sides: 10, value: entry.value % 10 || 10, percentile: 'units', logicalIndex }]
    : [{ ...entry, logicalIndex }]);
  if (bodies.length > DICE_BATCH_SIZE) throw new RangeError('Dice batch exceeds eight physical bodies; use diceResultBatches');
  return bodies;
}

function finishManifest(vertices, polygons, sides, radius) {
  const faces = polygons.map(ids => {
    const center = ids.reduce((sum, id) => sum.add(vertices[id]), new THREE.Vector3()).divideScalar(ids.length);
    const normal = vertices[ids[1]].clone().sub(vertices[ids[0]]).cross(vertices[ids[2]].clone().sub(vertices[ids[0]])).normalize();
    if (normal.dot(center) < 0) { ids.reverse(); normal.negate(); }
    return { ids, center, normal, value: 0 };
  });
  let value = 1;
  for (const face of faces) {
    if (face.value) continue;
    face.value = value;
    const opposite = faces.find(other => other.normal.dot(face.normal) < -.99999);
    if (opposite) opposite.value = sides + 1 - value;
    value++;
  }
  const manifest = { vertices, faces, sides, radius, readDirection: sides === 4 ? -1 : 1,
    inradius: Math.min(...faces.map(face => face.center.dot(face.normal))),
    atlasColumns: Math.ceil(Math.sqrt(sides)), atlasRows: Math.ceil(sides / Math.ceil(Math.sqrt(sides))) };
  for (const face of faces) {
    const x = vertices[face.ids[0]].clone().sub(face.center).normalize(), y = face.normal.clone().cross(x);
    const points = face.ids.map(id => { const offset = vertices[id].clone().sub(face.center); return [offset.dot(x), offset.dot(y)]; });
    const extent = Math.max(...points.flat().map(Math.abs));
    face.tilePoints = points.map(([u, v]) => [.5 + .43 * u / extent, .5 - .43 * v / extent]);
  }
  return manifest;
}

/** Merge Three's coplanar triangles into actual square/pentagonal die faces. */
function fromGeometry(geometry, sides, radius) {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = nonIndexed.attributes.position, vertices = [], planes = [];
  for (let i = 0; i < p.count; i += 3) {
    const ids = [0, 1, 2].map(j => {
      const point = new THREE.Vector3().fromBufferAttribute(p, i + j);
      let id = vertices.findIndex(vertex => vertex.distanceToSquared(point) < 1e-10);
      if (id < 0) { id = vertices.length; vertices.push(point); }
      return id;
    });
    const a = vertices[ids[0]], normal = vertices[ids[1]].clone().sub(a).cross(vertices[ids[2]].clone().sub(a)).normalize();
    let plane = planes.find(face => face.normal.dot(normal) > .99999 && Math.abs(face.distance - a.dot(normal)) < 1e-6);
    if (!plane) { plane = { normal, distance: a.dot(normal), ids: new Set() }; planes.push(plane); }
    ids.forEach(id => plane.ids.add(id));
  }
  const polygons = planes.map(plane => {
    const ids = [...plane.ids], center = ids.reduce((sum, id) => sum.add(vertices[id]), new THREE.Vector3()).divideScalar(ids.length);
    const x = vertices[ids[0]].clone().sub(center).normalize(), y = plane.normal.clone().cross(x);
    return ids.sort((a, b) => {
      const va = vertices[a].clone().sub(center), vb = vertices[b].clone().sub(center);
      return Math.atan2(va.dot(y), va.dot(x)) - Math.atan2(vb.dot(y), vb.dot(x));
    });
  });
  if (nonIndexed !== geometry) nonIndexed.dispose(); geometry.dispose();
  return finishManifest(vertices, polygons, sides, radius);
}

export function createPolyhedralManifest(sides, radius = .64) {
  if (sides === 4) return fromGeometry(new THREE.TetrahedronGeometry(radius), sides, radius);
  if (sides === 6) return fromGeometry(new THREE.BoxGeometry(2 * radius / Math.sqrt(3), 2 * radius / Math.sqrt(3), 2 * radius / Math.sqrt(3)), sides, radius);
  if (sides === 8) return fromGeometry(new THREE.OctahedronGeometry(radius), sides, radius);
  if (sides === 12) return fromGeometry(new THREE.DodecahedronGeometry(radius), sides, radius);
  if (sides === 10) {
    // Pentagonal trapezohedron: ten congruent planar kites, never a decagonal prism.
    const height = radius, ring = radius * .9, offset = height * (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5));
    const vertices = Array.from({ length: 10 }, (_, i) => new THREE.Vector3(Math.cos(i * Math.PI / 5) * ring, i % 2 ? -offset : offset, Math.sin(i * Math.PI / 5) * ring));
    vertices.push(new THREE.Vector3(0, height, 0), new THREE.Vector3(0, -height, 0));
    return finishManifest(vertices, Array.from({ length: 10 }, (_, i) => [i % 2 ? 11 : 10, i, (i + 1) % 10, (i + 2) % 10]), sides, radius);
  }
  throw new RangeError('Physical polyhedral manifest supports d4, d6, d8, d10 and d12');
}

export function polyhedralGeometry(manifest, remap) {
  const positions = [], uvs = [], { atlasColumns: columns, atlasRows: rows } = manifest;
  manifest.faces.forEach((face, physicalIndex) => {
    const tile = remap ? manifest.faces.findIndex(source => source.value === remap.values[physicalIndex]) : physicalIndex;
    const source = manifest.faces[tile];
    const inverse = remap?.rotation.clone().invert();
    const corners = face.ids.map(id => {
      const point = manifest.vertices[id].clone(); if (inverse) point.applyQuaternion(inverse);
      const corner = source.ids.findIndex(original => manifest.vertices[original].distanceToSquared(point) < 1e-9);
      if (corner < 0) throw new Error('Polyhedral remap must preserve physical polygon corners');
      const [u, v] = source.tilePoints[corner];
      return [(tile % columns + u) / columns, 1 - (Math.floor(tile / columns) + v) / rows];
    });
    for (let j = 1; j < face.ids.length - 1; j++) for (const k of [0, j, j + 1]) {
      positions.push(...manifest.vertices[face.ids[k]].toArray()); uvs.push(...corners[k]);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geometry.computeVertexNormals();
  return geometry;
}

export const engravedFaceLabel = (value, percentile) => percentile === 'tens' ? String((value % 10) * 10).padStart(2, '0') : percentile === 'units' ? String(value % 10) : String(value);

export function polyhedralAtlas(manifest, percentile) {
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = size * manifest.atlasColumns; canvas.height = size * manifest.atlasRows;
  const c = canvas.getContext('2d');
  const numeral = (label, x, y, font = 80) => {
    c.font = `600 ${font}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 5; c.strokeStyle = '#02070c'; c.strokeText(label, x, y);
    const gold = c.createLinearGradient(0, y - font / 2, 0, y + font / 2); gold.addColorStop(0, '#ffedbd'); gold.addColorStop(.5, '#e2bd7b'); gold.addColorStop(1, '#9c713d');
    c.fillStyle = gold; c.fillText(label, x, y);
    if (label === '6' || label === '9' || label === '60' || label === '90') c.fillRect(x - font * .19, y + font * .48, font * .38, 2);
  };
  manifest.faces.forEach((face, i) => {
    c.save(); c.translate(i % manifest.atlasColumns * size, Math.floor(i / manifest.atlasColumns) * size);
    const gradient = c.createLinearGradient(0, 0, size, size); gradient.addColorStop(0, '#1a3341'); gradient.addColorStop(.5, '#112330'); gradient.addColorStop(1, '#030a13');
    c.fillStyle = gradient; c.fillRect(0, 0, size, size);
    c.strokeStyle = '#34505b'; c.lineWidth = .5;
    for (let line = -size; line < size * 2; line += 10) { c.beginPath(); c.moveTo(line, 0); c.lineTo(line + size, size); c.stroke(); }
    for (const [inset, color, width] of [[.91, '#dfb875', 3], [.82, '#86633b', 1.7], [.77, '#bd9b60', .8]]) {
      c.beginPath(); face.tilePoints.forEach(([x, y], corner) => c[corner ? 'lineTo' : 'moveTo']((.5 + (x - .5) * inset) * size, (.5 + (y - .5) * inset) * size)); c.closePath(); c.strokeStyle = color; c.lineWidth = width; c.stroke();
    }
    if (manifest.sides === 4) {
      // Standard apex-read tetrahedron: the same value appears at each of an apex's three incident faces.
      face.ids.forEach((id, corner) => {
        const opposite = manifest.faces.find(other => !other.ids.includes(id));
        const [x, y] = face.tilePoints[corner]; c.save(); c.translate((.5 + (x - .5) * .57) * size, (.5 + (y - .5) * .57) * size);
        c.rotate(Math.atan2(y - .5, x - .5) + Math.PI / 2); numeral(String(opposite.value), 0, 0, 48); c.restore();
      });
    } else numeral(engravedFaceLabel(face.value, percentile), 128, 130, percentile === 'tens' ? 65 : 80);
    c.restore();
  });
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}
