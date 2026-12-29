/* Balloon crates hold the tower up (owner, Dec 28: "Both"): a small lift all
 * the time, a push back near a fall, the bunch pulls on screen, and a balloon
 * on top falls at the common angle. Run: node tests/balloon-lift.test.cjs */
const assert = require('node:assert/strict');
const { makeGame } = require('./harness.cjs');
const { loadR3D } = require('./render3d-harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, balloon: 30 };
const crate = t => ({ type: t, value: VAL[t], offset: 0, frozen: false, squash: 0, bob: 0 });
function tower(n, nb, top) {
  const g = makeGame({ seed: 3 }); g.G.noHoles = true; g.G.noSlopes = true; g.api.start();
  g.G.stack = Array.from({ length: n }, (_, i) => crate(i >= 2 && i < 2 + nb ? 'balloon' : 'standard'));
  if (top) g.G.stack[n - 1] = crate(top);
  return g;
}
/* seconds until the top crate falls, with nobody leaning (null: it held for 6 s) */
function fallTime(n, nb) {
  const g = tower(n, nb);
  g.G.angle = 0.19; g.G.omega = 0; g.G.detachCd = 0; g.G.leanIn = 0; g.G.leanHold = null;
  let t = 0, fell = null;
  g.step(6, () => { t += 1 / 60; if (fell === null && g.G.stack.length < n) fell = t; g.G.leanIn = 0; });
  return fell;
}

test('the push starts at 60% of the fall angle, is full at 90%, and counts up to 3 balloons', () => {
  const g = tower(10, 4);
  const fa = g.T.fallAngle(g.G.stack.at(-1)), B = g.T.BALLOON;
  assert.equal(g.T.balloonPush(4, fa * 0.59), 0, 'nothing below 60%');
  assert.ok(Math.abs(g.T.balloonPush(4, fa * 0.75) - 1.5) < 1e-9, 'half way: half of 3 balloons');
  assert.equal(g.T.balloonPush(4, fa * 0.95), B.max, 'full, capped at 3');
  assert.equal(g.T.balloonPush(1, fa * 0.95), 1);
  assert.equal(g.T.balloonPush(0, fa * 0.95), 0, 'no balloons, no push');
});

test('the lift: each balloon takes 10% off the tipping pull, half at most', () => {
  const B = makeGame({ seed: 1 }).T.BALLOON;
  assert.equal(B.lift, 0.10); assert.equal(B.liftMax, 0.5);
});

test('balloons buy time at the brink but never hold a 14+ crate tower alone', () => {
  for (const n of [14, 22]) {
    const t0 = fallTime(n, 0), t1 = fallTime(n, 1), t3 = fallTime(n, 3);
    assert.ok(t0 !== null && t1 !== null && t3 !== null, n + ' crates still fall without a lean: ' + [t0, t1, t3]);
    assert.ok(t1 > t0 && t3 > t1, n + ' crates: more balloons, slower fall: ' + [t0, t1, t3]);
    assert.ok(t3 > t0 * 1.4, n + ' crates: three balloons buy real time: ' + t0.toFixed(2) + ' -> ' + t3.toFixed(2));
  }
});

test('a balloon on top falls at the common angle', () => {
  const g = tower(8, 0, 'balloon');
  assert.equal(g.T.fallAngle(g.G.stack.at(-1)), g.T.THFALL);
});

test('the pull shows: G.balloonPush follows the danger, and the 3D bunch leans away from the fall', () => {
  const g = tower(10, 2);
  g.G.angle = g.T.THFALL * 0.95; g.T.updateDanger();
  assert.ok(Math.abs(g.G.balloonPush - 2 / 3) < 1e-9, 'two balloons at full push: ' + g.G.balloonPush);
  g.G.angle = 0.05; g.T.updateDanger();
  assert.equal(g.G.balloonPush, 0, 'none on a steady tower');
  const R = loadR3D();
  const p = R.buildParcel('balloon'), B = p.userData.bunch;
  const at = () => B.balls.map(b => [b.position.x, b.position.y]);
  R.setSim({ balloonPush: 0, angle: 0.2, settings: { motion: true } });
  R.animBunch(p, false, 1, 0); const rest = at();
  R.setSim({ balloonPush: 1, angle: 0.2, settings: { motion: true } });
  for (let i = 0; i < 30; i++) R.animBunch(p, false, 1 / 30, 0);
  const pulled = at();
  assert.ok(pulled.every((q, i) => q[0] < rest[i][0] - 15 && q[1] > rest[i][1] + 12), 'tipping right: bunch goes left and up');
  R.setSim({ balloonPush: 1, angle: 0.2, settings: { motion: false } });
  for (let i = 0; i < 60; i++) R.animBunch(p, false, 1 / 30, 0);
  assert.ok(at().every((q, i) => Math.abs(q[0] - rest[i][0]) < 0.5), 'camera motion off: no pull animation');
});

/* three balloons in a row (owner, Dec 29): the big lift the crate queue sets up */
function fallSpread(n) {
  const g = makeGame({ seed: 3 }); g.G.noHoles = true; g.G.noSlopes = true; g.api.start();
  g.G.stack = Array.from({ length: n }, (_, i) => crate(i === 2 || i === 4 || i === 6 ? 'balloon' : 'standard'));
  g.G.angle = 0.19; g.G.omega = 0; g.G.detachCd = 0; g.G.leanIn = 0; g.G.leanHold = null;
  let t = 0, fell = null;
  g.step(6, () => { t += 1 / 60; if (fell === null && g.G.stack.length < n) fell = t; g.G.leanIn = 0; });
  return fell;
}
test('three balloons in a row lift much more than three apart, and the tower still falls', () => {
  const g = tower(10, 3), T = g.T;
  assert.equal(T.balloonTrio(g.G.stack), true);
  assert.equal(T.balloonTrio([crate('balloon'), crate('standard'), crate('balloon'), crate('balloon')]), false);
  assert.equal(T.balloonLift(3, true), T.BALLOON.trioLift);
  assert.ok(T.balloonLift(3, false) < T.BALLOON.trioLift);
  const row = fallTime(14, 3), apart = fallSpread(14);
  assert.ok(row !== null, 'a 14-crate tower with a trio still falls with no lean');
  assert.ok(row > apart * 1.25, 'in a row: ' + row.toFixed(2) + ' s, apart: ' + apart.toFixed(2) + ' s');
});
test('the third balloon in a row pays the bonus once and lights the big lift', () => {
  const g = tower(6, 0), T = g.T, G = g.G;
  G.stack[4] = crate('balloon'); G.stack[5] = crate('balloon');
  const trioPops = () => T.POPS.filter(q => q.on && /BIG LIFT \+60/.test(q.txt)).length;
  G.combo = 0; let b0 = G.bonus;
  T.attach({ type: 'balloon', value: 30, x: T.levelX(G.stack.length), y: 0 });
  assert.equal(G.balloonTrio, true);
  assert.equal(trioPops(), 1, 'BIG LIFT +60 shows');
  const paid = G.bonus - b0;
  T.attach({ type: 'balloon', value: 30, x: T.levelX(G.stack.length), y: 0 });
  assert.equal(trioPops(), 1, 'a fourth balloon does not announce it again');
  assert.equal(paid - (G.bonus - b0 - paid), T.BALLOON.trioBonus, 'the third paid 60 more than the fourth');
  G.stack.splice(5, 3); T.updateDanger();
  assert.equal(G.balloonTrio, false, 'the flag follows the stack');
});
test('a trio swells every bunch and floats it higher in 3D', () => {
  const R = loadR3D();
  const p = R.buildParcel('balloon'), B = p.userData.bunch;
  R.setSim({ balloonPush: 0, balloonTrio: false, angle: 0, settings: { motion: true } });
  for (let i = 0; i < 30; i++) R.animBunch(p, false, 1 / 30, 0);
  const y0 = B.balls[0].position.y, s0 = B.group.scale.x;
  R.setSim({ balloonPush: 0, balloonTrio: true, angle: 0, settings: { motion: true } });
  for (let i = 0; i < 60; i++) R.animBunch(p, false, 1 / 30, 0);
  assert.ok(B.balls[0].position.y > y0 + 8, 'higher');
  assert.ok(B.group.scale.x > s0 * 1.15, 'bigger');
});

console.log(pass + ' passed');
