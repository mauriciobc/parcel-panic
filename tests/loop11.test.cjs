/* Loop P4 (plan "nível profissional"): from stop 4 a big grey bird crosses
 * at the tower's top, planned with the potholes when the leg starts, warned
 * ROUTE.birdLead s ahead by a shriek and an edge icon at its height, and
 * pushes the tower backward (the way it flies), capped by ROUTE.birdKickMax.
 * Run: node tests/loop11.test.cjs */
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
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function atStop(stop, s) {
  const g = makeGame({ seed: s || 4 }); g.api.start();
  g.G.route.stop = stop - 1; g.G.speed = 0; g.T.newLeg();
  return g;
}
/* a tower at the stop's top speed with exactly these birds (crossing in s) and no holes */
function sky(n, stop, inS, top) {
  const g = atStop(stop || 13);
  g.G.stack = Array.from({ length: n }, (_, i) => crate(i === n - 1 && top ? top : 'standard'));
  g.G.parcel = null; g.G.incoming = 9; g.G.hold = null;
  g.G.speed = g.T.legSpeed(); g.G.angle = 0; g.G.omega = 0;
  const r = g.G.route; r.legLeft = r.legLen = 3000; r.rampFrom = 1; r.holes = []; r.t = 0;
  r.birds = inS.map(t => ({ t })); g.G.bird = null;
  return g;
}
const quiet = g => () => { g.G.incoming = 9; g.G.parcel = null; };

test('birds per leg: none before stop 4, one at 4-5, two at 6-7, three from 8', () => {
  const T = makeGame().T;
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 12, 20].map(T.birdsFor), [0, 0, 0, 1, 1, 2, 2, 3, 3, 3]);
  for (const stop of [1, 3]) assert.strictEqual(atStop(stop).G.route.birds.length, 0);
});

test('planned birds keep clear of potholes, of each other, of the start and of the last 60 m', () => {
  const T = makeGame().T;
  for (const stop of [4, 6, 8, 13, 20]) {
    const g = atStop(stop), len = g.G.route.legLen;
    let placed = 0;
    for (let k = 0; k < 25; k++) {
      const holes = g.T.planHoles(len, 0, T.ROUTE.rampStart, stop, rand); // g: legSpeed() reads its stop
      const bs = g.T.planBirds(holes, len, 0, T.ROUTE.rampStart, stop, rand);
      placed += bs.length;
      // the time the ride from a stop reaches len - 60 m (same pull-away and ramp)
      let t = 0, d = 0, v = 0; const top = g.T.legSpeed(), k = 1 - Math.exp(-1.5 / 30);
      while (d < len - T.ROUTE.holeClear) { v += (top * T.rampFrac(d / len, T.ROUTE.rampStart) * g.T.slopeSpeed(g.T.slopeAt(d, len)) - v) * k; d += v / 30; t += 1 / 30; }
      bs.forEach((b, i) => {
        assert.ok(b.t >= T.ROUTE.birdFirst, 'first ' + b.t);
        assert.ok(b.t + 1.2 <= t + 1e-6, 'gone before the last 60 m: ' + (b.t + 1.2).toFixed(2) + ' vs ' + t.toFixed(2));
        for (const h of holes) assert.ok(Math.abs(h.t - b.t) >= T.ROUTE.birdHoleGap, 'near a hole: ' + (h.t - b.t));
        if (i) assert.ok(b.t - bs[i - 1].t >= T.ROUTE.birdGap, 'gap ' + (b.t - bs[i - 1].t));
      });
    }
    assert.ok(placed >= 25 * T.birdsFor(stop) * 0.9, 'stop ' + stop + ': ' + placed + ' birds placed');
  }
});

test('a bird is called birdLead s ahead, aimed at the top, and pushes the tower backward', () => {
  const g = sky(10, 13, [2]);
  let calledAt = null, t = 0;
  while (t < 2.5) {
    g.step(1 / 60, quiet(g)); t += 1 / 60;
    if (calledAt === null && g.G.bird) { calledAt = t; assert.strictEqual(g.G.bird.level, 9.5); assert.strictEqual(g.G.bird.dir, -1); }
  }
  assert.ok(Math.abs(2 - calledAt - g.T.ROUTE.birdLead) < 0.05, 'called ' + (2 - calledAt).toFixed(2) + ' s ahead');
  assert.ok(g.G.bird && g.G.bird.hit, 'hit');
  assert.ok(g.G.angle < -0.01, 'pushed backward: ' + g.G.angle);
  g.step(1.5, quiet(g));
  assert.strictEqual(g.G.bird, null, 'gone after the crossing');
});

