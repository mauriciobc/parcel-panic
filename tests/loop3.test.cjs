/* Loop 3: crack rule as a state, balloon worth 30. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
function crate(type, extra) { return Object.assign({ type, value: { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 }[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra || {}); }
function setup(n) {
  const g = makeGame({ seed: 3 }); g.api.start(); g.step(1.2);
  g.G.stack = Array.from({ length: n }, () => crate('standard'));
  g.G.angle = 0; g.G.omega = 0; g.G.bumpTimer = 99; g.G.bumpWarn = 0;
  return g;
}
/* land a crate at `share` of half width from the drawn centre */
function landAt(g, type, share) {
  const T = g.T, G = g.G;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX() + share * T.PARCEL_W / 2, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type, value: crate(type).value, kind: 'falling', frozen: false });
  g.step(1 / 60);
  return G.stack[G.stack.length - 1];
}

test('balloon is worth 30 in the sim and on the 3D value tag', () => {
  const g = setup(1);
  assert.strictEqual(g.T.TYPES.balloon.value, 30);
  const r3 = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/balloon:\s*\{ value: 30,/.test(r3));
});

test('fragile cracks on landing past 50% of half width, not under', () => {
  let g = setup(3);
  let c = landAt(g, 'fragile', 0.45);
  assert.ok(!c.cracked, 'clean at 45%');
  g = setup(3);
  c = landAt(g, 'fragile', 0.6);
  assert.strictEqual(c.type, 'fragile');
  assert.ok(c.cracked, 'cracked at 60%');
  assert.ok(g.popups().some(p => p.startsWith('CRACKED!')));
});

test('other types crack on landing only on the edge (> 85%)', () => {
  for (const t of ['standard', 'icecream', 'balloon', 'explosive']) {
    let g = setup(3);
    assert.ok(!landAt(g, t, 0.75).cracked, t + ' clean at 75%');
    g = setup(3);
    const c = landAt(g, t, 0.95);
    assert.strictEqual(c.type, t);
    assert.ok(c.cracked, t + ' cracked at 95%');
  }
});

test('an insulated fragile never cracks (landing next to ice)', () => {
  const g = setup(0);
  g.G.stack = [crate('icecream', { frozen: true }), crate('icecream', { frozen: true })];
  const c = landAt(g, 'fragile', 0.7);
  assert.ok(c.insulated, 'insulated by the ice below');
  assert.ok(!c.cracked);
});

function holdAngle(g, a, sec) {
  g.step(sec, () => { g.G.angle = a; g.G.omega = 0; });
}
test('tilt: top fragile cracks past 65% of the fall angle and stays on; falls only at the common limit', () => {
  const g = setup(4);
  g.G.stack.push(crate('fragile'));
  const TH = g.T.THFALL;
  holdAngle(g, TH * 0.6, 0.2);
  assert.ok(!g.G.stack[4].cracked);
  holdAngle(g, TH * 0.7, 0.2);
  assert.strictEqual(g.G.stack.length, 5, 'still on the tower');
  assert.ok(g.G.stack[4].cracked, 'cracked at 70%');
  holdAngle(g, TH * 0.98, 0.2);
  assert.strictEqual(g.G.stack.length, 5, 'fragile no longer falls early');
  holdAngle(g, TH * 1.05, 0.05);
  assert.strictEqual(g.G.stack.length, 4, 'falls past the common limit');
});

test('tilt: standard, ice cream and balloon crack past 90% of their fall angle as a warning; explosive never', () => {
  for (const t of ['standard', 'icecream', 'balloon', 'explosive']) {
    const g = setup(4);
    g.G.stack.push(crate(t));
    const th = t === 'balloon' ? g.T.THFALL * 0.85 : g.T.THFALL;
    holdAngle(g, th * 0.85, 0.2);
    assert.ok(!g.G.stack[4].cracked, t + ' clean at 85%');
    holdAngle(g, th * 0.95, 0.2);
    assert.strictEqual(g.G.stack.length, 5, t + ' still on the tower');
    assert.strictEqual(!!g.G.stack[4].cracked, t !== 'explosive', t + ' crack at 95%');
  }
});

