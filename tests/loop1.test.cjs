/* Loop 1: base fixes 1-3 (aim with tilt, explosive misses blast on the
 * street, swipe down refuses a crate). Run: node tests/loop1.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');

let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
function crate(type) { return { type: type || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }; }
function setup(n, angle, seed) {
  const g = makeGame({ seed: seed || 3 });
  g.api.start();
  g.step(1.2); // first parcel arrives on the claw
  const G = g.G;
  G.stack = Array.from({ length: n }, () => crate());
  G.angle = angle || 0; G.omega = 0; G.noHoles = true; G.holeWarn = 0;
  return g;
}
/* put a falling crate right above the landing line at screen x */
function dropAt(g, x, type) {
  const G = g.G, T = g.T;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  const d = { x, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: type || 'standard', value: 10, kind: 'falling', frozen: false };
  G.debris.push(d);
  return d;
}

test('tilted tower: a crate dropped on the drawn top lands near centre', () => {
  const g = setup(6, 0.2);
  const n0 = g.G.stack.length;
  const x = g.T.aimX();
  dropAt(g, x);
  g.step(1 / 60);
  assert.strictEqual(g.G.stack.length, n0 + 1, 'should attach');
  assert.ok(Math.abs(g.G.stack[n0].offset) < 3, 'offset ' + g.G.stack[n0].offset);
  assert.ok(g.popups().some(p => p.startsWith('PERFECT')), 'perfect expected, got ' + g.popups());
});

test('tilted tower: the old untilted target is no longer a free perfect', () => {
  const g = setup(6, 0.2);
  const n0 = g.G.stack.length;
  const old = g.T.stackTopX(n0 - 1);
  assert.ok(Math.abs(old - g.T.aimX()) > 20, 'tilt must move the target, moved ' + (g.T.aimX() - old));
  dropAt(g, old);
  g.step(1 / 60);
  assert.ok(!g.popups().some(p => p.startsWith('PERFECT')), 'old target should not be perfect');
});

test('upright tower: aim equals the old chain point', () => {
  const g = setup(5, 0);
  assert.ok(Math.abs(g.T.aimX() - g.T.stackTopX(4)) < 0.01);
});

test('explosive that misses: no instant loss, blast on the street knocks 2 off', () => {
  const g = setup(6, 0);
  const x = g.T.aimX() + g.T.PARCEL_W; // clearly past the edge
  dropAt(g, x, 'explosive');
  g.step(1 / 60);
  assert.strictEqual(g.G.over, false, 'run must continue after the miss');
  assert.strictEqual(g.G.stack.length, 6);
  let sawBoom = false;
  g.step(2, () => { if (g.popups().some(p => p.startsWith('BOOM! -2'))) sawBoom = true; });
  assert.ok(sawBoom, 'ground blast popup');
  assert.strictEqual(g.G.over, false, 'still running: ' + g.G.overReason);
  assert.strictEqual(g.G.stack.length, 4, 'top 2 knocked off');
});

test('explosive falling from the tower goes off on the street: no wipe (TNT fuse)', () => {
  const g = setup(4, 0);
  g.G.stack.push(crate('explosive'));
  const rep = g.G.route.rep;
  g.T.detachTop('test');
  g.step(2);
  assert.strictEqual(g.G.over, false);
  assert.strictEqual(g.G.route.rep, rep, 'no delivery lost');
  assert.strictEqual(g.G.stack.length, 2, 'the street blast takes 2');
});

test('defused explosive that misses does not blast', () => {
  const g = setup(5, 0);
  const d = dropAt(g, g.T.aimX() + g.T.PARCEL_W, 'explosive');
  d.defused = true;
  g.step(2);
  assert.strictEqual(g.G.stack.length, 5);
  assert.strictEqual(g.G.over, false);
});

test('blast with 2 or fewer crates left fails the delivery as a collapse', () => {
  const g = setup(2, 0);
  const rep = g.G.route.rep;
  dropAt(g, g.T.aimX() + g.T.PARCEL_W, 'explosive');
  g.step(2);
  assert.strictEqual(g.G.over, false);
  assert.strictEqual(g.G.route.rep, rep - 1, 'one failed delivery, not two');
  assert.strictEqual(g.G.stack.length, 1, 'the new tower is not blasted');
});