test('a tower that shrank below the bird after it held its height is missed', () => {
  const g = sky(10, 13, [2]);
  g.step(1.9, quiet(g)); // past the commit (0.12 s before the crossing)
  assert.ok(g.G.bird);
  g.G.stack.length = 6;
  g.step(0.5, quiet(g));
  assert.strictEqual(g.G.bird.hit, false);
  assert.ok(Math.abs(g.G.angle) < 1e-6);
});

test('a bird kick stays inside birdKickMax and uses birdKick at the same height and speed', () => {
  const g = sky(12, 13, [0.02]);
  g.step(1 / 60, quiet(g)); // called
  g.step(1 / 60, quiet(g)); // crosses and hits
  assert.ok(g.G.bird && g.G.bird.hit);
  const bird = Math.abs(g.G.omega);
  assert.ok(bird > 0 && bird <= g.T.kickCap() + 1e-6, 'bird ' + bird + ' vs cap ' + g.T.kickCap());
  assert.ok(g.T.ROUTE.birdKick > 0 && g.T.ROUTE.birdKick < 1, 'birdKick scales the jolt: ' + g.T.ROUTE.birdKick);
});

test('no bird topples a centred tower when the player leans against it within 0.35 s', () => {
  for (const n of [8, 16, 25, 30]) for (const top of ['standard', 'balloon']) {
    const g = sky(n, 20, [1.6], top);
    let key = 0, hitT = null;
    const press = k => {
      if (k === key) return;
      if (key) g.key('keyup', key > 0 ? 'ArrowRight' : 'ArrowLeft');
      if (k) g.key('keydown', k > 0 ? 'ArrowRight' : 'ArrowLeft');
      key = k;
    };
    for (let t = 0; t < 6; t += 1 / 60) {
      g.step(1 / 60, quiet(g));
      if (hitT === null && g.G.bird && g.G.bird.crossed) hitT = t;
      if (hitT !== null && t - hitT >= 0.35) {
        const a = g.G.angle, w = g.G.omega;
        press(Math.abs(a) < 0.012 && Math.abs(w) < 0.05 ? 0 : Math.sign(a + 0.3 * w));
      }
    }
    press(0);
    assert.strictEqual(g.G.stack.length, n, n + ' ' + top);
  }
});

test('on a real ride, every bird crosses away from the holes and the stop, one at a time', () => {
  for (const s of [3, 5, 8]) {
    const g = atStop(9, s);
    g.G.stack = Array.from({ length: 6 }, () => crate('standard'));
    const r = g.G.route;
    const jolts = [], crossings = [];
    let t = 0, prevHoles = r.holes.length, prevBird = null;
    while (r.phase === 'ride' && t < 90) {
      g.step(1 / 60, () => { quiet(g)(); g.G.angle = 0; g.G.omega = 0; });
      t += 1 / 60;
      if (r.holes.length < prevHoles) jolts.push(r.t);
      prevHoles = r.holes.length;
      const b = g.G.bird;
      if (b && b.crossed && prevBird !== b) { crossings.push([r.t, r.legLeft]); prevBird = b; }
    }
    assert.strictEqual(crossings.length, g.T.birdsFor(9), 'seed ' + s);
    for (const [ct, left] of crossings) {
      assert.ok(left >= g.T.ROUTE.holeClear - 1, 'crossed ' + left.toFixed(1) + ' m from the stop');
      for (const jt of jolts) assert.ok(Math.abs(jt - ct) >= g.T.ROUTE.birdHoleGap - 0.05, 'bird ' + ct.toFixed(2) + ' vs jolt ' + jt.toFixed(2));
    }
  }
});

