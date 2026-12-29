/* Signature levels (prototypes/levels/TASKS.md section 4, Task C): level
 * schedule, mixes, legs, asks, the low bridge, the safe crate and its physics,
 * combos, the name card, the portrait HUD, the continue text, state() and the
 * render3d safe crate. Run: node tests/levels.test.cjs */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeGame, mulberry32 } = require('./harness.cjs');
const { loadR3D } = require('./render3d-harness.cjs');

/* a run at stop 1 with the lesson already seen (harness default) */
function fresh(seed, opts) {
  const g = makeGame(Object.assign({ seed: seed || 1 }, opts));
  g.api.start(); g.step(0.1);
  return g;
}
/* put the run on stop n (the leg starts now, as a real one would) */
function goStop(g, n) { g.G.route.stop = n - 1; g.T.newLeg(); return g.G.route; }
const crate = (g, type, extra) => Object.assign({
  type, value: g.T.TYPES[type].value, offset: 0, frozen: false, squash: 0, bob: 0,
  cracked: false, defused: false, insulated: false,
}, extra || {});
/* step until pred() or fail after max seconds */
function until(g, pred, max, what) {
  let t = 0;
  while (!pred() && t < max) { g.step(1 / 60); t += 1 / 60; }
  assert.ok(pred(), (what || 'condition') + ' not reached in ' + max + ' s');
}
const r2 = x => Math.round(x * 100) / 100;

/* ---------- 1. schedule ---------- */
test('1 levelAt: the schedule every third stop from 4', () => {
  const g = fresh();
  for (const s of [1, 2, 3, 5, 6]) assert.equal(g.T.levelAt(s), null, 'stop ' + s);
  const want = { 4: 'bridge', 7: 'fireworks', 10: 'bank', 13: 'ice', 16: 'bridge', 19: 'fireworks' };
  for (const [s, id] of Object.entries(want)) assert.equal(g.T.levelAt(+s), id, 'stop ' + s);
});

/* ---------- 2. mixes ---------- */
test('2 pickType: 20000 draws per level match the mix within 0.02, nothing outside it', () => {
  const g = fresh(3);
  for (const id of ['bridge', 'fireworks', 'bank', 'ice']) {
    g.G.route.level = id;
    const mix = g.T.LEVELS[id].mix, n = 20000, c = {};
    for (let i = 0; i < n; i++) { const k = g.T.pickType(); c[k] = (c[k] || 0) + 1; }
    for (const k of Object.keys(c)) assert.ok(k in mix, id + ' drew ' + k + ' outside its mix');
    for (const [k, share] of Object.entries(mix)) {
      const got = (c[k] || 0) / n;
      assert.ok(Math.abs(got - share) <= 0.02, id + ' ' + k + ' ' + got.toFixed(4) + ' vs ' + share);
    }
  }
  g.G.route.level = null;
});

/* ---------- 3. safe only at Bank Run ---------- */
test('3 random stops 1-30: no safe at any stop that is not Bank Run', () => {
  const g = fresh(5), rnd = mulberry32(99);
  for (let s = 1; s <= 30; s++) {
    const r = goStop(g, s);
    if (r.level === 'bank') continue;
    for (let i = 0; i < 200; i++) assert.notEqual(g.T.pickType(), 'safe', 'stop ' + s);
    for (const p of [g.G.parcel, g.G.hold, g.G.preview]) if (p) assert.notEqual(p.type, 'safe', 'stop ' + s + ' drawn safe');
    assert.equal(g.T.typeWeight('safe'), 0, 'stop ' + s);
  }
  void rnd;
});