function swipeDown(g, dy, ms) {
  g.pointer('pointerdown', 200, 300);
  g.advanceClock(ms === undefined ? 120 : ms);
  g.pointer('pointermove', 202, 300 + dy / 2);
  g.pointer('pointermove', 203, 300 + dy);
  g.pointer('pointerup', 203, 300 + dy);
}

test('swipe down throws away the crate on the claw, 3 per run', () => {
  const g = setup(4, 0);
  assert.ok(g.G.parcel, 'parcel on claw');
  assert.strictEqual(g.G.refuseLeft, 3);
  swipeDown(g, 110);
  assert.strictEqual(g.G.parcel, null, 'parcel gone');
  assert.strictEqual(g.G.refuseLeft, 2);
  assert.strictEqual(g.G.stack.length, 4, 'stack untouched');
  for (let k = 0; k < 2; k++) { g.step(1.2); swipeDown(g, 110); }
  assert.strictEqual(g.G.refuseLeft, 0);
  g.step(1.2);
  assert.ok(g.G.parcel);
  swipeDown(g, 110);
  assert.ok(g.G.parcel, 'fourth refuse is blocked');
  assert.ok(g.popups().some(p => p === 'NO TOSSES LEFT'));
  g.api.start();
  assert.strictEqual(g.G.refuseLeft, 3, 'resets on a new run');
});

test('a tossed explosive never blasts or lands on the stack', () => {
  const g = setup(4, 0);
  g.G.parcel = { type: 'explosive', value: 0 };
  swipeDown(g, 110);
  g.step(2);
  assert.strictEqual(g.G.stack.length, 4);
  assert.strictEqual(g.G.over, false);
});

test('tap still drops, sideways drag leans and neither drops nor tosses', () => {
  const g = setup(4, 0);
  g.pointer('pointerdown', 200, 300); g.advanceClock(80); g.pointer('pointerup', 200, 300);
  assert.strictEqual(g.G.parcel, null, 'tap drops');
  assert.strictEqual(g.G.refuseLeft, 3);
  g.step(1.2);
  g.pointer('pointerdown', 200, 300); g.pointer('pointermove', 260, 305);
  assert.ok(g.G.parcel, 'drag does not drop');
  g.step(1 / 60);
  assert.ok(g.G.leanIn > 0, 'drag leans');
  g.pointer('pointerup', 260, 305);
  assert.strictEqual(g.G.refuseLeft, 3, 'drag does not refuse');
});

test('slow downward drag is not a swipe', () => {
  const g = setup(4, 0);
  swipeDown(g, 110, 900);
  assert.strictEqual(g.G.refuseLeft, 3);
});

test('ArrowDown refuses from the keyboard', () => {
  const g = setup(4, 0);
  g.key('keydown', 'ArrowDown');
  assert.strictEqual(g.G.parcel, null);
  assert.strictEqual(g.G.refuseLeft, 2);
});