test('first bird teaches once, for good; a calm road (noHoles) has no birds', () => {
  const g = sky(6, 13, [2, 8]);
  g.G.hint = null;
  const seen = [];
  for (let t = 0; t < 10; t += 1 / 60) { g.step(1 / 60, quiet(g)); if (g.G.hint && seen[seen.length - 1] !== g.G.hint.txt) seen.push(g.G.hint.txt); }
  assert.deepStrictEqual(seen.filter(s => /BIRD/.test(s)), ['BIRD! FOLLOW THE ARROW']);
  assert.ok(g.T.SEEN.has('bird'));
  const c = sky(6, 13, [1]); c.G.noHoles = true; c.step(2, quiet(c));
  assert.strictEqual(c.G.bird, null);
  c.T.newLeg(); assert.strictEqual(c.G.route.birds.length, 0);
});

test('a failed delivery on the road drops the bird in flight; the new leg plans its own', () => {
  const g = sky(6, 13, [2]);
  g.step(1, quiet(g));
  assert.ok(g.G.bird);
  g.T.failDelivery('TEST');
  assert.strictEqual(g.G.bird, null);
  assert.strictEqual(g.G.route.birds.length, g.T.birdsFor(g.G.route.stop));
});

test('the bird icon (2D fallback) sits on screen, above the ramp warning', () => {
  const T = makeGame().T;
  for (const n of [1, 10, 30]) {
    const g = sky(n, 13, [1]);
    g.G.camOff = Math.max(0, 50 * n - 370);
    const y = g.T.birdWarnY(n - 0.5);
    assert.ok(y >= 150 && y <= g.T.roadWarnY() - 54, n + ' crates: ' + y);
  }
});

test('what the bird hits decides the effect: TNT lights, ice freezes it, fragile cracks, others rock', () => {
  const hit = (top, extra) => {
    const g = sky(8, 13, [0.5], top);
    Object.assign(g.G.stack[7], extra || {});
    const rep0 = g.G.route.rep;
    g.step(0.7, () => { quiet(g)(); g.G.detachCd = 99; });
    return { g, b: g.G.bird, n: g.G.stack.length, angle: g.G.angle, top: g.G.stack[7], rep: g.G.route.rep - rep0 };
  };
  const tnt = hit('explosive');
  assert.strictEqual(tnt.n, 8, 'the tower stays whole');
  assert.ok(tnt.top.fuse > 0, 'the fuse is lit');
  assert.ok(Math.abs(tnt.angle) < 1e-6, 'no push');
  assert.strictEqual(tnt.rep, 0);
  for (const dud of [{ defused: true }, { cracked: true }]) {
    const d = hit('explosive', dud);
    assert.strictEqual(d.n, 8, 'a dud does not blow: ' + JSON.stringify(dud));
    assert.ok(d.angle < -0.01, 'it only rocks the tower');
  }
  const ice = hit('icecream');
  assert.ok(ice.b && ice.b.frozen && ice.n === 8 && Math.abs(ice.angle) < 1e-6, 'ice cream freezes the bird, no push');
  const clump = hit('standard', { frozen: true });
  assert.ok(clump.b.frozen && Math.abs(clump.angle) < 1e-6, 'a frozen clump does too');
  const fr = hit('fragile');
  assert.ok(fr.top.cracked && fr.angle < -0.01, 'fragile cracks and rocks');
  const st = hit('standard');
  assert.ok(!st.top.cracked && st.angle < -0.01 && st.n === 8, 'a plain crate only rocks');
  const bal = hit('balloon');
  assert.ok(bal.angle < -0.01 && bal.n === 8, 'a balloon only rocks');
});

test('a fuse lit by a bird that burns out on the last delivery ends the run without crashing', () => {
  const g = sky(3, 13, [], 'explosive');
  g.G.route.rep = 1;
  g.G.stack = g.G.stack.slice(-1);
  g.G.stack[0].fuse = 0.1;
  g.step(0.3, quiet(g));
  assert.strictEqual(g.G.over, true);
});

