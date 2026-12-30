/* Loop M4 (owner, Dec 29; Game Mechanic Mixer cards 189 Reserve piece + 312
 * Next piece preview): a HOLD tile keeps one crate for later, 20 points a swap
 * (owner, Dec 30), and NEXT shows the two crates coming. Run: node tests/reserve.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const TOUCH = { pointerType: 'touch' };
const crate = t => ({ type: t || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });
function setup(seed) {
  const g = makeGame({ seed: seed || 5 }); g.api.start(); g.step(1.2);
  const G = g.G; G.noHoles = true; G.holeWarn = 0; G.noBirds = true;
  G.stack = [crate(), crate(), crate()];
  G.bonus = 500; // enough points to pay for swaps
  assert.ok(G.parcel && G.incoming <= 0, 'a crate on the claw');
  return g;
}
const tapAt = (g, q) => { const x = q.x + q.w / 2, y = q.y + q.h / 2; g.pointer('pointerdown', x, y, TOUCH); g.advanceClock(80); g.pointer('pointerup', x, y, TOUCH); };
const until = (g, f, max) => { let t = 0; while (!f() && t < (max || 3)) { g.step(1 / 60); t += 1 / 60; } return f(); };

test('a tap on HOLD keeps the claw crate and the next one comes sooner', () => {
  const g = setup(), G = g.G, held = G.parcel.type, coming = G.preview.type, n = G.stack.length;
  tapAt(g, g.T.reserveRect());
  assert.strictEqual(G.reserve.type, held);
  assert.strictEqual(g.api.state().reserve, held);
  assert.strictEqual(G.parcel, null);
  assert.strictEqual(G.stack.length, n, 'nothing dropped');
  assert.ok(!G.debris.some(d => d.kind === 'falling'), 'nothing falling');
  assert.ok(until(g, () => G.parcel && G.incoming <= 0, 0.9), 'the next crate is on the claw within 0.9 s');
  assert.strictEqual(G.parcel.type, coming, 'the queue goes on in order');
});

test('every swap costs 20 points, as many as you like', () => {
  const g = setup(), G = g.G, score = () => G.scoreF + G.bonus;
  G.reserve = { type: 'balloon', value: 30 };
  const was = G.parcel.type, s0 = score();
  assert.strictEqual(g.api.reserve(), true);
  assert.strictEqual(G.parcel.type, 'balloon');
  assert.strictEqual(G.reserve.type, was);
  assert.strictEqual(Math.round(s0 - score()), 20, 'paid 20');
  assert.ok(g.popups().includes('−20'));
  assert.strictEqual(g.api.reserve(), true, 'a second swap right away');
  assert.strictEqual(G.parcel.type, was);
  assert.strictEqual(G.reserve.type, 'balloon');
  assert.strictEqual(Math.round(s0 - score()), 40);
  assert.strictEqual(G.reserveSwaps, 2); assert.strictEqual(G.reserveSpent, 40);
});

test('without 20 points on the score, HOLD says so and swaps nothing', () => {
  const g = setup(), G = g.G;
  G.bonus = 19 - G.scoreF;
  const p = G.parcel;
  assert.strictEqual(g.T.canSwap(), false);
  assert.strictEqual(g.api.reserve(), false);
  assert.strictEqual(G.parcel, p); assert.strictEqual(G.reserve, null);
  assert.ok(g.popups().includes('NEED 20 POINTS'));
  assert.ok(G.scoreF + G.bonus >= 0, 'the score never goes below zero');
});

test('the kept crate stays from stop to stop and through a failed delivery; a new run empties it', () => {
  const g = setup(), G = g.G;
  g.api.reserve();
  const kept = G.reserve.type;
  g.T.newLeg();
  assert.strictEqual(G.reserve.type, kept, 'a new stretch keeps it');
  g.T.failDelivery('test');
  assert.ok(G.reserve && G.reserve.type === kept, 'a failed delivery keeps it');
  g.api.start();
  assert.strictEqual(G.reserve, null);
  assert.strictEqual(G.reserveSwaps, 0);
  assert.strictEqual(G.reserveSpent, 0);
});

test('only on the ride, with a crate ready on the claw', () => {
  const g = setup(), G = g.G;
  for (const ph of ['brake', 'choose', 'count', 'done']) {
    G.route.phase = ph;
    assert.strictEqual(g.T.reserveRect(), null, ph + ': no tile');
    assert.strictEqual(g.api.reserve(), false, ph);
  }
  G.route.phase = 'ride';
  G.incoming = 0.5;
  assert.strictEqual(g.api.reserve(), false, 'not while the crate is being handed over');
  G.incoming = 0; G.parcel = null;
  assert.strictEqual(g.api.reserve(), false, 'not with an empty claw');
  assert.strictEqual(G.reserve, null);
});

test('NEXT shows the two crates coming, in the order they come', () => {
  const g = setup(), G = g.G, s = g.api.state();
  assert.ok(s.next && s.next2, 'two crates ahead');
  const a = s.next, b = s.next2;
  g.api.drop();
  until(g, () => G.incoming > 0, 3);
  assert.strictEqual(G.hold.type, a, 'the next crate is the one handed out');
  assert.strictEqual(g.api.state().next, b, 'the one after it moves up');
});

test('a goal crate in the reserve or two ahead counts as coming', () => {
  const g = setup(), G = g.G, r = G.route;
  r.request = { kind: 'icecream', n: 2 };
  G.stack = [crate(), crate()];
  G.parcel = { type: 'standard', value: 10 }; G.hold = G.preview = G.preview2 = null; G.reserve = null;
  assert.strictEqual(g.T.goalMissing(), 2);
  G.reserve = { type: 'icecream', value: 15 };
  assert.strictEqual(g.T.goalMissing(), 1);
  G.preview2 = { type: 'icecream', value: 15 };
  assert.strictEqual(g.T.goalMissing(), 0);
});

test('HOLD sits on the bottom row between STACK and TOSS, on narrow and wide phones', () => {
  for (const [w, h] of [[320, 640], [390, 844], [430, 932]]) {
    const g = setup(); g.resize(w, h); g.step(0.05);
    const q = g.T.reserveRect(), t = g.T.tossRect(), VW = g.T.VW;
    assert.ok(q.y === t.y && q.h === t.h, w + ': same row and height as TOSS');
    assert.ok(q.x + q.w + 6 <= t.x, w + ': left of TOSS, not on it');
    assert.ok(q.x >= g.T.VW * 0 + 12 + 108 + 6, w + ': right of the STACK chip (' + q.x.toFixed(0) + ')');
    assert.ok(q.x + q.w <= VW, w + ': on screen');
    const K = g.T.CRATE2D, P = g.T.NEXT_PV.hold;
    for (const ty of ['standard', 'fragile', 'icecream', 'explosive', 'safe']) {
      const half = K[ty].w / 2 + K.lidOver, dx = K[ty].d * K.skew;
      assert.ok(P.x - P.s * half >= 2 && P.x + P.s * (half + dx) <= q.w - 2, ty + ' inside sideways');
      assert.ok(P.y - P.s * 25 >= 15 && P.y + P.s * 25 <= q.h - 2, ty + ' between the label and the bottom');
    }
  }
});

test('HOLD is drawn with its label and cost, and TAP until a crate is kept', () => {
  const g = setup();
  let drawn = g.drawn();
  assert.ok(drawn.includes('HOLD −20') && drawn.includes('TAP'));
  g.api.reserve();
  drawn = g.drawn();
  assert.ok(drawn.includes('HOLD −20') && !drawn.includes('TAP'));
});

test('a tap on HOLD never drops; a tap elsewhere still drops; C swaps too', () => {
  const g = setup(), G = g.G;
  g.pointer('pointerdown', 200, 400, TOUCH); g.advanceClock(80); g.pointer('pointerup', 200, 400, TOUCH);
  assert.ok(G.debris.some(d => d.kind === 'falling') || G.dropBuf > 0, 'the tap dropped');
  const g2 = setup();
  g2.key('keydown', 'KeyC');
  assert.ok(g2.G.reserve, 'C keeps the crate');
});

test('the rules name the reserve in both languages', () => {
  for (const [lang, word] of [['en', 'HOLD'], ['pt-BR', 'RESERVA']]) {
    const g = makeGame({ seed: 1, lang });
    assert.ok(g.I18N.t('rules.controls').includes(word), lang);
    assert.ok(g.I18N.t('rules.controls').includes('20'), lang + ' names the cost');
    assert.ok(g.I18N.t('rules.keys').includes('{b}C{/b}'), lang + ' keys');
  }
});

console.log(pass + ' passed');
