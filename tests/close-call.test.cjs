/* Loop M2 (owner, Dec 29; card 104 Near-miss streak): CLOSE CALL pays for
 * bringing the tower back from the brink. Run: node tests/close-call.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const crate = t => ({ type: t, value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });
function setup() {
  const g = makeGame({ seed: 3 }); g.api.start(); g.step(0.5);
  g.G.stack = Array.from({ length: 8 }, () => crate('standard'));
  return g;
}
/* set the tilt so the danger reads `want`, then let the game look at it */
function tilt(g, want) {
  let a = 0;
  for (let i = 0; i < 200; i++) { g.G.angle = a; if (Math.abs(g.T.tiltRatio()) >= want) break; a += 0.002; }
  g.T.updateDanger();
  return g.G.danger;
}
const closePops = g => g.popups().filter(t => /^CLOSE CALL! \+\d+$/.test(t));

test('back from past 85% to under 50% pays CLOSE CALL +25, once', () => {
  const g = setup(), b0 = g.G.bonus;
  tilt(g, 0.7); assert.strictEqual(g.G.bonus, b0, 'nothing below the brink');
  assert.ok(tilt(g, 0.86) >= 0.85);
  tilt(g, 0.6); assert.strictEqual(g.G.bonus, b0, 'not yet back');
  tilt(g, 0); assert.strictEqual(g.G.bonus - b0, 25);
  assert.strictEqual(JSON.stringify(closePops(g)), JSON.stringify(['CLOSE CALL! +25']));
  tilt(g, 0.2); assert.strictEqual(g.G.bonus - b0, 25, 'pays once per approach');
});

test('a streak on one stretch pays 25, 50, 75, then stays at 75', () => {
  const g = setup(), b0 = g.G.bonus, paid = [];
  for (let i = 0; i < 4; i++) { const b = g.G.bonus; tilt(g, 0.9); tilt(g, 0); paid.push(g.G.bonus - b); }
  assert.deepStrictEqual(paid, [25, 50, 75, 75]);
  assert.strictEqual(g.G.closeCalls, 4);
  assert.strictEqual(g.G.bonus - b0, 225);
});

test('a crate falling after the brink pays nothing and ends the streak', () => {
  const g = setup();
  tilt(g, 0.9); tilt(g, 0); assert.strictEqual(g.G.closeStreak, 1);
  const b = g.G.bonus;
  tilt(g, 0.9); g.T.detachTop(); tilt(g, 0);
  assert.strictEqual(g.G.bonus, b, 'no pay when the tower lost a crate');
  assert.strictEqual(g.G.closeStreak, 0);
  tilt(g, 0.9); tilt(g, 0);
  assert.strictEqual(g.G.bonus - b, 25, 'the streak starts over');
});

test('a new stretch starts the streak over; nothing counts at a stop', () => {
  const g = setup();
  tilt(g, 0.9); tilt(g, 0); tilt(g, 0.9); tilt(g, 0);
  assert.strictEqual(g.G.closeStreak, 2);
  g.T.newLeg();
  assert.strictEqual(g.G.closeStreak, 0);
  g.G.route.phase = 'brake';
  const b = g.G.bonus;
  tilt(g, 0.9); tilt(g, 0);
  assert.strictEqual(g.G.bonus, b, 'no CLOSE CALL while braking at a stop');
});

test('both languages name it', () => {
  const g = setup();
  assert.strictEqual(g.I18N.t('pop.closeCall', { n: 25 }), 'CLOSE CALL! +25');
  g.I18N.setLang('pt-BR');
  assert.strictEqual(g.I18N.t('pop.closeCall', { n: 25 }), 'QUASE! +25');
});

console.log(pass + ' passed');