test('covering a TNT with a new crate in time saves it: the bird hits the cover', () => {
  const g = sky(8, 13, [1.5], 'explosive');
  g.step(0.3, quiet(g));
  assert.ok(g.G.bird && g.T.liveTNT(g.T.birdTarget(g.G.bird)), 'the icon shows a TNT target');
  g.G.stack.push(crate('standard')); // a crate lands on the TNT before the bird holds its height
  g.step(1.5, () => { quiet(g)(); g.G.detachCd = 99; });
  assert.strictEqual(g.G.stack.length, 9, 'tower whole');
  assert.ok(g.G.bird === null || g.G.bird.hit);
  assert.ok(!g.G.stack.some(c => c.fuse > 0), 'the cover kept the fuse unlit');
  // covered with ice cream: the bird freezes (and the existing ice rule defuses the TNT)
  const h = sky(8, 13, [1.5], 'explosive');
  h.step(0.3, quiet(h));
  h.G.stack.push(crate('icecream'));
  h.step(1.3, () => { quiet(h)(); h.G.detachCd = 99; });
  assert.ok(h.G.bird && h.G.bird.frozen && h.G.stack.length === 9);
});

test('covered in the last moment: the bird hits the TNT but a lit one is only ever on top', () => {
  const g = sky(8, 13, [1.5], 'explosive');
  g.step(1.4, quiet(g)); // inside the last 0.12 s
  g.G.stack.push(crate('standard'));
  g.step(0.5, () => { quiet(g)(); g.G.detachCd = 99; });
  assert.ok(g.G.bird && g.G.bird.hit);
  assert.strictEqual(g.G.stack.length, 9);
  assert.ok(!g.G.stack.some(c => c.fuse > 0));
  assert.ok(g.G.angle < -0.01, 'it only rocks the tower');
});

test('a tower under 4 crates gets no bird', () => {
  const g = sky(3, 13, [2]);
  g.step(2.5, quiet(g));
  assert.strictEqual(g.G.bird, null);
  assert.ok(Math.abs(g.G.angle) < 1e-6);
});

/* a perching bird crossing in `inS` s, landing on side `dir` */
function perchSky(n, inS, top, dir) {
  const g = sky(n, 20, [], top);
  g.G.route.birds = [{ t: inS, perch: true }];
  const step = g.step; // the side is random at its call: pin it to `dir` until it lands
  g.step = (sec, cb) => step(sec, () => { if (g.G.bird && !g.G.bird.crossed) g.G.bird.dir = dir; return cb && cb(); });
  return g;
}

test('perching birds: only from stop 6, about a third of them, sitting clear of the holes', () => {
  const T = makeGame().T;
  for (const stop of [4, 5]) { const g = atStop(stop); for (let k = 0; k < 20; k++) assert.ok(g.T.planBirds([], 600, 0, 0.55, stop, rand).every(b => !b.perch)); }
  let perch = 0, all = 0;
  for (const stop of [6, 9, 13]) {
    const g = atStop(stop), len = g.G.route.legLen;
    for (let k = 0; k < 40; k++) {
      const holes = g.T.planHoles(len, 0, T.ROUTE.rampStart, stop, rand);
      const bs = g.T.planBirds(holes, len, 0, T.ROUTE.rampStart, stop, rand);
      for (const b of bs) {
        all++; if (!b.perch) continue; perch++;
        for (const h of holes) assert.ok(h.t < b.t - T.ROUTE.birdHoleGap || h.t > b.t + T.ROUTE.birdPerchT + T.ROUTE.birdHoleGap, 'hole while it sits');
      }
      for (let i = 1; i < bs.length; i++) {
        const prevStay = bs[i - 1].perch ? T.ROUTE.birdPerchT + 1 : 1.2;
        assert.ok(bs[i].t - T.ROUTE.birdLead >= bs[i - 1].t + prevStay, 'one on screen at a time');
      }
    }
  }
  assert.ok(perch / all > 0.2 && perch / all < 0.5, perch + '/' + all);
});

test('a perching bird lands on the top crate and weighs on its side for 2 s, then leaves', () => {
  for (const dir of [-1, 1]) {
    const g = perchSky(12, 1.6, null, dir);
    g.step(1.7, quiet(g));
    const b = g.G.bird;
    assert.ok(b && b.perched && b.dir === dir, 'perched on side ' + dir);
    g.step(1.2, quiet(g)); // nobody leans
    assert.ok(Math.sign(g.G.angle) === dir && Math.abs(g.G.angle) > 0.02, 'pulled to its side: ' + g.G.angle);
    g.step(1, quiet(g));
    assert.ok(!b.perched, 'left after 2 s');
  }
});

