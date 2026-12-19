/* PR #2 (city pass) review fixes: the altitude gauge matches the new biome
 * ramp, the haze fades with the city instead of snapping, the sun
 * rises with the camera so tall stacks keep their shadow, and the TNT
 * detonator stays low enough to hide under the crate stacked on top.
 * Run: node tests/pr2fix.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadR3D } = require('./render3d-harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const GAME = strip(fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8'));
const R3D = strip(fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8'));
const R = loadR3D();

test('altitude gauge bands start where the biome really changes', () => {
  const tierSrc = GAME.match(/const tierN = (d => [^;]+);/)[1];
  const depthSrc = GAME.match(/const targetDepth = ([^;]+);/)[1];
  const tierN = eval(tierSrc);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const depthAt = n => eval(depthSrc.replace(/G\.stack\.length/g, String(n)));
  for (const d of [0.2, 0.62]) {
    const n = tierN(d);
    assert.ok(Math.abs(depthAt(n) - d) < 1e-6, 'band at ' + n.toFixed(1) + ' crates has depth ' + depthAt(n).toFixed(3) + ', want ' + d);
  }
  assert.ok(depthAt(Math.floor(tierN(0.2)) - 1) < 0.2, 'a few crates below the cloud band is still city');
});

test('both distant skylines have valid depths behind the shopfronts', () => {
  const { mid, far, horizon } = loadR3D().skyline();
  assert.ok([mid, far, horizon].every(Number.isFinite));
  assert.ok(horizon < far && far < mid && mid < 0);
});

test('haze fades continuously and leaves the playable lane clear', () => {
  assert.ok(!/if\s*\(\s*cityA\s*>\s*0\.75\s*\)/.test(R3D), 'no hard cityA threshold');
  const near = R3D.match(/scene\.fog\.near = ([^;]+);/)[1];
  const far = R3D.match(/scene\.fog\.far = ([^;]+);/)[1];
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = 750, st = 0;
  let last = Infinity;
  for (let i = 0; i <= 100; i++) {
    const cityA = i / 100, start = eval(near), end = eval(far);
    assert.ok(start > dist && end > start);
    assert.ok(end < last && (!i || last - end < 50), 'gradual fade');
    last = end;
  }
});

test('sun keeps its angle and rises with the camera', () => {
  assert.ok(/const sunUp = Math\.max\(0, look\.y - SUN_LOOK_Y\)/.test(R3D), 'offset from the camera look height');
  assert.ok(/dirLight\.position\.set\(look\.x [+-] \d+, 980 \+ sunUp, \d+\)/.test(R3D), 'light rises');
  assert.ok(/dirLight\.target\.position\.set\(look\.x, 20 \+ sunUp, 40\)/.test(R3D), 'target rises by the same amount (same angle)');
});

test('TNT detonator stays under the next crate in the stack', () => {
  /* real vertex bounds (the fuse is a rotated tube, so scale is not its size) */
  /* only what is drawn: state overlays (frost, cracks) start hidden */
  const top = t => {
    const g = R.buildParcel(t); g.updateMatrixWorld(true);
    let y = -Infinity;
    g.traverseVisible(o => { if (o.isMesh) y = Math.max(y, new R.THREE.Box3().setFromObject(o).max.y); });
    return y;
  };
  const tnt = top('explosive'), plain = top('standard');
  assert.ok(tnt <= R.BOX_H / 2 + 1.6, 'highest part at ' + tnt.toFixed(2) + ', crate top at ' + R.BOX_H / 2);
  assert.ok(tnt - plain <= 1.0, 'detonator adds ' + (tnt - plain).toFixed(2) + ' over a plain crate');
});

test('forcing quality brings the shadow back after an auto downgrade', () => {
  const body = R3D.slice(R3D.indexOf('function forceQuality()'), R3D.indexOf('function streetReady()'));
  assert.ok(/dirLight\.castShadow = true/.test(body) && /needsUpdate = true/.test(body), 'light casts again and materials recompile');
});

console.log(pass + ' passed');
