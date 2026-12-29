/* Loop 5: deliver or continue. On arrival one tap delivers (bank the tower)
 * or continues (carry the whole tower to the next stop, ×1.5 per stop
 * carried past). The rider's phone waits for a tap (owner, Dec 29). */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
function crate(type, extra) { return Object.assign({ type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra || {}); }
const calm = g => () => { g.G.noHoles = true; g.G.holeWarn = 0; };
function setup(types, opts) {
  const g = makeGame(Object.assign({ seed: 5 }, opts)); g.api.start(); g.step(0.5);
  // a request nobody meets, so these numbers test the count alone (loop 6 tests requests)
  g.sandbox.makeRequest = () => ({ kind: 'crates', n: 99 }); g.G.route.request = g.sandbox.makeRequest();
  if (types) g.G.stack = types.map(t => typeof t === 'string' ? crate(t) : t);
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true; g.G.holeWarn = 0;
  g.G.rival.count = 1000; // keep the +200 pass bonus out of the numbers
  g.G.parcel = null; g.G.incoming = 9; // nothing new lands during the test
  return g;
}
function untilPhase(g, ph, max) {
  let t = 0;
  while (g.G.route.phase !== ph && t < (max || 15)) { g.step(1 / 30, calm(g)); g.G.incoming = 9; t += 1 / 30; }
  return g.G.route.phase === ph;
}
function toChoice(g) {
  g.G.route.legLeft = 0.01;
  assert.ok(untilPhase(g, 'choose', 5), 'reaches the choice, phase ' + g.G.route.phase);
}
/* step until the delivery is banked; returns the bonus it added */
function deliverAndMeasure(g) {
  const b0 = g.G.bonus;
  assert.ok(untilPhase(g, 'done', 12), 'delivered, phase ' + g.G.route.phase);
  return g.G.bonus - b0;
}
const FIVE = ['standard', 'standard', 'fragile', 'standard', 'standard']; // sum 60, height ×1.0

test('arriving with 3+ crates opens the choice with a 3 s timer; drops and tosses stay blocked', () => {
  const g = setup(FIVE);
  toChoice(g);
  const st = g.api.state().route;
  assert.strictEqual(st.phase, 'choose');
  assert.ok(st.chooseLeft > 2.5 && st.chooseLeft <= 3, 'timer ' + st.chooseLeft);
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  const n = g.G.debris.length;
  g.T.drop();
  assert.strictEqual(g.G.debris.length, n, 'no drop while choosing');
  assert.strictEqual(g.T.refuse(), false, 'no toss while choosing');
  g.G.parcel = null; g.G.incoming = 9;
});

test("no tap: the rider's phone waits, the tower holds still, then DELIVER scores a plain delivery (owner, Dec 29)", () => {
  const g = setup(FIVE, { waitAtChoice: true });
  toChoice(g);
  g.G.angle = 0.12; g.G.omega = 0.4;
  g.step(20);
  assert.strictEqual(g.G.route.phase, 'choose', 'still waiting after 20 s');
  assert.strictEqual(g.G.angle, 0.12, 'paused: the tower does not move');
  assert.strictEqual(g.G.stack.length, 5, 'nothing fell while reading');
  const t = g.drawn();
  assert.ok(t.includes('DELIVERY APP') && t.includes('TAP TO CHOOSE'), t.join('|'));
  assert.ok(!t.some(x => /AUTO DELIVER/.test(x)), 'no countdown');
  g.G.angle = 0; g.G.omega = 0;
  assert.ok(g.T.chooseDelivery('deliver'));
  assert.strictEqual(deliverAndMeasure(g), 60);
  assert.strictEqual(g.G.route.delivered, 1);
});

test('continue keeps the whole tower, moves to the next stop and resets the tosses', () => {
  const g = setup(FIVE);
  const tower = g.G.stack.slice();
  const r = g.G.route;
  const stop0 = r.stop, len0 = r.legLen;
  toChoice(g);
  g.G.refuseLeft = 0;
  g.step(0.3, calm(g));
  assert.strictEqual(g.T.chooseDelivery('continue'), true);
  assert.strictEqual(r.phase, 'ride');
  assert.strictEqual(r.stop, stop0 + 1);
  assert.ok(r.legLen > len0, 'the next leg is longer: ' + r.legLen + ' after ' + len0);
  assert.strictEqual(r.carry, 1);
  assert.strictEqual(g.G.stack.length, 5);
  tower.forEach((c, i) => assert.strictEqual(g.G.stack[i], c, 'same crate ' + i));
  assert.strictEqual(r.delivered, 0, 'nothing banked yet');
  assert.strictEqual(g.G.refuseLeft, 3);
  assert.ok(g.popups().concat(g.G.feed ? [g.G.feed.txt] : []).some(t => /CARRYING 5 CRATES/.test(t)), 'tells the player');
});

test('carried once: the next delivery is ×1.5; carried twice: ×2.25, then the multiplier resets', () => {
  const g = setup(FIVE);
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(deliverAndMeasure(g), 90, '60 × 1.5');
  assert.ok(g.popups().includes('CARRY BONUS +30'), 'shows the carry bonus: ' + g.popups());
  assert.ok(untilPhase(g, 'ride', 5));
  assert.strictEqual(g.G.route.carry, 0, 'fresh tower, no carry');
  g.G.stack = FIVE.map(t => crate(t));
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(deliverAndMeasure(g), 4 * 23 + 45, '60 × 2.25, each crate rounded as its popup shows');
});

test('carry stacks with the height multiplier', () => {
  const types = Array(10).fill('standard'); // sum 100, height ×1.5
  const g = setup(types);
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(deliverAndMeasure(g), 225, '100 × 1.5 × 1.5');
});

test('a pick in the first instant of the choice is ignored (a late drop tap is not a pick)', () => {
  const g = setup(FIVE);
  toChoice(g);
  assert.strictEqual(g.T.chooseDelivery('continue'), false);
  assert.strictEqual(g.G.route.phase, 'choose');
  g.step(0.3, calm(g));
  assert.strictEqual(g.T.chooseDelivery('continue'), true);
});

test('losing a carried tower is one failed delivery and loses the carry', () => {
  const g = setup(FIVE);
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  const r = g.G.route;
  assert.strictEqual(r.carry, 1);
  g.T.failDelivery('STACK COLLAPSED!');
  assert.strictEqual(r.rep, 2);
  assert.strictEqual(r.carry, 0);
  assert.strictEqual(g.G.stack.length, 1, 'fresh tower');
  assert.strictEqual(r.carried, 1, 'the run still remembers it carried once');
});

test('fewer than 3 crates on arrival fails without offering the choice', () => {
  const g = setup(['standard', 'standard']);
  g.G.route.legLeft = 0.01;
  const rep0 = g.G.route.rep;
  let sawChoice = false;
  for (let t = 0; t < 4 && g.G.route.rep === rep0; t += 1 / 30) {
    g.step(1 / 30, calm(g)); if (g.G.route.phase === 'choose') sawChoice = true;
  }
  assert.strictEqual(sawChoice, false);
  assert.strictEqual(g.G.route.rep, rep0 - 1);
});

test('tapping CONTINUE or DELIVER on screen picks it; a tap elsewhere does nothing', () => {
  const g = setup(FIVE);
  const L = g.T.chooseLayout(g.T.VW, g.T.VH), S = g.T.S;
  const mid = q => [(q.x + q.w / 2) * S, (q.y + q.h / 2) * S];
  toChoice(g); g.step(0.3, calm(g));
  // elsewhere: no pick, no drop
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  const n = g.G.debris.length;
  g.pointer('pointerdown', 200 * S, 400 * S); g.pointer('pointerup', 200 * S, 400 * S);
  assert.strictEqual(g.G.route.phase, 'choose');
  assert.strictEqual(g.G.debris.length, n);
  // the CONTINUE tap must not also drop the claw's crate once the ride resumes
  let [x, y] = mid(L.cont);
  g.pointer('pointerdown', x, y); g.pointer('pointerup', x, y);
  assert.strictEqual(g.G.route.phase, 'ride');
  assert.strictEqual(g.G.route.carry, 1);
  assert.strictEqual(g.G.debris.length, n, 'the pick tap dropped nothing');
  assert.ok(g.G.parcel, 'crate still in the claw');
  g.G.parcel = null; g.G.incoming = 9;
  toChoice(g); g.step(0.3, calm(g));
  [x, y] = mid(L.deliver);
  g.pointer('pointerdown', x, y); g.pointer('pointerup', x, y);
  assert.strictEqual(g.G.route.phase, 'count');
});

test('keyboard: Space or Enter delivers, Arrow Up continues', () => {
  const g = setup(FIVE);
  toChoice(g); g.step(0.3, calm(g));
  g.key('keydown', 'ArrowUp');
  assert.strictEqual(g.G.route.carry, 1);
  toChoice(g); g.step(0.3, calm(g));
  g.key('keydown', 'Space');
  assert.strictEqual(g.G.route.phase, 'count');
});

test('choice buttons fit the screen and clear the HUD from 320 to 520 px wide', () => {
  const g = makeGame({ seed: 1 });
  const ov = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const VH = g.T.VH;
  for (let vw = 320; vw <= 520; vw += 10) {
    const L = g.T.chooseLayout(vw, VH);
    const gauge = g.T.GAUGE;
    const sign = g.T.hudLayout(vw, 200).sign;
    for (const q of [L.deliver, L.cont]) {
      assert.ok(q.x >= 8 && q.x + q.w <= vw - 8 && q.y + q.h <= VH - 12, 'inside at ' + vw);
      assert.ok(q.y >= 740, 'in the bottom band, under the bike and trailer, at ' + vw);
      for (const other of [gauge, sign]) assert.ok(!ov(q, other), 'overlap at ' + vw);
    }
    assert.ok(!ov(L.deliver, L.cont), 'buttons apart at ' + vw);
    assert.ok(L.deliver.w >= 120 && L.deliver.h >= 56, 'big enough to hit at ' + vw);
  }
});

test('the rival race carries on with a carried tower (it is the same tower)', () => {
  const g = setup(FIVE);
  const rv = g.G.rival;
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  assert.strictEqual(g.G.rival, rv);
});

test('bots that carry once score more per delivery but risk more', () => {
  // smoke test only: a careful bot that always carries once still survives
  // two legs and a delivery (150 s: legs are a full minute since loop P1)
  const { bot } = require('./harness.cjs');
  const g = makeGame({ seed: 3 }); g.api.start();
  const b = bot(g, 0.95, { seed: 3, carry: 1 });
  g.step(150, () => b());
  assert.ok(g.G.route.carried >= 1, 'it carried: ' + g.G.route.carried);
  assert.ok(g.G.route.delivered >= 1, 'it delivered: ' + g.G.route.delivered);
});

test('legs fit the time budget: 60 s to stop 5, then +3 s per stop up to 75 s (owner, Dec 17 and Dec 19)', () => {
  // a flat road: ramps (loop P5) make each leg's length depend on its relief;
  // tests/loop12 checks the budget with ramps
  const g = makeGame({ seed: 1 }); g.G.noSlopes = true; g.api.start();
  const T = g.T;
  assert.deepStrictEqual([1, 5, 6, 8, 10, 20].map(s => T.legBudget(s)), [60, 60, 63, 69, 75, 75]);
  let grew = 0;
  for (let i = 0; i < 30; i++) {
    const r = g.G.route, secs = T.legRideTime(r.legLen, 0), budget = T.legBudget(r.stop);
    assert.ok(secs <= budget + 0.05, 'stop ' + r.stop + ' rides ' + secs.toFixed(1) + ' s of ' + budget);
    const base = T.ROUTE.firstLeg + (r.stop - 1) * T.ROUTE.legStep;
    // as long as the budget allows: 10 m more would not fit, unless +50/stop caps it
    if (r.legLen < base) assert.ok(T.legRideTime(r.legLen + 10, 0) > budget, 'stop ' + r.stop + ' uses its budget');
    const len = r.legLen; g.G.speed = 0; T.newLeg(); if (g.G.route.legLen > len) grew++;
    // farther every stop while the top speed and the budget still grow (to
    // stop 13); then the leg holds at the 75 s / 14 m/s length
    if (g.G.route.stop <= 13) assert.ok(g.G.route.legLen > len, 'stop ' + g.G.route.stop + ' is farther');
    else assert.strictEqual(g.G.route.legLen, len, 'stop ' + g.G.route.stop + ' holds');
  }
  assert.ok(grew >= 12, 'grew ' + grew + ' times');
});

test('a leg started mid-ride (failed delivery on the road) is as long as one from a stop', () => {
  const g = makeGame({ seed: 4 }); g.G.noSlopes = true; g.api.start(); // same (flat) relief for both
  const T = g.T;
  for (const stop of [1, 5, 12, 20]) {
    g.G.route.stop = stop; g.G.speed = 0; T.newLeg(); const fromStop = g.G.route.legLen;
    g.G.route.stop = stop; g.G.speed = 14; T.newLeg(); const midRide = g.G.route.legLen;
    assert.strictEqual(midRide, fromStop, 'stop ' + (stop + 1));
  }
});

test('a failed delivery on the road does not brake the bike: the new leg keeps its pace', () => {
  const g = makeGame({ seed: 6 }); g.api.start();
  const T = g.T, calm = () => { g.G.noHoles = true; g.G.holeWarn = 0; g.G.angle = 0; g.G.omega = 0; };
  for (const stop of [4, 12]) {
    g.G.route.stop = stop; g.G.speed = 0; T.newLeg();           // stop 5 / 13, at full speed
    const top = T.legSpeed(); g.G.speed = top;
    T.failDelivery('test');                                     // mid-ride: new tower, new leg
    assert.strictEqual(g.G.route.phase, 'ride');
    let low = g.G.speed;
    for (let i = 0; i < 120; i++) { g.step(1 / 30, calm); low = Math.min(low, g.G.speed); }
    assert.ok(low >= 0.99 * top, 'stop ' + g.G.route.stop + ': speed dipped to ' + low.toFixed(2) + ' from ' + top.toFixed(2));
  }
  g.G.route.stop = 2; g.G.speed = 0; T.newLeg();
  assert.strictEqual(g.G.route.rampFrom, T.ROUTE.rampStart, 'from a stop the ramp starts at 55%');
});

test('the speed ramps from 55% at the pull-away to the top speed at 80% of the leg', () => {
  const g = makeGame({ seed: 2 }); g.api.start();
  const T = g.T, top = T.legSpeed();
  assert.ok(Math.abs(T.legSpeedAt(0) - 0.55 * top) < 1e-9);
  assert.ok(Math.abs(T.legSpeedAt(0.8) - top) < 1e-9 && Math.abs(T.legSpeedAt(1) - top) < 1e-9);
  for (let p = 0; p < 0.8; p += 0.05) assert.ok(T.legSpeedAt(p + 0.05) >= T.legSpeedAt(p), 'never slows on the way');
  // in play: slow early, at the top speed near the stop
  const r = g.G.route, calm = () => { g.G.noHoles = true; g.G.holeWarn = 0; g.G.angle = 0; g.G.omega = 0; };
  g.step(3, calm);
  assert.ok(g.G.speed < 0.7 * top, 'early: ' + g.G.speed.toFixed(2));
  assert.ok(g.G.rampP > 0 && g.G.rampP < 0.3, 'ramp share early: ' + g.G.rampP);
  while (r.legLeft > r.legLen * 0.1 && r.phase === 'ride') g.step(0.5, calm);
  assert.ok(g.G.speed > 0.95 * top, 'near the stop: ' + g.G.speed.toFixed(2) + ' of ' + top);
  assert.ok(g.G.rampP >= 0.85, 'last stretch: the view may widen');
  r.legLeft = 0.01; g.step(0.2, calm);
  assert.strictEqual(r.phase, 'brake'); assert.strictEqual(g.G.rampP, 0, 'no widening once braking');
});

test('the STACK chip hides during the choice (it shares the band) and comes back after', () => {
  const g = setup(FIVE);
  assert.strictEqual(g.T.showStackChip(), true);
  toChoice(g);
  assert.strictEqual(g.T.showStackChip(), false);
  g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(g.T.showStackChip(), true);
});

test('carry counts only the crates carried past a stop; crates added later are worth face value', () => {
  const g = setup(FIVE); // 60 carried once -> 90
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  g.G.stack.push(crate('standard'), crate('standard')); // added on the new leg: 7 crates, height ×1.2
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(deliverAndMeasure(g), Math.round((90 + 20) * 1.2));
});

test('carrying is capped at 2 stops (×2.25): the third CONTINUE is refused and shown as MAX', () => {
  const g = setup(FIVE);
  toChoice(g); g.step(0.3, calm(g)); assert.ok(g.T.chooseDelivery('continue'));
  toChoice(g); g.step(0.3, calm(g)); assert.ok(g.T.chooseDelivery('continue'));
  toChoice(g); g.step(0.3, calm(g));
  assert.strictEqual(g.api.state().route.canCarry, false);
  assert.strictEqual(g.T.chooseDelivery('continue'), false);
  assert.strictEqual(g.G.route.phase, 'choose', 'still waiting for DELIVER or the timer');
  const L = g.T.chooseLayout(g.T.VW, g.T.VH);
  g.pointer('pointerdown', L.cont.x + 20, L.cont.y + 20); g.pointer('pointerup', L.cont.x + 20, L.cont.y + 20);
  assert.strictEqual(g.G.route.carry, 2, 'a tap on the greyed button does nothing');
  assert.strictEqual(deliverAndMeasure(g), 4 * 23 + 45);
});

test('the buttons show the stake: DELIVER = points now, CONTINUE = same crates one stop later', () => {
  const g = setup(FIVE);
  toChoice(g);
  let st = g.api.state().route;
  assert.strictEqual(st.deliverValue, 60);
  assert.strictEqual(st.continueValue, 90);
  g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g);
  st = g.api.state().route;
  assert.strictEqual(st.deliverValue, 90);
  assert.strictEqual(st.continueValue, 4 * 23 + 45);
  g.step(0.3, calm(g));
  assert.strictEqual(deliverAndMeasure(g), 90, 'the timer delivers what DELIVER promised');
});

