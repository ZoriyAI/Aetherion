import {tableText} from './shared-locale.js'
const localLabel=(key,args)=>tableText(document.documentElement.lang.startsWith('ru')?'ru-RU':'en-US',key,args)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { keeperSource } from './keeper-source.js';
const loadKeeper = keeperSource(new URL('./assets/gm_elder_head.glb', import.meta.url).href);
const EMOTIONS = {
  mysterious: { browInnerUp: .22, eyeSquintLeft: .15, eyeSquintRight: .11 },
  amused: { mouthSmileLeft: .42, mouthSmileRight: .38, cheekSquintLeft: .25, cheekSquintRight: .25 },
  grave: { browDownLeft: .32, browDownRight: .32, mouthFrownLeft: .22, mouthFrownRight: .22 },
  urgent: { browInnerUp: .25, eyeWideLeft: .36, eyeWideRight: .36, browDownLeft: .15 },
  triumphant: { mouthSmileLeft: .6, mouthSmileRight: .6, cheekSquintLeft: .35, cheekSquintRight: .35, browOuterUpLeft: .3, browOuterUpRight: .3 },
  sympathetic: { browInnerUp: .4, eyeSquintLeft: .22, eyeSquintRight: .22, mouthFrownLeft: .12, mouthFrownRight: .12 },
  warning: { browDownLeft: .42, browDownRight: .42, eyeWideLeft: .2, eyeWideRight: .2, noseSneerLeft: .1, noseSneerRight: .1 },
};
const clamp = value => THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
const PALETTES = {
  fantasy: ['#4de5ef', '#d8ac65'],
  cyberpunk: ['#21dfff', '#b65bff'],
  danger: ['#70d9ff', '#edc586'],
  gold: ['#f4c47a', '#fff0bb'],
};

