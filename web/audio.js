/** Original local synthesis: four adaptive scores, UI foley, no remote media. */
const SCORES = {
  explore: { bpm: 52, chord: [50, 57, 62, 64], pad: .026, wind: .016, bass: .0, drum: 0, bells: [74, 81, 76, 69] },
  mystery: { bpm: 66, chord: [50, 57, 60, 65], pad: .025, wind: .023, bass: .046, drum: .008, bells: [74, 72, 77, 69] },
  combat: { bpm: 94, chord: [38, 45, 50, 53], pad: .025, wind: .012, bass: .105, drum: .075, bells: [62, 65, 69, 72, 69, 65, 64, 57] },
  boss_phase_2: { bpm: 114, chord: [38, 45, 50, 53, 61], pad: .027, wind: .020, bass: .13, drum: .095, bells: [74, 77, 81, 85, 81, 77, 76, 73] },
};
const hz = midi => 440 * 2 ** ((midi - 69) / 12);
const HOLD = .0001;
export function createAudio() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  let ctx, master, music, sfx, reverb, wet, compressor, noiseBuffer;
  let enabled = true, unlocked = false, ducked = false, disposed = false, desired = 'explore';
  let active = null, clock = null, muteTimer = null, serial = 0;
  const banks = new Set(), eventTimes = new Map(), transient = new Set();
  const hidden = () => typeof document !== 'undefined' && document.hidden;
  const report = (operation, error) => {
    console.warn(JSON.stringify({ component: 'aetherion.audio', level: 'warning', operation, outcome: 'unavailable', message: error?.message || String(error) }));
  };
  const ramp = (param, value, seconds = .15) => {
    const now = ctx.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else { const held = param.value; param.cancelScheduledValues(now); param.setValueAtTime(held, now); }
    param.linearRampToValueAtTime(value, now + seconds);
  };
  function random(seed) { let x = seed; return () => { x = (1664525 * x + 1013904223) >>> 0; return x / 4294967296; }; }
  function buffer(seconds, impulse = false) {
    const frames = Math.ceil(ctx.sampleRate * seconds), out = ctx.createBuffer(2, frames, ctx.sampleRate), rand = random(impulse ? 9281 : 32017);
    for (let ch = 0; ch < 2; ch++) {
      const data = out.getChannelData(ch); let brown = 0;
      for (let i = 0; i < frames; i++) {
        const white = rand() * 2 - 1;
        if (impulse) data[i] = white * (1 - i / frames) ** 3.6 * .55;
        else { brown = (brown + .028 * white) / 1.028; const seam = Math.min(1, i / (ctx.sampleRate * .04), (frames - 1 - i) / (ctx.sampleRate * .04)); data[i] = brown * 3.1 * Math.max(0, seam); }
      }
    }
    return out;
  }
  function build() {
    ctx = new Context({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.gain.value = 0;
    music = ctx.createGain(); music.gain.value = ducked ? .20 : .66;
    sfx = ctx.createGain(); sfx.gain.value = .62;
    compressor = ctx.createDynamicsCompressor(); compressor.threshold.value = -16; compressor.knee.value = 12; compressor.ratio.value = 3; compressor.attack.value = .008; compressor.release.value = .35;
    reverb = ctx.createConvolver(); reverb.buffer = buffer(2.7, true);
    wet = ctx.createGain(); wet.gain.value = .16;
    music.connect(master); sfx.connect(master); music.connect(reverb); sfx.connect(reverb); reverb.connect(wet).connect(master); master.connect(compressor).connect(ctx.destination);
    noiseBuffer = buffer(8);
  }
  function wire(source, gain, output, at, duration) {
    source.connect(gain).connect(output); transient.add(source);
    source.addEventListener('ended', () => { source.disconnect(); gain.disconnect(); transient.delete(source); }, { once: true });
    source.start(at); source.stop(at + duration + .03); return source;
  }
  function note(output, midi, at, duration, level, type = 'sine', pan = 0) {
    const osc = ctx.createOscillator(), amp = ctx.createGain(); osc.type = type; osc.frequency.setValueAtTime(hz(midi), at);
    amp.gain.setValueAtTime(HOLD, at); amp.gain.linearRampToValueAtTime(level, at + Math.min(.035, duration * .15)); amp.gain.exponentialRampToValueAtTime(HOLD, at + duration);
    if (ctx.createStereoPanner) { const panner = ctx.createStereoPanner(); panner.pan.value = pan; amp.connect(panner).connect(output); osc.connect(amp); transient.add(osc); osc.addEventListener('ended', () => { osc.disconnect(); amp.disconnect(); panner.disconnect(); transient.delete(osc); }, { once: true }); osc.start(at); osc.stop(at + duration + .03); return osc; }
    return wire(osc, amp, output, at, duration);
  }
  function noise(output, at, duration, level, frequency = 900, type = 'lowpass') {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain(); source.buffer = noiseBuffer; filter.type = type; filter.frequency.value = frequency; filter.Q.value = .7;
    amp.gain.setValueAtTime(HOLD, at); amp.gain.linearRampToValueAtTime(level, at + .005); amp.gain.exponentialRampToValueAtTime(HOLD, at + duration);
    source.connect(filter).connect(amp).connect(output); transient.add(source); source.addEventListener('ended', () => { source.disconnect(); filter.disconnect(); amp.disconnect(); transient.delete(source); }, { once: true }); source.start(at, .4); source.stop(at + duration + .02);
  }
  function drum(output, at, level, heavy = false) {
    const osc = ctx.createOscillator(), amp = ctx.createGain(); osc.frequency.setValueAtTime(heavy ? 128 : 98, at); osc.frequency.exponentialRampToValueAtTime(heavy ? 37 : 45, at + .22);
    amp.gain.setValueAtTime(HOLD, at); amp.gain.linearRampToValueAtTime(level, at + .004); amp.gain.exponentialRampToValueAtTime(HOLD, at + .45); wire(osc, amp, output, at, .5); noise(output, at, .08, level * .3, 700);
  }
  function makeBank(mode) {
    const score = SCORES[mode], gain = ctx.createGain(), low = ctx.createBiquadFilter(); gain.gain.value = 0; low.type = 'lowpass'; low.frequency.value = mode === 'boss_phase_2' ? 2400 : mode === 'combat' ? 1800 : 1150; low.Q.value = .4; low.connect(gain).connect(music);
    const bank = { mode, score, gain, output: low, nodes: [gain, low], sources: [], step: 0, next: ctx.currentTime + .05, retirement: null };
    const add = source => { bank.sources.push(source); return source; };
    score.chord.forEach((midi, i) => {
      const osc = add(ctx.createOscillator()), amp = ctx.createGain(), filter = ctx.createBiquadFilter(); osc.type = i % 2 ? 'triangle' : 'sine'; osc.frequency.value = hz(midi); osc.detune.value = (i % 2 ? 1 : -1) * 4;
      amp.gain.value = score.pad * (i === 0 ? .65 : 1); filter.type = 'lowpass'; filter.frequency.value = 700 + i * 130; filter.Q.value = .4;
      const lfo = add(ctx.createOscillator()), depth = ctx.createGain(); lfo.frequency.value = .035 + i * .011; depth.gain.value = score.pad * .20; lfo.connect(depth).connect(amp.gain);
      osc.connect(filter).connect(amp).connect(low); bank.nodes.push(amp, filter, depth); osc.start(); lfo.start();
      if (mode === 'boss_phase_2' && i > 1) {
        const choir = ctx.createBiquadFilter(), choirGain = ctx.createGain(); choir.type = 'bandpass'; choir.frequency.value = i % 2 ? 950 : 680; choir.Q.value = 3; choirGain.gain.value = .009;
        const voice = add(ctx.createOscillator()); voice.type = 'sawtooth'; voice.frequency.value = hz(midi); voice.detune.value = -5; voice.connect(choir).connect(choirGain).connect(low); voice.start(); bank.nodes.push(choir, choirGain);
      }
    });
    const wind = add(ctx.createBufferSource()), windFilter = ctx.createBiquadFilter(), windGain = ctx.createGain(), drift = add(ctx.createOscillator()), driftDepth = ctx.createGain();
    wind.buffer = noiseBuffer; wind.loop = true; windFilter.type = 'bandpass'; windFilter.frequency.value = mode === 'mystery' ? 380 : 680; windFilter.Q.value = .35; windGain.gain.value = score.wind; drift.frequency.value = .055; driftDepth.gain.value = 180; drift.connect(driftDepth).connect(windFilter.frequency); wind.connect(windFilter).connect(windGain).connect(low); wind.start(); drift.start(); bank.nodes.push(windFilter, windGain, driftDepth);
    banks.add(bank); ramp(gain.gain, 1, 2.5); return bank;
  }
  function stopBank(bank) {
    clearTimeout(bank.retirement); for (const source of bank.sources) { source.stop(); source.disconnect(); } for (const node of bank.nodes) node.disconnect(); banks.delete(bank);
  }
  function choose(mode) {
    if (!ctx || !unlocked || active?.mode === mode) return;
    if (active) { const previous = active; ramp(previous.gain.gain, 0, 2.5); previous.retirement = setTimeout(() => stopBank(previous), 2800); }
    active = makeBank(mode); startClock();
  }
  function tick() {
    if (!ctx || ctx.state !== 'running' || !enabled || hidden()) return;
    const horizon = ctx.currentTime + .2;
    for (const bank of banks) {
      if (bank !== active) continue;
      const { score, output, mode } = bank, beat = 60 / score.bpm;
      if (bank.next < ctx.currentTime - .3) bank.next = ctx.currentTime + .025;
      while (bank.next < horizon) {
        const s = bank.step % 32, at = bank.next;
        if (score.bass && s % 2 === 0) { const sequence = [38, 38, 45, 48, 38, 41, 45, 49]; note(output, sequence[(s / 2) % sequence.length], at, beat * .65, score.bass, 'sine'); }
        if (score.drum && s % 4 === 0) drum(output, at, score.drum, mode === 'boss_phase_2');
        if ((mode === 'combat' || mode === 'boss_phase_2') && s % 4 === 2) noise(output, at, .14, score.drum * .4, 1550, 'bandpass');
        const bellStride = mode === 'explore' ? 8 : mode === 'mystery' ? 6 : 2;
        if (s % bellStride === 0) { const noteIndex = Math.floor(bank.step / bellStride) % score.bells.length, midi = score.bells[noteIndex]; note(output, midi, at, mode === 'explore' ? 3 : 1.3, mode === 'explore' ? .026 : .018, 'sine', noteIndex % 2 ? .4 : -.4); note(output, midi + 12, at + .012, .7, .0035, 'sine', noteIndex % 2 ? -.5 : .5); }
        if (mode === 'mystery' && s % 8 === 3) noise(output, at, .07, .018, 1300, 'bandpass');
        bank.next += beat / 2; bank.step++;
      }
    }
  }
  function startClock() { if (clock || !enabled || hidden()) return; tick(); clock = setInterval(tick, 75); }
  function stopClock() { clearInterval(clock); clock = null; }
  async function wake() {
    if (!ctx || !unlocked || !enabled || hidden() || disposed) return false;
    const ticket = ++serial;
    try { if (ctx.state !== 'running') await ctx.resume(); if (ticket !== serial || !enabled || hidden() || disposed) return false; ramp(master.gain, .68, .3); choose(desired); startClock(); return ctx.state === 'running'; }
    catch (error) { report('resume', error); return false; }
  }
  async function unlock() {
    if (disposed || !Context) return false;
    if (!ctx) { try { build(); } catch (error) { report('initialize', error); return false; } }
    unlocked = true; return wake();
  }
  function setEnabled(value) {
    if (disposed) return; enabled = Boolean(value); clearTimeout(muteTimer);
    if (!ctx) return;
    if (enabled) { void wake(); return; }
    ++serial; stopClock(); ramp(master.gain, 0, .12);
    muteTimer = setTimeout(() => { if (!enabled && ctx.state !== 'closed') void ctx.suspend().catch(error => report('mute', error)); }, 160);
  }
  function scene(mode) { if (disposed || !Object.hasOwn(SCORES, mode)) return false; desired = mode; if (enabled && !hidden()) choose(mode); return true; }
  function sound(id) {
    if (!ctx || !enabled || !unlocked || hidden() || ctx.state !== 'running' || disposed) return false;
    const now = ctx.currentTime, previous = eventTimes.get(id) ?? -10;
    if (now - previous < .07) return false; eventTimes.set(id, now);
    if (id === 'tap' || id === 'open') { note(sfx, id === 'open' ? 78 : 86, now, .13, .045, 'sine'); note(sfx, 98, now + .008, .08, .009); noise(sfx, now, .026, .022, 1700, 'highpass'); }
    else if (id === 'forge') { [50, 57, 62, 65, 69, 76].forEach((m, i) => note(sfx, m, now + i * .085, 1.6, .065, 'sine', (i - 2.5) * .15)); drum(sfx, now, .13, true); }
    else if (id === 'roll') { [0, .07, .16, .28, .43].forEach((at, i) => { noise(sfx, now + at, .045, .11 / (1 + i * .23), 1100 + i * 250, 'bandpass'); note(sfx, 56 + i * 3, now + at, .065, .025, 'triangle'); }); }
    else if (id === 'win') { [62, 65, 69, 74, 77, 81].forEach((m, i) => note(sfx, m, now + i * .12, 2.2, .06, 'sine', i % 2 ? .3 : -.3)); note(sfx, 50, now, 2.5, .12); }
    else if (id === 'hit') { drum(sfx, now, .24, true); noise(sfx, now, .28, .16, 900); note(sfx, 34, now + .02, .45, .10, 'triangle'); }
    else if (id === 'magic') { [74, 81, 86, 88, 93].forEach((m, i) => { note(sfx, m, now + i * .065, .8, .036, 'sine', (i % 3 - 1) * .5); }); noise(sfx, now, .6, .035, 2600, 'bandpass'); }
    else return false;
    return true;
  }
  function duck(value) { if (disposed) return; ducked = Boolean(value); if (ctx) { ramp(music.gain, ducked ? .20 : .66, ducked ? .18 : .8); ramp(wet.gain, ducked ? .055 : .16, .3); } }
  function visibility() {
    if (!ctx || disposed) return;
    if (hidden()) { ++serial; stopClock(); clearTimeout(muteTimer); master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(0, ctx.currentTime); void ctx.suspend().catch(error => report('hidden', error)); }
    else if (enabled && unlocked) void wake();
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility);
  function dispose() {
    if (disposed) return; disposed = true; ++serial; stopClock(); clearTimeout(muteTimer); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibility);
    if (!ctx) return; for (const bank of [...banks]) stopBank(bank); for (const source of transient) source.stop(); transient.clear(); if (ctx.state !== 'closed') void ctx.close().catch(error => report('close', error));
  }
  return { unlock, setEnabled, scene, sound, duck, dispose };
}
