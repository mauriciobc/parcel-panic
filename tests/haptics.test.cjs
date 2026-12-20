/* Haptics module: toggle, persistence, event presets, silent fallbacks. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { makeGame } = require('./harness.cjs');

const LIB = fs.readFileSync(path.join(__dirname, '..', 'src', 'vendor', 'web-haptics.js'), 'utf8');
const MOD = fs.readFileSync(path.join(__dirname, '..', 'src', 'haptics.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const LICENSE = fs.readFileSync(path.join(__dirname, '..', 'src', 'vendor', 'web-haptics.LICENSE'), 'utf8');

function loadModule(opts) {
  const o = opts || {};
  const vibes = [];
  const sandbox = {
    console,
    performance: { now: () => sandbox._t },
    _t: 0,
    navigator: o.noVibrate ? {} : { vibrate: p => { vibes.push(p); return true; } },
    document: {
      body: { appendChild() {}, children: [] },
      createElement: () => ({
        style: {}, children: [],
        setAttribute() {}, appendChild(c) { this.children.push(c); return c; },
        click() { this._clicks = (this._clicks || 0) + 1; },
        remove() {}, querySelector: () => ({ style: {} }),
      }),
    },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  if (o.withLib !== false) vm.runInContext(LIB, ctx, { filename: 'web-haptics.js' });
  vm.runInContext(MOD, ctx, { filename: 'haptics.js' });
  return { H: sandbox.HAPTICS, sandbox, vibes, tick(ms) { sandbox._t += ms; } };
}

function crate(type) { return { type: type || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }; }
function calm(g) { return () => { g.G.noHoles = true; g.G.noSlopes = true; g.G.angle = 0; g.G.omega = 0; }; }

test('vendored web-haptics is a local classic script with MIT attribution', () => {
  assert.match(HTML, /vendor\/web-haptics\.js/);
  assert.match(HTML, /src="haptics\.js"/);
  assert.match(HTML, /id="setHaptics"/);
  assert.match(LICENSE, /MIT License/);
  assert.match(LICENSE, /Lochie Axon/);
  assert.doesNotMatch(HTML, /cdn\.|unpkg\.|jsdelivr/);
});

test('haptics module plays named presets and records the last kind', () => {
  const m = loadModule();
  assert.equal(m.H.play('land'), true);
  assert.equal(m.H.lastKind, 'land');
  assert.equal(m.H.lastInput, 'medium');
  assert.ok(m.vibes.length >= 1, 'vibrate should fire when the API exists');
  m.tick(80);
  assert.equal(m.H.play('perfect'), true);
  assert.equal(m.H.lastKind, 'perfect');
  assert.notDeepEqual(m.H.patterns.perfect, m.H.patterns.land);
  m.tick(80);
  assert.equal(m.H.play('holeBig'), true);
  assert.notEqual(m.H.lastInput, m.H.patterns.hole);
});

test('disabled haptics skip playback and cancel vibration', () => {
  const m = loadModule();
  m.H.setEnabled(false);
  assert.equal(m.H.enabled, false);
  assert.equal(m.H.play('success'), false);
  assert.equal(m.vibes.at(-1), 0);
  m.H.setEnabled(true);
  m.tick(80);
  assert.equal(m.H.play('ui'), true);
});

test('rapid low-priority pulses are throttled; error still cuts through', () => {
  const m = loadModule();
  assert.equal(m.H.play('hole'), true);
  assert.equal(m.H.play('hole'), false, 'second hole inside the gap is dropped');
  assert.equal(m.H.play('error'), true, 'error has higher priority');
});

test('play waits for a user gesture when the browser exposes userActivation', () => {
  const m = loadModule();
  m.sandbox.navigator.userActivation = { hasBeenActive: false, isActive: false };
  m.H.unlocked = false;
  assert.equal(m.H.play('ui'), false);
  assert.equal(m.vibes.length, 0);
  m.H.unlock();
  assert.equal(m.H.play('ui'), true);
});

test('unsupported browsers and missing libraries never throw', () => {
  const bare = loadModule({ noVibrate: true, withLib: false });
  assert.doesNotThrow(() => bare.H.play('gameover'));
  assert.equal(bare.H.play('ui'), false);

  const ios = loadModule({ noVibrate: true, withLib: true });
  assert.doesNotThrow(() => {
    ios.H.play('success');
    ios.H.play('error');
    ios.H.cancel();
  });
});

test('HAPTICS toggle persists with the other settings', () => {
  const g = makeGame({ seed: 1 });
  g.api.start();
  g.els.setHaptics.dispatch('change', { target: { checked: false } });
  assert.equal(g.T.SETTINGS.haptics, false);
  const saved = JSON.parse(g.store.get('parcelpanic.settings'));
  assert.equal(saved.haptics, false);

  const g2 = makeGame({ seed: 1, storage: { 'parcelpanic.settings': g.store.get('parcelpanic.settings') } });
  assert.equal(g2.T.SETTINGS.haptics, false);
  assert.equal(g2.sandbox.HAPTICS.enabled, false);

  g2.els.setHaptics.dispatch('change', { target: { checked: true } });
  assert.equal(g2.T.SETTINGS.haptics, true);
  assert.equal(JSON.parse(g2.store.get('parcelpanic.settings')).haptics, true);
});

test('gameplay events fire distinct haptic kinds', () => {
  const g = makeGame({ seed: 2 });
  g.api.start();
  g.step(1.2, calm(g));
  const H = g.sandbox.HAPTICS;
  H.lastKind = '';
  g.T.drop();
  assert.equal(H.lastKind, 'drop');

  g.advanceClock(80);
  const G = g.G, T = g.T;
  G.rival.cashed = true; G.rival.count = 1000;
  G.debris.length = 0;
  G.stack = Array.from({ length: 4 }, () => crate());
  G.angle = 0; G.omega = 0;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX(), y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
  g.step(1 / 60, calm(g));
  assert.equal(H.lastKind, 'perfect');

  g.advanceClock(100);
  g.T.hitHole({ big: false });
  assert.equal(H.lastKind, 'hole');
  g.advanceClock(100);
  g.T.hitHole({ big: true });
  assert.equal(H.lastKind, 'holeBig');

  g.advanceClock(100);
  g.T.gameOver('TEST');
  assert.equal(H.lastKind, 'gameover');
});

test('turning haptics off stops gameplay pulses', () => {
  const g = makeGame({ seed: 3 });
  g.api.start();
  g.els.setHaptics.dispatch('change', { target: { checked: false } });
  const H = g.sandbox.HAPTICS;
  const before = H.plays;
  g.T.hitHole({ big: true });
  g.T.gameOver('TEST');
  assert.equal(H.plays, before);
});

test('the Node harness stays quiet when vibration is missing', () => {
  const g = makeGame({ seed: 4, noVibrate: true });
  assert.doesNotThrow(() => {
    g.api.start();
    g.T.hitHole({ big: true });
    g.T.gameOver('TEST');
  });
});
