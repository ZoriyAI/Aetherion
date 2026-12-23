import {tableText} from './shared-locale.js'
const localLabel=(key,args)=>tableText(document.documentElement.lang.startsWith('ru')?'ru-RU':'en-US',key,args)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DICE_BATCH_SIZE, normalizePolyhedralResults, expandPolyhedralResults, createPolyhedralManifest, polyhedralGeometry, polyhedralAtlas, engravedFaceLabel, dicePurposePalette } from './dice-polyhedra.js';
export { DICE_BATCH_SIZE, normalizePolyhedralResults, expandPolyhedralResults, diceResultBatches, mountDiceBatches, createPolyhedralManifest, polyhedralGeometry, engravedFaceLabel, dicePurposePalette, DICE_PURPOSE_PALETTES } from './dice-polyhedra.js';

// One shared geometric authority drives collision, markings and server-result pose.
export function createD20Manifest(radius = .64) {
  const geometry = new THREE.IcosahedronGeometry(radius, 0);
  const p = geometry.attributes.position;
  const vertices = [], faces = [];
  for (let i = 0; i < p.count; i += 3) {
    const ids = [], points = [];
    for (let j = 0; j < 3; j++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i + j);
      let id = vertices.findIndex(x => x.distanceToSquared(v) < 1e-10);
      if (id < 0) { id = vertices.length; vertices.push(v); }
      ids.push(id); points.push(v);
    }
    const center = points.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / 3);
    const normal = new THREE.Vector3().subVectors(points[1], points[0]).cross(new THREE.Vector3().subVectors(points[2], points[0])).normalize();
    faces.push({ ids, normal, center, value: 0 });
  }
  let low = 1;
  for (const face of faces) {
    if (face.value) continue;
    face.value = low;
    const opposite = faces.find(f => f.normal.dot(face.normal) < -.999);
    opposite.value = 21 - low++;
  }
  geometry.dispose();
  return { vertices, faces, sides: 20, readDirection: 1, radius, inradius: faces[0].center.length() };
}

export function orientationForValue(manifest, value) {
  const face = manifest.faces.find(f => f.value === value);
  if (!face) throw new RangeError('Result must name a face of the supplied die');
  const q = new THREE.Quaternion().setFromUnitVectors(face.normal, new THREE.Vector3(0, manifest.readDirection ?? 1, 0));
  const top = manifest.vertices[face.ids[0]].clone().sub(face.center).applyQuaternion(q);
  // Keep the engraved numeral upright from the tray camera.
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(top.x, top.z) + Math.PI);
  return yaw.multiply(q);
}

export function faceUp(manifest, quaternion) {
  const direction = manifest.readDirection ?? 1;
  return manifest.faces.reduce((a, b) => b.normal.clone().applyQuaternion(quaternion).y * direction > a.normal.clone().applyQuaternion(quaternion).y * direction ? b : a).value;
}

let rapierInitialization, livePhysicsWorlds = 0, pendingPhysicsWorlds = 0;
export const dicePhysicsDiagnostics = () => ({ liveWorlds: livePhysicsWorlds, pendingWorlds: pendingPhysicsWorlds });
const initializeRapier = () => rapierInitialization ??= import('@dimforge/rapier3d-compat').then(async module => { await module.init(); return module; });

