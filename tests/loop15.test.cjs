/* Loop 15: delivery close-up thumbs-up. When the camera zooms in on the
 * smiling rider, the camera-side arm lifts off the bar and a stylized
 * thumbs-up reads toward the camera, then the hand returns as the camera
 * zooms back out. Riding, lean and crash poses stay untouched.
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

test('thumbs-up weight follows the close-up clock: in over 1.2 s, out over 0.6 s', () => {
  R.setSim({ route: { phase: 'ride' }, closeOut: 0 });
  assert.strictEqual(R.thumbsUpWanted(), 0, 'riding');
  R.setSim({ route: { phase: 'count', closeUp: false }, closeOut: 0 });
  assert.strictEqual(R.thumbsUpWanted(), 0, 'count is not the close-up');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 0 }, closeOut: 0 });
  assert.strictEqual(R.thumbsUpWanted(), 0, 'starts on the bars');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 0.6 }, closeOut: 0 });
  assert.ok(Math.abs(R.thumbsUpWanted() - 0.5) < 1e-9, 'halfway through the zoom-in');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  assert.strictEqual(R.thumbsUpWanted(), 1, 'fully up once the camera is in');
  R.setSim({ route: { phase: 'done', closeUp: true, since: 2 }, closeOut: 0 });
  assert.strictEqual(R.thumbsUpWanted(), 1, 'held through the rest of the close-up');
  R.setSim({ route: { phase: 'ride' }, closeOut: 0.3 });
  assert.ok(Math.abs(R.thumbsUpWanted() - 0.5) < 1e-9, 'returns while the camera zooms out');
  R.setSim({ route: { phase: 'ride' }, closeOut: 0 });
  assert.strictEqual(R.thumbsUpWanted(), 0, 'back on the bars when the ride resumes');
});

test('a failed delivery or continue never asks for the thumbs-up', () => {
  R.setSim({ route: { phase: 'brake' }, closeOut: 0, mood: { k: 'sad', t: 1 } });
  assert.strictEqual(R.thumbsUpWanted(), 0);
  R.setSim({ route: { phase: 'ride', closeUp: false }, closeOut: 0, mood: { k: 'sad', t: 1 } });
  assert.strictEqual(R.thumbsUpWanted(), 0);
});

test('the GLB camera-side arm lifts into a visible thumbs-up and the overlay has a readable thumb', () => {
  const p = R.thumbsUpProbe();
  const hand0 = new THREE.Vector3(); p.hand.getWorldPosition(hand0);
  const armQ0 = p.arm.quaternion.clone();
  R.setSim({ t: 1, route: { phase: 'ride' }, closeOut: 0 });
  R.poseThumbsUp();
  assert.ok(!p.thumb.visible, 'hidden while riding');
  assert.ok(p.arm.quaternion.equals(armQ0), 'riding arm pose stays on the Drive clip');

  R.setSim({ t: 1.4, route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  R.poseThumbsUp();
  const hand1 = new THREE.Vector3(); p.hand.getWorldPosition(hand1);
  assert.ok(hand1.y > hand0.y + 6, 'hand lifts off the bar: ' + hand0.y.toFixed(1) + ' -> ' + hand1.y.toFixed(1));
  assert.ok(hand1.z > hand0.z + 2, 'hand comes toward the camera');
  assert.ok(p.thumb.visible, 'thumbs-up overlay is shown');
  let thumbLen = 0, fist = 0;
  p.thumb.traverse(o => {
    if (!o.isMesh) return;
    if (o.scale.y > thumbLen && o.scale.x < 3) thumbLen = o.scale.y;
    if (o.scale.x >= 6.5) fist = o.scale.x;
  });
  assert.ok(thumbLen >= 8, 'thumb is long enough to read: ' + thumbLen);
  assert.ok(fist >= 6.5, 'glove is chunky enough to cover the grip fist');
  const tip = new THREE.Vector3();
  p.thumb.updateMatrixWorld(true);
  tip.set(0.2, 11.8, 0.4).applyMatrix4(p.thumb.matrixWorld);
  assert.ok(tip.y > p.thumb.position.y + 6, 'thumb points up');
});

test('the thumbs-up eases in: a half-weight pose sits between the bar and the full lift', () => {
  const p = R.thumbsUpProbe();
  const yOf = () => { const v = new THREE.Vector3(); p.hand.getWorldPosition(v); return v.y; };
  R.setSim({ t: 0, route: { phase: 'ride' }, closeOut: 0 });
  R.poseThumbsUp();
  const yRide = yOf();
  R.setSim({ t: 0, route: { phase: 'done', closeUp: true, since: 1.2 }, closeOut: 0 });
  R.poseThumbsUp();
  const yFull = yOf();
  // rebuild the riding pose, then apply the halfway clock (smoothstep ~0.5 at since=0.6)
  p.arm.quaternion.identity(); p.fore.quaternion.identity(); p.hand.quaternion.identity();
  p.root.updateMatrixWorld(true);
  R.setSim({ t: 0, route: { phase: 'done', closeUp: true, since: 0.6 }, closeOut: 0 });
  R.poseThumbsUp();
  const yMid = yOf();
  assert.ok(yMid > yRide + 1, 'already leaving the bar');
  assert.ok(yMid < yFull - 1, 'not yet at the full thumbs-up');
});

test('render3d lifts the right arm after the Drive clip and keeps the overlay on the close-up clock', () => {
  assert.ok(/mixamorigRightArm/.test(SRC) && /mixamorigRightHand/.test(SRC), 'camera-side GLB arm');
  assert.ok(/function thumbsUpWanted\(/.test(SRC) && /r\.phase === 'done' && r\.closeUp/.test(SRC), 'only after a delivery');
  assert.ok(/SIM\.closeOut/.test(SRC), 'returns as the camera zooms out');
  assert.ok(/buildThumbMesh/.test(SRC), 'stylized thumb geometry');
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
