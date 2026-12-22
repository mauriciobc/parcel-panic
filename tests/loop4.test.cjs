/* Loop 4: stops — sign and metres, braking, count bottom to top, delivery
 * scoring, reputation, failure rules, new tower, difficulty per stop. */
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
function crate(type, extra) { return Object.assign({ type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra || {}); }
function setup(types) {
  const g = makeGame({ seed: 5 }); g.api.start(); g.step(0.5);
  // a request nobody meets, so these numbers test the count alone (loop 6 tests requests)
  g.sandbox.makeRequest = () => ({ kind: 'crates', n: 99 }); g.G.route.request = g.sandbox.makeRequest();
  if (types) g.G.stack = types.map(t => typeof t === 'string' ? crate(t) : t);
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true; g.G.holeWarn = 0;
  return g;
}
/* ride to the stop and through the count; returns bonus gained by delivery */
function arriveNow(g) {
  g.G.route.legLeft = 0.01;
  g.step(1 / 60);
  assert.strictEqual(g.G.route.phase, 'brake');
}
function untilPhase(g, ph, max) {
  let t = 0;
  while (g.G.route.phase !== ph && t < (max || 15)) { g.step(1 / 30, () => { g.G.noHoles = true; }); t += 1 / 30; }
  return g.G.route.phase === ph;
}

test('each leg is longer than the one before, each with a customer name', () => {
  // loop P1 (Dec 19): leg length comes from the stop's time budget with the
  // pull-away and the speed ramp; legs still grow stop after stop
  const g = setup();
  const r = g.G.route;
  assert.strictEqual(r.stop, 1);
  assert.strictEqual(r.legLen, 270, 'first leg: 60 s from a 55% start');
  assert.ok(r.customer.length > 0);
  let prev = r.legLen;
  for (let s = 2; s <= 5; s++) {
    g.G.speed = 0; g.T.newTower(); g.T.newLeg();
    assert.strictEqual(r.stop, s);
    assert.ok(r.legLen > prev, 'stop ' + s + ': ' + r.legLen + ' m after ' + prev + ' m');
    prev = r.legLen;
  }
});

test('metres left fall with the ride; at 0 the bike brakes and drops are blocked', () => {
  const g = setup(['standard', 'standard', 'standard']);
  const l0 = g.G.route.legLeft;
  g.step(2);
  assert.ok(g.G.route.legLeft < l0 - 5, 'pulls away at about 55% of 6 m/s');
  arriveNow(g);
  g.step(1.3, () => { g.G.noHoles = true; });
  assert.ok(g.G.speed < 0.5, 'stopped: ' + g.G.speed);
  // a crate in the claw cannot be dropped while stopped
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  const n = g.G.debris.length;
  g.T.drop();
  assert.strictEqual(g.G.debris.length, n);
  assert.ok(g.G.parcel, 'kept in the claw');
});

test('a stop takes about 30-60 s at the start of the route', () => {
  const g = setup(['standard', 'standard', 'standard']);
  let t = 0;
  while (g.G.route.phase === 'ride' && t < 120) { g.step(0.5, () => { g.G.noHoles = true; g.G.angle = 0; g.G.omega = 0; }); t += 0.5; }
  assert.ok(t >= 30 && t <= 60, 'first leg took ' + t + ' s');
});

test('count goes bottom to top with each crate\'s value; total uses the height multiplier', () => {
  const types = ['standard', 'fragile', crate('fragile', { cracked: true }), 'icecream', 'balloon', 'explosive', 'standard', 'standard'];
  const g = setup(types);
  const sum = 10 + 20 + 10 + 15 + 30 + 50 + 10 + 10; // cracked fragile counts half
  arriveNow(g);
  assert.ok(untilPhase(g, 'count'));
  const order = [];
  const b0 = g.G.bonus;
  while (g.G.route.phase === 'count') {
    g.step(1 / 30);
    g.G.stack.forEach((c, i) => { if (c.counted && !order.includes(i)) order.push(i); });
  }
  assert.deepStrictEqual(order, [0, 1, 2, 3, 4, 5, 6, 7], 'bottom to top');
  assert.strictEqual(g.G.route.phase, 'done');
  const hm = 1 + 3 * 0.1; // 8 crates: 3 above 5
  assert.strictEqual(g.G.route.total, Math.round(sum * hm));
  assert.strictEqual(g.G.bonus - b0, Math.round(sum * hm));
  assert.ok(g.popups().includes('DELIVERED +' + Math.round(sum * hm)));
  assert.strictEqual(g.G.route.delivered, 1);
});

test('height multiplier: +10% per crate above 5, up to +100% at 15', () => {
  const g = setup();
  assert.strictEqual(g.T.heightMult(3), 1);
  assert.strictEqual(g.T.heightMult(5), 1);
  assert.ok(Math.abs(g.T.heightMult(6) - 1.1) < 1e-9);
  assert.strictEqual(g.T.heightMult(15), 2);
  assert.strictEqual(g.T.heightMult(25), 2);
});

test('after a delivery a new tower and a new leg start, tosses reset, reputation kept', () => {
  const g = setup(['standard', 'standard', 'standard', 'standard']);
  g.G.refuseLeft = 0;
  arriveNow(g);
  assert.ok(untilPhase(g, 'ride', 20));
  assert.strictEqual(g.G.route.stop, 2);
  assert.ok(g.G.route.legLen > 270, 'the next leg is longer: ' + g.G.route.legLen);
  assert.ok(g.G.route.legLeft > g.G.route.legLen - 1);
  assert.strictEqual(g.G.stack.length, 1);
  assert.strictEqual(g.G.refuseLeft, 3);
  assert.strictEqual(g.G.route.rep, 3);
});

test('arriving with fewer than 3 crates is a failed delivery', () => {
  const g = setup(['standard', 'standard']);
  arriveNow(g);
  assert.ok(untilPhase(g, 'ride', 5));
  assert.strictEqual(g.G.route.rep, 2);
  assert.strictEqual(g.G.route.delivered, 0);
  assert.strictEqual(g.G.route.stop, 2);
  assert.ok(g.G.feed && /FAILED/.test(g.G.feed.txt));
});

test('a collapse mid-leg fails the delivery once, keeps the run, starts a new tower', () => {
  const g = setup(['standard', 'standard', 'standard', 'standard', 'standard']);
  g.G.detachCd = 0;
  let hit = false;
  g.step(0.2, () => { if (!hit && g.G.stack.length === 5) { g.G.angle = 0.7; g.G.omega = 0; } if (g.G.stack.length < 5) hit = true; });
  assert.strictEqual(g.G.over, false);
  assert.strictEqual(g.G.route.rep, 2, 'one point, not one per crate');
  assert.strictEqual(g.G.stack.length, 1);
  assert.strictEqual(g.G.route.stop, 2, 'the route moves on');
});

test('three failed deliveries end the run', () => {
  const g = setup(['standard']);
  g.T.failDelivery('A'); g.step(1 / 60);
  g.T.failDelivery('B'); g.step(1 / 60);
  assert.strictEqual(g.G.over, false);
  g.T.failDelivery('C');
  assert.strictEqual(g.G.over, true);
  assert.ok(/3 FAILED DELIVERIES/.test(g.G.overReason));
});

test('crates lost mid-leg only cost their own points', () => {
  const g = setup(['standard', 'standard', 'standard', 'standard', 'balloon']);
  g.T.detachTop('test');
  assert.strictEqual(g.G.route.rep, 3);
  arriveNow(g);
  untilPhase(g, 'done');
  assert.strictEqual(g.G.route.total, 40);
});

test('the tower settles and nothing falls while the crates are counted', () => {
  const g = setup(['standard', 'standard', 'standard', 'standard', 'standard', 'standard']);
  g.G.angle = 0.2; g.G.omega = 0.3;
  arriveNow(g);
  untilPhase(g, 'done');
  assert.strictEqual(g.G.stack.length, 6);
  assert.ok(Math.abs(g.G.angle) < 0.05);
});

test('difficulty rises per stop, not with distance: speed and explosive chance', () => {
  const g = setup();
  g.G.route.delivered = 10; g.T.newLeg(); g.T.newLeg(); // stop 3, tier 3: TNT unlocked
  const s1 = g.T.legSpeed(), w1 = g.T.typeWeight('explosive');
  g.G.dist = 5000;
  assert.strictEqual(g.T.legSpeed(), s1, 'distance alone changes nothing');
  for (let i = 0; i < 5; i++) g.T.newLeg();
  assert.ok(g.T.legSpeed() > s1);
  assert.ok(g.T.typeWeight('explosive') > w1);
  const tot = ['standard', 'fragile', 'icecream', 'balloon', 'explosive'].reduce((a, k) => a + g.T.typeWeight(k), 0);
  assert.ok(Math.abs(tot - 1) < 1e-9, 'weights still sum to 1');
  for (let i = 0; i < 40; i++) g.T.newLeg();
  assert.ok(g.T.legSpeed() <= 14);
  assert.ok(g.T.typeWeight('standard') > 0.2);
});

function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
test('the customer sign never overlaps NEXT or the multiplier ring, on any phone width', () => {
  const g = setup();
  for (const vw of [320, 360, 390, 430, 520]) {
    for (const tw of [60, 150, 400]) {
      const L = g.T.hudLayout(vw, tw);
      assert.ok(!overlap(L.sign, L.next), 'NEXT at ' + vw + '/' + tw);
      assert.ok(!overlap(L.sign, L.ring), 'ring at ' + vw + '/' + tw);
      assert.ok(L.sign.x >= 12 && L.sign.y >= 99, 'inside the screen, below the tilt pointer');

    }
  }
  for (const vw of [320, 360, 390]) assert.ok(g.T.hudLayout(vw, 1e4).textMax >= 150, 'room for name and metres at ' + vw);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.ok(/3 per stop/.test(html) && /DELIVER/.test(html));
  const st = g.api.state();
  assert.strictEqual(st.route.stop, 1);
  assert.strictEqual(st.route.rep, 3);
});

test('only perfect drops score on landing; good and poor landings bank nothing', () => {
  const g = setup(['standard', 'standard']);
  g.G.rival.count = 1000; // keep the rival pass bonus out of the measurement
  const land = share => {
    const T = g.T, G = g.G;
    const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
    G.debris.push({ x: T.aimX() + share * T.PARCEL_W / 2, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
    const b = G.bonus; g.step(1 / 60); return G.bonus - b;
  };
  assert.ok(land(0) > 0, 'perfect scores');
  assert.strictEqual(land(0.6), 0, 'good banks nothing');
  assert.strictEqual(land(0.95), 0, 'poor banks nothing');
});

test('the count never takes more than ~4 s, even for a 40-crate tower (loop P2: 4 s, speeding up)', () => {
  const g = setup(Array.from({ length: 40 }, () => 'standard'));
  arriveNow(g);
  assert.ok(untilPhase(g, 'count'));
  let t = 0;
  while (g.G.route.phase === 'count' && t < 20) { g.step(1 / 30); t += 1 / 30; }
  assert.ok(t <= 4.1, 'count took ' + t.toFixed(2) + ' s');
  assert.strictEqual(g.G.route.total, Math.round(400 * 2));
});

test('the rival race is per stop: a delivery does not pay a second pass bonus', () => {
  const g = setup(Array.from({ length: 6 }, () => 'standard'));
  g.step(0.1);
  const r1 = g.G.rival;
  arriveNow(g);
  assert.ok(untilPhase(g, 'ride', 20));
  assert.notStrictEqual(g.G.rival, r1, 'a new rival with the new tower');
  assert.strictEqual(g.G.rival.passed, false);
  assert.strictEqual(g.G.rival.count, 3);
  assert.ok(!g.popups().some(p => / AHEAD!$/.test(p)), 'no AHEAD nag after the delivery');
});

test('a missed explosive still in the air does not blast the fresh tower', () => {
  const g = setup(['standard', 'standard', 'standard']);
  const T = g.T, G = g.G;
  G.debris.push({ x: T.aimX() + T.PARCEL_W * 1.5, y: 200, vx: 0, vy: 60, rot: 0, vr: 0, type: 'explosive', value: 50, kind: 'lost', frozen: false, bomb: true });
  T.failDelivery('TEST');
  assert.strictEqual(G.route.rep, 2);
  g.step(3, () => { G.noHoles = true; });
  assert.strictEqual(G.route.rep, 2, 'no second failure');
  assert.strictEqual(G.route.stop, 2, 'stop 2 is not skipped');
  assert.strictEqual(G.stack.length, 1);
  assert.ok(!g.popups().some(p => p.startsWith('BOOM')), 'no blast');
});

test('an explosive still falling at a tower reset cannot blast the fresh tower', () => {
  const g = setup(['standard', 'standard', 'standard']);
  const T = g.T, G = g.G;
  G.debris.push({ x: T.aimX(), y: 150, vx: 0, vy: 40, rot: 0, vr: 0, type: 'explosive', value: 50, kind: 'falling', frozen: false });
  T.failDelivery('TEST');
  g.step(4, () => { G.noHoles = true; G.angle = 0; G.omega = 0; });
  assert.strictEqual(G.route.rep, 2);
  assert.strictEqual(G.route.stop, 2);
  assert.strictEqual(G.stack.length, 1);
});

test('a bomb that misses during the brake goes off before the count, so the count is honest', () => {
  const g = setup(['standard', 'standard', 'standard']);
  const T = g.T, G = g.G;
  arriveNow(g);
  g.step(1.2, () => { G.noHoles = true; });
  G.debris.push({ x: T.aimX() + T.PARCEL_W * 1.5, y: 300, vx: 0, vy: 60, rot: 0, vr: 0, type: 'explosive', value: 50, kind: 'lost', frozen: false, bomb: true });
  let sawCount = false;
  let t = 0;
  while (G.route.phase !== 'ride' && t < 20) { g.step(1 / 30, () => { G.noHoles = true; }); if (G.route.phase === 'count') sawCount = true; t += 1 / 30; }
  assert.ok(!sawCount, 'blast left 1 crate: no count');
  assert.strictEqual(G.route.delivered, 0);
  assert.strictEqual(G.route.rep, 2, 'fewer than 3 crates: failed delivery');
});

test('a delivery that crosses 500 points shows MILESTONE at the stop, once', () => {
  const g = setup(Array.from({ length: 15 }, () => 'explosive').map(t => crate(t, { defused: true })));
  g.G.rival.count = 1000;
  g.G.milestone = 500;
  arriveNow(g);
  untilPhase(g, 'done');
  assert.ok(g.G.route.total >= 1000);
  assert.strictEqual(g.popups().filter(p => p === 'MILESTONE!').length, 1);
  assert.ok(g.G.milestone > Math.floor(g.G.scoreF + g.G.bonus), 'past the current total');
});

test('no toss at the stop', () => {
  const g = setup(['standard', 'standard', 'standard']);
  arriveNow(g);
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  assert.strictEqual(g.T.refuse(), false);
  assert.ok(g.G.parcel);
});

console.log(pass + ' passed');
