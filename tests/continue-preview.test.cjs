/* Loop M1 (owner, Dec 29): CONTINUE shows what carrying leads to. At the
 * choice the next stop's road and the ask a carried tower gets there are
 * drawn once; CONTINUE gets exactly that ask, both choices ride that road.
 * Run: node tests/continue-preview.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
const crate = t => ({ type: t, value: VAL[t], offset: 0, frozen: false, squash: 0, bob: 0 });
const steady = g => () => { g.G.angle = 0; g.G.omega = 0; g.G.holeWarn = 0; };
function setup(types, seed, stop) {
  const g = makeGame({ seed: seed || 5 }); g.api.start(); g.step(0.5);
  if (stop) { g.G.route.stop = stop - 1; g.G.route.delivered = stop - 1; g.T.newLeg(); }
  g.G.stack = types.map(crate);
  g.G.rival.count = 1000; g.G.parcel = null; g.G.incoming = 9;
  return g;
}
function toChoice(g) {
  g.G.route.legLeft = 0.01;
  for (let t = 0; t < 6 && g.G.route.phase !== 'choose'; t += 1 / 30) { g.step(1 / 30, steady(g)); g.G.incoming = 9; }
  assert.strictEqual(g.G.route.phase, 'choose');
}
const road = r => JSON.stringify({ len: r.legLen, holes: r.holes.map(h => [Math.round(h.at * 10), h.big]), birds: r.birds.map(b => [Math.round(b.t * 10), !!b.perch]) });

test('at the choice the next stop is planned: its ask and its road', () => {
  const g = setup(Array(8).fill('standard'), 7, 4);
  toChoice(g);
  const r = g.G.route, n = r.next;
  assert.ok(n && n.stop === r.stop + 1, 'planned for the next stop');
  assert.ok(n.ask && n.ask.kind, 'an ask for a carried tower');
  assert.ok(n.road.legLen > 0 && Array.isArray(n.road.holes) && Array.isArray(n.road.birds));
  const st = g.api.state().route;
  assert.strictEqual(JSON.stringify(st.next), JSON.stringify({ ask: n.ask, holes: n.road.holes.length, birds: n.road.birds.length, customer: n.customer, level: n.level }));
  assert.strictEqual(r.stop, n.stop - 1, 'planning leaves the stop as it was');
});

test('CONTINUE gets exactly the ask and the road it showed', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = setup(Array(8).fill('standard'), seed, 3 + (seed % 6));
    toChoice(g);
    const n = g.G.route.next, want = JSON.stringify(n.ask), wantRoad = road(n.road);
    g.step(0.3, steady(g)); assert.ok(g.T.chooseDelivery('continue'));
    assert.strictEqual(JSON.stringify(g.G.route.request), want, 'seed ' + seed);
    assert.strictEqual(road(g.G.route), wantRoad, 'seed ' + seed + ': same road');
    assert.strictEqual(g.G.route.next, null, 'the plan is used once');
  }
});

test('DELIVER rides the same road, with a fresh tower and a fresh ask', () => {
  const g = setup(Array(8).fill('standard'), 9, 5);
  toChoice(g);
  const wantRoad = road(g.G.route.next.road);
  g.step(0.3, steady(g)); g.T.chooseDelivery('deliver');
  for (let t = 0; t < 14 && g.G.route.stop === 5; t += 1 / 30) { g.step(1 / 30, steady(g)); g.G.incoming = 9; }
  assert.strictEqual(g.G.route.stop, 6);
  assert.strictEqual(road(g.G.route), wantRoad);
  assert.strictEqual(g.G.route.carry, 0);
});

test('a carried tower is never shown an ask it already breaks', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const g = setup(['standard', 'balloon', 'explosive', 'standard', 'standard', 'standard'], seed, 6);
    toChoice(g);
    const k = g.G.route.next.ask.kind;
    assert.ok(k !== 'noBalloon' && k !== 'noTNT', 'seed ' + seed + ': ' + k);
  }
});

test('the next signature stop shows its own ask', () => {
  const g = setup(Array(8).fill('standard'), 3, 3); // next is stop 4: the bridge
  toChoice(g);
  assert.strictEqual(g.T.levelAt(4), 'bridge');
  assert.strictEqual(JSON.stringify(g.G.route.next.ask), JSON.stringify(g.T.LEVELS.bridge.ask));
});

test('a failed delivery on the road leaves no stale plan behind', () => {
  const g = setup(Array(8).fill('standard'), 4, 3);
  toChoice(g); g.step(0.3, steady(g)); g.T.chooseDelivery('continue');
  g.step(1, steady(g));
  g.T.failDelivery('test');
  assert.strictEqual(g.G.route.next, null);
  assert.strictEqual(g.G.route.phase, 'ride');
});

test('the phone reads the next customer, the ask and the road; at max carry it says to deliver', () => {
  const g = setup(Array(8).fill('standard'), 7, 4);
  toChoice(g);
  const n = g.G.route.next, t = g.drawn();
  assert.ok(t.includes('NEXT: ' + g.T.requestLabel(n.ask)), t.join('|'));
  assert.ok(t.includes('POTHOLES ' + n.road.holes.length + ' · BIRDS ' + n.road.birds.length), t.join('|'));
  g.G.route.carry = g.T.ROUTE.carryMax;
  assert.ok(t.includes('#' + (g.G.route.stop + 1) + ' ' + n.customer), 'next customer on the phone');
  const t2 = g.drawn();
  assert.ok(!t2.some(x => /^NEXT: /.test(x)) && t2.includes('Carry limit reached: deliver this tower'), 'no next order at max carry');
});

console.log(pass + ' passed');