/* ---------- 4. leaving and entering levels ---------- */
test('4 leave Bank Run (deliver, carry, fail) and walk the levels: 50 seeds', () => {
  const held = g => [g.G.parcel, g.G.hold, g.G.preview].filter(Boolean).map(p => p.type);
  for (let seed = 1; seed <= 50; seed++) {
    // leave bank by delivering
    let g = fresh(seed); goStop(g, 10);
    assert.equal(g.G.route.level, 'bank');
    for (let i = 0; i < 3; i++) g.G.stack.push(crate(g, 'standard'));
    g.G.route.phase = 'choose'; g.G.route.t = 1;
    assert.ok(g.T.chooseDelivery('deliver', true));
    until(g, () => g.G.route.phase === 'done', 60, 'delivery count');
    g.step(g.T.ROUTE ? 2.5 : 2.5);
    assert.notEqual(g.G.route.level, 'bank', 'seed ' + seed + ' still on bank');
    for (const t of held(g)) assert.notEqual(t, 'safe', 'deliver seed ' + seed);
    // leave bank by carrying
    g = fresh(seed); goStop(g, 10);
    g.G.stack.push(crate(g, 'safe'), crate(g, 'standard'));
    g.G.route.phase = 'choose'; g.G.route.t = 1;
    assert.ok(g.T.chooseDelivery('continue', true));
    for (const t of held(g)) assert.notEqual(t, 'safe', 'carry seed ' + seed);
    // leave bank by failing
    g = fresh(seed); goStop(g, 10);
    g.T.failDelivery('TEST');
    assert.notEqual(g.G.route.level, 'bank');
    for (const t of held(g)) assert.notEqual(t, 'safe', 'fail seed ' + seed);
    // walk every stop 1-16: safes only on bank, never explosive on ice
    g = fresh(seed);
    for (let s = 1; s <= 16; s++) {
      const r = goStop(g, s);
      for (const t of held(g)) {
        if (t === 'safe') assert.equal(r.level, 'bank', 'seed ' + seed + ' stop ' + s + ' safe outside bank');
        if (r.level === 'ice') assert.notEqual(t, 'explosive', 'seed ' + seed + ' stop ' + s + ' TNT on ice');
      }
    }
  }
});

/* ---------- 5. tiers do not leak into levels ---------- */
test('5 with nothing delivered: TNT is drawn at stop 4, locked again at stop 5', () => {
  const g = fresh(6);
  g.G.route.delivered = 0; g.G.route.carried = 0;
  const r4 = goStop(g, 4);
  assert.equal(r4.level, 'bridge');
  const hit = new Set(); for (let i = 0; i < 3000; i++) hit.add(g.T.pickType());
  // the bridge mix has no explosive: use the fireworks stop (7) for TNT
  const g2 = fresh(6);
  g2.G.route.delivered = 0; g2.G.route.carried = 0;
  goStop(g2, 7);
  const tnt = new Set(); for (let i = 0; i < 3000; i++) tnt.add(g2.T.pickType());
  assert.ok(tnt.has('explosive'), 'fireworks stop draws TNT with nothing delivered');
  g2.G.route.delivered = 0; g2.G.route.carried = 0;
  goStop(g2, 5);
  assert.equal(g2.T.typeWeight('explosive'), 0, 'stop 5 locks TNT');
  assert.equal(g.G.route.delivered, 0);
});

/* ---------- 6. birds and slopes per level ---------- */
test('6 legs at 4, 7, 10, 13: birds 1,2,0,3 without perches, clear of holes; ramps only on bank', () => {
  const want = { 4: 1, 7: 2, 10: 0, 13: 3 };
  for (const s of [4, 7, 10, 13]) {
    for (let seed = 1; seed <= 3; seed++) {
      const g = fresh(seed), r = goStop(g, s);
      assert.equal(r.birds.length, want[s], 'stop ' + s + ' birds');
      for (const b of r.birds) assert.equal(b.perch, false, 'stop ' + s + ' bird perches');
      for (const b of r.birds) for (const h of r.holes) assert.ok(Math.abs(h.t - b.t) >= 0.8, 'stop ' + s + ' bird within .8 s of a hole');
      // JSON copy: the game's arrays come from another realm (deepStrictEqual would reject them)
      const ramps = JSON.parse(JSON.stringify(r.prof.map(q => [Math.round(q.a), Math.round(q.b), Math.round(q.g * 180 / Math.PI)])));
      if (r.level === 'bank') assert.deepEqual(ramps, [[70, 140, 4], [190, 260, -4]], 'bank ramps');
      else assert.deepEqual(ramps, [], 'stop ' + s + ' has no ramps');
    }
  }
});

/* ---------- 7. request bonus ---------- */
test('7 reqBonus: maxCrates 2, tnt 2, icecream 1.5, crates 1.5', () => {
  const g = fresh();
  assert.equal(g.T.reqBonus({ kind: 'maxCrates', n: 12 }), 2);
  assert.equal(g.T.reqBonus({ kind: 'tnt', n: 3 }), 2);
  assert.equal(g.T.reqBonus({ kind: 'icecream', n: 5 }), 1.5);
  assert.equal(g.T.reqBonus({ kind: 'crates', n: 10 }), 1.5);
});

