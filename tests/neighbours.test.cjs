/* Loop M5 (owner, Dec 30; Game Mechanic Mixer cards 077 Inventory positioning
 * + 078 Symbol interactions + 081 Heat without stacking): crates change with
 * the crates they touch, and an effect counts once. Run: node tests/neighbours.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50, safe: 25 };
const crate = (type, extra) => Object.assign({ type: type || 'standard', value: VAL[type || 'standard'], offset: 0, frozen: false, squash: 0, bob: 0 }, extra);
function setup(list, seed) {
  const g = makeGame({ seed: seed || 3 }); g.api.start(); g.step(1.2);
  const G = g.G;
  G.stack = list.map(t => typeof t === 'string' ? crate(t) : t);
  G.noHoles = true; G.route.holes = []; G.route.birds = []; G.route.prof = []; G.bird = null;
  G.route.legLen = G.route.legLeft = 3000; G.angle = 0; G.omega = 0; G.detachCd = 0; G.hint = null;
  G.parcel = null; G.hold = null; G.incoming = 99;
  return g;
}
const land = (g, type) => g.T.attach({ x: g.T.aimX(), y: 0, type, value: VAL[type], kind: 'falling' });
const top = g => g.G.stack.at(-1);
const hold = (g, ratio, s) => { for (let i = 0; i < Math.round(s * 60); i++) { g.G.angle = ratio * g.T.fallAngle(top(g)); g.G.omega = 0; g.step(1 / 60); } };

test('a fragile between two balloons floats: one more balloon of lift, said once', () => {
  const g = setup(['standard', 'balloon', 'fragile']);
  assert.strictEqual(g.T.balloonCount(), 1);
  land(g, 'balloon');
  assert.ok(g.T.cradled(2), 'cradled');
  assert.strictEqual(g.T.balloonCount(), 3, '2 balloons + the cradled fragile');
  assert.ok(g.popups().includes('CRADLED: IT FLOATS'));
  assert.strictEqual(g.G.cradles, 1);
  land(g, 'standard'); land(g, 'balloon');
  assert.strictEqual(g.G.cradles, 1, 'not said again');
  assert.strictEqual(g.T.crackCrate(g.G.stack[2], 0, 0), false, 'and it cannot crack');
});

test('a cradle counts once, whatever touches it; a lone balloon only pads', () => {
  const g = setup(['balloon', 'fragile', 'balloon', 'fragile', 'balloon']);
  assert.strictEqual(g.T.balloonCount(), 5, '3 balloons + 2 cradled fragile, each once');
  const h = setup(['balloon', 'fragile', 'standard']);
  assert.ok(!h.T.cradled(1));
  assert.strictEqual(h.T.balloonCount(), 1);
  assert.strictEqual(h.T.crackCrate(h.G.stack[1], 0, 0), false, 'still padded by one balloon');
});

test('ice on both sides insulates a fragile once (heat without stacking)', () => {
  const g = setup([crate('icecream', { frozen: true }), 'fragile', crate('icecream', { frozen: true })]);
  g.T.syncSynergy();
  assert.strictEqual(g.G.stack[1].insulated, true);
  assert.strictEqual(g.popups().filter(p => p === 'INSULATED!').length <= 1, true, 'one popup at most');
  g.T.syncSynergy();
  assert.strictEqual(g.popups().filter(p => p === 'INSULATED!').length <= 1, true, 'no second one');
});

test('a TNT sitting on a balloon does not light when the tower tips; on a plain crate it does', () => {
  const g = setup(['standard', 'standard', 'balloon', 'explosive']);
  assert.ok(g.T.steadyFuse());
  hold(g, 0.8, 1);
  assert.ok(!top(g).fuse, 'steady fuse');
  const h = setup(['standard', 'standard', 'standard', 'explosive']);
  assert.ok(!h.T.steadyFuse());
  hold(h, 0.8, 1);
  assert.ok(top(h).fuse > 0, 'lit as before');
});

test('a bird still lights a TNT on a balloon; landing it there says STEADY FUSE', () => {
  const g = setup(['standard', 'standard', 'balloon']);
  land(g, 'explosive');
  assert.ok(g.popups().includes('STEADY FUSE'));
  g.T.hitBird({ level: 3.5, dir: -1 }, 4, 0);
  assert.ok(top(g).fuse > 0, 'the bird lights it');
});

/* bonus that landing `type` on `list` gives beyond a plain landing of the same crate */
function extra(list, type, control) {
  const g = setup(list), b0 = g.G.bonus; land(g, type);
  const c = setup(control), c0 = c.G.bonus; land(c, type);
  return { g, d: (g.G.bonus - b0) - (c.G.bonus - c0) };
}
test('three fragile in a row pay +45 and three TNT +75, once per trio', () => {
  let r = extra(['standard', 'fragile', 'fragile'], 'fragile', ['standard', 'standard', 'standard']);
  assert.strictEqual(r.d, 45);
  assert.ok(r.g.popups().includes('THREE OF A KIND +45'));
  assert.strictEqual(r.g.G.kindTrios, 1);
  land(r.g, 'fragile');
  assert.strictEqual(r.g.G.kindTrios, 1, 'a fourth is not a new trio');
  r = extra(['standard', 'explosive', 'explosive'], 'explosive', ['standard', 'standard', 'standard']);
  assert.strictEqual(r.d, 75);
});

