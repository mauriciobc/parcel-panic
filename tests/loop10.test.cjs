/* Loop P3 (plan "nível profissional"): road bumps become potholes you see
 * coming. Each leg's holes are planned when it starts; every jolt comes from
 * one of them; an edge icon warns ROUTE.holeLead s ahead; big holes (from
 * stop 5) jolt harder and crack a fragile top, and no hole alone topples a
 * centred tower. Run: node tests/loop10.test.cjs */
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
  r.rampFrom = 1; // hold the stop's top speed
  r.holes = holes.map(h => Object.assign({ big: false, dir: 1 }, h));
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

test('every jolt comes from a planned hole: a road with none never kicks', () => {
  const g = road(12, 13, []);
  let maxKick = 0;
  for (let t = 0; t < 20; t += 1 / 30) { g.step(1 / 30, quiet(g)); maxKick = Math.max(maxKick, g.G.bumpKick); }
  assert.strictEqual(maxKick, 0);
});

test('the jolt fires when the wheel reaches the hole, after the full warning', () => {
  const g = road(8, 13, [{ at: 40 }, { at: 40 + 1.25 * 14 }]);
  const r = g.G.route, warned = [0, 0], hitAt = [];
  let t = 0, prevLen = r.holes.length;
  while (t < 8 && hitAt.length < 2) {
    const k = 2 - r.holes.length; // index of the hole now first in line
    g.step(1 / 60, quiet(g)); t += 1 / 60;
    // the icon is up while any hole is inside the window; credit each hole
    // for the time it was inside it with the icon showing
    const pos = r.legLen - r.legLeft;
    r.holes.forEach((h, i) => {
      const idx = 2 - r.holes.length + i;
      if ((h.at - pos) / g.G.speed <= g.T.ROUTE.holeLead && g.G.holeWarn > 0) warned[idx] += 1 / 60;
    });
    if (r.holes.length < prevLen) { hitAt.push(pos); assert.ok(g.G.bumpKick > 0.9); }
    prevLen = r.holes.length;
  }
  assert.strictEqual(hitAt.length, 2);
  assert.ok(Math.abs(hitAt[0] - 40) < 0.5, 'hit at ' + hitAt[0]);
  for (const w of warned) assert.ok(w >= 1.5, 'warned ' + warned.join(' '));
});

test('the edge icon stays up for a second hole close behind the first', () => {
  const g = road(8, 13, [{ at: 30 }, { at: 30 + 1.25 * 14 }]);
  let sawTwo = false, gap = 0;
  for (let t = 0; t < 4; t += 1 / 60) {
    g.step(1 / 60, quiet(g));
    if (g.G.holeSoon >= 2) sawTwo = true;
    if (g.G.route.holes.length === 1 && !(g.G.holeWarn > 0)) gap++;
  }
  assert.ok(sawTwo);
  assert.strictEqual(gap, 0);
});

test('a big hole cracks a fragile top; a small one does not; a big one leaves other tops whole', () => {
  const run = (big, top) => {
    const g = road(6, 13, [{ at: 5, big }], top);
    g.G.detachCd = 99;
    g.step(1.5, () => { quiet(g)(); g.G.detachCd = 99; });
    return g.G.stack[5];
  };
  assert.strictEqual(!!run(true, 'fragile').cracked, true);
  assert.strictEqual(!!run(false, 'fragile').cracked, false);
  assert.strictEqual(!!run(true, 'standard').cracked, false);
});

test('a big hole kicks harder than a small one', () => {
  const kick = big => {
    const g = road(10, 5, [{ at: 0.01, big }]);
    g.step(1 / 60, quiet(g));
    return g.G.omega;
  };
  assert.ok(kick(true) > kick(false) * 1.3, kick(true) + ' vs ' + kick(false));
});

/* a player who leans against the tilt with the arrow keys (full lean, no
 * automation firming), starting `react` s after the jolt */
function rideOut(g, react) {
  const r = g.G.route; let key = 0, hitT = null, peak = 0;
  const press = k => {
    if (k === key) return;
    if (key) g.key('keyup', key > 0 ? 'ArrowRight' : 'ArrowLeft');
    if (k) g.key('keydown', k > 0 ? 'ArrowRight' : 'ArrowLeft');
    key = k;
  };
  for (let t = 0; t < 5; t += 1 / 60) {
    g.step(1 / 60, quiet(g));
    if (hitT === null && !r.holes.length) hitT = t;
    if (hitT !== null && t - hitT >= react) {
      const a = g.G.angle, w = g.G.omega;
      press(Math.abs(a) < 0.012 && Math.abs(w) < 0.05 ? 0 : Math.sign(a + 0.3 * w));
    }
    peak = Math.max(peak, Math.abs(g.G.angle));
  }
  press(0);
  return peak;
}

test('a short centred tower rides out any hole untouched', () => {
  for (const n of [2, 4, 6]) for (const dir of [-1, 1]) {
    const g = road(n, 20, [{ at: 5, big: true, dir }]);
    g.step(4, quiet(g));
    assert.strictEqual(g.G.stack.length, n, n + ' crates, dir ' + dir);
  }
});