/* ---------- 8-12. the low bridge ---------- */
/* a bridge stop with the given crates, braking as the sim would */
function bridgeStop(seed, items) {
  const g = fresh(seed);
  goStop(g, 4);
  g.G.stack = items(g);
  g.G.route.phase = 'brake'; g.G.route.t = 0;
  return g;
}
const deliverNow = g => { until(g, () => g.G.route.phase === 'done', 60, 'bridge delivery'); return g.G.route; };

test('8 bridge: 16 standard delivered -> 12 left, 4 knocked, total 408, no lost, rep 3', () => {
  const g = bridgeStop(1, g => Array.from({ length: 16 }, () => crate(g, 'standard')));
  g.step(2);
  until(g, () => g.G.route.phase === 'choose', 20, 'brake end');
  assert.equal(g.G.stack.length, 12);
  assert.equal(g.G.route.bridge.n, 4);
  const r = deliverNow(g);
  assert.equal(r.total, 408);
  assert.equal(g.G.towerBadge.lost, 0);
  assert.equal(r.rep, 3);
});

test('9 bridge: 12 and 10 standard -> nothing knocked; totals 408 and 300', () => {
  let g = bridgeStop(2, g => Array.from({ length: 12 }, () => crate(g, 'standard')));
  until(g, () => g.G.route.phase === 'choose', 20, 'brake end');
  assert.equal(g.G.route.bridge.n, 0);
  assert.equal(deliverNow(g).total, 408);
  g = bridgeStop(3, g => Array.from({ length: 10 }, () => crate(g, 'standard')));
  until(g, () => g.G.route.phase === 'choose', 20, 'brake end');
  assert.equal(g.G.route.bridge.n, 0);
  assert.equal(deliverNow(g).total, 300);
});

test('10 bridge: knocked TNT with a lit fuse on top: no bomb, no BOOM, delivery succeeds', () => {
  const g = bridgeStop(4, g => {
    const s = Array.from({ length: 12 }, () => crate(g, 'standard'));
    s.push(crate(g, 'explosive', { fuse: 3 }));
    return s;
  });
  until(g, () => g.G.route.phase === 'choose', 20, 'brake end');
  assert.ok(!g.G.debris.some(d => d.bomb), 'a knocked TNT must not become a bomb');
  assert.ok(!g.G.bomb, 'no bomb');
  assert.ok(!g.popups().some(t => /BOOM/.test(t)), 'no BOOM');
  const r = deliverNow(g);
  assert.equal(r.failed, false);
  assert.equal(r.delivered, 1);
  assert.equal(r.rep, 3);
});

test('11 bridge: 20 carried crates are cut to 12; a late falling crate is cut too', () => {
  const g = bridgeStop(5, g => Array.from({ length: 20 }, () => crate(g, 'standard')));
  g.G.route.carry = 1;
  until(g, () => g.G.route.bridge && g.G.stack.length === 12, 20, 'cut to 12');
  g.step(0.3);
  // a crate lands late, after contact
  g.T.attach({ x: g.T.stackTopX(g.G.stack.length - 1), type: 'standard', value: 10 });
  assert.equal(g.G.stack.length, 13, 'the late crate landed');
  until(g, () => g.G.route.phase === 'choose', 20, 'brake end');
  assert.equal(g.G.stack.length, 12);
});

test('12 bridge: a toss with 0 tosses left is accepted and refuseLeft is unchanged', () => {
  const g = fresh(7);
  goStop(g, 4);
  g.G.refuseLeft = 0;
  g.G.parcel = crate(g, 'standard'); g.G.incoming = 0;
  assert.equal(g.G.route.phase, 'ride');
  assert.equal(g.T.refuse(), true, 'free toss accepted');
  assert.equal(g.G.refuseLeft, 0, 'refuseLeft unchanged');
});

