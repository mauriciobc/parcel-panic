/* Loop P5 (plan "nível profissional"): the road climbs and drops. Each leg
 * gets a relief profile when it starts (flat at stops 1-2, up to 8 deg from
 * stop 8); climbing pulls the tower back and slows the bike, going down tips
 * it forward and speeds it up; the leg's length is timed with its ramps so it
 * still fits the stop's time budget; an icon warns 2 s before each ramp.
 * Run: node tests/loop12.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const DEG = Math.PI / 180;
const crate = t => ({ type: t, value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });
let seed = 11;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function atStop(stop, s) {
  const g = makeGame({ seed: s || 4 }); g.api.start();
  g.G.route.stop = stop - 1; g.G.speed = 0; g.T.newLeg();
  return g;
}
/* a tower on one long ramp of `deg` (sign = climb), at the stop's top speed, nothing else on the road */
function onRamp(n, deg, stop) {
  const g = atStop(stop || 20);
  g.G.stack = Array.from({ length: n }, () => crate('standard'));
  g.G.parcel = null; g.G.incoming = 9; g.G.hold = null; g.G.noHoles = true;
  g.G.speed = g.T.legSpeed(); g.G.angle = 0; g.G.omega = 0;
  const r = g.G.route; r.legLen = 3000; r.legLeft = 2900; r.rampFrom = 1; r.holes = []; r.birds = []; // 100 m in: on the ramp
  r.prof = [{ a: 50, b: 2800, g: deg * DEG, t: 0 }];
  g.G.slope = deg * DEG;
  return g;
}
const quiet = g => () => { g.G.incoming = 9; g.G.parcel = null; };

test('relief per stop: flat at 1-2, then the steepest ramp grows to 8 deg at stop 8', () => {
  const T = makeGame().T;
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 12].map(T.slopeMaxDeg), [0, 0, 3, 4, 5, 6, 7, 8, 8]);
  for (const s of [1, 2]) assert.strictEqual(atStop(s).G.route.prof.length, 0);
  for (const stop of [3, 5, 8, 14]) for (let k = 0; k < 30; k++) {
    const p = T.makeProfile(800, stop, rand);
    assert.ok(p.length > 0);
    for (const q of p) {
      const d = Math.abs(q.g) / DEG;
      assert.ok(d >= 2 - 1e-9 && d <= T.slopeMaxDeg(stop) + 1e-9, 'stop ' + stop + ': ' + d.toFixed(2) + ' deg');
      assert.ok(q.a >= T.ROUTE.slopeFlat0 && q.b <= 800 - T.ROUTE.slopeClear && q.b > q.a);
    }
  }
});

