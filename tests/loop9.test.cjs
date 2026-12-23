/* Loop P2 (plan "nível profissional"): the stop counts crate by crate at a
 * pace that quickens on tall towers, a tap hurries the count and the
 * close-up along, and a delivery ends on a close-up of the smiling rider.
 * Run: node tests/loop9.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const crate = t => ({ type: t, value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });
const calm = g => () => { g.G.noHoles = true; g.G.holeWarn = 0; g.G.angle = 0; g.G.omega = 0; };
function atCount(n) {
  const g = makeGame({ seed: 9 }); g.api.start(); g.step(0.3, calm(g));
  g.G.stack = Array.from({ length: n }, () => crate('standard'));
  g.G.route.legLeft = 0.01;
  let t = 0;
  while (g.G.route.phase !== 'choose' && t < 10) { g.step(1 / 30, calm(g)); t += 1 / 30; }
  g.step(0.3, calm(g));
  assert.strictEqual(g.T.chooseDelivery('deliver'), true);
  assert.strictEqual(g.G.route.phase, 'count');
  return g;
}

test('count pace: 0.3 s per crate while it fits in 4 s; taller towers start at 0.3 s and speed up', () => {
  const T = makeGame().T;
  for (let i = 0; i < 12; i++) assert.strictEqual(T.countStepAt(i, 12), 0.3);
  for (const n of [13, 14, 20, 30, 60]) {
    let sum = T.countStepAt(n - 1, n); // the last crate's beat before the total
    for (let i = 0; i < n; i++) {
      sum += T.countStepAt(i, n);
      if (i) assert.ok(T.countStepAt(i, n) < T.countStepAt(i - 1, n), 'quickens');
    }
    assert.ok(Math.abs(sum - 4) < 1e-6, n + ' crates count in ' + sum.toFixed(3) + ' s');
    assert.ok(T.countStepAt(0, n) <= 0.3 + 1e-9);
  }
  assert.ok(T.countStepAt(0, 30) > 0.2, 'the first crates of a 30 tower still read one by one');
});

test('each crate is marked when it is counted, bottom first', () => {
  const g = atCount(6);
  g.step(0.31, calm(g));
  assert.ok(g.G.stack[0].counted && g.G.stack[0].countAt !== undefined, 'bottom crate counted first');
  assert.ok(!g.G.stack[5].counted, 'top crate not yet');
});

test('a tap during the count jumps to the total; the score is the same', () => {
  const a = atCount(20), b = atCount(20);
  a.step(0.4, calm(a));
  assert.strictEqual(a.T.skipStop(), true);
  a.step(1 / 30, calm(a));
  assert.strictEqual(a.G.route.phase, 'done', 'skipped to the total');
  let t = 0;
  while (b.G.route.phase === 'count' && t < 10) { b.step(1 / 30, calm(b)); t += 1 / 30; }
  assert.strictEqual(a.G.route.total, b.G.route.total);
  assert.ok(t > 3.5, 'the full count takes its 4 s: ' + t.toFixed(2));
});

test('skipping a 60-crate count makes one sound and no burst of per-crate pops', () => {
  const g = atCount(60);
  g.step(0.4, calm(g));
  const before = g.popups().filter(t => /^\+\d+$/.test(t)).length;
  let tallies = 0; const A = g.T.AUDIO, tally = A.tally; A.tally = (...a) => { tallies++; return tally.apply(A, a); };
  assert.strictEqual(g.T.skipStop(), true);
  g.step(1 / 30, calm(g));
  const after = g.popups().filter(t => /^\+\d+$/.test(t)).length;
  assert.ok(after - before <= 1, 'pops added by the skip: ' + (after - before));
  assert.strictEqual(tallies, 1, 'one tally for the rest');
  assert.ok(g.G.stack.every(c => c.counted), 'every crate counted');
});

test('no skip in the first instant (a late drop tap is not a skip)', () => {
  const g = atCount(10);
  assert.strictEqual(g.T.skipStop(), false);
});

test('a delivery ends on a close-up that lasts 2.2 s; a tap moves on sooner', () => {
  const g = atCount(5);
  let t = 0;
  while (g.G.route.phase === 'count' && t < 10) { g.step(1 / 30, calm(g)); t += 1 / 30; }
  assert.strictEqual(g.G.route.phase, 'done');
  assert.strictEqual(g.G.route.closeUp, true);
  const stop = g.G.route.stop;
  g.step(2.0, calm(g));
  assert.strictEqual(g.G.route.stop, stop, 'still on the close-up at 2.0 s');
  g.step(0.3, calm(g));
  assert.strictEqual(g.G.route.stop, stop + 1, 'next leg after 2.2 s');
  assert.strictEqual(g.G.route.closeUp, false);
  const h = atCount(5);
  t = 0;
  while (h.G.route.phase === 'count' && t < 10) { h.step(1 / 30, calm(h)); t += 1 / 30; }
  h.step(0.5, calm(h));
  assert.strictEqual(h.T.skipStop(), true);
  h.step(1 / 30, calm(h));
  assert.strictEqual(h.G.route.phase, 'ride', 'tap moved on to the next leg');
});

test('the result stays on a fixed panel during the close-up; drops wait for the camera to come back', () => {
  const g = atCount(5);
  let t = 0;
  while (g.G.route.phase === 'count' && t < 10) { g.step(1 / 30, calm(g)); t += 1 / 30; }
  assert.ok(g.G.route.panel && /^DELIVERED \+\d+$/.test(g.G.route.panel[0].t), 'panel holds the total');
  assert.ok(g.G.route.panel.some(l => /REQUEST/.test(l.t)));
  g.step(2.3, calm(g));
  assert.strictEqual(g.G.route.phase, 'ride');
  assert.ok(g.G.closeOut > 0.25, 'camera on its way back');
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  const nd = g.G.debris.length; g.T.drop();
  assert.strictEqual(g.G.debris.length, nd, 'no drop while the camera comes back');
  g.step(0.4, calm(g));
  assert.strictEqual(g.G.debris.length, nd + 1, 'the buffered tap fires once the camera is back');
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  g.T.drop();
  assert.strictEqual(g.G.debris.length, nd + 2, 'drops normally again');
});

test('continue has no count and no close-up', () => {
  const g = makeGame({ seed: 9 }); g.api.start(); g.step(0.3, calm(g));
  g.G.stack = Array.from({ length: 5 }, () => crate('standard'));
  g.G.route.legLeft = 0.01;
  let t = 0;
  while (g.G.route.phase !== 'choose' && t < 10) { g.step(1 / 30, calm(g)); t += 1 / 30; }
  g.step(0.3, calm(g));
  assert.strictEqual(g.T.chooseDelivery('continue'), true);
  assert.strictEqual(g.G.route.phase, 'ride');
  assert.ok(!g.G.route.closeUp && !g.G.closeOut, 'straight back on the road');
});

test('failed deliveries have no close-up', () => {
  const g = makeGame({ seed: 9 }); g.api.start(); g.step(0.3, calm(g));
  g.G.stack = [crate('standard')];
  g.G.route.legLeft = 0.01;
  g.step(2, calm(g));
  assert.ok(!g.G.route.closeUp, 'too few crates: failed, no close-up');
  assert.strictEqual(g.G.mood.k, 'sad');
});

test('render3d: the close-up holds the tower compression and turns the GLB head to the camera', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/if \(!closing\) DISP\.STarget =/.test(src), 'compression held while the close-up plays');
  assert.ok(/function turnHead\(dt\)/.test(src) && /riderMixer\.update\(dt \|\| 0\.016\);\s*\n\s*turnHead\(/.test(src), 'head turn runs after the Drive clip');
  assert.ok(/r\.phase === 'done' && r\.closeUp/.test(src), 'close-up only after a delivery');
  assert.ok(/if \(closeApplied\) \{ camera\.position\.copy\(camNormal\)/.test(src), 'close-up blends from the normal pose each frame');
  assert.ok(/clamp\(\(r\.since \|\| 0\) \/ 1\.2, 0, 1\)/.test(src), 'moves in over 1.2 s by the clock');
});

test('render3d: the drone never dips or springs back when a crate lands', () => {
  const { loadR3D } = require('./render3d-harness.cjs');
  for (const dts of [[1 / 60], [1 / 120, 1 / 60, 1 / 20, 1 / 60, 1 / 30]]) { // steady and uneven frames
    const R = loadR3D();
    R.setSim({ stack: [], t: 0, view: { VW: 390, VH: 844, S: 1 }, hudTop: 14 });
    R.hoverTrace(12, 240, dts).forEach((h, i) => {
      if (!i) return; // the first leg also settles the start pose
      const from = h[0], to = h[h.length - 1];
      const low = Math.min(...h), high = Math.max(...h), late = h.slice(-60);
      assert.ok(low > Math.min(from, to) - 12, (i + 1) + ' crates: dips to ' + low + ' between ' + from + ' and ' + to);
      assert.ok(high < Math.max(from, to) + 12, (i + 1) + ' crates: overshoots to ' + high);
      assert.ok(Math.max(...late) - Math.min(...late) < 1, (i + 1) + ' crates: still moving at rest');
    });
  }
});

console.log(pass + ' passed');