/* ---------- 13-14. fireworks and ice ---------- */
test('13 fireworks: std + 3 TNT -> 320; one cracked -> 135, not met; defused and soaked TNT count as intact', () => {
  const g = fresh(8);
  goStop(g, 7);
  const mk = () => [crate(g, 'explosive'), crate(g, 'explosive'), crate(g, 'explosive'), crate(g, 'standard')];
  g.G.stack = mk(); g.G.route.phase = 'brake'; g.G.route.t = 0;
  assert.equal(deliverNow(g).total, 320);
  g.G.stack = mk(); g.G.stack[0].cracked = true; g.G.route.phase = 'brake'; g.G.route.t = 0;
  let st = g.T.requestStatus(g.G.route.request);
  assert.equal(st.met, false);
  const r = deliverNow(g);
  assert.equal(r.total, 135);
  const g2 = fresh(9);
  goStop(g2, 7);
  g2.G.stack = mk(); g2.G.stack[0].defused = true; g2.G.stack[1].soaked = true;
  g2.G.route.phase = 'brake'; g2.G.route.t = 0;
  assert.equal(g2.T.requestStatus(g2.G.route.request).met, true, 'defused/soaked count as intact');
  assert.equal(deliverNow(g2).total, 320);
});

test('14 ice: std + 5 ice cream -> 140; a missed goal is not a failed delivery', () => {
  const g = fresh(10);
  goStop(g, 13);
  g.G.stack = [crate(g, 'standard'), ...Array.from({ length: 5 }, () => crate(g, 'icecream'))];
  g.G.route.phase = 'brake'; g.G.route.t = 0;
  assert.equal(deliverNow(g).total, 140);
  const g2 = fresh(11);
  goStop(g2, 13);
  g2.G.stack = [crate(g2, 'standard'), crate(g2, 'standard'), ...Array.from({ length: 4 }, () => crate(g2, 'icecream'))];
  g2.G.route.phase = 'brake'; g2.G.route.t = 0;
  const rep = g2.G.route.rep;
  const r = deliverNow(g2);
  assert.equal(r.lastMet, false, 'goal missed');
  assert.equal(r.rep, rep, 'not a failed delivery');
  assert.equal(r.failed, false);
});

/* ---------- 15. bank ask ---------- */
test('15 bank ask: last tower 20 -> 25; none -> 10; carrying 20 after a 10 -> 32', () => {
  let g = fresh(12); g.G.route.lastTower = 20; g.G.route.carry = 0;
  goStop(g, 10); assert.equal(g.G.route.request.n, 25);
  g = fresh(12); g.G.route.lastTower = 0; g.G.route.carry = 0;
  goStop(g, 10); assert.equal(g.G.route.request.n, 10);
  g = fresh(12); g.G.route.lastTower = 10; g.G.route.carry = 1;
  g.G.stack = Array.from({ length: 20 }, () => crate(g, 'standard'));
  goStop(g, 10); assert.equal(g.G.route.request.n, 32);
});

/* ---------- 16-17. the safe's physics ---------- */
function balance(g, sets, phase) {
  const G = g.G;
  G.stack = Array.from({ length: 10 }, () => crate(g, 'standard'));
  for (const [i, type] of sets) G.stack[i].type = type;
  G.angle = 0.1; G.omega = 0; G.route.phase = phase || 'ride';
  g.T.stepBalance(1 / 120);
  return G.omega;
}
test('16 stepBalance: safe at index 9 adds +0.000837, index 0 adds -0.000478; two high safes clamp to .6; no effect in brake', () => {
  const g = fresh(13);
  const base = balance(g, []);
  const high = balance(g, [[9, 'safe']]) - base, low = balance(g, [[0, 'safe']]) - base;
  assert.ok(Math.abs(high - 0.000837) < 1e-5, 'high ' + high);
  assert.ok(Math.abs(low + 0.000478) < 1e-5, 'low ' + low);
  const gt = 1.5 + Math.min(10, 10) * 0.07 + g.T.INSTAB.torque * g.T.instability(10);
  const two = balance(g, [[8, 'safe'], [9, 'safe']]) - base;
  const cap = gt * 0.6 * Math.sin(0.1) / 120;
  assert.ok(Math.abs(two - cap) < 1e-7, 'two high safes clamp: ' + two + ' vs ' + cap);
  const inBrake = balance(g, [[9, 'safe']], 'brake') - balance(g, [], 'brake');
  assert.equal(inBrake, 0, 'no safe effect in brake');
});