/** Scene-owned WASM allocation. Its asynchronous initialization never owns DOM. */
export async function createDicePhysics(manifest, options = {}) {
  let RAPIER; pendingPhysicsWorlds++;
  try { RAPIER = await initializeRapier(); } finally { pendingPhysicsWorlds--; }
  const world = new RAPIER.World({ x: 0, y: -14, z: 0 });
  const events = new RAPIER.EventQueue(true);
  world.timestep = 1 / 120; world.integrationParameters.maxCcdSubsteps = 4;
  const manifests = options.manifests ?? Array.from({ length: options.count ?? 1 }, () => manifest);
  const count = manifests.length;
  if (!count || count > DICE_BATCH_SIZE) { events.free(); world.free(); throw new RangeError('Dice physics supports one to eight physical bodies'); }
  const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(manifests[0].vertices.flatMap(v => v.toArray())));
  if (!hull) { events.free(); world.free(); throw new Error('Rapier could not construct the exact polyhedral convex hull'); }
  const bodies = [];
  for (let i = 0; i < count; i++) {
    const attempt = options.attempt ?? 0, side = i === 0 ? -1 : 1;
    const angle = i * Math.PI * 2 / count;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(count > 2 ? Math.cos(angle) * 1.4 : side * .85, 1.65 + i * .08, count > 2 ? Math.sin(angle) * 1.4 : -.1 + i * .2).setLinvel(-side * (1.7 + attempt * .17), 1.3, .5 - i * .8).setAngvel({ x: 8 + attempt * 1.7 + i * 2, y: 11 - i * 3, z: 5 + attempt * .8 }).setLinearDamping(.5).setAngularDamping(.55).setCcdEnabled(true));
    const shape = i === 0 ? hull : RAPIER.ColliderDesc.convexHull(new Float32Array(manifests[i].vertices.flatMap(v => v.toArray())));
    if (!shape) { events.free(); world.free(); throw new Error('Rapier could not construct a polyhedral convex hull'); }
    world.createCollider(shape.setMass(1).setRestitution(.48).setFriction(.5).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(30), body);
    bodies.push(body);
  }
  const body = bodies[0];
  world.createCollider(RAPIER.ColliderDesc.cuboid(3, .25, 3).setTranslation(0, -.25, 0).setRestitution(.48).setFriction(.35));
  world.createCollider(RAPIER.ColliderDesc.cuboid(3, .1, 3).setTranslation(0, 3.1, 0).setRestitution(.48));
  // Overlapping tangential walls and a high invisible lid enclose extreme throws.
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    world.createCollider(RAPIER.ColliderDesc.cuboid(.67, 1.5, .25).setTranslation(Math.sin(a) * 2.32, 1.5, Math.cos(a) * 2.32).setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }).setRestitution(.48).setFriction(.35));
  }
  let accumulator = 0, freed = false;
  const metrics = { steps: 0, impacts: 0, maxLinearSpeed: 0 }; livePhysicsWorlds++;
  const clampSpeed = () => { for (const b of bodies) { const v = b.linvel(), speed = Math.hypot(v.x, v.y, v.z); if (speed > 18) b.setLinvel({ x: v.x * 18 / speed, y: v.y * 18 / speed, z: v.z * 18 / speed }, true); metrics.maxLinearSpeed = Math.max(metrics.maxLinearSpeed, Math.min(speed, 18)); } };
  return {
    body, bodies, world, metrics,
    step(delta, onImpact = () => {}) {
      if (freed) return;
      accumulator += Math.min(Math.max(delta, 0), .05);
      while (accumulator >= 1 / 120) {
        clampSpeed(); world.step(events); clampSpeed(); metrics.steps++; accumulator -= 1 / 120;
        events.drainContactForceEvents(event => { const force = event.totalForceMagnitude(); if (force > 30) { metrics.impacts++; onImpact(force); } });
      }
    },
    dispose() { if (!freed) { freed = true; events.free(); world.free(); livePhysicsWorlds--; } },
  };
}

export function normalizeDiceResults(value) {
  if (value === null) return null;
  const results = Array.isArray(value) ? [...value] : [value];
  if (!results.length || results.length > 2 || results.some(n => !Number.isInteger(n) || n < 1 || n > 20)) throw new RangeError('d20 result must be null, 1..20, or two results');
  return results;
}

/** A rigid symmetry permutes the entire engraving together without changing the solid. */
export function createFaceRemap(manifest, landingQuaternion, desiredValue) {
  const source = manifest.faces.find(f => f.value === desiredValue);
  if (!source) throw new RangeError('Desired result is not a face of the supplied die');
  const destination = manifest.faces.find(f => f.value === faceUp(manifest, landingQuaternion));
  const basis = (face, id) => { const x = manifest.vertices[id].clone().sub(face.center).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, face.normal.clone().cross(x).normalize(), face.normal)); };
  let rotation, values;
  for (const id of destination.ids) {
    const candidate = basis(destination, id).multiply(basis(source, source.ids[0]).invert());
    const inverse = candidate.clone().invert();
    const mapped = manifest.faces.map(face => manifest.faces.find(original => original.normal.dot(face.normal.clone().applyQuaternion(inverse)) > .99999)?.value);
    const cornersMatch = manifest.vertices.every(vertex => manifest.vertices.some(original => original.distanceToSquared(vertex.clone().applyQuaternion(inverse)) < 1e-9));
    if (mapped.every(value => value !== undefined) && cornersMatch) { rotation = candidate; values = mapped; break; }
  }
  if (!rotation) throw new Error('Dice marking remap must be an exact rigid polyhedral symmetry');
  return { rotation, values, topFaceIndex: manifest.faces.indexOf(destination), desiredValue };
}

