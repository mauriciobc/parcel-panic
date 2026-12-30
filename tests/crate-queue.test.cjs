/* The crate queue (owner, Dec 29): each stop plans its crates. The goal's
 * crates come early, combo runs come at random moments back to back or split
 * by one crate, the rest is a shuffled bag with no two TNT in a row, and a
 * player one crate short gets it as the last crate. Run: node tests/crate-queue.test.cjs */
const assert = require('node:assert/strict');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
/* a game on a late stop (every crate type unlocked) with a chosen ask */
function stopWith(req, seed, level) {
  const g = makeGame({ seed: seed || 1 }); g.api.start();
  const r = g.G.route;
  r.stop = 7; r.delivered = 7; r.level = level || null; r.request = req; r.legLen = 500;
  g.G.stack = [{ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }];
  g.G.parcel = g.G.hold = g.G.preview = null;
  g.T.planQueue(r);
  return g;
}
/* the plan's combo runs: stretches marked as a run */
function runs(r) {
  const out = []; let cur = null;
  r.plan.forEach((t, i) => {
    if (r.planRun[i]) { if (!cur) out.push(cur = []); cur.push(t); } else cur = null;
  });
  return out;
}

test('an ice cream goal gets exactly the crates it needs, early in the stop', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = stopWith({ kind: 'icecream', n: 5 }, seed), r = g.G.route, Q = g.T.QUEUE;
    const by = Math.floor(r.plan.length * Q.goalBy);
    const early = r.plan.slice(0, by).filter((t, i) => t === 'icecream' && !r.planRun[i]).length;
    const inRuns = r.plan.slice(0, by).filter((t, i) => t === 'icecream' && r.planRun[i]).length;
    assert.ok(early + inRuns >= 5, 'seed ' + seed + ': ' + (early + inRuns) + ' ice cream in the first part');
    assert.ok(early <= 5, 'no spares beyond the goal: ' + early);
  }
});

test('the bag skips the goal crate on a goal stop, and never hands two TNT in a row outside a run', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = stopWith({ kind: 'fragile', n: 3 }, seed), r = g.G.route;
    let prev = null;
    for (let i = 0; i < 60; i++) {
      const planned = i < r.plan.length ? r.plan[i] : null, inRun = i < r.plan.length && r.planRun[i];
      const t = g.T.queueType();
      if (!planned) assert.notEqual(t, 'fragile', 'seed ' + seed + ' crate ' + i + ': fragile from the bag');
      if (!inRun && prev === 'explosive') assert.notEqual(t, 'explosive', 'seed ' + seed + ' crate ' + i + ': TNT twice');
      prev = t;
    }
  }
});

const g0 = () => stopWith({ kind: 'crates', n: 15 }, 1);
test('combo runs: every kind shows up, back to back or split by one other crate', () => {
  const seen = {}; let split = 0, whole = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const g = stopWith({ kind: 'crates', n: 15 }, seed), r = g.G.route, C = g.T.COMBOS;
    const rs = runs(r);
    assert.ok(rs.length >= 1 && rs.length <= 3, 'one to three runs (one or two, plus a neighbour run): ' + rs.length);
    for (const run of rs) {
      const kind = Object.keys(C).find(k => {
        const seq = C[k].seq;
        if (run.length === seq.length) return run.every((t, i) => t === seq[i]);
        if (run.length !== seq.length + 1) return false;
        for (let at = 1; at < run.length - 1; at++) {
          const rest = run.slice(0, at).concat(run.slice(at + 1));
          if (rest.every((t, i) => t === seq[i]) && !seq.includes(run[at])) return true;
        }
        return false;
      });
      assert.ok(kind, 'run is a combo: ' + run.join(','));
      seen[kind] = true;
      if (run.length > C[kind].seq.length) split++; else whole++;
    }
  }
  assert.deepEqual(Object.keys(seen).sort(), Object.keys(g0().T.COMBOS).sort()); // loop M5 added the neighbour runs
  assert.ok(split > 10 && whole > 10, 'both shapes: ' + split + ' split, ' + whole + ' back to back');
});

test('a NO BALLOONS stop has no balloon run, a NO TNT stop no defuse run', () => {
  for (let seed = 1; seed <= 30; seed++) {
    let r = stopWith({ kind: 'noBalloon', n: 0 }, seed).G.route;
    assert.ok(!runs(r).some(x => x.includes('balloon')), 'seed ' + seed);
    r = stopWith({ kind: 'noTNT', n: 0 }, seed).G.route;
    assert.ok(!runs(r).some(x => x.includes('explosive')), 'seed ' + seed);
  }
});

test('one crate short near the stop: the next crate is the goal crate', () => {
  const g = stopWith({ kind: 'icecream', n: 2 }, 3), G = g.G, r = G.route;
  G.stack.push({ type: 'icecream', value: 15, offset: 0, frozen: false, squash: 0, bob: 0 });
  r.plan = r.plan.map(() => 'standard'); r.planRun = r.plan.map(() => false); r.qi = 0;
  G.qGap = 2.5; G.speed = 10;
  r.legLeft = 300; assert.equal(g.T.queueType(), 'standard', 'far from the stop: the plan');
  r.legLeft = 40;  assert.equal(g.T.queueType(), 'icecream', 'last crate: the missing one');
  G.preview = { type: 'icecream', value: 15 };
  assert.equal(g.T.queueType(), 'standard', 'already coming: no second one');
});

test('the plan follows your pace: a slower stop plans fewer crates', () => {
  const g = stopWith({ kind: 'crates', n: 15 }, 1), r = g.G.route;
  r.rideT = 60; r.handed = 30; g.T.planQueue(r); const fast = r.plan.length;
  r.rideT = 60; r.handed = 12; g.G.qGap = null; g.T.planQueue(r); const slow = r.plan.length;
  assert.ok(fast > slow * 1.5, fast + ' vs ' + slow);
});

console.log(pass + ' passed');