test('tilt with real motion: a standard top crate cracks on the way, then falls', () => {
  const g = setup(4);
  g.G.stack.push(crate('standard'));
  g.G.angle = 0.2; g.G.omega = 0.3;
  let crackedBefore = false;
  g.step(3, () => { if (g.G.stack.length === 5 && g.G.stack[4].cracked) crackedBefore = true; });
  assert.ok(crackedBefore, 'cracked before it fell');
});

test('an explosive that tips off with real motion still blows the tower (no tilt dud)', () => {
  for (const w of [0.3, 1, 2]) {
    const g = setup(4);
    g.G.stack.push(crate('explosive'));
    g.G.angle = 0.2; g.G.omega = w;
    let fell = false;
    g.step(3, () => { if (!fell && g.G.stack.length < 5) fell = true; });
    assert.ok(fell, 'tipped off at omega ' + w);
    assert.strictEqual(g.G.over, true, 'run over at omega ' + w);
    assert.ok(!g.popups().includes('DUD!'));
  }
});

test('a crate cracks once only: no second penalty while it stays tilted', () => {
  const g = setup(4);
  g.G.stack.push(crate('fragile', { banked: 40 }));
  const TH = g.T.THFALL;
  holdAngle(g, TH * 0.7, 0.1);
  assert.ok(g.G.stack[4].cracked);
  assert.strictEqual(g.G.stack[4].banked, 20);
  let seen = 0;
  g.step(1, () => {
    g.G.angle = TH * (0.68 + 0.07 * Math.random()); g.G.omega = 0;
    seen = Math.max(seen, g.popups().filter(p => p.startsWith('CRACKED')).length);
  });
  assert.strictEqual(g.G.stack[4].banked, 20, 'no second penalty while held in the band');
  assert.strictEqual(seen, 1, 'one CRACKED popup only');
});

test('cracking takes back half the crate\'s landing points', () => {
  // through a real landing crack
  let g = setup(3);
  const b0 = g.G.bonus;
  const c = landAt(g, 'fragile', 0.6);
  assert.ok(c.cracked);
  const gross = c.banked * 2; // banked keeps the half that remains
  assert.ok(gross > 0);
  assert.strictEqual(g.G.bonus - b0, gross / 2, 'net gain is half the landing points');
  assert.ok(g.popups().some(p => p === 'CRACKED! -' + gross / 2));
  // through a tilt crack on a crate already on the tower
  g = setup(4);
  g.G.stack.push(crate('fragile', { banked: 40 }));
  holdAngle(g, g.T.THFALL * 0.7, 0.1);
  assert.strictEqual(g.G.stack[4].banked, 20);
  assert.ok(g.popups().includes('CRACKED! -20'));
});

test('a cracked explosive does not explode when it falls', () => {
  const g = setup(4);
  g.G.stack.push(crate('explosive', { cracked: true }));
  g.T.detachTop('test');
  assert.strictEqual(g.G.over, false);
  assert.strictEqual(g.G.stack.length, 4);
  assert.ok(g.popups().includes('DUD!'));
});

test('a dud next to ice is never DEFUSED or RE-ARMED', () => {
  const g = setup(0);
  g.G.stack = [crate('icecream', { frozen: true }), crate('explosive', { cracked: true })];
  g.T.syncSynergy && g.T.syncSynergy();
  landAt(g, 'standard', 0);
  assert.ok(!g.G.stack[1].defused);
  assert.ok(!g.popups().includes('DEFUSED'));
});

test('crateWorth: a cracked crate is worth half on delivery', () => {
  const g = setup(1);
  assert.strictEqual(g.T.crateWorth(crate('fragile', { cracked: true })), 10);
  assert.strictEqual(g.T.crateWorth(crate('balloon')), 30);
});

test('the 3D view shows the crack and drops the fuse spark of a cracked explosive', () => {
  const r3 = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/u\.crack\.visible = !!it\.cracked/.test(r3));
  assert.ok(/!it\.defused && !it\.cracked/.test(r3));
  assert.ok(/\(it\.cracked \? 'c' : ''\)/.test(r3), 'state key rebuilds on crack');
});

console.log(pass + ' passed');
