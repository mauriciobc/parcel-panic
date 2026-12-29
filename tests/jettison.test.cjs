/* Loop M3 (owner, Dec 29; Game Mechanic Mixer card 223 Stage separation): a
 * flick up throws the top crate off the tower. Run: node tests/jettison.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const crate = (t, more) => Object.assign({ type: t || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }, more);
function setup(n) {
  const g = makeGame({ seed: 3 }); g.api.start(); g.step(1.2);
  const G = g.G;
  G.stack = Array.from({ length: n === undefined ? 5 : n }, () => crate());
  G.angle = 0; G.omega = 0; G.noHoles = true; G.holeWarn = 0; G.noBirds = true;
  return g;
}
function flick(g, dx, dy, ms) {
  g.pointer('pointerdown', 200, 400);
  g.advanceClock(ms === undefined ? 120 : ms);
  g.pointer('pointermove', 200 + dx / 2, 400 + dy / 2);
  g.pointer('pointermove', 200 + dx, 400 + dy);
  g.pointer('pointerup', 200 + dx, 400 + dy);
}
function tilt(g, want) {
  let a = 0;
  for (let i = 0; i < 400; i++) { g.G.angle = a; if (Math.abs(g.T.tiltRatio()) >= want) break; a += 0.002; }
}

test('a flick up throws the top crate off and costs a toss', () => {
  const g = setup(5), G = g.G, parcel = G.parcel;
  G.stack[4].type = 'fragile';
  assert.strictEqual(G.refuseLeft, 3);
  flick(g, 0, -110);
  assert.strictEqual(G.stack.length, 4, 'one crate fewer');
  assert.ok(G.stack.every(it => it.type === 'standard'), 'the top one went');
  assert.strictEqual(G.refuseLeft, 2);
  assert.strictEqual(G.parcel, parcel, 'the claw keeps its crate');
  assert.strictEqual(G.jettisons, 1);
  assert.ok(g.popups().includes('TOP OFF! 2 LEFT'));
  assert.strictEqual(G.towerBadge.lost, 1, 'it counts as a lost crate for the badges');
});

test('jettison and refuse share the 3 tosses of a stretch', () => {
  const g = setup(6), G = g.G;
  g.api.refuse(); g.api.jettison();
  assert.ok(g.popups().includes('TOP OFF! 1 LEFT'));
  g.api.jettison();
  assert.ok(g.popups().includes('TOP OFF! LAST ONE'));
  assert.strictEqual(G.refuseLeft, 0); assert.strictEqual(G.stack.length, 4);
  assert.strictEqual(g.api.jettison(), false);
  assert.strictEqual(G.stack.length, 4, 'a fourth is blocked');
  assert.ok(g.popups().includes('NO TOSSES LEFT'));
  g.T.newLeg();
  assert.strictEqual(G.refuseLeft, 3, 'a new stretch gives 3 again');
});

test('a banned type on top goes for free', () => {
  const g = setup(4), G = g.G;
  G.route.request = { kind: 'noBalloon', n: 0 };
  G.stack[3].type = 'balloon';
  assert.strictEqual(g.api.jettison(), true);
  assert.strictEqual(G.refuseLeft, 3, 'no toss spent');
  assert.ok(g.popups().includes('TOP OFF! FREE'));
  assert.ok(G.debris.some(d => d.type === 'balloon' && d.kind === 'float'), 'the balloon floats away');
});

test('not with one crate, not at a stop', () => {
  const g = setup(1), G = g.G;
  assert.strictEqual(g.api.jettison(), false);
  assert.strictEqual(G.stack.length, 1); assert.strictEqual(G.refuseLeft, 3);
  assert.ok(g.popups().includes('KEEP THE LAST CRATE'));
  G.stack.push(crate(), crate());
  for (const ph of ['brake', 'choose', 'count', 'done']) {
    G.route.phase = ph;
    assert.strictEqual(g.api.jettison(), false, ph);
  }
  assert.strictEqual(G.stack.length, 3); assert.strictEqual(G.refuseLeft, 3);
});

test('leaning drags, slow pushes and taps never throw a crate off', () => {
  const g = setup(5), G = g.G;
  flick(g, 120, -20);          // a sideways drag, a little upward
  flick(g, -120, -40);
  flick(g, 0, -110, 900);      // too slow to be a flick
  flick(g, 30, -40);           // too short
  assert.strictEqual(G.stack.length, 5); assert.strictEqual(G.refuseLeft, 3);
  // an upward swipe does not lean on its way
  g.pointer('pointerdown', 200, 400); g.advanceClock(60);
  g.pointer('pointermove', 230, 330);
  assert.strictEqual(g.T.pointer.dragged, false, 'a flick is not a lean');
  g.pointer('pointerup', 230, 330);
  assert.strictEqual(G.stack.length, 4);
});

test('a live TNT thrown off goes off on the street and spares the tower', () => {
  const g = setup(5), G = g.G, rep = G.route.rep;
  G.stack[4] = crate('explosive', { fuse: 2.5 });
  assert.ok(g.T.litTNT(), 'lit on top');
  g.api.jettison();
  assert.strictEqual(g.T.litTNT(), null, 'no lit fuse on the tower');
  let boom = false;
  g.step(2.5, () => { if (g.popups().includes('BOOM, CLEAR!')) boom = true; });
  assert.ok(boom, 'it went off on the street');
  assert.strictEqual(G.stack.length, 4, 'the blast took nothing from the tower');
  assert.strictEqual(G.route.rep, rep, 'no failed delivery');
});

test('thrown at the brink, the tower swings back instead of tipping', () => {
  const run = j => {
    const g = setup(8), G = g.G;
    tilt(g, 0.9); G.omega = 0.2;
    if (j) g.api.jettison();
    let max = 0;
    g.step(1, () => { max = Math.max(max, Math.abs(g.T.tiltRatio())); });
    return { len: G.stack.length, max };
  };
  const off = run(false), on = run(true);
  assert.ok(off.max >= 1, 'left alone it tips');
  assert.strictEqual(on.len, 7, 'only the crate thrown off is gone');
  assert.ok(on.max < 0.9, 'the danger falls right after: ' + on.max.toFixed(2));
});

test('↑ throws the top crate off on the ride', () => {
  const g = setup(4), G = g.G;
  g.key('keydown', 'ArrowUp');
  assert.strictEqual(G.stack.length, 3);
  assert.strictEqual(G.refuseLeft, 2);
});

test('the rules name the flick in both languages', () => {
  for (const lang of ['en', 'pt-BR']) {
    const g = makeGame({ seed: 1, lang });
    const t = g.I18N.t('rules.controls');
    assert.ok(lang === 'en' ? /FLICK ↑/.test(t) : /PETELECO ↑/.test(t), lang);
  }
});

console.log(pass + ' passed');