test('a leg starts and ends flat, and its road never climbs or drops too far', () => {
  for (const stop of [3, 8, 14, 20]) for (const s of [1, 2, 3, 4, 5]) {
    const g = atStop(stop, s), r = g.G.route, T = g.T;
    assert.strictEqual(T.slopeAt(10, r.legLen), 0);
    assert.strictEqual(T.slopeAt(r.legLen - T.ROUTE.slopeClear + 1, r.legLen), 0);
    let lo = 0, hi = 0;
    for (let m = 0; m <= r.legLen; m += 5) { const h = T.roadH(m, r.legLen); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    assert.ok(hi - lo < 40, 'stop ' + stop + ' seed ' + s + ': ' + (hi - lo).toFixed(1) + ' m of climb');
  }
});

test('legs with ramps still fit the time budget', () => {
  for (const stop of [3, 5, 8, 11, 14, 20]) for (const s of [1, 2, 3, 4, 5, 6]) {
    const g = atStop(stop, s), r = g.G.route, T = g.T;
    const secs = T.legRideTime(r.legLen, 0);
    assert.ok(secs <= T.legBudget(r.stop) + 0.05, 'stop ' + stop + ' seed ' + s + ': ' + secs.toFixed(1) + ' s');
  }
});

test('a real ride over the ramps reaches the stop within the budget', () => {
  for (const s of [2, 5]) {
    const g = atStop(9, s);
    g.G.noHoles = true; g.G.route.holes = []; g.G.route.birds = [];
    g.G.stack = Array.from({ length: 5 }, () => crate('standard'));
    let t = 0;
    while (g.G.route.phase === 'ride' && t < 90) { g.step(1 / 60, () => { quiet(g)(); g.G.angle = 0; g.G.omega = 0; }); t += 1 / 60; }
    assert.notStrictEqual(g.G.route.phase, 'ride');
    assert.ok(t <= g.T.legBudget(9) + 0.3, 'took ' + t.toFixed(1) + ' s');
  }
});

test('speed: up to -15% climbing an 8 deg ramp, +10% going down it', () => {
  const T = makeGame().T;
  assert.ok(Math.abs(T.slopeSpeed(8 * DEG) - 0.85) < 1e-9);
  assert.ok(Math.abs(T.slopeSpeed(-8 * DEG) - 1.10) < 1e-9);
  assert.strictEqual(T.slopeSpeed(0), 1);
  const up = onRamp(4, 6), down = onRamp(4, -6);
  up.step(4, quiet(up)); down.step(4, quiet(down));
  assert.ok(up.G.speed < up.T.legSpeed() * 0.92 && down.G.speed > down.T.legSpeed() * 1.04, up.G.speed + ' / ' + down.G.speed);
});

test('climbing pulls the tower back, going down tips it forward; the balance point moves 0.06 rad at 8 deg', () => {
  const T = makeGame().T;
  assert.ok(Math.abs(T.ROUTE.slopeTilt * Math.sin(8 * DEG) - 0.06) < 0.001);
  for (const n of [6, 12]) {
    const up = onRamp(n, 8), down = onRamp(n, -8);
    up.step(0.8, quiet(up)); down.step(0.8, quiet(down));
    assert.ok(up.G.angle < -0.01, n + ' up: ' + up.G.angle);
    assert.ok(down.G.angle > 0.01, n + ' down: ' + down.G.angle);
  }
  const flat = onRamp(12, 0); flat.step(0.8, quiet(flat));
  assert.ok(Math.abs(flat.G.angle) < 1e-6);
});

test('holding the lean on an 8 deg ramp keeps every crate, even 30, both ways', () => {
  for (const n of [10, 20, 30]) for (const deg of [8, -8]) {
    const g = onRamp(n, deg);
    let key = 0;
    const press = k => {
      if (k === key) return;
      if (key) g.key('keyup', key > 0 ? 'ArrowRight' : 'ArrowLeft');
      if (k) g.key('keydown', k > 0 ? 'ArrowRight' : 'ArrowLeft');
      key = k;
    };
    for (let t = 0; t < 9; t += 1 / 60) {
      g.step(1 / 60, quiet(g));
      if (t >= 0.35) { const a = g.G.angle, w = g.G.omega; press(Math.abs(a) < 0.012 && Math.abs(w) < 0.05 ? 0 : Math.sign(a + 0.3 * w)); }
    }
    press(0);
    assert.strictEqual(g.G.stack.length, n, n + ' crates, ' + deg + ' deg');
  }
});

test('a big pothole on a ramp, on the side the slope pulls, still costs no crate to a player holding the lean', () => {
  for (const n of [20, 30]) for (const deg of [2, 3, 5, 8, -5, -8]) for (const top of ['standard', 'balloon']) for (const k of [0, 3, 6]) {
    const g = onRamp(n, deg); g.G.noHoles = false;
    if (top === 'balloon') g.G.stack[n - 1] = crate('balloon');
    const r = g.G.route;
    r.holes = [{ at: 150 + k * 1.7, big: true, dir: deg > 0 ? -1 : 1 }]; // after ~4 s, at a few phases: the pull's side
    let key = 0;
    const press = k => {
      if (k === key) return;
      if (key) g.key('keyup', key > 0 ? 'ArrowRight' : 'ArrowLeft');
      if (k) g.key('keydown', k > 0 ? 'ArrowRight' : 'ArrowLeft');
      key = k;
    };
    let hitT = null;
    for (let t = 0; t < 9; t += 1 / 60) {
      g.step(1 / 60, quiet(g));
      if (hitT === null && !r.holes.length) hitT = t;
      const blind = hitT !== null && t - hitT < 0.35;  // the jolt's first 0.35 s: keeps holding what it held
      if (!blind && t > 0.35) { const a = g.G.angle, w = g.G.omega; press(Math.abs(a) < 0.012 && Math.abs(w) < 0.05 ? 0 : Math.sign(a + 0.3 * w)); }
    }
    press(0);
    assert.strictEqual(g.G.stack.length, n, n + ' ' + top + ' on ' + deg + ' deg, phase ' + k);
  }
});

test('the jolt cap drops to a quarter on any ramp', () => {
  const g = onRamp(10, 8); g.step(1, quiet(g));
  assert.ok(Math.abs(g.T.kickCap() - g.T.ROUTE.holeKickMax * 0.25) < 1e-6);
  const f = onRamp(10, 0); f.step(1, quiet(f));
  assert.ok(Math.abs(f.T.kickCap() - f.T.ROUTE.holeKickMax) < 1e-6);
});

test('no bird perches while the bike is on a ramp of 4 deg or more; no ramp sliver is kept', () => {
  for (const stop of [6, 9, 14]) for (const s of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const r = atStop(stop, s).G.route;
    for (const q of r.prof) assert.ok(q.b - q.a >= 25, 'sliver of ' + (q.b - q.a).toFixed(1) + ' m');
    for (const b of r.birds.filter(b => b.perch)) for (const q of r.prof) {
      if (Math.abs(q.g) < 4 * DEG) continue;
      assert.ok(b.t + 2.5 <= q.t || b.t - 0.5 >= q.tb, 'perched on a ' + (q.g / DEG).toFixed(1) + ' deg ramp');
    }
  }
});

test('no pothole on the steepest ramp of a leg', () => {
  for (const stop of [6, 9, 14]) for (const s of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const r = atStop(stop, s).G.route;
    if (!r.prof.length) continue;
    const st = r.prof.reduce((x, q) => (Math.abs(q.g) > Math.abs(x.g) ? q : x));
    for (const h of r.holes) assert.ok(h.at < st.a || h.at > st.b, 'hole at ' + h.at.toFixed(1) + ' on ' + st.a.toFixed(1) + '-' + st.b.toFixed(1));
  }
});

test('the slope icon counts down to each ramp from the planned time: a full 2 s, even from a stop', () => {
  for (const s of [1, 3, 6]) {
    const g = atStop(9, s);
    g.G.noHoles = true; g.G.route.holes = []; g.G.route.birds = [];
    g.G.stack = Array.from({ length: 5 }, () => crate('standard'));
    const r = g.G.route, first = r.prof[0];
    assert.ok(first && first.t > 2.5, 'first ramp time ' + (first && first.t));
    let shown = null, t = 0;
    while (t < 60) {
      g.step(1 / 60, () => { quiet(g)(); g.G.angle = 0; g.G.omega = 0; }); t += 1 / 60;
      const nr = g.T.nextRamp();
      if (shown === null && nr && nr.q === first && !nr.on && nr.eta <= g.T.ROUTE.slopeLead) shown = t;
      if (nr && nr.q === first && nr.on) break;
    }
    assert.ok(t - shown >= 1.9 && t - shown <= 2.15, 'seed ' + s + ': warned ' + (t - shown).toFixed(2) + ' s ahead');
  }
});

test('the HUD draws the ramp icon and the ramps on the progress bar without errors', () => {
  const g = atStop(9, 2);
  g.G.route.legLeft = g.G.route.legLen - (g.G.route.prof[0].a - 5);
  g.step(1 / 60);
  g.T.drawHUD(); g.T.drawSlopeWarn();
  assert.ok(g.T.nextRamp());
});

test('the noSlopes hook gives a flat road', () => {
  const g = makeGame({ seed: 3 }); g.G.noSlopes = true; g.api.start();
  g.G.route.stop = 9; g.T.newLeg();
  assert.strictEqual(g.G.route.prof.length, 0);
});

test('render3d bends the world with a shader height and turns the rig and half the camera with the slope', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  assert.ok(/PlaneGeometry\(5200, 723, 130, 1\)/.test(src), 'the road has segments to bend');
  assert.ok(/'#include <project_vertex>', PP_PROJECT/.test(src) && /ppW\.y \+= ppRoadH\( ppW\.x \);/.test(src));
  assert.ok(/for \(const root of \[worldG, rivalG, rivalShadow, checkpointG\]\)/.test(src), 'only the world is bent');
  assert.ok(/for \(const o of \[rigRoot, stackRoot,[^\]]*droneG, droneBeam, hazBird\]\)/.test(src), 'the rig turns as one');
  assert.ok(/camera\.rotateZ\(slopeVis\(\) \* 0\.5\)/.test(src), 'camera turns half the slope');
  assert.ok(/return TERRAIN\.relH\(st\.prof, pos, x\);/.test(src), 'same metres-to-x map as the holes (shared terrain module)');
  const terr = fs.readFileSync(path.join(__dirname, '..', 'src', 'terrain.js'), 'utf8');
  assert.ok(/const PPM = 14/.test(terr) && /const XOFF = 41/.test(terr), 'terrain mapping lives in one module');
  assert.ok(/rigFit\.a = Math\.atan2\(hf - hb, 174\);/.test(src), 'the rig sits on the road between its wheels, no lag');
  assert.ok(/o\.customDepthMaterial = ppDepth;/.test(src), 'bent shadows');
  assert.ok(/rotSlope\(s\.g\.position\);/.test(src), 'falling crates in the rig frame');
  // the chunks it replaces exist in this three.js build
  const vm = require('vm'), ctx = { console: { warn() {}, log() {} } }; ctx.window = ctx; ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'vendor', 'three.min.js'), 'utf8'), ctx);
  for (const k of ['lambert', 'basic']) for (const c of ['#include <common>', '#include <project_vertex>', '#include <worldpos_vertex>'])
    assert.ok(ctx.THREE.ShaderLib[k].vertexShader.includes(c), k + ' has ' + c);
});

console.log(pass + ' passed');
