/* Loop P3: potholes are planned on each leg and drawn on the road; the only
 * gameplay feedback is G.bumpKick (bigger for big holes). They do not warn,
 * teach, tilt the tower, crack crates, or drop anything. Run:
 * node tests/loop10.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
const crate = t => ({ type: t, value: VAL[t], offset: 0, frozen: false, squash: 0, bob: 0 });
let seedState = 1;
const rand = () => { seedState = (seedState * 16807) % 2147483647; return seedState / 2147483647; };
function atStop(stop, seed) {
  const g = makeGame({ seed: seed || 4 }); g.api.start();
  g.G.route.stop = stop - 1; g.G.speed = 0; g.T.newLeg();
  return g;
}
/* a tower on a road with exactly the given holes, nothing landing or lost early */
function road(n, stop, holes, top) {
  const g = atStop(stop || 13);
  g.G.stack = Array.from({ length: n }, (_, i) => crate(i === n - 1 && top ? top : 'standard'));
  g.G.parcel = null; g.G.incoming = 9; g.G.hold = null;
  g.G.speed = g.T.legSpeed(); g.G.angle = 0; g.G.omega = 0;
  const r = g.G.route; r.legLeft = r.legLen = 2000;
  r.prof = []; r.birds = [];
  r.rampFrom = 1; // hold the stop's top speed
  r.holes = holes.map(h => Object.assign({ big: false }, h));
  return g;
}
const quiet = g => () => { g.G.incoming = 9; g.G.parcel = null; };

test('a leg plans holes: none in the first 2 s or last 60 m, at least 1.2 s apart', () => {
  const T = makeGame().T;
  for (const stop of [1, 3, 5, 8, 13, 20]) {
    const g = atStop(stop);
    for (let k = 0; k < 30; k++) {
      const len = g.G.route.legLen, hs = g.T.planHoles(len, 0, T.ROUTE.rampStart, stop, rand);
      for (let i = 0; i < hs.length; i++) {
        assert.ok(hs[i].t >= T.ROUTE.holeFirst - 1e-9, 'first ' + hs[i].t);
        assert.ok(hs[i].at <= len - T.ROUTE.holeClear, 'last 60 m: ' + hs[i].at + ' of ' + len);
        if (i) assert.ok(hs[i].t - hs[i - 1].t >= T.ROUTE.holeGap - 1e-6, 'gap ' + (hs[i].t - hs[i - 1].t));
        if (i) assert.ok(hs[i].at > hs[i - 1].at);
        assert.ok('at' in hs[i] && 't' in hs[i] && 'big' in hs[i]);
        assert.ok(!('dir' in hs[i]));
      }
    }
  }
});

test('holes come more often at higher stops, like the old bumps', () => {
  const T = makeGame().T, per = stop => {
    const g = atStop(stop); let n = 0, secs = 0;
    for (let k = 0; k < 40; k++) {
      const len = g.G.route.legLen, hs = g.T.planHoles(len, 0, T.ROUTE.rampStart, stop, rand);
      n += hs.length; secs += g.T.legRideTime(len, 0);
    }
    return n / secs;
  };
  const a = per(1), b = per(8), c = per(14);
  assert.ok(a < b && b < c, [a, b, c].join(' '));
  assert.ok(c < 1 / T.ROUTE.holeGap, 'never denser than the minimum gap: ' + c);
});

test('only small holes before stop 5; big ones from stop 5, at most 40%', () => {
  const T = makeGame().T;
  for (let s = 1; s < 5; s++) assert.strictEqual(T.bigHoleP(s), 0);
  assert.ok(T.bigHoleP(5) > 0);
  for (let s = 5; s < 30; s++) assert.ok(T.bigHoleP(s) <= 0.4 && T.bigHoleP(s + 1) >= T.bigHoleP(s));
  const g = atStop(4); let big = 0;
  for (let k = 0; k < 40; k++) big += g.T.planHoles(500, 0, 0.55, 4, rand).filter(h => h.big).length;
  assert.strictEqual(big, 0);
  big = 0; let all = 0;
  const g9 = atStop(9);
  for (let k = 0; k < 40; k++) { const hs = g9.T.planHoles(700, 0, 0.55, 9, rand); all += hs.length; big += hs.filter(h => h.big).length; }
  assert.ok(big > 0 && big < all, big + '/' + all);
});

test('every bumpKick comes from a planned hole: a road with none never kicks', () => {
  const g = road(12, 13, []);
  let maxKick = 0;
  for (let t = 0; t < 20; t += 1 / 30) { g.step(1 / 30, quiet(g)); maxKick = Math.max(maxKick, g.G.bumpKick); }
  assert.strictEqual(maxKick, 0);
});

test('bumpKick fires when the wheel reaches each planned hole', () => {
  const g = road(8, 13, [{ at: 40 }, { at: 40 + 1.25 * 14 }]);
  const r = g.G.route, hitAt = [];
  let t = 0, prevLen = r.holes.length;
  while (t < 8 && hitAt.length < 2) {
    g.step(1 / 60, quiet(g)); t += 1 / 60;
    const pos = r.legLen - r.legLeft;
    if (r.holes.length < prevLen) { hitAt.push(pos); assert.ok(g.G.bumpKick > 0.9); }
    prevLen = r.holes.length;
  }
  assert.strictEqual(hitAt.length, 2);
  assert.ok(Math.abs(hitAt[0] - 40) < 0.5, 'hit at ' + hitAt[0]);
});

