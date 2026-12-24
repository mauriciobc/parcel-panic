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

function vibrateArray(v) {
  /* Patterns are built inside a vm context, so copy them into this realm
   * before assert.deepEqual; otherwise Node treats the arrays as unequal. */
  return Array.from(Array.isArray(v) ? v : [v]);
}

function assertSolidPulse(kind, v) {
  const arr = vibrateArray(v);
  assert.ok(arr.length >= 1, kind + ' should produce a vibrate pattern');
  assert.equal(arr.length % 2, 1, kind + ' must end on an on-pulse, not a trailing off-pause: ' + JSON.stringify(arr));
  for (let i = 0; i < arr.length; i++) {
    assert.equal(typeof arr[i], 'number', kind + ' vibrate entries must be milliseconds');
    assert.ok(arr[i] >= 15, kind + ' has a sub-15 ms PWM fragment at [' + i + ']: ' + JSON.stringify(arr));
    if (i % 2 === 0) {
      assert.ok(arr[i] >= 25 && arr[i] <= 120, kind + ' on-pulse must stay in the 25–120 ms range a phone motor can play: ' + JSON.stringify(arr));
    }
  }
}

test('haptics module plays named presets and records the last kind', () => {
  const m = loadModule();
  assert.equal(m.H.play('land'), true);
  assert.equal(m.H.lastKind, 'land');
  assert.deepEqual(vibrateArray(m.H.lastInput), [50]);
  assert.ok(m.vibes.length >= 1, 'vibrate should fire when the API exists');
  m.tick(80);
  assert.equal(m.H.play('perfect'), true);
  assert.equal(m.H.lastKind, 'perfect');
  assert.notDeepEqual(m.H.patterns.perfect, m.H.patterns.land);
  m.tick(80);
  assert.equal(m.H.play('holeBig'), true);
  assert.notEqual(m.H.lastInput, m.H.patterns.hole);
});

