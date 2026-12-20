/* Loop 15: delivery close-up wave. The GLB rider has no finger bones, so the
 * close-up lifts the camera-side arm off the bar and waves with the real
 * hand mesh, then returns as the camera zooms out. Riding, lean and crash
 * poses stay untouched. No overlay meshes are attached to the hand.
 * Run: node tests/loop15.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadR3D } = require('./render3d-harness.cjs');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const R = loadR3D();
const THREE = R.THREE;
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');

test('wave weight follows the close-up clock: in over 1.2 s, out over 0.6 s', () => {
  R.setSim({ route: { phase: 'ride' }, closeOut: 0 });
  assert.strictEqual(R.closeUpGestureWanted(), 0, 'riding');
  R.setSim({ route: { phase: 'count', closeUp: false }, closeOut: 0 });
  assert.strictEqual(R.closeUpGestureWanted(), 0, 'count is not the close-up');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 0 }, closeOut: 0 });
  assert.strictEqual(R.closeUpGestureWanted(), 0, 'starts on the bars');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 0.6 }, closeOut: 0 });
  assert.ok(Math.abs(R.closeUpGestureWanted() - 0.5) < 1e-9, 'halfway through the zoom-in');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  assert.strictEqual(R.closeUpGestureWanted(), 1, 'fully up once the camera is in');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 2 }, closeOut: 0 });
  assert.strictEqual(R.closeUpGestureWanted(), 1, 'held through the rest of the close-up');
  R.setSim({ route: { phase: 'ride' }, closeOut: 0.3 });
  assert.ok(Math.abs(R.closeUpGestureWanted() - 0.5) < 1e-9, 'returns while the camera zooms out');
  R.setSim({ route: { phase: 'ride' }, closeOut: 0 });
  assert.strictEqual(R.closeUpGestureWanted(), 0, 'back on the bars when the ride resumes');
});

test('a failed delivery or continue never asks for the close-up wave', () => {
  R.setSim({ route: { phase: 'brake' }, closeOut: 0, mood: { k: 'sad', t: 1 } });
  assert.strictEqual(R.closeUpGestureWanted(), 0);
  R.setSim({ route: { phase: 'ride', closeUp: false }, closeOut: 0, mood: { k: 'sad', t: 1 } });
  assert.strictEqual(R.closeUpGestureWanted(), 0);
});

test('the GLB camera-side arm lifts and the wrist turns for the wave, with no overlay mesh', () => {
  const p = R.waveProbe();
  const hand0 = new THREE.Vector3(); p.hand.getWorldPosition(hand0);
  const armQ0 = p.arm.quaternion.clone();
  const handQ0 = p.hand.quaternion.clone();
  R.setSim({ t: 1, route: { phase: 'ride' }, closeOut: 0 });
  R.poseCloseUpWave();
  assert.ok(p.arm.quaternion.equals(armQ0), 'riding arm pose stays on the Drive clip');
  assert.ok(p.hand.quaternion.equals(handQ0), 'riding wrist stays on the Drive clip');

  R.setSim({ t: 1.4, route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  R.poseCloseUpWave();
  const hand1 = new THREE.Vector3(); p.hand.getWorldPosition(hand1);
  assert.ok(hand1.y > hand0.y + 6, 'hand lifts off the bar: ' + hand0.y.toFixed(1) + ' -> ' + hand1.y.toFixed(1));
  assert.ok(hand1.z > hand0.z + 2, 'hand comes toward the camera');
  assert.ok(!p.hand.quaternion.equals(handQ0), 'wrist turns so the palm can face the camera');
  assert.ok(!/buildThumbMesh|thumbMesh/.test(SRC), 'no overlay glove on the hand');
});

test('the wave eases in: a half-weight pose sits between the bar and the full lift', () => {
  const p = R.waveProbe();
  const yOf = () => { const v = new THREE.Vector3(); p.hand.getWorldPosition(v); return v.y; };
  R.setSim({ t: 0, route: { phase: 'ride' }, closeOut: 0 });
  R.poseCloseUpWave();
  const yRide = yOf();
  R.setSim({ t: 0, route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  R.poseCloseUpWave();
  const yFull = yOf();
  p.arm.quaternion.identity(); p.fore.quaternion.identity(); p.hand.quaternion.identity();
  p.root.updateMatrixWorld(true);
  R.setSim({ t: 0, route: { phase: 'done', closeUp: true, since: 0.6 }, closeOut: 0 });
  R.poseCloseUpWave();
  const yMid = yOf();
  assert.ok(yMid > yRide + 1, 'already leaving the bar');
  assert.ok(yMid < yFull - 1, 'not yet at the full wave');
});

test('the raised wrist oscillates so the close-up reads as a wave', () => {
  const p = R.waveProbe();
  R.setSim({ t: 0.2, route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  R.poseCloseUpWave();
  const q0 = p.hand.quaternion.clone();
  p.arm.quaternion.identity(); p.fore.quaternion.identity(); p.hand.quaternion.identity();
  p.root.updateMatrixWorld(true);
  R.setSim({ t: 0.2 + Math.PI / 8.2, route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  R.poseCloseUpWave();
  assert.ok(!p.hand.quaternion.equals(q0), 'wrist angle changes across the wave cycle');
});

test('render3d waves the right arm after the Drive clip and keeps the gesture on the close-up clock', () => {
  assert.ok(/mixamorigRightArm/.test(SRC) && /mixamorigRightHand/.test(SRC), 'camera-side GLB arm');
  assert.ok(/function closeUpGestureWanted\(/.test(SRC) && /r\.phase === 'done' && r\.closeUp/.test(SRC), 'only after a delivery');
  assert.ok(/SIM\.closeOut/.test(SRC), 'returns as the camera zooms out');
  assert.ok(/function orientWaveWrist\(/.test(SRC), 'wrist turns the palm toward the camera');
  assert.ok(!/buildThumbMesh/.test(SRC), 'overlay thumb mesh is gone');
});

test('a delivery still sets the happy mood for the whole close-up', () => {
  const g = makeGame({ seed: 5 }); g.api.start(); g.step(0.4);
  g.G.stack = Array.from({ length: 4 }, () => ({ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }));
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true;
  g.G.route.legLeft = 0.01;
  let t = 0;
  while (g.G.route.phase !== 'done' && t < 20) {
    g.step(1 / 30, () => { g.G.noHoles = true; g.G.angle = 0; g.G.omega = 0; });
    if (g.G.route.phase === 'choose' && g.G.route.t > 0.3) g.T.chooseDelivery('deliver');
    t += 1 / 30;
  }
  assert.strictEqual(g.G.route.phase, 'done');
  assert.ok(g.G.route.closeUp);
  assert.strictEqual(g.G.mood.k, 'happy');
});

console.log(pass + ' passed');
