/* Danger you can feel without the meter (improvement_plan 3.1, 3.2, 3.3, 3.5):
 * tilt creak, one warning tick, music muffle, and top-crate anticipation.
 * Run: node tests/danger-feel.test.cjs */
const assert = require('node:assert/strict');
const { makeGame } = require('./harness.cjs');
const { loadR3D } = require('./render3d-harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}

/* A WebAudio stand-in that names params by creation order, so the test can
 * tell the creak voice and the music lowpass apart from the engine and buses. */
function audioProbe() {
  const rec = { oscs: [], filters: [], gains: [], calls: [] };
  const param = (name, owner) => ({
    value: 0,
    setTargetAtTime(v, t, tau) { rec.calls.push({ name, owner, v, t, tau }); this.value = v; },
    setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
  });
  const node = extra => Object.assign({ connect() {}, disconnect() {} }, extra);
  class FakeAC {
    constructor() { rec.ctx = this; this.currentTime = 0; this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.baseLatency = 0.01; }
    createGain() { const n = node({ gain: param('gain', 'gain#' + rec.gains.length) }); rec.gains.push(n); return n; }
    createDynamicsCompressor() { return node({ threshold: param('threshold'), knee: param('knee'), ratio: param('ratio'), attack: param('attack'), release: param('release') }); }
    createOscillator() { const n = node({ type: 'sine', frequency: param('frequency', 'osc#' + rec.oscs.length), start() {}, stop() {} }); rec.oscs.push(n); return n; }
    createBiquadFilter() { const n = node({ type: 'lowpass', frequency: param('frequency', 'filter#' + rec.filters.length), Q: param('Q') }); rec.filters.push(n); return n; }
    createDelay() { return node({ delayTime: param('delayTime') }); }
    createBuffer() { return { duration: 1, getChannelData: () => new Float32Array(48000) }; }
    createBufferSource() { return node({ buffer: null, start() {}, stop() {} }); }
    resume() { return Promise.resolve(); }
  }
  return { FakeAC, rec };
}

function withAudio(seed) {
  const g = makeGame({ seed: seed || 5 });
  const { FakeAC, rec } = audioProbe();
  g.sandbox.AudioContext = FakeAC;
  g.T.AUDIO.init();
  g.T.MUSIC.start();
  return { g, rec, A: g.T.AUDIO };
}
/* the fake audio clock has to advance with the frame for throttled glides */
function stepA(env, sec, onTick) {
  const n = Math.round(sec * 60);
  for (let i = 0; i < n; i++) {
    env.rec.ctx.currentTime += 1 / 60;
    env.g.step(1 / 60, onTick);
  }
}

/* hold the tower at a fixed angle while the presentation runs */
function pin(g, angle) {
  return () => {
    g.G.noHoles = true; g.G.noSlopes = true;
    g.G.incoming = 9; g.G.parcel = null; g.G.detachCd = 99;
    g.G.angle = angle; g.G.omega = 0;
  };
}
const crate = t => ({ type: t || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });

test('3.1 tilt creak starts at 70% of the fall angle, rising in pitch and volume', () => {
  const env = withAudio();
  const { g, rec, A } = env;
  g.api.start();
  stepA(env, 0.1, pin(g, 0.10));          // danger 0.33
  assert.equal(A.creakGain.gain.value, 0, 'silent at a third');
  stepA(env, 0.3, pin(g, 0.20));          // danger 0.67
  assert.ok(A.creakGain.gain.value < 0.001, 'still silent below 70%: ' + A.creakGain.gain.value);
  stepA(env, 0.3, pin(g, 0.22));          // danger 0.73
  const low = { g: A.creakGain.gain.value, f: A.creakOsc.frequency.value, filt: A.creakFilter.frequency.value };
  assert.ok(low.g > 0.005 && low.g < 0.06, 'soft at the start: ' + low.g);
  stepA(env, 0.3, pin(g, 0.24));          // danger 0.80
  const mid = { g: A.creakGain.gain.value, f: A.creakOsc.frequency.value, filt: A.creakFilter.frequency.value };
  stepA(env, 0.3, pin(g, 0.285));         // danger 0.95
  const high = { g: A.creakGain.gain.value, f: A.creakOsc.frequency.value, filt: A.creakFilter.frequency.value };
  assert.ok(mid.g > low.g * 1.5 && high.g > mid.g, 'volume climbs: ' + [low.g, mid.g, high.g]);
  assert.ok(mid.f > low.f && high.f > mid.f, 'pitch climbs: ' + [low.f, mid.f, high.f]);
  assert.ok(high.filt > low.filt, 'the resonant groan opens up: ' + [low.filt, high.filt]);
  assert.ok(rec.oscs[2].frequency.value === high.f, 'creak oscillator owns the glide');
  stepA(env, 0.3, pin(g, 0));             // recovery
  assert.ok(A.creakGain.gain.value < 0.001, 'creak clears on recovery: ' + A.creakGain.gain.value);
  const release = rec.calls.filter(c => c.owner === 'gain#6' && c.v === 0).at(-1);
  assert.ok(release && release.tau <= 0.05, 'fast release: ' + JSON.stringify(release));
});

test('3.1 creak respects mute, sfx volume, pause and game over', () => {
  const env = withAudio();
  const { g, A } = env;
  g.api.start();
  stepA(env, 0.3, pin(g, 0.27));
  assert.ok(A.creakGain.gain.value > 0);
  g.T.openMenu();
  assert.equal(A.creakGain.gain.value, 0, 'paused: silent');
  g.T.closeMenu();
  stepA(env, 0.3, pin(g, 0.27));
  assert.ok(A.creakGain.gain.value > 0);
  g.T.gameOver('TEST');
  assert.equal(A.creakGain.gain.value, 0, 'game over: silent');
});

test('3.2 one danger tick at 0.72, no continuous buzz, re-arm below 0.6', () => {
  const g = makeGame({ seed: 6 });
  g.api.start();
  const H = g.sandbox.HAPTICS;
  H.lastKind = '';
  const vibes0 = g.vibes.length;
  g.step(0.2, pin(g, 0.18));              // 0.60 of fall angle
  assert.equal(H.lastKind, '', 'nothing below the threshold');
  g.step(0.2, pin(g, 0.22));              // 0.733: crosses 0.72
  assert.equal(H.lastKind, 'danger');
  assert.equal(g.vibes.length, vibes0 + 1, 'exactly one tick');
  g.advanceClock(1000);
  g.step(1.0, pin(g, 0.26));              // stays near the brink for a whole second
  assert.equal(g.vibes.length, vibes0 + 1, 'never buzzes continuously');
  g.step(0.1, pin(g, 0.19));              // 0.633: still above re-arm
  assert.equal(g.vibes.length, vibes0 + 1);
  g.step(0.1, pin(g, 0.12));              // 0.40: re-arm (and back from 0.87: a CLOSE CALL, loop M2, buzzes once)
  assert.equal(g.vibes.length, vibes0 + 2, 'the CLOSE CALL buzz, not a danger tick');
  assert.equal(H.lastKind, 'perfect');
  g.advanceClock(1000);
  g.step(0.1, pin(g, 0.23));              // crosses again
  assert.equal(g.vibes.length, vibes0 + 3, 'one fresh tick on the next approach');
  assert.equal(H.lastKind, 'danger');
  assert.equal(g.T.DANGER.tick, 0.72);
  assert.equal(g.T.DANGER.rearm, 0.6);
  g.els.setHaptics.dispatch('change', { target: { checked: false } });
  const off = g.vibes.length;
  g.step(0.1, pin(g, 0.10));
  g.advanceClock(1000);
  g.step(0.1, pin(g, 0.24));
  assert.equal(g.vibes.length, off, 'off switch silences the danger tick');
});

test('3.3 music muffles as danger rises and clears within half a second of recovery', () => {
  const env = withAudio();
  const { g, rec, A } = env;
  g.api.start();
  const filt = rec.filters[0].frequency;
  const musicGainNode = g.T.MUSIC.gain;
  const mgain = musicGainNode.gain;
  stepA(env, 0.2, pin(g, 0.10));
  const open = filt.value;
  assert.ok(open >= 13000, 'open when safe: ' + open);
  stepA(env, 0.3, pin(g, 0.285));
  const muff = filt.value;
  assert.ok(muff < open * 0.3, 'muffled at the brink: ' + muff);
  assert.ok(mgain.value < 0.3, 'music ducks too: ' + mgain.value);
  stepA(env, 0.3, pin(g, 0));             // recover
  const releaseFilter = rec.calls.filter(c => c.owner === 'filter#0').at(-1);
  const gainOwner = 'gain#' + rec.gains.indexOf(musicGainNode);
  const releaseGain = rec.calls.filter(c => c.owner === gainOwner && c.v > 0.3 && c.t > 0.5)[0];
  /* setTargetAtTime reaches >99% in 5 time constants */
  assert.ok(releaseFilter.tau * 5 < 0.5, 'filter clears in <0.5 s: ' + releaseFilter.tau * 5);
  assert.ok(releaseGain.tau * 5 < 0.5, 'music level clears in <0.5 s: ' + releaseGain.tau * 5);
  assert.ok(filt.value > 13000, 'filter open again: ' + filt.value);
  assert.ok(mgain.value > 0.3, 'music level back: ' + mgain.value);
  assert.ok(A.musicFilter === rec.filters[0], 'lowpass sits on the music path only');
});

test('danger presentation never alters the deterministic physics state', () => {
  const g = makeGame({ seed: 11 });
  g.api.start();
  g.G.angle = 0.24; g.G.omega = 0.3;
  const before = { angle: g.G.angle, omega: g.G.omega, stack: g.G.stack.length, score: g.api.state().score, t: g.G.t };
  g.T.updateDanger();
  assert.equal(g.G.angle, before.angle);
  assert.equal(g.G.omega, before.omega);
  assert.equal(g.G.stack.length, before.stack);
  assert.equal(g.api.state().score, before.score);
  assert.equal(g.G.t, before.t);
  assert.ok(Math.abs(g.api.state().danger - 0.8) < 1e-3, 'exposes the normalized danger ratio');
});

test('3.5 the top crate slides and lifts an edge just before falling, inside the shared bend', () => {
  const T = makeGame().sandbox.TERRAIN;
  const r = loadR3D();
  r.rig();
  const sim = {
    stack: [crate(), crate(), crate()], angle: 0.18, omega: 0, swingPhase: 0, t: 1,
    danger: 0.6, running: true, settings: { motion: true, flash: true },
    view: { VW: 390, VH: 844, S: 1 },
    route: { phase: 'ride' }, parcel: null, camOff: 0, closeOut: 0,
    perfectRadius: () => 12, goodRadius: 25, supportRadius: 35,
  };
  r.setSim(sim);
  r.updateDisp(5);
  r.syncStack(1);
  const h = r.stackMapY(2.5 * 50), topH = r.stackMapY(3.5 * 50);
  const pure = a => T.bend(a, 0, 0, h, true, 0.30, 0);       // no top-crate tip
  const withTip = a => T.bend(a, 0, 0, h, true, 0.30, topH); // aimX() uses this

  /* below 0.55 danger no extra hinge cue beyond the continuous bend */
  assert.ok(Math.abs(withTip(0.16).x - pure(0.16).x) < 1e-9, 'no hinge before 0.55');
  /* past 0.55, the top slides toward the fall and tilts its trailing edge up;
   * the hinge is the loudest cue: ~20 px / ~0.22 rad at the fall angle */
  const t60 = withTip(0.18), t90 = withTip(0.27);
  assert.ok(t60.x - pure(0.18).x > 0.1, 'hinge starts at 0.55');
  assert.ok(t90.x - pure(0.27).x > 8 && t90.x - pure(0.27).x > t60.x - pure(0.18).x,
    'top slides further as the fall nears');
  assert.ok(t90.rot - pure(0.27).rot > 0.1 && t90.rot - pure(0.27).rot > t60.rot - pure(0.18).rot,
    'trailing edge lifts more as the fall nears');

  sim.angle = 0.27; r.syncStack(1);
  const drawn = r.stackProbe();
  const b = withTip(0.27);
  assert.ok(Math.abs(drawn[2].x - ((b.x) * Math.cos(0.27) + h * Math.sin(0.27))) < 1e-6,
    'drawn top centre agrees with the shared bend / aimX()');
  assert.ok(Math.abs(drawn[2].rot + (0.27 + b.rot)) < 1e-6, 'drawn top tilt agrees with the shared bend');
  const below = T.bend(0.27, 0, 0, r.stackMapY(1.5 * 50), true, 0.30, topH);
  assert.ok(Math.abs(below.x - T.bend(0.27, 0, 0, r.stackMapY(1.5 * 50), true, 0.30, 0).x) < 1e-9,
    'lower crates stay on the continuous bend, no tip');
  assert.strictEqual(sim.stack[2].offset, 0, 'the slide never touches the simulated offset');
  assert.strictEqual(sim.angle, 0.27, 'the slide never touches the simulated angle');

  /* mirror: falling left slides left and lifts the right edge */
  const l = T.bend(-0.27, 0, 0, h, true, 0.30, topH);
  assert.ok(l.x < 0 && l.rot < 0, 'mirrors on the other side');

  /* reduced motion suppresses the animated base bend but keeps the hinge
   * slip/rotation: it is a gameplay rule (aim + support), not a flourish */
  sim.settings.motion = false; r.syncStack(1);
  const still = r.stackProbe();
  const slip = T.bend(0.27, 0, 0, h, false, 0.30, topH);
  assert.ok(slip.slipX > 15 && slip.slipRot > 0.2, 'hinge slip stays with motion off');
  assert.ok(Math.abs(still[2].rot + 0.27 + slip.slipRot) < 1e-9 && Math.abs(still[2].x - (slip.slipX * Math.cos(0.27) + h * Math.sin(0.27))) < 1e-9,
    'reduced motion keeps only the hinge cue');
});

console.log(pass + ' passed');
