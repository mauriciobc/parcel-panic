/* Trailer deck sits on its wheels: no tall empty gap between the bed and
 * the axle, and the stack still starts on the deck top in both the sim and
 * the 3D view. Run: node tests/trailer.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
const num = re => { const m = SRC.match(re); assert.ok(m, 'found ' + re); return m.slice(1).map(Number); };
const [deckH, deckY] = num(/trailerDeck\.scale\.set\(\d+, ([\d.]+), \d+\); trailerDeck\.position\.set\(-?\d+, ([\d.]+), 0\)/);
const [tireR, tireTube] = num(/const tire = new THREE\.Mesh\(new THREE\.TorusGeometry\(([\d.]+), ([\d.]+), 9, 18\)/);
const [wheelY] = num(/wg\.position\.set\(wx, ([\d.]+), 0\)/);
const [stackBase] = num(/const STACK_BASE = ([\d.]+);/);
const [ground] = num(/const GROUND = ([\d.]+);/);
const deckBottom = deckY - deckH / 2, deckTop = deckY + deckH / 2;
const wheelTop = wheelY + tireR + tireTube;

test('trailer wheels touch the road', () => {
  assert.ok(Math.abs(wheelY - (tireR + tireTube)) < 0.5, 'wheel centre ' + wheelY + ' = radius ' + (tireR + tireTube));
});

test('deck sits just above the wheels, no tall gap under the bed', () => {
  const gap = deckBottom - wheelTop;
  assert.ok(gap >= 0 && gap <= 5, 'gap between wheel top and deck is ' + gap.toFixed(1));
});

test('stack starts on the deck top, in 3D and in the sim', () => {
  assert.ok(Math.abs(stackBase - deckTop) <= 2, 'STACK_BASE ' + stackBase + ' vs deck top ' + deckTop);
  const g = makeGame();
  assert.strictEqual(ground - g.T.RACK_Y, stackBase, 'sim rack (design y) maps to the same world height');
});

console.log(pass + ' passed');
