/* Juice stays presentation: landings still score the same, a dropped crate
 * still falls straight down, and impact feedback scales with the hit. */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');

let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
function crate(type) { return { type: type || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }; }
function setup(n) {
  const g = makeGame({ seed: 4 });
  g.api.start();
  g.step(1.2);
  const G = g.G;
  G.stack = Array.from({ length: n }, () => crate());
  G.angle = 0; G.omega = 0; G.noHoles = true; G.noSlopes = true;
  return g;
}
function dropAt(g, x) {
  const G = g.G, T = g.T;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
}

test('a perfect landing still pays value times the combo and keeps the crate centred', () => {
  const g = setup(4);
  g.G.combo = 0;
  const bonus0 = g.G.bonus;
  dropAt(g, g.T.aimX());
  g.step(1 / 60);
  assert.strictEqual(g.G.stack.length, 5);
  assert.ok(Math.abs(g.G.stack[4].offset) < 3, 'perfect assist still centres');
  assert.ok(g.G.bonus - bonus0 >= 10, 'perfect still banks the crate');
  assert.ok(g.popups().some(p => p.startsWith('PERFECT +10')), g.popups().join('|'));
  assert.ok(g.G.hitStop > 0, 'the hit freezes for a beat');
  assert.ok(g.G.shakeMag > 0, 'the camera takes the hit');
});

test('an off-centre landing shakes harder than a centred one', () => {
  const clean = setup(4);
  dropAt(clean, clean.T.aimX());
  clean.step(1 / 60);
  const dirty = setup(4);
  dropAt(dirty, dirty.T.aimX() + 18);
  dirty.step(1 / 60);
  assert.ok(dirty.G.stack.length === 5, 'still lands');
  assert.ok(dirty.G.shakeMag > clean.G.shakeMag, 'shake ' + dirty.G.shakeMag + ' vs ' + clean.G.shakeMag);
});

test('a released crate still falls under the claw, with no sideways drift', () => {
  const g = setup(3);
  g.G.parcel = { type: 'standard', value: 10 };
  g.G.incoming = 0;
  const x = g.T.clawX();
  g.T.drop();
  const d = g.G.debris.find(q => q.kind === 'falling');
  assert.ok(d, 'dropped');
  assert.strictEqual(d.vx, 0);
  assert.ok(Math.abs(d.x - x) < 1e-6);
  g.step(0.2);
  const still = g.G.debris.find(q => q.kind === 'falling');
  if (still) assert.ok(Math.abs(still.x - x) < 1e-6, 'x drifted to ' + still.x);
});

test('a lost crate bounces off the street instead of vanishing on contact', () => {
  const g = setup(3);
  const ground = 769 + g.G.camOff;
  g.G.debris.push({ x: 180, y: ground - 40, vx: 40, vy: 500, rot: 0.2, vr: 3, type: 'standard', value: 10, kind: 'lost', frozen: false });
  g.step(0.12);
  const d = g.G.debris.find(q => q.kind === 'lost');
  assert.ok(d, 'still on the street after the first hit');
  assert.ok(d.bounces >= 1, 'bounce count ' + (d && d.bounces));
  assert.ok(d.vy < 0, 'rebound upward, vy ' + d.vy);
});

test('motion off skips the freeze but the landing still scores', () => {
  const g = setup(3);
  g.T.SETTINGS.motion = false;
  const bonus0 = g.G.bonus;
  dropAt(g, g.T.aimX());
  g.step(1 / 60);
  assert.ok(g.G.bonus - bonus0 >= 10, 'perfect still banks the crate');
  assert.strictEqual(g.G.hitStop || 0, 0);
});

console.log(pass + ' passed');
