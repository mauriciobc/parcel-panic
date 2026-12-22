/* Loop 6b: the tower gets less stable as it grows (owner, Dec 17: "Sim,
 * mais instável"). Past 6 crates the pull toward the lean grows, the
 * self-righting spring weakens, sloppy placement tips it more and road bumps
 * hit harder, full effect at 25 crates. Requests retuned to the new towers:
 * crates = beat your last tower by 2; "no X" customers let you toss X free. */
const assert = require('assert');
const { makeGame, bot } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
function crate(type, extra) { return Object.assign({ type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra || {}); }
function setup(n, req) {
  const g = makeGame({ seed: 4 }); g.api.start(); g.step(0.5);
  if (req) { g.sandbox.makeRequest = () => Object.assign({}, req); g.G.route.request = g.sandbox.makeRequest(); }
  g.G.stack = Array(n || 1).fill(0).map(() => crate('standard'));
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true;
  g.G.parcel = null; g.G.incoming = 9; g.G.detachCd = 99; // nothing lands, nothing falls off
  g.G.route.legLeft = 1e6;
  return g;
}
const still = g => () => { g.G.noHoles = true; g.G.incoming = 9; g.G.detachCd = 99; };

test('checkpoint warning fires once when 60 m remain and resets on the next leg', () => {
  const g = setup(1);
  const r = g.G.route;
  r.phase = 'ride'; r.legLen = 300; r.legLeft = 60.05; r.aheadWarn = false;
  g.G.speed = 6; g.G.feed = null;
  g.step(0.1, still(g));
  assert.ok(r.aheadWarn, 'the final 60 m triggers the warning');
  assert.match(g.G.feed.txt, /CHECKPOINT AHEAD · 60 m/);
  g.G.feed = null;
  g.step(0.1, still(g));
  assert.strictEqual(g.G.feed, null, 'the warning does not repeat every frame');
  g.T.newLeg();
  assert.strictEqual(g.G.route.aheadWarn, false, 'a fresh route leg gets its own warning');
});

test('a perfect landing that crosses a milestone combines both popups', () => {
  const g = setup(1);
  g.T.POPS.forEach(p => { p.on = false; });
  g.G.scoreF = 0; g.G.bonus = 499; g.G.milestone = 500;
  g.T.attach({ x: g.T.aimX(), type: 'standard', value: 10 });
  const labels = g.popups();
  assert.ok(labels.some(s => /^PERFECT \+\d+ · MILESTONE$/.test(s)), labels.join('|'));
  assert.ok(!labels.includes('MILESTONE!'), 'no second label lands on top of the perfect cue');
});

/* how far the tower leans 0.6 s after a small push, no lean input */
function drift(n, start) {
  const g = setup(n);
  g.G.angle = start || 0.08; g.G.omega = 0;
  g.step(0.6, still(g));
  return Math.abs(g.G.angle);
}

test('instability is 0 up to 6 crates, grows steadily, and is full from 25 crates', () => {
  const g = setup();
  const u = n => g.T.instability(n);
  assert.strictEqual(u(1), 0); assert.strictEqual(u(6), 0); assert.ok(u(7) > 0, 'starts right after 6');
  assert.ok(u(10) > 0 && u(15) > u(10) && u(20) > u(15));
  assert.strictEqual(u(25), 1); assert.strictEqual(u(60), 1);
});

test('a taller tower drifts further from the same small push, also past the old 10-12 crate limits', () => {
  const d = [6, 12, 18, 25].map(n => drift(n));
  for (let i = 1; i < d.length; i++) assert.ok(d[i] > d[i - 1] + 0.003, 'n ' + [6, 12, 18, 25][i] + ': ' + d.join(' '));
  assert.ok(Math.abs(drift(25) - drift(40)) < 0.02, 'no runaway past 25: same rules as 25');
});

test('both the stronger pull and the weaker spring make a tall tower drift (each one counts)', () => {
  const driftWith = (patch) => {
    const g = setup(25); Object.assign(g.T.INSTAB, patch);
    g.G.angle = 0.08; g.step(0.6, still(g));
    return Math.abs(g.G.angle);
  };
  const full = driftWith({});
  assert.ok(full > driftWith({ torque: 0 }) + 0.003, 'torque matters');
  assert.ok(full > driftWith({ spring: 0 }) + 0.003, 'spring matters: ' + full + ' vs ' + driftWith({ spring: 0 }));
});

test('off-centre crates tip a tall tower much more with the placement term (bias counts on its own)', () => {
  const restWith = (patch) => {
    const g = setup(25); Object.assign(g.T.INSTAB, patch);
    for (const it of g.G.stack.slice(-4)) it.offset = 3; // 3 px off, a small slip
    g.G.angle = 0; g.step(0.8, still(g));
    return Math.abs(g.G.angle);
  };
  const full = restWith({}), half = restWith({ bias: 1.25 }), none = restWith({ bias: 0 });
  assert.ok(full > half + 0.01 && half > none + 0.01, [full, half, none].join(' '));
});

test('the brink never rights the tower harder than the centre, and placement tilt is capped', () => {
  const T = setup(25).T;
  for (const n of [5, 12, 18, 25, 40]) for (const lean of [0, 0.5, 1]) {
    const centre = T.springK(0.1, n, lean), brink = T.springK(0.28, n, lean);
    assert.ok(brink <= centre + 1e-12 && brink <= 0.45 + 1e-12, 'n ' + n + ' lean ' + lean + ': ' + brink + ' vs ' + centre);
  }
  assert.strictEqual(T.springK(0.31, 25, 0), 0, 'nothing past the threshold');
  assert.strictEqual(T.springK(0.28, 5, 0), 0.45, 'short towers keep the old brink plateau');
  for (const off of [30, 60, 300]) assert.ok(Math.abs(T.placementTilt(off, 25)) <= Math.PI / 2 + 1e-12, 'capped at ' + off);
  assert.strictEqual(T.placementTilt(300, 25), Math.PI / 2);
  assert.ok(T.placementTilt(3, 25) > T.placementTilt(3, 8) * 2, 'the same slip tilts a tall tower much more');
});

test('under a met NO TNT ask the DELIVER button shows the ×2 total it banks', () => {
  const g = setup(5, { kind: 'noTNT', n: 0 });
  g.G.route.legLeft = 0.01;
  let t = 0; while (g.G.route.phase !== 'choose' && t < 10) { g.step(1 / 30, still(g)); t += 1 / 30; }
  const shown = g.T.deliverPreview();
  assert.ok(g.T.deliverSub().includes('REQ ✓'));
  g.step(0.3, still(g)); g.T.chooseDelivery('deliver');
  t = 0; while (g.G.route.phase !== 'done' && t < 10) { g.step(1 / 30, still(g)); t += 1 / 30; }
  assert.strictEqual(g.G.route.total, shown, 'button ' + shown + ' vs banked ' + g.G.route.total);
  assert.strictEqual(shown, 100, '5 × 10 × 2');
});

test('the first 6 crates feel exactly as before (no change to the start of a tower)', () => {
  const g = setup(5);
  const T = g.T, I = Object.assign({}, T.INSTAB);
  const before = drift(5);
  Object.assign(T.INSTAB, { torque: 0, spring: 0, bias: 0, kick: 0 });
  const g2 = setup(5); Object.assign(g2.T.INSTAB, { torque: 0, spring: 0, bias: 0, kick: 0 });
  g2.G.angle = 0.08; g2.step(0.6, still(g2));
  assert.ok(Math.abs(Math.abs(g2.G.angle) - before) < 1e-9, before + ' vs ' + g2.G.angle);
  Object.assign(T.INSTAB, I);
});

test('a bird kick hits a tall tower harder', () => {
  const kickAt = n => {
    const g = setup(n);
    g.G.noHoles = false; g.G.speed = g.T.legSpeed(); g.G.angle = 0; g.G.omega = 0;
    const r = g.G.route; r.holes = []; r.birds = [{ t: r.t + 0.02 }]; g.G.bird = null;
    g.step(2 / 60, () => { g.G.incoming = 9; g.G.detachCd = 99; });
    assert.ok(g.G.bird && g.G.bird.hit);
    return Math.abs(g.G.omega);
  };
  assert.ok(kickAt(25) > kickAt(20) * 1.2 && kickAt(20) > kickAt(10), [10, 20, 25].map(kickAt).join(' '));
});

test('sloppy placement tips a tall tower more than a short one', () => {
  const lean = n => {
    const g = setup(n);
    for (let i = n - 4; i < n; i++) g.G.stack[i].offset = 12; // top crates set right of centre
    g.step(1.2, still(g));
    return g.G.angle;
  };
  assert.ok(Math.abs(lean(22)) > Math.abs(lean(8)) + 0.01, lean(8) + ' vs ' + lean(22));
});

test('bots: towers now top out by skill, and a careful player is safe', () => {
  const run = (skill, opts, seeds) => {
    const towers = []; let fails = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const g = makeGame({ seed }); g.api.start();
      const b = bot(g, skill, Object.assign({ seed, noise: 22, lag: 0.25 }, opts));
      let prev = '';
      g.step(200, () => { b(); const r = g.G.route; if (r.phase === 'count' && prev !== 'count') towers.push(g.G.stack.length); prev = r.phase; if (g.G.over) return false; });
      fails += 3 - g.G.route.rep;
    }
    towers.sort((a, b) => a - b);
    return { med: towers[towers.length >> 1], fails: fails / seeds };
  };
  const weak = run(0.4, {}, 4), mid = run(0.7, {}, 4), careful = run(0.7, { calm: 0.06 }, 4);
  assert.ok(weak.med < mid.med, 'skill shows in tower height ' + weak.med + ' < ' + mid.med);
  assert.ok(mid.med >= 15 && mid.med <= 35, 'mid towers ' + mid.med + ' (were ~45 before)');
  assert.ok(careful.fails <= 0.5, 'waiting for the tower to settle keeps it safe: ' + careful.fails);
});