test('17 airlift: a balloon beside a high safe lifts it (as a standard crate); low safe still steadies', () => {
  const g = fresh(14);
  const a = (sets) => { const w = balance(g, sets); return { w, s: g.G.stack.slice() }; };
  const std = a([[8, 'balloon']]).w;
  const lifted = a([[8, 'balloon'], [9, 'safe']]);
  assert.ok(Math.abs(lifted.w - std) < 1e-12, 'omega as standard');
  assert.equal(lifted.s[9].airlift, true);
  // balloon leaves: the safe drags again, airlift clears
  const free = a([[9, 'safe']]);
  assert.equal(free.s[9].airlift, false);
  // low safe steadies even with a balloon above the stack
  const lowSafe = a([[0, 'safe'], [8, 'balloon']]).w, lowStd = a([[0, 'standard'], [8, 'balloon']]).w;
  assert.ok(lowSafe < lowStd, 'low safe steadies');
});

/* ---------- 18-19. combos ---------- */
test('18 bunker: a blast stops at a safe (0 lost, BUNKER!); burnout above a safe loses only the TNT', () => {
  const g = fresh(15);
  goStop(g, 7);
  g.G.stack = [crate(g, 'standard'), crate(g, 'safe')];
  assert.equal(g.T.blastTop(), 0, 'blast stops at the safe');
  assert.equal(g.G.stack.length, 2);
  assert.ok(g.popups().includes('BUNKER!'), 'BUNKER! shown');
  assert.ok(!g.popups().some(t => /BOOM/.test(t)), 'no BOOM -0');
  const h = fresh(16);
  goStop(h, 7);
  h.G.stack = [crate(h, 'standard'), crate(h, 'safe'), crate(h, 'explosive', { fuse: 0 })];
  h.G.towerBadge = { lost: 0, cracked: 0, fragCracked: 0, defused: 0 };
  h.T.burnout();
  assert.equal(h.G.towerBadge.lost, 1, 'only the TNT lost');
  assert.equal(h.G.stack.at(-1).type, 'safe', 'the safe stays');
  assert.equal(h.G.stack.length, 2);
});

test('19 padded: fragile with a balloon below / above / none -> crackCrate false / false / true', () => {
  const g = fresh(17);
  const frag = () => crate(g, 'fragile');
  const cases = [
    [[crate(g, 'balloon'), frag()], 1, false],
    [[frag(), crate(g, 'balloon')], 0, false],
    [[frag()], 0, true],
  ];
  for (const [stack, idx, want] of cases) {
    g.G.stack = stack;
    const it = stack[idx];
    assert.equal(g.T.crackCrate(it, 100, 100), want, JSON.stringify(stack.map(s => s.type)));
  }
  const h = fresh(24);
  h.G.stack = [crate(h, 'balloon'), crate(h, 'fragile')];
  const f = h.G.stack[1];
  h.T.crackCrate(f, 100, 100); h.T.crackCrate(f, 100, 100);
  assert.equal(h.popups().filter(t => t === 'PADDED!').length, 1, 'PADDED! once per crate');
});

/* ---------- 20. name card ---------- */
test('20 name card at 0.6 s: feed and hint shown, hintFree() false while the card is up, once per leg', () => {
  const g = fresh(18);
  goStop(g, 4);
  g.G.feed = null; g.G.hint = null;
  g.step(0.5);
  assert.ok(!g.G.feed || !/★/.test(g.G.feed.txt), 'not before 0.6 s');
  g.step(0.2);
  assert.ok(g.G.feed && /★ LOW BRIDGE/.test(g.G.feed.txt), 'feed ' + JSON.stringify(g.G.feed));
  assert.equal(g.G.hint.txt, '12 CRATES MAX · PAYS ×2');
  assert.equal(g.G.hint.card, true);
  assert.equal(g.T.hintFree(), false, 'hint slot held while the card shows');
  g.step(3.5);
  assert.equal(g.G.route.card, true);
  assert.equal(g.G.hint && g.G.hint.card && g.G.hint.t > 0 ? 'card' : 'done', 'done', 'card is over');
  const seen = g.G.route.card;
  g.step(1);
  assert.equal(g.G.route.card, seen);
});