test('no hole warning icon, arrow, or pothole hint on the ride', () => {
  const g = road(4, 13, [{ at: 10 }, { at: 60, big: true }, { at: 120, big: true }]);
  g.G.hint = null;
  for (let t = 0; t < 16; t += 1 / 60) {
    g.step(1 / 60, quiet(g));
    const state = g.api.state();
    assert.strictEqual(state.holeWarn, 0, 'holeWarn at ' + t);
    assert.strictEqual(state.holeSoon, 0);
    assert.strictEqual(state.holeDir, 0);
    assert.ok(!g.G.hint || !/POTHOLE/i.test(g.G.hint.txt), String(g.G.hint && g.G.hint.txt));
  }
});

test('a big hole gives a stronger bumpKick than a small one', () => {
  const kick = big => {
    const g = road(10, 5, [{ at: 0.01, big }]);
    g.step(1 / 60, quiet(g));
    return g.G.bumpKick;
  };
  const small = kick(false), big = kick(true);
  assert.ok(big > small * 1.2, big + ' vs ' + small);
});

test('holes do not change angle, omega, or stack — even big ones under a tall fragile tower', () => {
  for (const big of [false, true]) {
    const g = road(30, 20, [{ at: 5, big }, { at: 80, big }], 'fragile');
    const top = g.G.stack[29];
    for (let t = 0; t < 6; t += 1 / 60) {
      const a0 = g.G.angle, w0 = g.G.omega, n0 = g.G.stack.length;
      g.step(1 / 60, quiet(g));
      assert.ok(Math.abs(g.G.angle - a0) < 1e-9, 'angle drift ' + big);
      assert.ok(Math.abs(g.G.omega - w0) < 1e-9, 'omega kick ' + big);
      assert.strictEqual(g.G.stack.length, n0);
    }
    assert.strictEqual(g.G.route.holes.length, 0);
    assert.strictEqual(!!top.cracked, false);
  }
});

test('no holes while stopped; a new leg plans its own; the noHoles hook clears them', () => {
  const g = atStop(6);
  assert.ok(g.G.route.holes.length > 0);
  const first = g.G.route.holes.slice();
  g.G.route.legLeft = 0.01; g.step(0.5);
  assert.notStrictEqual(g.G.route.phase, 'ride');
  assert.strictEqual(g.api.state().holeWarn, 0);
  g.T.newLeg();
  assert.notDeepStrictEqual(g.G.route.holes, first);
  g.G.noHoles = true; g.step(1 / 30);
  assert.strictEqual(g.G.route.holes.length, 0);
  g.T.newLeg();
  assert.strictEqual(g.G.route.holes.length, 0);
});

test('a real ride hits each hole where it was planned, a restart after a failed delivery included', () => {
  const g = atStop(8, 7);
  const r = g.G.route;
  g.G.stack = Array.from({ length: 4 }, () => crate('standard'));
  const hits = [];
  let planned = r.holes.map(h => h.at), t = 0, restarted = false;
  while (t < 70 && r.phase === 'ride') {
    const before = r.holes.length, pos0 = r.legLen - r.legLeft;
    g.step(1 / 60, () => { quiet(g)(); g.G.angle = 0; g.G.omega = 0; });
    t += 1 / 60;
    if (r.holes.length < before) hits.push([planned[planned.length - before], r.legLen - r.legLeft, pos0]);
    if (!restarted && t > 12) {
      restarted = true;
      const v = g.G.speed; g.T.failDelivery('TEST');
      if (g.G.over) break;
      assert.strictEqual(r.phase, 'ride');
      assert.ok(Math.abs(g.G.speed - v) < 1e-6, 'keeps its pace');
      planned = r.holes.map(h => h.at);
      assert.ok(planned.length > 0 && planned[0] > 0);
    }
  }
  assert.ok(hits.length >= 6, 'hits ' + hits.length);
  for (const [at, pos, pos0] of hits) assert.ok(at > pos0 - 1e-9 && at <= pos + 1e-9, at + ' in (' + pos0 + ', ' + pos + ']');
});

test('render3d draws each planned hole on the road, reaching the wheel as it hits', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/function syncHoles\(\)/.test(src) && /syncHoles\(\);/.test(src));
  assert.ok(/const x = HOLE_HIT_X \+ 14 \* \(h\.at - pos\)/.test(src), 'hole at the trailer wheels when it hits');
  assert.ok(/HOLE_HIT_X = -41/.test(src) && /for \(const wx of \[-24, -58\]\)/.test(src), 'trailer wheels at x -24 and -58');
  assert.ok(/r\.passed/.test(src), 'passed holes stay drawn');
  assert.ok(/M4\.makeScale\(30, 2, 692\);\s*M4\.setPosition\(base \+ j \* 60 - 210, 0\.55, -234\)/.test(src), 'zebra stripe height');
  const ys = [...src.matchAll(/(?:rim|pit)\.position\.y = ([0-9.]+)/g)].map(m => +m[1]);
  assert.ok(ys.length === 2 && ys.every(y => y - 0.2 > 1.55), 'hole drawn above the crossing: ' + ys);
  assert.ok(!/bumpG/.test(src), 'old bump hump removed');
});

console.log(pass + ' passed');