test('no single hole topples a centred tower when the player leans against it within 0.35 s', () => {
  for (const n of [8, 12, 16, 20, 25, 30]) for (const big of [false, true]) for (const top of ['standard', 'balloon', 'fragile']) {
    const g = road(n, 20, [{ at: 3, big, dir: 1 }], top);
    const peak = rideOut(g, 0.35);
    assert.strictEqual(g.G.stack.length, n, n + ' ' + top + (big ? ' big' : ' small') + ': lost ' + (n - g.G.stack.length) + ', peak ' + peak.toFixed(3));
  }
});

test('the jolt is capped: even a big hole on 25 crates at top speed stays inside ROUTE.holeKickMax', () => {
  const g = road(25, 20, [{ at: 0.01, big: true }]);
  g.step(1 / 60, quiet(g));
  assert.ok(g.G.omega <= g.T.ROUTE.holeKickMax + 0.05, 'omega ' + g.G.omega);
  const s = road(25, 20, [{ at: 0.01, big: false }]); s.step(1 / 60, quiet(s));
  assert.ok(g.G.omega >= s.G.omega, 'big never weaker than small');
});

test('no holes while stopped; a new leg plans its own; the noHoles hook clears them', () => {
  const g = atStop(6);
  assert.ok(g.G.route.holes.length > 0);
  const first = g.G.route.holes.slice();
  g.G.route.legLeft = 0.01; g.step(0.5);
  assert.notStrictEqual(g.G.route.phase, 'ride');
  assert.strictEqual(g.G.holeWarn, 0);
  g.T.newLeg();
  assert.notDeepStrictEqual(g.G.route.holes, first);
  g.G.noHoles = true; g.step(1 / 30);
  assert.strictEqual(g.G.route.holes.length, 0);
  g.T.newLeg();
  assert.strictEqual(g.G.route.holes.length, 0);
});

test('first pothole and first big pothole each teach once, for good; a hint on screen is never cut', () => {
  const g = road(4, 13, [{ at: 10 }, { at: 60, big: true }, { at: 120 }, { at: 180, big: true }]);
  g.G.hint = null;
  const seen = [];
  for (let t = 0; t < 16; t += 1 / 60) {
    g.step(1 / 60, quiet(g));
    if (g.G.hint && seen[seen.length - 1] !== g.G.hint.txt) seen.push(g.G.hint.txt);
  }
  assert.deepStrictEqual(seen.filter(s => /POTHOLE/.test(s)), ['POTHOLE! LEAN AGAINST IT', 'BIG POTHOLE! CRACKS FRAGILE']);
  assert.ok(g.T.SEEN.has('hole') && g.T.SEEN.has('bighole'));
  // remembered: a new run does not teach them again
  g.T.resetRun(); const r = g.G.route; r.legLeft = r.legLen = 2000; r.holes = [{ at: 5, big: true, dir: 1 }];
  g.G.hint = null; g.step(1, quiet(g));
  assert.ok(!g.G.hint || !/POTHOLE/.test(g.G.hint.txt), String(g.G.hint && g.G.hint.txt));
  const g2 = road(4, 13, [{ at: 20 }]);
  g2.G.hint = { txt: 'DEFUSER! DROP IT ON ICE', col: '#fff', t: 5, max: 5 };
  g2.step(2, quiet(g2));
  assert.strictEqual(g2.G.hint.txt, 'DEFUSER! DROP IT ON ICE');
});

test('a pothole lesson cut short comes back at a later hole', () => {
  const g = road(4, 13, [{ at: 10 }, { at: 80 }]);
  g.G.hint = null;
  let cut = false;
  for (let t = 0; t < 8; t += 1 / 60) {
    g.step(1 / 60, quiet(g));
    if (!cut && g.G.hint && /POTHOLE/.test(g.G.hint.txt)) { g.G.hint = { txt: 'PAIR ON TOP: ICE CREAM!', col: '#fff', t: 0.3, max: 0.3 }; cut = true; }
  }
  assert.ok(cut);
  assert.ok(g.T.SEEN.has('hole'), 'taught again at the second hole');
});