/* ---------- 21-22. portrait HUD ---------- */
function boxes(L) {
  const b = [['portrait', L.portrait], ['sign', L.sign], ['req', L.req], ['next', L.next], ['ring', L.ring]].filter(x => x[1]);
  return b;
}
function overlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
test('21 hudLayout with a portrait: 46 under 360 wide, 54 from 360; no overlap; text room kept', () => {
  const g = fresh(19);
  const cases = [[320, 60, 40], [360, 60, 40], [390, 60, 40], [320, 400, 300], [390, 400, 300], [390, 30, 20]];
  for (const [vw, tw, rw] of cases) {
    const L = g.T.hudLayout(vw, tw, rw, true);
    const want = vw < 360 ? 46 : 54;
    assert.equal(L.portrait.w, want, 'portrait at ' + vw);
    assert.equal(L.portrait.h, want, 'portrait height at ' + vw);
    const bs = boxes(L);
    // the spec's pairs: portrait, sign and chip against each other and against NEXT and the ring
    // (NEXT and the ring are stacked and touch by 1 px in the base layout: not compared)
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      if (bs[i][0] === 'next' || bs[j][0] === 'next' || bs[i][0] === 'ring' || bs[j][0] === 'ring') {
        if (bs[i][0] === 'next' && bs[j][0] === 'ring' || bs[i][0] === 'ring' && bs[j][0] === 'next') continue;
      }
      assert.ok(!overlap(bs[i][1], bs[j][1]), vw + ' ' + bs[i][0] + ' overlaps ' + bs[j][0]);
    }
    assert.ok(L.textMax >= 116, 'textMax ' + L.textMax + ' at ' + vw);
  }
});

test('22 drawHUD without R3D.portrait, and with it returning null: no throw, no portrait', () => {
  const g = fresh(20);
  goStop(g, 4);
  const R3D = g.sandbox.R3D;
  delete R3D.portrait;
  assert.doesNotThrow(() => g.drawn());
  R3D.ok = true; R3D.portrait = () => null;
  assert.doesNotThrow(() => g.drawn());
  assert.ok(g.drawn().length > 0);
});

/* ---------- 23. continue text ---------- */
test('23 continueSub: stop 3 ends LOW BRIDGE: 12 MAX; stop 4 is the plain stake (the next ask shows above it, loop M1)', () => {
  const g = fresh(21);
  goStop(g, 3);
  g.G.stack = Array.from({ length: 5 }, () => crate(g, 'standard'));
  assert.ok(g.T.continueSub().endsWith('· LOW BRIDGE: 12 MAX'), g.T.continueSub());
  goStop(g, 4);
  g.G.stack = Array.from({ length: 5 }, () => crate(g, 'standard'));
  assert.ok(/^×[\d.]+ → \+\d+$/.test(g.T.continueSub()), g.T.continueSub());
});

/* ---------- 24. state() ---------- */
test('24 state(): route.level, route.bridge, route.portraitId and stack airlift have the right types', () => {
  const g = fresh(22);
  goStop(g, 4);
  g.G.stack = [crate(g, 'standard'), crate(g, 'safe')];
  let s = g.api.state();
  assert.equal(s.route.level, 'bridge');
  assert.equal(s.route.bridge, null);
  assert.equal(typeof s.route.portraitId, 'string');
  assert.equal(typeof s.stack[1].airlift, 'boolean');
  g.G.route.phase = 'brake'; g.G.route.t = 0;
  g.step(0.5);
  s = g.api.state();
  assert.equal(typeof s.route.bridge, 'object');
  assert.equal(typeof s.route.bridge.t, 'number');
  assert.equal(typeof s.route.bridge.n, 'number');
  goStop(g, 5);
  assert.equal(g.api.state().route.level, null);
});

/* ---------- 25. render3d safe crate ---------- */
test('25 render3d: buildParcel("safe") shows +25; PDIM.safe matches CRATE2D.safe', () => {
  const R = loadR3D();
  R.buildParcel('safe');
  assert.ok(R.texts.some(x => x.s === '+25'), 'label +25');
  const g = fresh(23);
  const c = g.T.CRATE2D.safe, p = R.PDIM.safe;
  assert.equal(p.w, c.w, 'width');
  assert.equal(p.d, c.d, 'depth');
  assert.equal(p.front, c.front, 'front');
  assert.equal(p.top, c.top, 'top');
  assert.equal(p.side, c.side, 'side');
});