test('a cracked crate still counts; plain crates, balloons and ice cream pay no trio bonus (they keep theirs)', () => {
  let r = extra(['standard', crate('fragile', { cracked: true }), 'fragile'], 'fragile', ['standard', 'standard', 'standard']);
  assert.strictEqual(r.d, 45, 'a cracked crate still makes the trio (it already loses half its own value)');
  r = extra(['standard', 'standard', 'standard'], 'standard', ['fragile', 'fragile', 'icecream']);
  assert.strictEqual(r.g.G.kindTrios || 0, 0, 'plain crates');
  const b = setup(['standard', 'balloon', 'balloon']);
  land(b, 'balloon');
  assert.ok(b.popups().some(p => p.startsWith('BIG LIFT')), 'balloons: BIG LIFT');
  assert.ok(!b.popups().some(p => p.startsWith('THREE OF A KIND')) && !(b.G.kindTrios > 0), 'not a second bonus');
});

test('the queue brings the neighbour runs, and never against the customer', () => {
  const seen = {};
  for (let seed = 1; seed <= 200; seed++) {
    for (const q of [{ kind: 'crates', n: 15 }, { kind: 'noBalloon', n: 0 }, { kind: 'noTNT', n: 0 }]) {
      const g = makeGame({ seed }); g.api.start();
      const r = g.G.route;
      r.stop = 7; r.delivered = 7; r.level = null; r.request = q; r.legLen = 500;
      g.T.planQueue(r);
      const plan = r.plan.join(',');
      for (const [k, re] of [['cradle', /balloon,fragile,balloon/], ['steady', /balloon,explosive/], ['fragile3', /fragile,fragile,fragile/], ['tnt3', /explosive,explosive,explosive/]]) {
        if (re.test(plan)) seen[q.kind + ':' + k] = (seen[q.kind + ':' + k] || 0) + 1;
      }
    }
  }
  for (const k of ['cradle', 'steady', 'fragile3', 'tnt3']) assert.ok(seen['crates:' + k] >= 10, k + ' shows up: ' + seen['crates:' + k]);
  assert.ok(!seen['noBalloon:cradle'] && !seen['noBalloon:steady'], 'no balloons for NO BALLOONS');
  assert.ok(!seen['noTNT:tnt3'] && !seen['noTNT:steady'], 'no TNT runs for NO TNT');
});

test('balloon trios stay the likeliest run', () => {
  const g = makeGame({ seed: 1 }), C = g.T.COMBOS;
  for (const k of Object.keys(C)) if (k !== 'balloons') assert.ok(C.balloons.w > C[k].w, k);
  const count = {};
  for (let i = 0; i < 4000; i++) { const k = g.T.pickCombo(Object.keys(C)); count[k] = (count[k] || 0) + 1; }
  assert.ok(count.balloons > 1.5 * count.fuse, JSON.stringify(count));
});

test('the new words exist in both languages', () => {
  for (const lang of ['en', 'pt-BR']) {
    const g = makeGame({ seed: 1, lang });
    for (const k of ['pop.cradle', 'pop.steadyFuse', 'pop.kindTrio']) assert.notStrictEqual(g.I18N.t(k), k, lang + ' ' + k);
  }
});

console.log(pass + ' passed');
