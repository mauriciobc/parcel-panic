/* A TNT blast starts one explosion animation and still takes the same crates. */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');

let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}

test('a street blast starts a fireball at the crate and keeps the blast count', () => {
  const g = makeGame({ seed: 5 });
  g.api.start();
  g.step(0.4);
  const G = g.G;
  G.stack = Array.from({ length: 6 }, () => ({ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }));
  G.noHoles = true; G.noSlopes = true;
  const before = G.stack.length;
  g.T.groundBlast(120, 750);
  assert.ok(G.booms.some(b => b.on && Math.abs(b.x - 120) < 1e-6), 'fireball at the blast');
  assert.strictEqual(G.stack.length, before - g.T.blastCount(G.route.stop));
  g.step(0.8);
  assert.ok(G.booms.every(b => !b.on), 'fireball ends');
});

test('a fuse burnout starts the same fireball on the TNT crate', () => {
  const g = makeGame({ seed: 5 });
  g.api.start();
  g.step(0.4);
  const G = g.G;
  G.stack = Array.from({ length: 6 }, () => ({ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }));
  G.stack[5] = { type: 'explosive', value: 20, offset: 0, frozen: false, squash: 0, bob: 0, fuse: 0.05 };
  G.noHoles = true; G.noSlopes = true;
  g.step(0.1);
  const boom = G.booms.find(b => b.on);
  assert.ok(boom, 'fireball on burnout');
  assert.ok(boom.y < 700, 'fireball stays up on the tower');
  assert.ok(G.stack.every(c => c.type !== 'explosive'), 'the TNT is gone');
});

console.log(pass + ' passed');

test('the speed blur converts its linear render target to screen colour', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const blur = src.slice(src.indexOf('function ensureBlur()'), src.indexOf('function markSharp('));
  assert.match(blur, /new THREE\.ShaderMaterial/, 'a ShaderMaterial, which gets linearToOutputTexel from three');
  assert.match(blur, /gl_FragColor = c;[\s\S]*#include <encodings_fragment>/, 'blurred street is encoded like the sharp rig drawn over it');
});