export function remapDieGeometry(source, manifest, remap) {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const p = geometry.attributes.position, uv = geometry.attributes.uv, inverse = remap.rotation.clone().invert();
  for (let i = 0; i < p.count; i += 3) {
    const points = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, i + j).applyQuaternion(inverse));
    const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
    const tile = manifest.faces.findIndex(f => f.normal.dot(normal) > .99999);
    if (tile < 0) { geometry.dispose(); throw new Error('Imported d20 geometry does not match its face manifest'); }
    const face = manifest.faces[tile], x = tile % 5, y = Math.floor(tile / 5);
    const coords = [[(x + .5) / 5, 1 - y / 4], [x / 5, 1 - (y + 1) / 4], [(x + 1) / 5, 1 - (y + 1) / 4]];
    for (let j = 0; j < 3; j++) { const corner = face.ids.findIndex(id => manifest.vertices[id].distanceTo(points[j]) < .0001); if (corner < 0) { geometry.dispose(); throw new Error('Invalid d20 remap corner'); } uv.setXY(i + j, ...coords[corner]); }
  }
  uv.needsUpdate = true; return geometry;
}

/** Precompute real trajectories, then remap markings before the first visible frame. */
export async function preSimulateDice(manifest, values) {
  const manifests = Array.isArray(manifest) ? manifest : Array.from({ length: Array.isArray(values) ? values.length : 1 }, () => manifest);
  const results = Array.isArray(values) ? [...values] : [values];
  if (!results.length || results.length !== manifests.length || results.some((value, i) => !Number.isInteger(value) || !manifests[i].faces.some(face => face.value === value))) throw new RangeError('Pre-simulation requires fixed server results matching every physical die');
  const startedAt = performance.now();
  for (let attempt = 0; attempt < 6; attempt++) {
    const physics = await createDicePhysics(manifests[0], { manifests, attempt });
    const frames = []; let stableFrames = 0;
    const capture = () => physics.bodies.map(body => ({ position: { ...body.translation() }, quaternion: { ...body.rotation() } }));
    frames.push({ poses: capture(), impacts: 0 });
    try {
      for (let step = 0; step < 1200; step++) {
        let impacts = 0; physics.step(1 / 120, () => impacts++); const poses = capture(); frames.push({ poses, impacts });
        const stable = physics.bodies.every(body => { const v = body.linvel(), a = body.angvel(); return Math.hypot(v.x, v.y, v.z) < .045 && Math.hypot(a.x, a.y, a.z) < .07; });
        stableFrames = stable ? stableFrames + 1 : 0;
        if (stableFrames >= 24) break;
      }
      const last = frames[frames.length - 1].poses;
      const dots = last.map((pose, i) => { const q = new THREE.Quaternion().copy(pose.quaternion), m = manifests[i]; return Math.max(...m.faces.map(f => f.normal.clone().applyQuaternion(q).y * (m.readDirection ?? 1))); });
      if (stableFrames < 24 || dots.some(dot => dot < .96)) continue;
      return { frames, remaps: last.map((pose, i) => createFaceRemap(manifests[i], new THREE.Quaternion().copy(pose.quaternion), results[i])), duration: Math.min(3.4, (frames.length - 1) / 120), metrics: { ...physics.metrics, attempts: attempt + 1, settledDots: dots, preSimMs: performance.now() - startedAt }, results };
    } finally { physics.dispose(); }
  }
  throw new Error('Dice remained cocked or unsettled after six deterministic pre-simulations');
}

export function sampleDiceReplay(replay, elapsed) {
  const frame = Math.min(replay.frames.length - 1, Math.max(0, elapsed / replay.duration * (replay.frames.length - 1)));
  const index = Math.floor(frame), next = Math.min(index + 1, replay.frames.length - 1), t = frame - index;
  return { index, settled: frame === replay.frames.length - 1, poses: replay.frames[index].poses.map((pose, i) => ({ position: new THREE.Vector3().copy(pose.position).lerp(new THREE.Vector3().copy(replay.frames[next].poses[i].position), t), quaternion: next === index ? new THREE.Quaternion().copy(pose.quaternion) : new THREE.Quaternion().copy(pose.quaternion).slerp(new THREE.Quaternion().copy(replay.frames[next].poses[i].quaternion), t) })) };
}

