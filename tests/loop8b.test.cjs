/* Loop 8b: rider, bike and city (spec "Art direction", rider reference).
 * The rider wears a cream open-face helmet with red and brown stripes, a
 * beard, a navy t-shirt, jeans, black gloves and shoes, and no backpack. He
 * reacts: thumbs up on a delivery, head down on a failed one, scared (big
 * eyes, sweat) when the tower leans near the fall angle. The bike is red with
 * a round chrome headlight and mirrors; the road edge line is yellow and the
 * sidewalk lighter. Run: node tests/loop8b.test.cjs */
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
const hex = h => new THREE.Color(h).getHexString();
function meshes(root) { const out = []; root.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
function colours(root) { return new Set(meshes(root).map(m => m.material && m.material.color && m.material.color.getHexString())); }
function hsl(h) {            // plain sRGB hex -> HSL (no colour management)
  const n = parseInt(String(h).replace('#', ''), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h6 = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h6 / 6, s, l };
}
function freshRider() { const g = new THREE.Group(); return { g, r: R.buildRider(g) }; }
function visibleIn(obj) { for (let o = obj; o; o = o.parent) if (!o.visible) return false; return true; }

test('rider wears the reference outfit: cream helmet, red and brown stripes, navy shirt, jeans, black gloves, beard', () => {
  const { g } = freshRider();
  const cs = colours(g);
  for (const k of ['helmet', 'stripeA', 'stripeB', 'shirt', 'jeans', 'glove', 'beard', 'skin', 'sole']) {
    assert.ok(cs.has(hex(R.RIDER[k])), k + ' colour on the rider');
  }
  // the palette itself matches the reference photo's families
  const helm = hsl(R.RIDER.helmet), shirt = hsl(R.RIDER.shirt), red = hsl(R.RIDER.stripeA);
  assert.ok(helm.l > 0.8 && helm.h > 0.08 && helm.h < 0.18, 'cream helmet');
  assert.ok(shirt.h > 0.58 && shirt.h < 0.7 && shirt.l < 0.3, 'navy shirt');
  assert.ok(red.h < 0.05 || red.h > 0.95, 'red stripe');
  assert.ok(hsl(R.RIDER.glove).l < 0.15, 'black gloves');
});

test('helmet is open-face with three visible stripes; the face stays uncovered', () => {
  const { r } = freshRider();
  assert.strictEqual(r.stripes.length, 3);
  const shell = r.shell;
  shell.geometry.computeBoundingBox();
  const bb = shell.geometry.boundingBox;
  assert.ok(bb.min.y >= -0.01, 'shell is a dome above its rim, not a full head cover');
  // stripes sit on the outside of the shell
  for (const s of r.stripes) assert.ok(Math.hypot(s.geometry.parameters.radius, s.position.z) >= R.RIDER.helmetR, 'stripe on the shell surface');
  assert.ok(new Set(r.stripes.map(s => s.material.color.getHexString())).size === 2, 'red and brown stripes');
  // the eye is not inside the helmet: it sits below the rim plane
  const ey = new THREE.Vector3(); r.eye.getWorldPosition(ey);
  const rim = new THREE.Vector3(); shell.getWorldPosition(rim);
  assert.ok(ey.y < rim.y, 'eye below the helmet rim');
});

test('no backpack on the rider (the cargo rides only on the trailer)', () => {
  assert.ok(!/backpack/i.test(SRC.replace(/\/\*[\s\S]*?\*\//g, '')), 'no backpack code');
  const { riderG } = R.rig();
  riderG.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(riderG);
  const torso = new THREE.Vector3(); riderG.getWorldPosition(torso);
  assert.ok(box.min.x > torso.x - 12, 'nothing hangs behind the rider\'s back: ' + (box.min.x - torso.x).toFixed(1));
});

const LIM = 0.30;   // the game's THFALL (checked against game.js below)
test('mood: thumbs up after a delivery, sad after a failed one, scared past the HUD danger line, else riding', () => {
  const st = (angle, mood, running) => ({ running: running !== false, angle, mood: mood || null });
  assert.strictEqual(R.riderMood(st(0)), 'ride');
  assert.strictEqual(R.riderMood(st(0, { k: 'happy', t: 1 })), 'happy');
  assert.strictEqual(R.riderMood(st(0, { k: 'sad', t: 1 })), 'sad');
  assert.strictEqual(R.riderMood(st(0, { k: 'happy', t: -0.1 })), 'ride', 'timer ran out');
  // the danger line is |angle| > THFALL * 0.72, the same line the HUD uses
  assert.strictEqual(R.riderMood(st(LIM * 0.73)), 'scared');
  assert.strictEqual(R.riderMood(st(-LIM * 0.73)), 'scared', 'either side');
  assert.strictEqual(R.riderMood(st(LIM * 0.71)), 'ride', 'just inside the line');
  assert.strictEqual(R.riderMood(st(LIM * 0.9, null, false)), 'ride', 'not while the run is stopped');
});

test('happy and sad win over scared while their timer runs', () => {
  assert.strictEqual(R.riderMood({ running: true, angle: LIM * 0.9, mood: { k: 'happy', t: 1 } }), 'happy');
  assert.strictEqual(R.riderMood({ running: true, angle: LIM * 0.9, mood: { k: 'sad', t: 1 } }), 'sad');
  assert.strictEqual(R.riderMood({ running: true, angle: LIM * 0.9, mood: { k: 'sad', t: 0 } }), 'scared');
});

test('scared does not flicker on the line: it ends a little inside it', () => {
  const mid = LIM * (R.RIDER_SCARED.on + R.RIDER_SCARED.off) / 2;
  assert.ok(R.RIDER_SCARED.off < R.RIDER_SCARED.on);
  assert.strictEqual(R.riderMood({ running: true, angle: mid }, 'ride'), 'ride', 'not scared yet');
  assert.strictEqual(R.riderMood({ running: true, angle: mid }, 'scared'), 'scared', 'stays scared');
  assert.strictEqual(R.riderMood({ running: true, angle: LIM * (R.RIDER_SCARED.off - 0.02) }, 'scared'), 'ride', 'calms down');
});

function gloveOf(arm) { let gl = null; arm.ride.traverse(o => { if (o.isMesh && o.material.color.getHexString() === hex(R.RIDER.glove)) gl = o; }); return gl; }
function settle(r, m, n) { for (let i = 0; i < (n || 45); i++) R.poseRider(r, m, 1 / 30, i / 30); }

test('poses: thumbs up shows the raised fist, scared widens the eyes, opens the mouth and shows sweat, sad drops the head', () => {
  const { r } = freshRider();
  settle(r, 'ride');
  const eye0 = r.eye.scale.x, head0 = r.head.rotation.z;
  assert.ok(visibleIn(r.arms[1].ride) && !visibleIn(r.arms[1].thumb) && !r.sweat.visible && !r.mouth.visible);
  settle(r, 'happy');
  assert.ok(visibleIn(r.arms[1].thumb), 'near arm gives the thumbs up');
  assert.ok(!visibleIn(r.arms[1].ride), 'its riding arm is hidden');
  assert.ok(visibleIn(r.arms[0].ride), 'far hand stays on the bar');
  settle(r, 'scared');
  assert.ok(r.eye.scale.x > eye0 * 1.4 && r.eyeW.scale.x > 2.4 * 1.4, 'eyes wide');
  assert.ok(r.sweat.visible && r.mouth.visible, 'sweat and open mouth');
  assert.ok(!visibleIn(r.arms[1].thumb));
  settle(r, 'sad');
  assert.ok(r.head.rotation.z < head0 - 0.3, 'head down');
  assert.ok(r.torso.rotation.z < -0.1, 'shoulders slump');
  assert.ok(!r.sweat.visible);
  settle(r, 'ride');
  assert.ok(Math.abs(r.head.rotation.z - head0) < 1e-3 && Math.abs(r.eye.scale.x - eye0) < 1e-3, 'back to riding');
});

test('pose changes ease from the current pose (no one-frame snap)', () => {
  const { r } = freshRider();
  settle(r, 'sad');
  const h = r.head.rotation.z, t0 = r.torso.rotation.z;
  R.poseRider(r, 'ride', 1 / 60, 0);
  assert.ok(Math.abs(r.head.rotation.z - h) < 0.1 && Math.abs(r.torso.rotation.z - t0) < 0.05, 'one frame moves only a little');
  R.poseRider(r, 'scared', 1 / 60, 0);
  assert.ok(r.head.rotation.z < 0, 'sad -> scared starts from the dropped head');
});

test('both hands stay on the grips in every pose (thumbs-up hand excepted), also while the rider counter-leans', () => {
  const { g, r } = freshRider();
  for (const [rot, dx] of [[0, 0], [-0.12, -3], [0.1, 2]]) {
    g.rotation.z = rot; g.position.x = dx;
    for (const m of ['ride', 'happy', 'scared', 'sad']) {
      settle(r, m);
      g.updateMatrixWorld(true);
      r.arms.forEach((a, i) => {
        if (m === 'happy' && i === 1) return;
        const v = new THREE.Vector3(); gloveOf(a).getWorldPosition(v);
        const d = Math.hypot(v.x - R.RIDER.grip[0], v.y - R.RIDER.grip[1]);
        assert.ok(d < 0.5, m + ' arm ' + i + ' rot ' + rot + ': glove ' + d.toFixed(2) + ' off the grip');
      });
    }
  }
});

test('thumbs-up fist and sweat drops sit outside the head, so the face and the cue both read', () => {
  const { g, r } = freshRider();
  settle(r, 'happy'); settle(r, 'scared', 1);
  r.arms[1].thumb.visible = true;
  g.updateMatrixWorld(true);
  const headC = new THREE.Vector3(R.RIDER.head[0], R.RIDER.head[1], 0); r.head.localToWorld(headC);
  let fist = null; r.arms[1].thumb.traverse(o => { if (o.isMesh && o.scale.x >= 4.5) fist = o; });
  const f = new THREE.Vector3(); fist.getWorldPosition(f);
  assert.ok(Math.hypot(f.x - headC.x, f.y - headC.y) > R.RIDER.headR + fist.scale.x, 'fist clear of the face (side view)');
  assert.ok(f.y > headC.y - R.RIDER.headR, 'fist held up');
  for (const d of r.sweat.children) {
    const v = new THREE.Vector3(); d.getWorldPosition(v);
    assert.ok(Math.hypot(v.x - headC.x, v.y - headC.y) > R.RIDER.helmetR + d.scale.x, 'sweat drop outside the helmet outline');
  }
});

test('face parts stay readable: eyes and mouth on the surface, ear guard behind the face and not black, big thumb, real sweat drops', () => {
  const { g, r } = freshRider();
  settle(r, 'scared'); r.arms[1].thumb.visible = true; g.updateMatrixWorld(true);
  const hc = new THREE.Vector3(R.RIDER.head[0], R.RIDER.head[1], 0);       // head-local centre
  const out = (m, minOut) => m.position.distanceTo(hc) + m.scale.x > R.RIDER.headR + minOut;
  assert.ok(out(r.eye, 1) && out(r.eyeW, 0.8), 'pupil and white poke out of the head');
  assert.ok(r.eye.position.x > r.eyeW.position.x, 'pupil in front of the white');
  assert.ok(out(r.mouth, 1.5), 'mouth sticks out in front of the beard');
  assert.ok(r.eyeW.position.y + r.eyeW.scale.y < R.RIDER.head[1] + 4.2, 'eye white below the helmet rim, scared too');
  const flaps = r.head.children.filter(m => m.isMesh && m.material.color.getHexString() === hex(R.RIDER.ear));
  assert.strictEqual(flaps.length, 2);
  for (const f of flaps) assert.ok(f.position.x < R.RIDER.head[0] - 3, 'ear guard at the back of the head, away from the eye');
  assert.ok(hsl(R.RIDER.ear).l > 0.2, 'ear guard brown, not black');
  let thumbLen = 0; r.arms[1].thumb.traverse(o => { if (o.isMesh && o.material.color.getHexString() === hex(R.RIDER.glove) && o.scale.y > thumbLen && o.scale.x < 3) thumbLen = o.scale.y; });
  assert.ok(thumbLen >= 7, 'thumb is long enough to read: ' + thumbLen);
  for (const d of r.sweat.children) assert.ok(d.scale.x >= 1.5, 'sweat drop big enough to see');
});

test('in the running game a tilt hovering on the danger line does not flicker the scared pose', () => {
  const { rider } = R.rig();
  const sim = { t: 1, angle: 0, leanIn: 0, stack: [], dist: 0, bumpKick: 0, running: true, mood: null };
  R.setSim(sim);
  const run = (a, n) => { sim.angle = a; for (let i = 0; i < (n || 5); i++) { sim.t += 1 / 60; R.syncRig(1 / 60); } };
  run(LIM * 0.8);
  assert.strictEqual(rider.mood, 'scared');
  const mid = LIM * (R.RIDER_SCARED.on + R.RIDER_SCARED.off) / 2;
  for (let k = 0; k < 6; k++) { run(mid + (k % 2 ? 0.004 : -0.004), 2); assert.strictEqual(rider.mood, 'scared', 'stays scared near the line'); }
  run(LIM * 0.5);
  assert.strictEqual(rider.mood, 'ride');
  run(mid);
  assert.strictEqual(rider.mood, 'ride', 'does not start being scared inside the line');
});

test('the 3D rig poses the rider every frame from the game state', () => {
  const { bikeBody, riderG, rider } = R.rig();
  const sim = { t: 1, angle: 0, leanIn: 0, stack: [], dist: 0, bumpKick: 0, running: true, mood: { k: 'happy', t: 1 } };
  R.setSim(sim);
  for (let i = 0; i < 30; i++) { sim.t += 1 / 30; R.syncRig(1 / 30); }
  assert.ok(visibleIn(rider.arms[1].thumb), 'thumbs up from G.mood');
  sim.mood = null; sim.angle = LIM * 0.8; sim.leanIn = 0.3;
  for (let i = 0; i < 30; i++) { sim.t += 1 / 30; R.syncRig(1 / 30); }
  assert.ok(rider.sweat.visible, 'scared from the tilt');
  // hands on the bike's grips although riderG counter-leans
  bikeBody.updateMatrixWorld(true);
  const grip = new THREE.Vector3(R.RIDER.grip[0] + 58, R.RIDER.grip[1] + 66, 0); bikeBody.localToWorld(grip);
  for (const a of rider.arms) {
    const v = new THREE.Vector3(); gloveOf(a).getWorldPosition(v);
    assert.ok(Math.hypot(v.x - grip.x, v.y - grip.y) < 0.6, 'glove on the bike grip');
  }
});

/* game side: the timers the 3D view reads */
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
function crate(type) { return { type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }; }
function setup(types) {
  const g = makeGame({ seed: 5 }); g.api.start(); g.step(0.5);
  g.sandbox.makeRequest = () => ({ kind: 'crates', n: 99 }); g.G.route.request = g.sandbox.makeRequest();
  if (types) g.G.stack = types.map(crate);
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true; g.G.holeWarn = 0;
  return g;
}

test('a delivery sets the happy mood; it wears off by itself', () => {
  const g = setup(['standard', 'standard', 'standard']);
  assert.ok(!g.G.mood || g.G.mood.t <= 0);
  g.G.route.legLeft = 0.01; g.step(1 / 60);
  let t = 0;
  while (g.G.route.phase !== 'done' && t < 20) { g.step(1 / 30, () => { g.G.noHoles = true; g.G.angle = 0; g.G.omega = 0; }); t += 1 / 30; }
  assert.strictEqual(g.G.route.phase, 'done');
  assert.strictEqual(g.G.mood.k, 'happy');
  assert.strictEqual(R.riderMood(g.G), 'happy');
  g.step(3, () => { g.G.noHoles = true; g.G.angle = 0; g.G.omega = 0; });
  assert.ok(g.G.mood.t <= 0, 'timer ran out');
  assert.strictEqual(R.riderMood(g.G), 'ride');
});

test('the happy reaction holds through the close-up and clears when the next leg starts', () => {
  const g = setup();
  assert.ok(g.T.RIDER_MOOD.happy >= g.T.ROUTE.closeT - 1e-9, 'visible through the whole close-up');
  assert.ok(g.T.RIDER_MOOD.happy <= g.T.ROUTE.closeT + 0.01, 'both hands back on the bars before the bike pulls away');
});

test('the third failed delivery (game over) also shows the sad rider', () => {
  const g = setup(['standard']);
  g.G.route.rep = 1;
  g.T.failDelivery('LAST');
  assert.ok(g.G.over, 'run ended');
  assert.strictEqual(R.riderMood(g.G), 'sad');
});

test('game fall angle matches the one the rider uses', () => {
  const g = setup();
  assert.strictEqual(g.T.THFALL, LIM);
});

test('a failed delivery sets the sad mood; a new run clears it', () => {
  const g = setup(['standard']);
  g.T.failDelivery('TEST');
  assert.strictEqual(g.G.mood.k, 'sad');
  assert.strictEqual(R.riderMood(g.G), 'sad');
  g.T.resetRun();
  assert.strictEqual(g.G.mood, null);
});

test('bike: red body, round chrome headlight with a rim, two round mirrors', () => {
  const { bikeBody } = R.rig();
  const ms = meshes(bikeBody);
  const red = ms.filter(m => { const c = hsl('#' + m.material.color.getHexString()); return (c.h < 0.04 || c.h > 0.96) && c.s > 0.5; });
  assert.ok(red.length >= 5, 'red frame, tank and fenders');
  const part = p => ms.filter(m => m.userData.part === p);
  assert.strictEqual(part('headlight').length, 1);
  assert.strictEqual(part('headlightRim').length, 1);
  assert.ok(part('headlightRim')[0].geometry.type === 'TorusGeometry', 'round rim');
  const mirrors = part('mirror');
  assert.strictEqual(mirrors.length, 2);
  assert.ok(mirrors[0].position.z * mirrors[1].position.z < 0, 'one each side');
  for (const m of [...mirrors, part('headlight')[0]]) {
    const c = hsl('#' + m.material.color.getHexString());
    assert.ok(c.s < 0.2 && c.l > 0.6, 'chrome');
  }
  // headlight sits ahead of the fork so it is not hidden behind it
  assert.ok(part('headlight')[0].position.x > 117);
});

test('city: yellow road edge line and a lighter sidewalk', () => {
  const e = hsl(R.EDGE_LINE);
  assert.ok(e.h > 0.1 && e.h < 0.16 && e.s > 0.6, 'yellow edge line: ' + R.EDGE_LINE);
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const edgeLine = code.split('\n').find(l => /const edge = new THREE\.Mesh/.test(l));
  assert.ok(edgeLine && /mat\(EDGE_LINE\b/.test(edgeLine), 'edge line mesh built with EDGE_LINE');
  assert.ok(!/'#e8ebf2'/.test(code), 'old white edge line gone');
  assert.ok(hsl(R.WALK_BASE).l > hsl('#b6afa2').l + 0.05, 'sidewalk lighter than before');
  const walk = code.slice(code.indexOf('function walkMaterial'), code.indexOf('function walkMaterial') + 400);
  assert.ok(/g\.fillStyle = WALK_BASE; g\.fillRect\(0, 0, 64, 64\)/.test(walk), 'sidewalk texture base is WALK_BASE');
  assert.ok(!/'#b6afa2'/.test(code), 'old sidewalk grey gone');
});

console.log(pass + ' passed');