test('a "no X" customer lets you toss X without spending a toss; other crates still cost one', () => {
  const g = setup(3, { kind: 'noBalloon', n: 0 });
  g.G.refuseLeft = 0;
  g.G.parcel = { type: 'balloon', value: 30 }; g.G.incoming = 0;
  assert.strictEqual(g.T.refuse(), true, 'free toss with none left');
  assert.ok(g.popups().includes('TOSSED! FREE'), g.popups().join('|'));
  assert.strictEqual(g.G.refuseLeft, 0);
  g.G.refuseLeft = 2;
  g.G.parcel = { type: 'fragile', value: 20 }; g.G.incoming = 0;
  assert.strictEqual(g.T.refuse(), true);
  assert.strictEqual(g.G.refuseLeft, 1, 'a fragile still costs a toss');
  g.G.route.request = { kind: 'noTNT', n: 0 };
  g.G.parcel = { type: 'explosive', value: 50 }; g.G.incoming = 0;
  g.T.refuse();
  assert.strictEqual(g.G.refuseLeft, 1, 'TNT free under NO TNT');
  g.G.route.request = { kind: 'crates', n: 10 };
  g.G.parcel = { type: 'explosive', value: 50 }; g.G.incoming = 0;
  g.T.refuse();
  assert.strictEqual(g.G.refuseLeft, 0, 'not free under another request');
});