/** Mounts an animated, owner-reference-projected Blender GLB. Returns immediately. */
export function mountKeeper(host, mode = 'fantasy') {
  const palette = PALETTES[mode] || PALETTES.fantasy;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let disposed = false;
  let phase = 'idle', emotion = 'mysterious', spectrum = null, exactViseme = null, dice = null;
  let lastInput = 0, lastMorphChange = performance.now(), maxStaticMs = 0, frames = 0;
  let previous = performance.now(), nextBlink = 2.8 + (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 2.7, blinkStart = -10;
  let failure = null, readyState = false, resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  // Existing callers may ignore readiness; consumers that need acceptance await it.
  ready.catch(() => {});
  const api = {
    ready,
    phase(value) {
      if (!['idle', 'listening', 'thinking', 'speaking'].includes(value)) throw new TypeError(`Unknown Keeper phase: ${value}`);
      phase = value;
      if (value !== 'speaking') { amplitude = 0; spectrum = null; exactViseme = null; }
    },
    emotion(value) { if (!EMOTIONS[value]) throw new TypeError(`Unknown Keeper emotion: ${value}`); emotion = value; },
    level(value) { amplitude = clamp(value); lastInput = performance.now(); },
    spectrum(value) {
      if (!value?.bins || !(value.sampleRate > 0) || !(value.fftSize > 0)) throw new TypeError('Keeper spectrum requires bins, sampleRate and fftSize');
      spectrum = { ...value, bins: Array.from(value.bins) }; amplitude = clamp(value.rms); lastInput = performance.now();
    },
    viseme(value) { exactViseme = value ? { ...value } : null; },
    diceTarget(value) {
      if (value !== null && !['x','y','z'].every(k => Number.isFinite(value?.[k]))) throw new TypeError('Keeper diceTarget needs finite world x/y/z');
      dice = value ? new THREE.Vector3(value.x, value.y, value.z) : null;
    },
    diceResult(value) { if (value === 20) emotion = 'triumphant'; else if (value === 1) emotion = 'sympathetic'; },
    telemetry,
    dispose,
  };
  let amplitude = 0;
  let smoothed = 0;
  let renderer;
  let frame = 0;
  let model;
  let faces = [];
  const materials = [];
  const uniforms = { keeperTime: { value: 0 }, keeperLevel: { value: 0 }, keeperTint: { value: new THREE.Color(palette[0]) } };
  const container = document.createElement('div');
  container.className = 'keeper-artwork';
  container.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;isolation:isolate';
  const status = document.createElement('span');
  status.className = 'keeper-render-status';
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:absolute;inset:35% 15%;text-align:center;color:#8adfe7;font:14px sans-serif';
  status.textContent = localLabel('KeeperLoading');
  container.append(status);
  container.dataset.renderer = 'loading';
  host.append(container);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, .1, 50);
  camera.position.set(0, .05, 6);
  camera.lookAt(0, .05, 0);
  const root = new THREE.Group();
  scene.add(root);
  let observer;
  let contextLost;
  const geometries = [];
  const textures = [];
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0;transition:opacity .5s';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.append(renderer.domElement);
    contextLost = (event) => { event.preventDefault(); fail(new Error('WebGL context lost'), 'error-context-lost'); };
    renderer.domElement.addEventListener('webglcontextlost', contextLost);
  } catch (error) {
    fail(error, 'error-webgl');
    return api;
  }

  function fail(error, reason) {
    failure = error.message; readyState = false; container.dataset.renderer = reason;
    status.hidden = false; status.textContent = localLabel('KeeperWebGlRequired');
    if (renderer) renderer.domElement.style.opacity = '0';
    rejectReady(error);
    console.error('[keeper]', reason, error.message);
  }

  // Fine volumetric dust: a quiet spatial frame, never a rectangular image backdrop.
  const dustGeometry = new THREE.BufferGeometry();
  const positions = new Float32Array(330 * 3);
  const colors = new Float32Array(330 * 3);
  const cyan = new THREE.Color(palette[0]);
  const gold = new THREE.Color(palette[1]);
  for (let i = 0; i < 330; i++) {
    const angle = i * 2.399963;
    const radius = 1.13 + (Math.sin(i * 15.73) * .5 + .5) * .83;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = Math.sin(angle) * radius * .83;
    positions[i * 3 + 2] = -.5 + (Math.sin(i * 7.31) * .5 + .5) * 1.1;
    const c = i % 7 ? cyan : gold;
    colors.set([c.r, c.g, c.b], i * 3);
  }
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  dustGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dustMat = new THREE.PointsMaterial({ size: .009, vertexColors: true, transparent: true, opacity: .48, blending: THREE.AdditiveBlending, depthWrite: false });
  const dust = new THREE.Points(dustGeometry, dustMat);
  scene.add(dust); geometries.push(dustGeometry); materials.push(dustMat);
  const halo = new THREE.Group();
  halo.position.set(0, .05, -.45);
  scene.add(halo);
  for (let j = 0; j < 2; j++) {
    const points = [];
    for (let i = 0; i <= 160; i++) {
      const a = i / 160 * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a) * (1.18 + j * .12), Math.sin(a) * (1.35 + j * .12), 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({ color: j ? palette[1] : palette[0], transparent: true, opacity: j ? .1 : .15, blending: THREE.AdditiveBlending, depthWrite: false });
    halo.add(new THREE.Line(geo, mat));geometries.push(geo);materials.push(mat);
  }

  function resize() {
    if (disposed) return;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Complete hair and beard remain visible even in narrow tablet columns.
    const vertical = 3.18;
    const horizontal = 2.35 / camera.aspect;
    camera.position.z = Math.max(vertical, horizontal) / (2 * Math.tan(THREE.MathUtils.degToRad(16))) + .78;
    camera.updateProjectionMatrix();
  }
  observer = new ResizeObserver(resize);observer.observe(host);resize();

  loadKeeper(new GLTFLoader(), () => disposed).then((gltf) => {
    if (!gltf) return;
    if (disposed) { gltf.scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach((x) => { x.map?.dispose(); x.dispose(); }); } }); return; }
    model = gltf.scene;
    model.traverse((object) => {
      if (!object.isMesh) return;
      geometries.push(object.geometry);
      if (object.morphTargetInfluences) faces.push(object);
      if (object.name === 'FaceMesh' || object.name.startsWith('Eyelid')) {
        const original = object.material;
        const map = original.map;
        if (map) { map.colorSpace = THREE.SRGBColorSpace; textures.push(map); }
        const material = new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: true, alphaTest: .015 });
        material.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, uniforms);
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
            uniform float keeperTime;
            uniform float keeperLevel;
            uniform vec3 keeperTint;
          `).replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', `
            vec3 outgoingLight = reflectedLight.indirectDiffuse;
            float lum = dot(outgoingLight, vec3(.2126,.7152,.0722));
            // The combat apparition stays icy blue. The opponent's health and
            // peril indicators carry the red, never a red filter over the GM.
            float cold = step(.9, keeperTint.b);
            outgoingLight = mix(outgoingLight, keeperTint * lum * (1.16+cold*.36), .21+cold*.48);
            float scan = sin(vMapUv.y * 980.0 - keeperTime * 1.35) * .024;
            float sweep = exp(-pow((vMapUv.y-fract(keeperTime*.052))/.018, 2.0));
            outgoingLight += keeperTint * (scan + sweep*.09) * (.22 + lum);
            float eyeA = exp(-dot((vMapUv-vec2(.674,.597)) / vec2(.033,.019), (vMapUv-vec2(.674,.597)) / vec2(.033,.019)));
            float eyeB = exp(-dot((vMapUv-vec2(.324,.597)) / vec2(.033,.019), (vMapUv-vec2(.324,.597)) / vec2(.033,.019)));
            outgoingLight += keeperTint*(eyeA+eyeB)*(.08+keeperLevel*.18);
          `);
        };
        material.customProgramCacheKey = () => 'aetherion-elder-v7';
        original.dispose();object.material = material;materials.push(material);
      } else if (object.name.startsWith('EyeEnergy')) {
        object.material = new THREE.MeshBasicMaterial({ color: palette[0], transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false });
        materials.push(object.material);
      } else { object.material.color?.set('#082c36');materials.push(object.material); }
    });
    const face = faces.find(o => o.name === 'FaceMesh');
    if (!face || Object.keys(face.morphTargetDictionary || {}).length < 16) {
      fail(new Error('Keeper GLB has fewer than sixteen facial morphs'), 'error-morph-contract'); return;
    }
    root.add(model);
    renderer.render(scene, camera);
    readyState = true; lastMorphChange = performance.now();
    container.dataset.renderer = 'webgl'; container.dataset.faceGate = 'watching';
    renderer.domElement.style.opacity = '1'; status.hidden = true;
    resolveReady(api);
  }).catch((error) => { if (!disposed) fail(error, 'error-load'); });

  // Telemetry samples real exported vertex attributes through the installed Mesh
  // evaluator. It cannot pass merely because a CSS transform or shader is moving.
  function telemetry() {
    const face = faces.find(o => o.name === 'FaceMesh');
    const probe = new THREE.Vector3();
    const vertices = [];
    if (face) {
      const count = face.geometry.attributes.position.count;
      for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 240))) {
        face.getVertexPosition(i, probe); vertices.push(probe.x, probe.y, probe.z);
      }
    }
    return {
      renderer: container.dataset.renderer, ready: readyState, phase, emotion, failure,
      frames, staticMs: performance.now() - lastMorphChange, maxStaticMs,
      headRotation: root.rotation.toArray().slice(0, 3), diceTarget: dice?.toArray() || null,
      influences: Object.fromEntries(faces.map(o => [o.name, Object.fromEntries(Object.entries(o.morphTargetDictionary).map(([k,i]) => [k,o.morphTargetInfluences[i]]))])),
      vertices, drawCalls: renderer?.info.render.calls || 0,
      morphs: face ? Object.fromEntries(Object.entries(face.morphTargetDictionary).map(([name, index]) => {
        const a = face.geometry.morphAttributes.position[index]; let maxOffset = 0;
        for (let i = 0; i < a.count; i++) maxOffset = Math.max(maxOffset, Math.hypot(a.getX(i), a.getY(i), a.getZ(i)));
        return [name, maxOffset];
      })) : {},
    };
  }

  function band(low, high) {
    if (!spectrum) return 0;
    const hz = spectrum.sampleRate / spectrum.fftSize;
    let total = 0, weight = 0;
    for (let i = 1; i < spectrum.bins.length; i++) {
      const overlap = Math.max(0, Math.min(high, (i + .5) * hz) - Math.max(low, (i - .5) * hz));
      total += spectrum.bins[i] / 255 * overlap; weight += overlap;
    }
    return weight ? total / weight : 0;
  }
  const start = performance.now();
  function animate(now) {
    if (disposed) return;
    const t = (now - start) / 1000;
    const dt = Math.min(.1, Math.max(0, (now - previous) / 1000)); previous = now;
    const fresh = now - lastInput < 250;
    const speaking = phase === 'speaking' && fresh;
    smoothed += ((speaking ? amplitude : 0) - smoothed) * (1 - Math.exp(-dt * 14));
    uniforms.keeperTime.value = reduced ? 0 : t;
    uniforms.keeperLevel.value = smoothed;
    if (model && readyState) {
      // Emotion first; autonomous behavior second; audio/phoneme mouth overlay last.
      const target = { ...EMOTIONS[emotion] };
      const breath = Math.sin(t * Math.PI * 2 * .22);
      target.browInnerUp = (target.browInnerUp || 0) + .018 + breath * .012;
      if (t >= nextBlink) { blinkStart = t; nextBlink = t + 2.8 + (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 2.7; }
      const blinkAge = t - blinkStart;
      const blink = blinkAge >= 0 && blinkAge < .21 ? Math.sin(blinkAge / .21 * Math.PI) : 0;
      target.eyeBlinkLeft = blink; target.eyeBlinkRight = blink;
      let gazeX = Math.sin(t * 1.9) * .065, gazeY = Math.cos(t * 1.37) * .04;
      if (phase === 'listening') target.browInnerUp += .12 + .035 * Math.sin(t * 2.1);
      if (phase === 'thinking') {
        gazeX += .38; gazeY += .34;
        target.browDownLeft = (target.browDownLeft || 0) + .15;
        target.browDownRight = (target.browDownRight || 0) + .12;
      }
      if (dice) {
        // Target and head share the keeper world. Head turn stays within the
        // reference relief's authored safe viewing cone; eyes do most of the work.
        gazeX = THREE.MathUtils.clamp(dice.x / Math.max(.8, 3 - dice.z), -.8, .8);
        gazeY = THREE.MathUtils.clamp((dice.y - .28) / Math.max(.8, 3 - dice.z), -.8, .8);
      }
      for (const side of ['Left','Right']) {
        const signed = side === 'Left' ? gazeX : -gazeX;
        target['eyeLookIn'+side] = Math.max(0, -signed);
        target['eyeLookOut'+side] = Math.max(0, signed);
        target['eyeLookUp'+side] = Math.max(0, gazeY);
        target['eyeLookDown'+side] = Math.max(0, -gazeY);
      }
      root.rotation.y += ((gazeX * .065 + (reduced ? 0 : Math.sin(t * .27) * .018)) - root.rotation.y) * (1-Math.exp(-dt*9));
      const nod = phase === 'listening' ? .087 + Math.sin(t * 3.1) * .017 : 0;
      root.rotation.x += ((nod - gazeY * .03) - root.rotation.x) * (1-Math.exp(-dt*9));
      root.rotation.z = reduced ? 0 : Math.sin(t * .19) * .005;
      root.position.y = breath * (reduced ? .002 : .009);
      if (speaking) {
        const voice = band(85, 255), vowel = band(300, 1200), bright = band(1800, 6000);
        const jaw = clamp(smoothed * 2.2 + voice * .19);
        Object.assign(target, exactViseme || {
          jawOpen: jaw, mouthFunnel: vowel * jaw * .65, mouthPucker: voice * jaw * .38,
          mouthStretchLeft: bright * jaw * .65, mouthStretchRight: bright * jaw * .65,
          mouthClose: Math.max(0, bright - vowel) * smoothed * .32,
          mouthSmileLeft: (target.mouthSmileLeft || 0) + bright * jaw * .12,
          mouthSmileRight: (target.mouthSmileRight || 0) + bright * jaw * .12,
        });
      }
      let changed = false;
      for (const face of faces) {
        for (const [name, i] of Object.entries(face.morphTargetDictionary)) {
          const old = face.morphTargetInfluences[i];
          const isMouth = name.startsWith('mouth') || name === 'jawOpen';
          const weight = old + (clamp(target[name]) - old) * (1 - Math.exp(-dt * (isMouth ? 14 : 12)));
          face.morphTargetInfluences[i] = weight;
          if (Math.abs(weight - old) > 1e-7) changed = true;
        }
      }
      if (changed) lastMorphChange = now;
      maxStaticMs = Math.max(maxStaticMs, now-lastMorphChange);
      if (now-lastMorphChange > 1500) {
        container.dataset.faceGate = 'failed';
        fail(new Error(`Anti-static face gate: ${phase} morphs frozen for 1.5s`), 'error-static');
      }
    }
    if (!reduced) { dust.rotation.y = Math.sin(t * .11) * .07; dust.rotation.z = t * .007; halo.rotation.z = Math.sin(t * .07) * .012; }
    if (!document.hidden && !failure) { renderer.render(scene, camera); frames++; }
    frame = requestAnimationFrame(animate);
  }
  frame = requestAnimationFrame(animate);
  function dispose() {
    if (disposed) return;
    disposed = true; readyState = false; cancelAnimationFrame(frame); observer?.disconnect();
    renderer?.domElement.removeEventListener('webglcontextlost', contextLost);
    new Set(geometries).forEach(g => g.dispose()); new Set(materials).forEach(m => m.dispose());
    new Set(textures).forEach(t => t.dispose()); renderer?.dispose(); container.remove(); faces = []; model = null;
  }
  return api;
}
