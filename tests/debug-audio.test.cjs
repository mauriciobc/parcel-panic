/* Debug panel, crackle-proof music scheduling and audio automation rate. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { makeGame } = require('./harness.cjs');

/* a Web Audio stand-in that records what the game schedules */
function fakeAudio() {
  const rec = { opts: null, starts: [], targets: 0 };
  const param = v => ({
    value: v,
    setTargetAtTime() { rec.targets++; }, setValueAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
  });
  const node = extra => Object.assign({ connect() {}, disconnect() {} }, extra);
  class FakeAC {
    constructor(opts) { rec.opts = opts; rec.ctx = this; this.currentTime = 0; this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.baseLatency = 0.02; }
    createGain() { return node({ gain: param(1) }); }
    createDynamicsCompressor() { return node({ threshold: param(0), knee: param(0), ratio: param(0), attack: param(0), release: param(0) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440), start: t => rec.starts.push(t), stop() {} }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1) }); }
    createDelay() { return node({ delayTime: param(0) }); }
    createBuffer(ch, len) { return { duration: len / 48000, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return node({ buffer: null, start: t => rec.starts.push(t), stop() {} }); }
    resume() { return Promise.resolve(); }
  }
  return { FakeAC, rec };
}

function gameWithAudio() {
  const g = makeGame({ seed: 3 });
  const { FakeAC, rec } = fakeAudio();
  g.sandbox.AudioContext = FakeAC;
  g.T.AUDIO.init();
  return { g, rec };
}

test('the audio context asks for a balanced output buffer', () => {
  const { g, rec } = gameWithAudio();
  assert.ok(g.T.AUDIO.ctx, 'audio starts with the stand-in');
  assert.equal(rec.opts && rec.opts.latencyHint, 'balanced');
});

test('the engine hum is not re-automated every frame', () => {
  const { g, rec } = gameWithAudio();
  const A = g.T.AUDIO;
  rec.targets = 0;
  for (let i = 0; i < 30; i++) { rec.ctx.currentTime = i / 60; A.engine(0.5, true); } // half a second at 60 fps
  assert.ok(rec.targets <= 14, 'at most ~6 glides of 2 params in 0.5 s, got ' + rec.targets);
  assert.ok(rec.targets >= 2, 'the first call still sets the hum');
  const before = rec.targets;
  rec.ctx.currentTime += 0.001; A.engine(1, true);  // a real change goes through at once
  assert.ok(rec.targets > before);
});

test('after a long frame the music drops the missed notes instead of bursting them', () => {
  const { g, rec } = gameWithAudio();
  const M = g.T.MUSIC;
  M.start();
  rec.ctx.currentTime = 0.1; M.tick(0.5, true);
  assert.equal(M.stalls, 0);
  rec.ctx.currentTime = 1.1; // a 0.6-second stall on the main thread
  rec.starts.length = 0;
  M.tick(0.5, true);
  assert.equal(M.stalls, 1);
  assert.ok(M.dropped > 0);
  let late = rec.starts.filter(t => t < rec.ctx.currentTime - 1e-9);
  assert.equal(late.length, 0, 'no note starts in the past: ' + late.length);
  assert.ok(rec.starts.length > 0, 'the groove carries on from now');

  /* a pause (menu open, no ticks) also drops the gap, but is not a slow frame */
  rec.ctx.currentTime = 9;
  rec.starts.length = 0;
  M.tick(0.5, true);
  assert.equal(M.stalls, 1, 'a long gap is a pause, not counted as a stall');
  late = rec.starts.filter(t => t < rec.ctx.currentTime - 1e-9);
  assert.equal(late.length, 0, 'no burst on resume either');
});

test('a phone that dropped to low quality starts there next time', () => {
  const R3D = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const init = R3D.slice(R3D.indexOf('  function init() {'), R3D.indexOf('    scene = new THREE.Scene();'));
  assert.match(init, /rememberedLow\(\)[^\n]*lowMode = true[^\n]*shadowMap\.enabled = false/, 'init starts low, before any material compiles');
  const auto = R3D.slice(R3D.indexOf('  function autoQuality() {'), R3D.indexOf('  /* ------------------------- rig animation'));
  assert.match(auto, /lowMode = true; resize\(\); rememberLow\(true\)/, 'the downgrade is remembered');
  const force = R3D.slice(R3D.indexOf('function forceQuality()'), R3D.indexOf('function streetReady()'));
  assert.match(force, /rememberLow\(false\)/, 'forcing quality forgets it');
});

test('the debug panel reports vibration, raw buzz, audio and frames', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'debug.js'), 'utf8');
  const els = [];
  const mk = tag => ({ tag, style: {}, children: [], textContent: '', listeners: {},
    setAttribute() {}, appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    removeChild(c) { this.children = this.children.filter(x => x !== c); },
    addEventListener(t, f) { this.listeners[t] = f; } });
  const vibes = [];
  const sandbox = {
    document: { readyState: 'complete', body: mk('body'), visibilityState: 'visible',
      createElement: t => { const e = mk(t); els.push(e); return e; }, getElementById: () => null, addEventListener() {} },
    navigator: { userAgent: 'test', vibrate: p => { vibes.push(p); return true; }, userActivation: { hasBeenActive: true, isActive: false } },
    performance: { now: () => 1000 }, location: { search: '' }, isSecureContext: true,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setInterval: () => 1, clearInterval() {},
    HAPTICS: { enabled: true, plays: 2, skipped: 1, lastResult: 'sent', log: [{ t: 500, kind: 'land', result: 'sent [50]', act: 'had' }] },
  };
  sandbox.window = sandbox; sandbox.top = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'debug.js' });
  const D = sandbox.DEBUG;
  D.show(true);
  assert.ok(D.el, 'panel mounted');
  const buzz = els.find(e => e.tag === 'button' && /VIBRATE/.test(e.textContent));
  buzz.listeners.click();
  assert.deepEqual(vibes, [500], 'the raw button calls navigator.vibrate(500) itself');
  const text = D.text();
  assert.match(text, /vibrate API: yes/);
  assert.match(text, /activation: had/);
  assert.match(text, /raw vibrate\(500\) -> true/);
  assert.match(text, /land: sent \[50\]/);
  assert.match(text, /in iframe: no/);
  D.show(false);
  assert.equal(D.el, null);
});
