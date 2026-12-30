/* Loop 7a: a smaller landing combo so the delivery is the main score (owner,
 * Dec 18: "Sim, diminuir o combo"). A perfect landing pays value × the combo
 * multiplier, which climbs 1 step every 3 good landings up to ×3 (was value ×
 * 2 × up to ×6). With smaller combos a "no X" customer pays ×2, and asks on a
 * carried leg ask for growth on top of the carried crates.
 * Run: node tests/loop7a.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
function crate(type, value) { return { type: type || 'standard', value: value || 10, offset: 0, frozen: false, squash: 0, bob: 0 }; }
function setup(n, combo) {
  const g = makeGame({ seed: 3 }); g.api.start(); g.step(1.2);
  const G = g.G;
  G.stack = Array.from({ length: n }, () => crate());
  G.angle = 0; G.omega = 0; G.noHoles = true; G.holeWarn = 0;
  G.combo = combo || 0;
  if (G.rival) G.rival.passed = true; // keep the +200 overtake out of the landing points
  return g;
}
/* a crate falling right onto the drawn top, so it lands perfect */
function perfectDrop(g, value, type) {
  const G = g.G, T = g.T;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX(), y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: type || 'standard', value: value || 10, kind: 'falling', frozen: false });
  const b0 = G.bonus, p0 = g.popups().length;
  g.step(1 / 60);
  return { pts: G.bonus - b0, pops: g.popups().slice(p0) };
}

test('the multiplier climbs 1 step every 3 good landings and stops at ×3', () => {
  const g = setup(1);
  const m = c => g.T.comboMult(c);
  assert.deepStrictEqual([0, 1, 2, 3, 5, 6, 8, 9, 30].map(m), [1, 1, 1, 2, 2, 3, 3, 3, 3]);
});

test('a perfect landing pays value × the multiplier, no extra ×2', () => {
  // combo 2 and 5: the landing that moves the ring up still pays at the old step
  for (const [combo, mult] of [[0, 1], [2, 1], [3, 2], [5, 2], [6, 3], [20, 3]]) {
    const g = setup(4, combo);
    const r = perfectDrop(g, 20, 'fragile');
    assert.strictEqual(r.pts, 20 * mult, 'combo ' + combo);
    assert.ok(r.pops.includes('PERFECT +' + 20 * mult), r.pops.join('|'));
  }
});

test('MULTIPLIER popup fires when a landing moves the ring up a step, and not at ×3', () => {
  let g = setup(4, 2);
  assert.ok(perfectDrop(g).pops.includes('MULTIPLIER ×2'));
  g = setup(4, 5);
  assert.ok(perfectDrop(g).pops.includes('MULTIPLIER ×3'));
  g = setup(4, 8);
  assert.ok(!perfectDrop(g).pops.some(p => p.startsWith('MULTIPLIER')), 'no step past ×3');
});

test('the ring fills a third per good landing and stays full at ×3', () => {
  const g = setup(1);
  const p = c => g.T.comboProg(c);
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 9].map(c => +p(c).toFixed(3)), [0, 0.333, 0.667, 0, 0.333, 0.667, 1, 1]);
});

test('the HUD ring and the api report the same multiplier', () => {
  const g = setup(4, 4);
  assert.strictEqual(g.api.state().mult, 2);
  assert.ok(g.drawn().includes('×2'), 'ring shows ×2');
  g.G.combo = 7;
  assert.strictEqual(g.api.state().mult, 3);
  assert.ok(g.drawn().includes('×3'));
});

test('a "no X" customer pays ×2 now, others still ×1.5', () => {
  const g = setup(1);
  assert.strictEqual(g.T.reqBonus({ kind: 'noTNT', n: 0 }), 2);
  assert.strictEqual(g.T.reqBonus({ kind: 'noBalloon', n: 0 }), 2);
  assert.strictEqual(g.T.reqBonus({ kind: 'crates', n: 12 }), 1.5);
});

test('on a carried leg every ask grows on top of the carried tower', () => {
  const g = setup(1);
  g.G.route.delivered = 10; // tier follows the stop
  const n = (kind, stop) => {
    for (let i = 0; i < 400; i++) { const r = g.T.makeRequest(stop, null); if (r.kind === kind) return r.n; }
    throw new Error(kind + ' never picked');
  };
  g.G.route.lastTower = 20; g.G.stack = Array.from({ length: 18 }, () => crate());
  g.G.route.carry = 0;
  assert.strictEqual(n('crates', 3), 25, 'fresh leg: 20 × 1.15 + 2');
  g.G.route.carry = 1;
  // base 18 + 0.6 × 20 = 30 → 30 × 1.15 = 34.5 → 35 + 2
  assert.strictEqual(n('crates', 3), 37);
  assert.strictEqual(n('icecream', 4), 9, '30 × 25% + 1 (owner, Dec 30)');
  assert.strictEqual(n('fragile', 4), 4, '30 × 13%');
  // a carried tower near the 40 cap still has to grow by at least 10
  g.G.route.lastTower = 30; g.G.stack = Array.from({ length: 36 }, () => crate());
  assert.strictEqual(n('crates', 3), 46, 'carrying 36: the cap moves to 36 + 10');
  g.G.route.carry = 0;
  assert.strictEqual(n('crates', 3), 37, 'not carrying: last tower 30 → 37, cap 40 as before');
});

console.log(pass + ' passed');
