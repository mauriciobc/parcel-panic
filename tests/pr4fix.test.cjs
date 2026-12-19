/* PR #4 review fixes: rival bursts are drawn at the rival's depth, and the
 * delivery-stop sign stays up while the crates are counted.
 * Run: node tests/pr4fix.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const R3D = strip(fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8'));

test('particles keep their depth: front plane by default, rival depth when given', () => {
  const g = makeGame();
  const T = g.T, idx = () => T.POOL.findIndex(p => p.on);
  T.POOL.forEach(p => { p.on = false; });
  T.spawnP(10, 10, 0, 0, 1, 3, '#fff', 0, 0, 0);
  assert.strictEqual(T.POOL[idx()].z, 26, 'default front plane');
  T.POOL.forEach(p => { p.on = false; });
  T.spawnP(10, 10, 0, 0, 1, 3, '#fff', 0, 0, 0, true, -560);
  assert.strictEqual(T.POOL[idx()].z, -560, 'rival depth kept');
});

test('render3d places each particle at its own depth', () => {
  const body = R3D.slice(R3D.indexOf('function syncParticles()'), R3D.indexOf('function syncParticles()') + 1200);
  // loop P5 routes the position through V2 (the rig frame / the bent road): z still comes from the particle
  assert.ok(/p\.z === undefined \? 26 : p\.z/.test(body) && /pos\[i \* 3 \+ 2\] = V2\.z/.test(body), 'z comes from the particle');
  assert.ok(!/pos\[i \* 3 \+ 2\] = 26;/.test(body), 'no hard-coded front plane');
});

test('delivery-stop sign stays up through ride, brake, count and choose', () => {
  const body = R3D.slice(R3D.indexOf('function syncCheckpoint()'), R3D.indexOf('function syncCheckpoint()') + 600);
  for (const ph of ['ride', 'brake', 'count', 'choose']) {
    assert.ok(new RegExp("r\\.phase === '" + ph + "'").test(body), ph + ' keeps the sign');
  }
});

console.log(pass + ' passed');