test('holding the lean against a perched bird keeps every crate, even 30', () => {
  for (const n of [10, 20, 30]) {
    const g = perchSky(n, 1.6, null, 1);
    let key = 0, landT = null;
    const press = k => {
      if (k === key) return;
      if (key) g.key('keyup', key > 0 ? 'ArrowRight' : 'ArrowLeft');
      if (k) g.key('keydown', k > 0 ? 'ArrowRight' : 'ArrowLeft');
      key = k;
    };
    for (let t = 0; t < 6; t += 1 / 60) {
      g.step(1 / 60, quiet(g));
      if (landT === null && g.G.bird && g.G.bird.perched) landT = t;
      if (landT !== null && t - landT >= 0.6) {
        const a = g.G.angle, w = g.G.omega;
        press(Math.abs(a) < 0.012 && Math.abs(w) < 0.05 ? 0 : Math.sign(a + 0.3 * w));
      }
    }
    press(0);
    assert.strictEqual(g.G.stack.length, n, n + ' crates');
  }
});

test('a crate dropped on a perched bird scares it off at once', () => {
  const g = perchSky(8, 1.6, null, 1);
  g.step(1.8, quiet(g));
  const b = g.G.bird;
  assert.ok(b.perched);
  g.G.stack.push(crate('standard'));
  g.step(1 / 60, quiet(g));
  assert.ok(!b.perched && b.leftAt !== undefined);
});

test('a perching bird lands softly: no blast on TNT, frozen on ice, no crack on fragile', () => {
  const tnt = perchSky(8, 0.8, 'explosive', 1);
  assert.ok(!tnt.T.liveTNT(tnt.T.birdTarget({ perch: true, level: 7.5 })), 'no red TNT warning for a percher');
  tnt.step(1.5, () => { quiet(tnt)(); tnt.G.detachCd = 99; });
  assert.strictEqual(tnt.G.stack.length, 8); assert.ok(tnt.G.bird.perched);
  const ice = perchSky(8, 0.8, 'icecream', 1);
  ice.step(1.5, quiet(ice));
  assert.ok(ice.G.bird.frozen && !ice.G.bird.perched && Math.abs(ice.G.angle) < 1e-6);
  const fr = perchSky(8, 0.8, 'fragile', 1);
  fr.step(1, () => { quiet(fr)(); fr.G.detachCd = 99; });
  assert.ok(fr.G.bird.perched && !fr.G.stack[7].cracked);
});

test('first perching bird teaches its own lesson once', () => {
  const g = perchSky(8, 2, null, 1);
  g.G.hint = null; g.G.hintFreeze = true; // keep the hint slot clear of the random ice-cream preview
  const seen = [];
  for (let t = 0; t < 3; t += 1 / 60) { g.step(1 / 60, quiet(g)); if (g.G.hint && seen[seen.length - 1] !== g.G.hint.txt) seen.push(g.G.hint.txt); }
  assert.ok(seen.includes('BIRD LANDS: HOLD THE LEAN'), seen.join(' | '));
});

test('render3d flies the bird at the top crate in the tower plane and tumbles it after a hit', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/function syncHazBird\(\)/.test(src) && /syncHazBird\(\);/.test(src));
  assert.ok(/const cx = tiltX\(i\), cy = STACK_BASE \+ stackMapY\(b\.level \* PH\) \* Math\.cos\(SIM\.angle\);/.test(src), 'aims at the displayed crate');
  assert.ok(/x = face - BIRD_V \* t/.test(src) && /const face = cx \+ BIRD_REACH;/.test(src), 'beak meets the crate face as it crosses (t = 0)');
  assert.ok(/else if \(b\.frozen\)/.test(src) && /hazBird\.userData\.ice\.visible = icy/.test(src), 'a frozen bird drops inside its ice block');
  assert.ok(/if \(b\.perch\) \{/.test(src) && /tiltX\(n\) \+ b\.dir \* 16/.test(src), 'a percher sits on the top lid, on its side');
});

console.log(pass + ' passed');