test('every pattern reaches navigator.vibrate as solid un-chopped pulses', () => {
  const expected = {
    ui: [25],
    drop: [35],
    land: [50],
    perfect: [35, 45, 70],
    hole: [45],
    holeBig: [65, 40, 50],
    bird: [45, 40, 40],
    success: [50, 50, 90],
    error: [80, 50, 80, 50, 110],
    gameover: [80, 50, 80, 50, 110],
    collapse: [100, 40, 100],
    blast: [120, 40, 100],
  };

  for (const withLib of [true, false]) {
    const m = loadModule({ withLib });
    const kinds = Object.keys(m.H.patterns);
    assert.ok(kinds.length >= 12, 'gameplay kinds should all be registered');
    for (const kind of kinds) {
      m.H.lastAtByKind = Object.create(null);
      m.H.plays = 0;
      m.H.strongUntil = -1e12;
      m.vibes.length = 0;
      assert.equal(m.H.play(kind), true, kind + ' should play');
      assert.equal(m.vibes.length, 1, kind + ' should call navigator.vibrate once');
      assertSolidPulse(kind, m.vibes[0]);
      if (expected[kind]) {
        assert.deepEqual(vibrateArray(m.vibes[0]), expected[kind], kind + ' vibrate array');
      }
    }
  }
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

test('rapid same-kind pulses are throttled; a different kind still plays', () => {
  const m = loadModule();
  assert.equal(m.H.play('hole'), true);
  assert.equal(m.H.play('hole'), false, 'second hole inside the gap is dropped');
  assert.equal(m.H.play('error'), true, 'error is a different kind and still plays');
});

test('a UI tap never swallows the drop or land that follows it', () => {
  const m = loadModule();
  assert.equal(m.H.play('ui'), true);
  assert.equal(m.H.play('drop'), true, 'drop must fire right after a UI tap');
  assert.deepEqual(vibrateArray(m.vibes.at(-1)), [35]);
  m.tick(50);
  assert.equal(m.H.play('ui'), true);
  assert.equal(m.H.play('land'), true, 'land must fire right after a UI tap');
  assert.deepEqual(vibrateArray(m.vibes.at(-1)), [50]);
  m.tick(50);
  assert.equal(m.H.play('drop'), true, 'drop is not blocked by the earlier land');
  assert.equal(m.H.play('land'), true, 'land is not blocked by the earlier drop');
});

test('play waits for a real activation when the browser exposes userActivation', () => {
  const m = loadModule();
  const ua = { hasBeenActive: false, isActive: false };
  m.sandbox.navigator.userActivation = ua;
  m.H.unlocked = false;
  assert.equal(m.H.play('ui'), false);
  assert.equal(m.H.lastResult, 'locked');
  assert.equal(m.vibes.length, 0);
  /* a touch pointerdown calls unlock() before Chrome counts any activation:
   * the browser's report decides, not our flag */
  m.H.unlock();
  assert.equal(m.H.play('ui'), false, 'unlock alone must not send a call Chrome would refuse');
  assert.equal(m.vibes.length, 0);
  ua.hasBeenActive = true; // the tap was released
  m.tick(80);
  assert.equal(m.H.play('ui'), true);
  assert.equal(m.H.lastResult, 'sent');
  assert.equal(m.vibes.length, 1);
});

test('play reports what the browser said: sent, blocked or unsupported', () => {
  const m = loadModule();
  assert.equal(m.H.play('test'), true);
  assert.equal(m.H.lastResult, 'sent');
  m.sandbox.navigator.vibrate = p => { m.vibes.push(p); return false; }; // Chrome refusing
  m.H.strongUntil = -1e12; m.H.lastAtByKind = Object.create(null);
  assert.equal(m.H.play('test'), false);
  assert.equal(m.H.lastResult, 'blocked');
  const bare = loadModule({ noVibrate: true, withLib: false });
  assert.equal(bare.H.play('test'), false);
  assert.equal(bare.H.lastResult, 'unsupported');
  const ios = loadModule({ noVibrate: true, withLib: true });
  assert.equal(ios.H.play('test'), true, 'iOS goes through the web-haptics switch');
  assert.equal(ios.H.lastResult, 'sent');
});

test('Android gets navigator.vibrate directly, even with the library loaded', () => {
  const m = loadModule({ withLib: true });
  let triggered = 0;
  m.H._engine = { trigger() { triggered++; return null; }, cancel() {} };
  assert.equal(m.H.play('land'), true);
  assert.equal(triggered, 0, 'the library is only the iOS path');
  assert.deepEqual(vibrateArray(m.vibes.at(-1)), [50]);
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

test('switching HAPTICS on says what the test buzz found, and off hides it', () => {
  const g = makeGame({ seed: 1 });
  g.api.start();
  const hint = g.els.setHapticsHint;
  g.els.setHaptics.dispatch('change', { target: { checked: false } });
  assert.equal(hint.hidden, true);
  g.els.setHaptics.dispatch('change', { target: { checked: true } });
  assert.equal(g.sandbox.HAPTICS.lastKind, 'test');
  assert.equal(hint.hidden, false);
  assert.match(hint.textContent, /silent/i, 'a sent buzz names silent mode, the usual reason a phone stays still');
  g.els.setHaptics.dispatch('change', { target: { checked: false } });
  assert.equal(hint.hidden, true);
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

  g.advanceClock(200); // PERFECT plays for 150 ms and a small bump waits for it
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

test('a small bump never cuts a big moment short, and works again once it ends', () => {
  const m = loadModule();
  assert.equal(m.H.play('perfect'), true);
  m.tick(40);
  assert.equal(m.H.play('hole'), false, 'a pothole must not replace PERFECT');
  assert.equal(m.H.play('collapse'), true, 'another big moment may');
  m.tick(300);
  assert.equal(m.H.play('hole'), true);
});

test('Android shows the touch-feedback note under START once per phone', () => {
  const android = { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) Chrome/159', language: 'en-US', languages: ['en-US'] };
  const g = makeGame({ seed: 2, navigator: android });
  assert.equal(g.els.hapticNote.hidden, false, 'shown on the title on Android');
  assert.match(g.I18N.t('title.hapticNote'), /touch feedback/);
  g.api.start();
  assert.equal(g.els.hapticNote.hidden, true, 'starting a ride counts as seen');
  assert.equal(g.store.get('parcelpanic.hapticNote'), '1');

  const again = makeGame({ seed: 2, navigator: android, storage: { 'parcelpanic.hapticNote': '1' } });
  assert.equal(again.els.hapticNote.hidden, true, 'it does not come back');

  const ok = makeGame({ seed: 2, navigator: android });
  ok.els.hapticNoteOk.dispatch('click', {});
  assert.equal(ok.els.hapticNote.hidden, true, 'OK closes it');

  const desktop = makeGame({ seed: 2 });
  assert.equal(desktop.els.hapticNote.hidden, true, 'not on a non-Android browser');
});