function engravingAtlas(manifest, palette) {
  const canvas = document.createElement('canvas');
  const size = 192; canvas.width = size * 5; canvas.height = size * 4;
  const c = canvas.getContext('2d');
  manifest.faces.forEach((face, i) => {
    c.save(); c.translate(i % 5 * size, Math.floor(i / 5) * size);
    const g = c.createLinearGradient(0, 0, size, size);
    const body = palette?.body ?? ['#10212d', '#152431', '#030a12'];
    g.addColorStop(0, body[0]); g.addColorStop(.45, body[1]); g.addColorStop(1, body[2]);
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    // Fine carved parallel guilloche, visible at close / high-DPR view.
    c.strokeStyle = palette?.line ?? '#34505b'; c.lineWidth = .45;
    for (let s = -size; s < size * 2; s += 9) {
      c.beginPath(); c.moveTo(s, 0); c.lineTo(s + size, size); c.stroke();
    }
    for (const [inset, color, width] of [[9, '#e3bd74', 3.5], [17, '#80603c', 1.5], [23, '#bc9d65', .65]]) {
      c.strokeStyle = color; c.lineWidth = width;
      c.beginPath(); c.moveTo(size / 2, inset); c.lineTo(size - inset, size - inset / 2); c.lineTo(inset, size - inset / 2); c.closePath(); c.stroke();
    }
    c.font = '600 65px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3.5; c.strokeStyle = '#03070a'; c.strokeText(String(face.value), 96, 116);
    const gold = c.createLinearGradient(0, 81, 0, 151); gold.addColorStop(0, '#ffedb4'); gold.addColorStop(.45, '#d7b06b'); gold.addColorStop(1, '#997342');
    c.fillStyle = gold; c.fillText(String(face.value), 96, 116);
    if (face.value === 6 || face.value === 9) { c.fillRect(81, 150, 30, 2); }
    c.strokeStyle = '#e5be73'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(96, 39); c.lineTo(101, 49); c.lineTo(96, 58); c.lineTo(91, 49); c.closePath(); c.stroke();
    c.restore();
  });
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

function makeDie(manifest, percentile, palette) {
  const root = new THREE.Group(); root.name = 'engraved-obsidian-d20';
  let geometry;
  if (manifest.sides === 20) {
    const positions = [], uv = [];
    manifest.faces.forEach((face, i) => {
      face.ids.forEach(id => positions.push(...manifest.vertices[id].toArray()));
      const x = i % 5, y = Math.floor(i / 5);
      uv.push((x + .5) / 5, 1 - y / 4, x / 5, 1 - (y + 1) / 4, (x + 1) / 5, 1 - (y + 1) / 4);
    });
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.computeVertexNormals();
  } else geometry = polyhedralGeometry(manifest);
  root.name = `engraved-obsidian-d${manifest.sides}`;
  const shell = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ map: manifest.sides === 20 ? engravingAtlas(manifest, palette) : polyhedralAtlas(manifest, percentile, palette), metalness: .62, roughness: .36, clearcoat: .5, clearcoatRoughness: .3 }));
  shell.castShadow = true; root.add(shell);
  const edgePairs = new Set();
  for (const face of manifest.faces) for (let i = 0; i < face.ids.length; i++) edgePairs.add([face.ids[i], face.ids[(i + 1) % face.ids.length]].sort((a, b) => a - b).join(','));
  const edges = new THREE.InstancedMesh(new THREE.CylinderGeometry(.012, .012, 1, 6), new THREE.MeshStandardMaterial({ color: '#d4a359', metalness: .86, roughness: .22 }), edgePairs.size);
  const dummy = new THREE.Object3D(); let n = 0;
  for (const pair of edgePairs) {
    const [a, b] = pair.split(',').map(Number).map(i => manifest.vertices[i]);
    dummy.position.copy(a).add(b).multiplyScalar(.5);
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    dummy.scale.set(1, a.distanceTo(b), 1); dummy.updateMatrix(); edges.setMatrixAt(n++, dummy.matrix);
  }
  root.add(edges); return root;
}