test('3D view: drawn claw swings 82 px and marker/beam use the tilted top', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const claw = src.match(/function clawX\(\) \{\s*const amp = (\d+) \*/);
  assert.ok(claw && claw[1] === '82', 'claw amplitude ' + (claw && claw[1]));
  const tele = src.slice(src.indexOf('function syncTelegraph'), src.indexOf('function syncTelegraph') + 600);
  assert.ok(/tiltX\(n\)/.test(tele), 'telegraph uses tiltX');
  assert.ok(/mapY: stackMapY/.test(src), 'exports mapY for the sim');
  const game = fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8');
  const sim = game.match(/function clawX\(\) \{\s*const amp = (\d+) \*/);
  assert.strictEqual(sim[1], claw[1], 'sim and drawn claw match');
});

test('a short downward flick neither drops nor tosses', () => {
  const g = setup(4, 0);
  g.pointer('pointerdown', 200, 300); g.advanceClock(100);
  g.pointer('pointermove', 201, 345); g.pointer('pointerup', 201, 345);
  assert.ok(g.G.parcel, 'crate stays on the claw');
  assert.strictEqual(g.G.refuseLeft, 3);
  assert.ok(!g.G.debris.some(d => d.kind === 'falling'), 'nothing dropped');
});

test('a lean that drifts downward does not cost a toss', () => {
  const g = setup(4, 0);
  g.pointer('pointerdown', 200, 300);
  g.pointer('pointermove', 240, 305);
  g.step(1 / 60);
  assert.ok(g.G.leanIn > 0, 'leaning');
  g.advanceClock(200);
  g.pointer('pointermove', 232, 385); g.pointer('pointerup', 232, 385);
  assert.strictEqual(g.G.refuseLeft, 3);
  assert.ok(g.G.parcel, 'no drop either');
});

test('a dropped crate falls straight and lands under the release point', () => {
  const g = setup(3, 0);
  g.step(3, () => (Math.abs(g.T.clawX() - g.T.aimX() - 15) < 2 ? false : undefined)); // claw a bit off centre
  g.G.angle = 0; g.G.omega = 0;
  const x = g.T.clawX();
  g.T.drop();
  const d = g.G.debris.find(q => q.kind === 'falling');
  assert.strictEqual(d.vx, 0);
  g.step(1.5, () => { g.G.angle = 0; g.G.omega = 0; return g.G.stack.length === 4 ? false : undefined; });
  assert.strictEqual(g.G.stack.length, 4, 'landed');
  const off = g.G.stack[3].offset;
  const expected = Math.max(-35.2, Math.min(35.2, x - g.T.levelX(3)));
  assert.ok(Math.abs(off - expected) < 0.5 || Math.abs(off - expected / 2) < 0.5, 'offset ' + off + ' vs ' + expected);
});

for (const n of [30, 60]) {
  test('missed explosive still blasts on a tall tower (' + n + ' crates)', () => {
    const g = setup(n, 0);
    dropAt(g, g.T.aimX() + g.T.PARCEL_W * 1.6, 'explosive');
    let saw = false;
    g.step(4, () => { if (g.popups().some(p => p.startsWith('BOOM! -2'))) saw = true; });
    assert.ok(saw, 'blast popup');
    assert.strictEqual(g.G.stack.length, n - 2);
    assert.strictEqual(g.G.over, false);
  });
}

test('no blast effects after the run has ended', () => {
  const g = setup(6, 0);
  dropAt(g, g.T.aimX() + g.T.PARCEL_W, 'explosive');
  g.step(1 / 60);
  g.T.gameOver('TEST END');
  g.step(2);
  assert.ok(!g.popups().some(p => p.startsWith('BOOM!')), 'no late boom popup');
});

test('a live explosive knocked off by a blast does not go off a second time', () => {
  const g = setup(4, 0);
  g.G.stack.push(crate('explosive'));
  dropAt(g, g.T.aimX() + g.T.PARCEL_W, 'explosive');
  const rep = g.G.route.rep;
  let booms = 0, last = '';
  g.step(2, () => { const p = g.popups().find(t => t.startsWith('BOOM!')) || ''; if (p && !last) booms++; last = p; });
  assert.strictEqual(g.G.route.rep, rep);
  assert.strictEqual(g.G.stack.length, 3, '5 crates, the blast takes 2');
  assert.strictEqual(booms, 1);
});

test('a lost top crate starts falling where it was drawn (its own offset)', () => {
  const g = setup(5, 0.1);
  g.G.stack[4].offset = 30;
  const drawn = g.T.crateX(4);
  assert.ok(Math.abs(drawn - g.T.levelX(4) - 30 * Math.cos(0.1)) < 1e-9);
  g.T.detachTop('test');
  const d = g.G.debris[g.G.debris.length - 1];
  assert.ok(Math.abs(d.x - drawn) < 1e-9, 'debris x ' + d.x + ' vs drawn ' + drawn);
});

test('render3d tiltX gives the same x as the sim levelX (numeric)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const body = src.slice(src.indexOf('function tiltX(i)'), src.indexOf('function clawX()', src.indexOf('function tiltX(i)')));
  const g = setup(9, 0);
  const PX = g.sandbox.VW !== undefined ? g.sandbox.VW / 2 - 14 : 176;
  /* TERRAIN is the shared sim/render bend helper, so the extracted tiltX needs it too */
  const tiltX = new Function('SIM', 'stackMapY', 'PH', 'TERRAIN', body + '; return tiltX;')(g.G, g.sandbox.R3D.mapY, 50, g.sandbox.TERRAIN);
  for (const a of [-0.25, -0.1, 0, 0.13, 0.28]) {
    g.G.angle = a;
    g.G.stack.forEach((c, k) => { c.offset = ((k * 7) % 13) - 6; });
    for (const i of [0, 4, 9]) {
      const simX = g.T.levelX(i) - (g.T.levelX(0) - tiltX(0)); // align pivot
      assert.ok(Math.abs(simX - tiltX(i)) < 1e-6, 'angle ' + a + ' level ' + i);
    }
  }
});

console.log(pass + ' passed');