test('the crate ask follows your last delivered tower', () => {
  const g = setup(14);
  g.G.route.request = { kind: 'crates', n: 1 };
  g.G.route.legLeft = 0.01;
  let t = 0; while (g.G.route.phase !== 'done' && t < 20) { g.step(1 / 30, still(g)); if (g.G.route.phase === 'choose' && g.G.route.t > 0.3) g.T.chooseDelivery('deliver'); t += 1 / 30; }
  assert.strictEqual(g.G.route.lastTower, 14);
  for (let i = 0; i < 200; i++) { const r = g.T.makeRequest(3, null); if (r.kind === 'crates') { assert.strictEqual(r.n, 18, '14 × 1.15 + 2'); return; } }
  throw new Error('crates never drawn');
});

test('MAX 2 CRACKED reads as a limit on the chip', () => {
  const g = setup(3, { kind: 'fewCracks', n: 2 });
  assert.ok(g.drawn().includes('MAX 2 CRACKED · ✓ 0'), 'a check, then the cracks so far');
  g.G.stack[0].cracked = true;
  assert.ok(g.drawn().includes('MAX 2 CRACKED · ✓ 1'));
  g.G.stack[1].cracked = true; g.G.stack[2].cracked = true;
  assert.ok(g.drawn().includes('MAX 2 CRACKED · ✗ 3'));
  g.G.route.request = { kind: 'noTNT', n: 0 };
  assert.ok(g.drawn().includes('NO TNT · FREE TOSS'), 'the chip says the toss is free');
  g.G.route.request = { kind: 'noBalloon', n: 0 };
  assert.ok(g.drawn().includes('NO BALLOONS · FREE TOSS'));
  g.G.stack.push(crate('balloon'));
  assert.ok(g.drawn().includes('NO BALLOONS · ✗ 1'));
});