function circleTexture() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d'); c.translate(512, 512);
  const ring = (r, color, width = 1) => { c.strokeStyle = color; c.lineWidth = width; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); };
  for (const r of [175, 187, 222, 294, 312, 382, 390, 452, 466]) ring(r, [175, 312, 452].includes(r) ? '#89f5ff' : '#a98a53', r === 452 ? 2.5 : 1.3);
  c.strokeStyle = '#6dcbd8'; c.lineWidth = 1.2;
  for (let n = 0; n < 80; n++) {
    c.save(); c.rotate(n * Math.PI / 40); c.beginPath(); c.moveTo(456, 0); c.lineTo(n % 5 === 0 ? 484 : 463, 0); c.stroke(); c.restore();
  }
  // Individual arcane glyphs, never pseudo game-state text.
  const glyphs = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  c.font = '26px serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#9feeff';
  for (let n = 0; n < 48; n++) { c.save(); c.rotate(n * Math.PI / 24); c.translate(0, -421); c.fillText(glyphs[n % glyphs.length], 0, 0); c.restore(); }
  c.lineWidth = 1.5; c.strokeStyle = '#b89d65';
  for (let n = 0; n < 12; n++) {
    c.save(); c.rotate(n * Math.PI / 6);
    c.beginPath(); c.moveTo(0, -191); c.lineTo(0, -289); c.moveTo(-19, -258); c.lineTo(0, -285); c.lineTo(19, -258); c.stroke();
    c.beginPath(); c.moveTo(0, -470); c.lineTo(11, -490); c.lineTo(0, -510); c.lineTo(-11, -490); c.closePath(); c.stroke(); c.restore();
  }
  c.strokeStyle = '#65c3d5'; c.lineWidth = 1;
  for (let k = 0; k < 2; k++) { c.beginPath(); for (let n = 0; n < 6; n++) { const a = n * Math.PI / 3 + k * Math.PI / 6; c.lineTo(Math.sin(a) * 290, Math.cos(a) * 290); } c.closePath(); c.stroke(); }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}

function fallback(host, value, activate, error) {
  host.dataset.diceRenderer = 'static';
  const panel = document.createElement(value == null ? 'button' : 'div');
  if (value == null) { panel.type = 'button'; panel.addEventListener('click', activate); }
  panel.style.cssText = 'width:100%;height:100%;min-height:140px;border:0;background:radial-gradient(ellipse, #14313c77,transparent 65%);color:#f5c77a;display:grid;place-items:center;cursor:pointer;';
  const entries = normalizePolyhedralResults(value), d20Label = entries?.map(entry => entry.value).join(' / ') ?? '20';
  if (!entries || entries.every(entry => entry.sides === 20)) {
    panel.innerHTML = `<svg viewBox="0 0 300 160" width="100%" height="100%" aria-hidden="true"><g fill="none" stroke="#287b88"><ellipse cx="150" cy="115" rx="112" ry="30"/><ellipse cx="150" cy="115" rx="100" ry="25"/><ellipse cx="150" cy="115" rx="76" ry="19"/></g><path d="M150 22 193 49 186 100 150 123 113 100 107 49Z M150 22 128 62 171 62Z M128 62 113 100 150 123 171 62 193 49 M128 62 107 49 M128 62 171 62 150 103Z M150 103 186 100" fill="#0e1b28" stroke="#d4a359" stroke-width="1.4"/><text x="150" y="83" text-anchor="middle" fill="#f5c77a" font-family="Georgia" font-size="24">${d20Label}</text></svg>`;
  } else panel.textContent = entries.map(entry => `d${entry.sides}: ${entry.value}`).join(' · ');
  panel.setAttribute('aria-label', entries ? entries.map(entry => `d${entry.sides}: ${entry.value}`).join(' · ') : localLabel('DiceRollD20'));
  if (error) host.dataset.diceFallbackReason = 'webgl-unavailable';
  host.append(panel);
  return () => { panel.removeEventListener('click', activate); panel.remove(); delete host.dataset.diceRenderer; delete host.dataset.diceFallbackReason; };
}