test('while a carried tower rides on, a chip says how many crates carry the multiplier', () => {
  const g = setup(FIVE);
  assert.strictEqual(g.T.carryLabel(), null);
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  g.G.stack.push(crate('standard')); // stacked on the new leg: face value, not counted
  for (let i = 0; i < 4; i++) {
    g.step(5, calm(g)); g.G.incoming = 9;
    assert.strictEqual(g.T.carryLabel(), '5 CARRIED ×1.5', 'at ' + (i * 5) + ' s');
    assert.ok(g.drawn().includes('5 CARRIED ×1.5'), 'drawn');
  }
  assert.ok(!/×/.test(g.T.hud.signTxt.replace(/^#\d+ /, '')), 'the sign stays plain: ' + g.T.hud.signTxt);
  toChoice(g);
  assert.strictEqual(g.T.carryLabel(), null, 'the buttons say it during the choice');
});

test('the HUD draws the stake on the buttons, hides STACK, and greys CONTINUE at the cap', () => {
  const g = setup(Array(8).fill('standard')); // 80 × 1.3
  toChoice(g);
  let st = g.api.state().route, t = g.drawn();
  assert.ok(t.includes('DELIVER +' + st.deliverValue), t.join('|'));
  assert.ok(t.includes('×1.5 → +' + st.continueValue), t.join('|'));
  assert.ok(t.includes('NEXT: ' + g.T.requestLabel(st.next.ask)), 'the next ask shows above CONTINUE (loop M1)');
  assert.ok(t.includes('8 CRATES'));
  assert.ok(!t.includes('STACK'), 'STACK chip hidden');
  g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g);
  t = g.drawn();
  assert.ok(t.includes('MAX CARRY') && t.includes('×2.25 REACHED'), t.join('|'));
  assert.ok(!t.includes('CONTINUE'));
  g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.ok(g.drawn().includes('STACK'), 'STACK back after the choice');
});

test('previews equal the payout: tall tower, cracked ice cream, mixed carry', () => {
  // 8 crates (×1.3) with a cracked ice cream (7.5 -> 8), carried once, then 2 more on top
  const types = Array(7).fill('standard').concat([crate('icecream', { cracked: true })]);
  const g = setup(types);
  toChoice(g);
  const d0 = g.api.state().route.deliverValue, c0 = g.api.state().route.continueValue;
  assert.strictEqual(d0, Math.round((70 + 8) * 1.3));
  assert.strictEqual(c0, Math.round((7 * 15 + 11) * 1.3), '10×1.5=15 each, 7.5×1.5=11.25 -> 11');
  g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  g.G.stack.push(crate('fragile'), crate('standard')); // mixed: 8 carried once, 2 fresh, 10 crates ×1.5
  toChoice(g);
  const st = g.api.state().route;
  assert.strictEqual(st.deliverValue, Math.round((7 * 15 + 11 + 30) * 1.5));
  assert.strictEqual(st.continueValue, Math.round((7 * 23 + 17 + 30 + 15) * 1.5), 'carried crates ×2.25, fresh ones ×1.5');
  g.step(0.3, calm(g));
  assert.strictEqual(deliverAndMeasure(g), st.deliverValue, 'DELIVER pays what it showed');
});

test('the DELIVER preview rounds each crate like the count does (two cracked ice creams = 8 + 8)', () => {
  const g = setup(['standard', 'standard', 'standard', crate('icecream', { cracked: true }), crate('icecream', { cracked: true })]);
  toChoice(g);
  assert.strictEqual(g.api.state().route.deliverValue, 46);
  g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(deliverAndMeasure(g), 46);
});

test('CARRY BONUS shows only what carrying added, as a whole number after height', () => {
  let g = setup(['standard', 'standard', crate('icecream', { cracked: true })]); // never carried
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  deliverAndMeasure(g);
  assert.ok(!g.popups().some(t => /CARRY BONUS/.test(t)), 'no bonus without a carry: ' + g.popups());
  g = setup(Array(10).fill('standard')); // 100 ×1.5 height; carried once: 150 × 1.5 = 225, plain 150
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('deliver');
  assert.strictEqual(deliverAndMeasure(g), 225);
  assert.ok(g.popups().includes('CARRY BONUS +75'), g.popups().join('|'));
});

test('choose() does nothing outside the choice or after game over', () => {
  const g = setup(FIVE);
  assert.strictEqual(g.T.chooseDelivery('continue'), false, 'mid-ride');
  assert.strictEqual(g.G.route.carry, 0);
  assert.strictEqual(g.G.route.phase, 'ride');
  assert.strictEqual(g.T.chooseDelivery('deliver'), false, 'mid-ride deliver');
  assert.strictEqual(g.G.route.phase, 'ride');
  toChoice(g); g.step(0.3, calm(g));
  g.T.gameOver('TEST');
  assert.strictEqual(g.T.chooseDelivery('continue'), false, 'after game over');
  assert.strictEqual(g.G.route.carry, 0);
});

console.log(pass + ' passed');