test('the edge icon stays on screen, above the badge toast, at any tower height', () => {
  for (const n of [2, 10, 30]) {
    const g = road(n, 13, [{ at: 10 }]);
    g.G.camOff = Math.max(0, 50 * n - 370);
    const y = g.T.holeWarnY();
    assert.ok(y > 0.4 * g.T.VH && y + 24 < g.T.badgeToastRect(g.T.VW, 0).y, n + ' crates: y ' + y);
  }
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
    if (!restarted && t > 12) { // mid-ride failure: a fresh leg is planned from the current speed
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

test('the icon shows the side the next hole pushes the tower, and the push goes that way', () => {
  for (const dir of [-1, 1]) {
    const g = road(8, 13, [{ at: 20, dir }, { at: 20 + 1.25 * 14, dir: -dir }]);
    g.step(0.5, quiet(g));
    assert.strictEqual(g.G.holeDir, dir, 'icon shows the first hole');
    const x0 = g.T.crateX(7);
    while (g.G.route.holes.length === 2) g.step(1 / 60, quiet(g));
    assert.strictEqual(g.G.holeDir, -dir, 'then the next one');
    g.step(0.2, quiet(g));
    assert.ok(Math.sign(g.G.angle) === dir, 'pushed to ' + dir + ', angle ' + g.G.angle);
    assert.ok(Math.sign(g.T.crateX(7) - x0) === dir, 'top moves to the shown side (right = forward)');
  }
});

test('countering the shown push just before the jolt keeps the tower calmer than reacting after it', () => {
  const peakWith = early => {
    const g = road(20, 13, [{ at: 25, big: true, dir: 1 }]);
    const r = g.G.route; let key = 0, peak = 0, hitT = null;
    const press = k => {
      if (k === key) return;
      if (key) g.key('keyup', key > 0 ? 'ArrowRight' : 'ArrowLeft');
      if (k) g.key('keydown', k > 0 ? 'ArrowRight' : 'ArrowLeft');
      key = k;
    };
    for (let t = 0; t < 5; t += 1 / 60) {
      g.step(1 / 60, quiet(g));
      if (hitT === null && !r.holes.length) hitT = t;
      const pre = early && hitT === null && g.G.holeWarn > 0 && g.G.holeWarn < 0.2;
      if (pre) press(g.G.holeDir); // the lean that counters a push to that side (as after a jolt)
      else if (hitT !== null && t - hitT >= 0.35) {
        const a = g.G.angle, w = g.G.omega;
        press(Math.abs(a) < 0.012 && Math.abs(w) < 0.05 ? 0 : Math.sign(a + 0.3 * w));
      } else if (!pre && hitT !== null) press(early ? key : 0);
      if (hitT !== null) peak = Math.max(peak, Math.abs(g.G.angle));
    }
    press(0);
    assert.strictEqual(g.G.stack.length, 20);
    return peak;
  };
  const early = peakWith(true), late = peakWith(false);
  assert.ok(early < late * 0.8, 'early ' + early.toFixed(3) + ' vs late ' + late.toFixed(3));
});

test('the first hole after a stop is warned the full 1.6 s while the bike still pulls away', () => {
  for (const stop of [2, 6, 11]) {
    const g = atStop(stop, 5);
    g.G.stack = Array.from({ length: 4 }, () => crate('standard'));
    const r = g.G.route, first = r.holes[0];
    assert.ok(first && g.G.speed === 0, 'leaves from a standstill');
    let shownAt = null, t = 0;
    while (r.holes[0] === first && t < 20) {
      g.step(1 / 60, () => { quiet(g)(); g.G.angle = 0; g.G.omega = 0; });
      t += 1 / 60;
      if (shownAt === null && g.G.holeWarn > 0 && g.G.holeWarn <= g.T.ROUTE.holeLead) shownAt = t;
    }
    const lead = t - shownAt;
    assert.ok(lead >= 1.55 && lead <= 1.65, 'stop ' + stop + ': warned ' + lead.toFixed(2) + ' s ahead');
  }
});

test('the icon is big only for a big next hole; a big one behind shows on the second dish', () => {
  const g = road(8, 13, [{ at: 20, big: false }, { at: 20 + 1.3 * 14, big: true }]);
  g.G.hint = null;
  let both = false;
  while (g.G.route.holes.length === 2) {
    g.step(1 / 60, quiet(g));
    if (g.G.holeSoon >= 2) {
      both = true;
      assert.strictEqual(g.G.holeBig, false);
      assert.strictEqual(g.G.holeBehindBig, true);
      assert.ok(!g.G.hint || !/BIG POTHOLE/.test(g.G.hint.txt), 'no big lesson for a small next hole');
    }
  }
  assert.ok(both);
  g.step(1 / 60, quiet(g));
  assert.strictEqual(g.G.holeBig, true);
});

test('render3d draws each planned hole on the road, reaching the wheel as it hits', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/function syncHoles\(\)/.test(src) && /syncHoles\(\);/.test(src));
  assert.ok(/const x = HOLE_HIT_X \+ 14 \* \(h\.at - pos\)/.test(src), 'hole at the trailer wheels when it hits');
  assert.ok(/HOLE_HIT_X = -41/.test(src) && /for \(const wx of \[-24, -58\]\)/.test(src), 'trailer wheels at x -24 and -58');
  assert.ok(/r\.passed/.test(src), 'passed holes stay drawn');
  // zebra stripes are boxes 2 high at y 0.55 (top 1.55): the hole's parts sit above them
  assert.ok(/M4\.makeScale\(30, 2, 692\);\s*M4\.setPosition\(base \+ j \* 60 - 210, 0\.55, -234\)/.test(src), 'zebra stripe height');
  const ys = [...src.matchAll(/(?:rim|pit)\.position\.y = ([0-9.]+)/g)].map(m => +m[1]);
  assert.ok(ys.length === 2 && ys.every(y => y - 0.2 > 1.55), 'hole drawn above the crossing: ' + ys);
  assert.ok(!/bumpG/.test(src), 'old bump hump removed');
});

console.log(pass + ' passed');