/** Renders a server-owned result; null is an accessible tap-to-roll preview. */
export function mountDice(host, value, onRoll = () => {}, onPose, { purpose } = {}) {
  let reported = false;
  const entries = normalizePolyhedralResults(value), physical = expandPolyhedralResults(value);
  const results = physical?.map(entry => entry.value), resultLabel = entries?.map(entry => `d${entry.sides}: ${entry.value}`).join(' / ');
  let requested = false, disposed = false, fallbackDispose;
  const activate = () => { if (value === null && !requested && !disposed) { requested = true; onRoll(); } };
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }); }
  catch (error) { return fallback(host, value, activate, error); }
  host.dataset.diceRenderer = 'webgl';
  const scene = new THREE.Scene();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;outline-offset:-4px;touch-action:pan-y;';
  canvas.setAttribute('aria-label', value === null ? localLabel('DiceTapD20') : entries.every(entry => entry.sides === 20) ? localLabel('DiceValueD20', {Value: results.join(' / ')}) : resultLabel);
  canvas.setAttribute('role', value === null ? 'button' : 'img');
  canvas.tabIndex = value === null ? 0 : -1; canvas.style.cursor = value === null ? 'pointer' : 'default';
  host.append(canvas);
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, .04); scene.environment = environment.texture; scene.environmentIntensity = .9; room.dispose(); pmrem.dispose();
  const camera = new THREE.OrthographicCamera(-3, 3, 1.8, -1.8, .1, 50);
  camera.position.set(1.8, 6.7, 7.3); camera.lookAt(0, .18, 0);
  scene.add(new THREE.HemisphereLight('#b4f5ff', '#1f2634', 2));
  const key = new THREE.DirectionalLight('#ffe3ac', 2.6); key.position.set(-3, 6, 4); key.castShadow = true;
  key.shadow.mapSize.set(512, 512); key.shadow.camera.left = key.shadow.camera.bottom = -3; key.shadow.camera.right = key.shadow.camera.top = 3; key.shadow.normalBias = .035; scene.add(key);
  const rim = new THREE.PointLight('#25d7ff', 12, 8, 2); rim.position.set(2, 2, -2); scene.add(rim);
  const tray = new THREE.Group(); scene.add(tray);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.13, 2.25, .12, 96), new THREE.MeshPhysicalMaterial({ color: '#09151f', roughness: .25, metalness: .78, transparent: true, opacity: .84 }));
  deck.position.y = -.07; deck.receiveShadow = true; tray.add(deck);
  for (const [r, tube, col] of [[2.18, .025, '#9e7947'], [2.08, .011, '#e4ba70'], [1.66, .007, '#47d2df']]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 96), new THREE.MeshStandardMaterial({ color: col, metalness: .75, roughness: .3, emissive: col, emissiveIntensity: r === 1.66 ? .45 : .08 })); ring.rotation.x = -Math.PI / 2; ring.position.y = .012; tray.add(ring);
  }
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), new THREE.MeshBasicMaterial({ map: circleTexture(), transparent: true, opacity: .9, depthWrite: false, blending: THREE.AdditiveBlending })); sigil.rotation.x = -Math.PI / 2; sigil.position.y = .017; tray.add(sigil);
  const bodies = physical ?? [{ sides: 20, value: 20, purpose }];
  const radius = bodies.length > 2 ? .43 : .64;
  const pairs = bodies.map((entry, index) => {
    const manifest = entry.sides === 20 ? createD20Manifest(radius) : createPolyhedralManifest(entry.sides, radius);
    const die = makeDie(manifest, entry.percentile, dicePurposePalette(entry)), target = orientationForValue(manifest, entry.value); scene.add(die);
    const floorSupport = -Math.min(...manifest.vertices.map(vertex => vertex.clone().applyQuaternion(target).y));
    die.quaternion.copy(target); die.position.set(bodies.length > 2 ? (index % 4 - 1.5) * .85 : bodies.length === 2 ? (index === 0 ? -.8 : .8) : 0, floorSupport + .02, bodies.length > 4 ? (index < 4 ? -.5 : .5) : 0);
    const reflection = die.clone(true); reflection.name = 'tray-reflection'; reflection.scale.y = -1;
    reflection.traverse(o => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = .13; o.material.depthWrite = false; o.material.side = THREE.DoubleSide; } }); scene.add(reflection);
    return { die, reflection, target, remap: null, manifest, entry };
  });
  host.dataset.diceCount = String(pairs.length);
  host.dataset.dicePalettes = bodies.map(entry => dicePurposePalette(entry)?.name ?? 'original').join(',');
  host.dataset.diceSides = bodies.map(entry => entry.percentile ? `d100-${entry.percentile}` : `d${entry.sides}`).join(',');
  host.dataset.diceAsset = bodies.some(entry => entry.sides === 20) ? 'loading' : 'procedural-polyhedra';
  if (bodies.some(entry => entry.sides === 20)) new GLTFLoader().load(new URL('./assets/dice-body.glb', import.meta.url).href, gltf => {
    gltf.scene.updateMatrixWorld(true);
    let authored;
    gltf.scene.traverse(o => { if (o.isMesh && !authored) authored = o; });
    if (authored && !disposed) {
      const source = authored.geometry.clone().applyMatrix4(authored.matrixWorld);
      for (const pair of pairs.filter(pair => pair.manifest.sides === 20)) {
        const scaled = source.clone().scale(radius / .64, radius / .64, radius / .64);
        const geometry = pair.remap ? remapDieGeometry(scaled, pair.manifest, pair.remap) : scaled.clone(); scaled.dispose();
        const previous = pair.die.children[0].geometry;
        pair.die.children[0].geometry = geometry; pair.reflection.children[0].geometry = geometry; previous.dispose();
      }
      source.dispose(); host.dataset.diceAsset = 'blender-glb';
    }
    gltf.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); } });
    if (!authored && !disposed) { host.dataset.diceAsset = 'failed'; console.error('AETHERION d20 GLB contains no body mesh'); }
  }, undefined, error => { if (!disposed) { host.dataset.diceAsset = 'failed'; console.error('AETHERION Blender d20 could not load', error); } });
  const dustPositions = new Float32Array(100 * 3);
  for (let i = 0; i < 100; i++) { const a = i * 2.399963; const r = .8 + (i % 17) / 11; dustPositions.set([Math.sin(a) * r, .08 + (i % 13) * .018, Math.cos(a) * r], i * 3); }
  const dustGeometry = new THREE.BufferGeometry(); dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({ color: '#81e4f0', size: .018, transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending })); scene.add(dust);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let replay, started = null, lastImpact = -Infinity, replayPending = false, lastReplayFrame = 0;
  host.dataset.dicePhysics = value === null ? 'idle' : motion.matches ? 'reduced-motion' : 'loading';
  const impact = () => {
    if (!motion.matches && performance.now() - lastImpact > 100) { lastImpact = performance.now(); navigator.vibrate?.(15); }
  };
  const beginPhysics = () => {
    if (value === null || motion.matches || replay || replayPending || disposed) return;
    replayPending = true; host.dataset.dicePhysics = 'loading';
    preSimulateDice(pairs.map(pair => pair.manifest), results).then(ready => {
      if (disposed) return;
      replay = ready;
      for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i]; pair.remap = ready.remaps[i];
        const previous = pair.die.children[0].geometry, geometry = pair.manifest.sides === 20 ? remapDieGeometry(previous, pair.manifest, pair.remap) : polyhedralGeometry(pair.manifest, pair.remap);
        pair.die.children[0].geometry = geometry; pair.reflection.children[0].geometry = geometry; previous.dispose();
      }
      started = null; host.dataset.dicePhysics = 'rapier'; host.dataset.diceCcd = 'true';
      host.dataset.diceReplay = 'presim-remap'; host.dataset.dicePreSimMs = String(ready.metrics.preSimMs);
      host.dataset.diceCockedDot = String(Math.min(...ready.metrics.settledDots));
      host.dataset.diceSteps = String(ready.metrics.steps); host.dataset.diceImpacts = String(ready.metrics.impacts);
    }).catch(error => {
      if (disposed) return;
      console.error('AETHERION Rapier pre-simulation could not prepare a flat die', error);
      dispose(); fallbackDispose = fallback(host, value, activate, error); host.dataset.diceFallbackReason = 'physics-unavailable';
    });
  };
  motion.addEventListener('change', beginPhysics); beginPhysics();
  const click = () => activate(); const keydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } };
  canvas.addEventListener('click', click); canvas.addEventListener('keydown', keydown);
  const resize = () => { const w = Math.max(host.clientWidth, 1), h = Math.max(host.clientHeight, 140); renderer.setSize(w, h, false); const half = Math.max(1.55, 2.5 / (w / h)); camera.left = -half * w / h; camera.right = half * w / h; camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix(); };
  const observer = new ResizeObserver(resize); observer.observe(host); resize();
  let frame = 0;
  const paint = now => {
    if (disposed) return;
    if (replay && started === null) started = now;
    const elapsed = started === null ? 0 : (now - started) / 1000;
    let settled = value === null || motion.matches;
    if (replay) {
      const sample = sampleDiceReplay(replay, motion.matches ? replay.duration : elapsed); settled = sample.settled;
      for (let i = 0; i < pairs.length; i++) { pairs[i].die.position.copy(sample.poses[i].position); pairs[i].die.quaternion.copy(sample.poses[i].quaternion); }
      if (!motion.matches) for (let i = lastReplayFrame + 1; i <= sample.index; i++) if (replay.frames[i].impacts) impact();
      lastReplayFrame = sample.index;
    }
    for (const { die, reflection } of pairs) {
      die.visible = reflection.visible = value === null || motion.matches || Boolean(replay);
      reflection.position.copy(die.position); reflection.position.y *= -1; reflection.quaternion.set(-die.quaternion.x, die.quaternion.y, -die.quaternion.z, die.quaternion.w);
    }
    sigil.material.opacity = motion.matches ? .85 : .81 + Math.sin(elapsed * 1.3) * .09;
    if (!motion.matches) dust.rotation.y = elapsed * .025;
    if (onPose && !reported && value !== null && (replay || motion.matches)) {
      onPose(pairs[0].die.position, settled);
      reported = settled;
    }
    renderer.render(scene, camera);
    const visibleValues = pairs.map(pair => { const manifest = pair.manifest, topIndex = manifest.faces.findIndex(f => f.value === faceUp(manifest, pair.die.quaternion)); return pair.remap ? pair.remap.values[topIndex] : manifest.faces[topIndex].value; });
    const logicalValues = [];
    for (let i = 0; i < pairs.length; i++) {
      if (pairs[i].entry.percentile === 'tens') logicalValues.push((visibleValues[i] % 10 * 10 + visibleValues[++i] % 10) || 100);
      else logicalValues.push(visibleValues[i]);
    }
    host.dataset.diceResults = logicalValues.join(',');
    host.dataset.diceLabels = visibleValues.map((number, i) => engravedFaceLabel(number, bodies[i].percentile)).join(',');
    host.dataset.diceFace = visibleValues.join(',');
    host.dataset.diceSettled = String(settled);
    if (value !== null && settled) canvas.setAttribute('aria-label', entries.every(entry => entry.sides === 20) ? localLabel('DiceResultD20', {Value: results.join(' / ')}) : resultLabel);
    host.dataset.diceCalls = String(renderer.info.render.calls);
    frame = requestAnimationFrame(paint);
  };
  frame = requestAnimationFrame(paint);
  const contextLost = e => { e.preventDefault(); dispose(); fallbackDispose = fallback(host, value, () => { if (value === null && !requested) { requested = true; onRoll(); } }, new Error('context lost')); };
  canvas.addEventListener('webglcontextlost', contextLost);
  function dispose() {
    if (disposed) { fallbackDispose?.(); return; } disposed = true; cancelAnimationFrame(frame); observer.disconnect();
    canvas.removeEventListener('click', click); canvas.removeEventListener('keydown', keydown); canvas.removeEventListener('webglcontextlost', contextLost); motion.removeEventListener('change', beginPhysics);
    const geometries = new Set(), materials = new Set(), textures = new Set();
    scene.traverse(o => { if (o.geometry) geometries.add(o.geometry); if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { materials.add(m); for (const v of Object.values(m)) if (v?.isTexture) textures.add(v); } });
    for (const t of textures) t.dispose(); for (const m of materials) m.dispose(); for (const g of geometries) g.dispose(); environment.dispose(); renderer.dispose(); canvas.remove();
    for (const k of ['diceRenderer', 'diceFace', 'diceSettled', 'diceCalls', 'diceAsset', 'dicePhysics', 'diceCcd', 'diceSteps', 'diceImpacts', 'diceCount', 'diceReplay', 'dicePreSimMs', 'diceCockedDot', 'diceSides', 'diceResults', 'diceLabels', 'dicePalettes']) delete host.dataset[k];
  }
  return dispose;
}