test('a "no X" customer pays ×2, every other request ×1.5', () => {
  const g = setup();
  for (const k of ['noBalloon', 'noTNT']) assert.strictEqual(g.T.reqBonus({ kind: k, n: 0 }), 2, k);
  for (const k of ['crates', 'fragile', 'icecream', 'fewCracks']) assert.strictEqual(g.T.reqBonus({ kind: k, n: 1 }), 1.5, k);
});

test('a carried tower with 1 or 2 cracks can still draw MAX 2 CRACKED; 3 cracks cannot', () => {
  const draws = cracks => {
    const g = setup(12); g.G.route.lastTower = 0; g.G.route.delivered = 10; // tier 4+
    for (let i = 0; i < cracks; i++) g.G.stack[i].cracked = true;
    for (let i = 0; i < 300; i++) if (g.T.makeRequest(6, null).kind === 'fewCracks') return true;
    return false;
  };
  assert.ok(draws(1) && draws(2)); assert.ok(!draws(3));
});

test('delivering a carried tower does not raise the next crate ask', () => {
  const g = setup(30);
  g.G.route.request = { kind: 'crates', n: 1 }; g.G.route.lastTower = 18; g.G.route.carry = 1;
  g.G.route.legLeft = 0.01;
  let t = 0; while (g.G.route.phase !== 'done' && t < 20) { g.step(1 / 30, still(g)); if (g.G.route.phase === 'choose' && g.G.route.t > 0.3) g.T.chooseDelivery('deliver'); t += 1 / 30; }
  assert.strictEqual(g.G.route.lastTower, 18, 'still the last uncarried tower');
});

test('the tall-tower lesson shows once, the first time the tower reaches 12 crates', () => {
  const g = setup(11);
  g.T.SEEN.clear(); for (const t of ['lean', 'standard', 'fragile', 'icecream', 'balloon', 'explosive']) g.T.SEEN.add(t);
  const show = () => { g.G.hint = null; g.G.incoming = 0; g.G.parcel = { type: 'standard', value: 10 }; g.T.teachTypes(); return g.G.hint && g.G.hint.txt; };
  assert.ok(!show(), 'not at 11 crates');
  g.G.stack.push(crate('standard'));
  assert.strictEqual(show(), 'TALLER = WOBBLIER: WAIT');
  assert.ok(g.T.TEACH.tall.txt.length <= 25, 'fits the pill');
  g.step(2.2, still(g)); // on screen long enough to count as read
  assert.ok(g.T.SEEN.has('tall'), 'marked seen after it was read');
  assert.ok(!show(), 'once seen, never again');
});

console.log(pass + ' passed');
