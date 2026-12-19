/* Loop 13: fixes from the design/code critique — fixed-step balance, buffered
 * drops, pointer ownership, lean-then-tap hold, failure cause, popup stacking,
 * pause/help/settings, responsive floor, live-region/audio preferences, GLB
 * hero mood cues and shared terrain/crate caching. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
const { loadR3D } = require('./render3d-harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const crate = t => ({ type: t, value: t === 'explosive' ? 50 : 10, offset: 0, frozen: false, squash: 0, bob: 0 });
const calm = g => () => { g.G.noHoles = true; g.G.noSlopes = true; g.G.angle = 0; g.G.omega = 0; };

test('fixed 120 Hz physics: 30 Hz and 144 Hz reach the same state near the brink', () => {
  const run = rate => {
    const g = makeGame({ seed: 7 }); g.api.start(); g.step(0.5, calm(g));
    g.G.noHoles = true; g.G.noSlopes = true;
    while (g.G.stack.length < 12) g.G.stack.push(crate('standard'));
    g.G.angle = 0.22; g.G.omega = 0;
    const dt = 1 / rate; let t = 0;
    while (t < 2) { g.T.update(dt); t += dt; }
    return { angle: g.G.angle, omega: g.G.omega, n: g.G.stack.length };
  };
  const a = run(30), b = run(144);
  assert.ok(Math.abs(a.angle - b.angle) < 0.004, 'angle ' + a.angle + ' vs ' + b.angle);
  assert.ok(Math.abs(a.omega - b.omega) < 0.03, 'omega ' + a.omega + ' vs ' + b.omega);
  assert.strictEqual(a.n, b.n, 'same detach outcome');
});

test('a tap just before the parcel is ready is buffered and fires; a tap during close-out waits', () => {
  const g = makeGame({ seed: 2 }); g.api.start();
  g.G.noHoles = true;
  g.step(0.28); // handout is ~0.07 s from finishing
  g.T.drop();
  assert.strictEqual(g.G.parcel, null);
  g.step(0.2);
  assert.strictEqual(g.G.debris.length, 1, 'buffered tap dropped the parcel');
});

test('lean then tap: the correction holds briefly after release and the tap still drops', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); g.step(0.5, calm(g));
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0;
  g.pointer('pointerdown', 200, 300); g.pointer('pointermove', 260, 300);
  g.step(1 / 60);
  const lean = g.G.leanIn; assert.ok(lean > 0.5, 'dragging leans ' + lean);
  g.pointer('pointerup', 260, 300);
  g.step(1 / 60);
  assert.ok(g.G.leanIn > lean * 0.9, 'lean holds after release (leanKeep)');
  g.pointer('pointerdown', 200, 300); g.advanceClock(80); g.pointer('pointerup', 200, 300);
  assert.strictEqual(g.G.parcel, null, 'the follow-up tap drops while the correction is held');
  assert.ok(g.G.debris.some(d => d.kind === 'falling'));
  g.step(0.4);
  assert.ok(Math.abs(g.G.leanIn) < lean * 0.8, 'lean decays once the hold ends');
});

test('quick sideways finger jitter is a tap; a held drag leans and never drops', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); g.step(0.5, calm(g));
  const onClaw = () => { g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0; };
  onClaw();
  g.pointer('pointerdown', 200, 300); g.advanceClock(120); g.pointer('pointermove', 218, 300); g.pointer('pointerup', 218, 300);
  assert.strictEqual(g.G.parcel, null, 'quick 18 px wobble still taps');
  onClaw();
  g.pointer('pointerdown', 200, 300); g.advanceClock(320); g.pointer('pointermove', 218, 300); g.pointer('pointerup', 218, 300);
  assert.ok(g.G.parcel, 'held drag is a lean');
});

test('only the primary pointer drives; a second touch and blur cannot stick the lean', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); g.step(0.5, calm(g));
  const ev = (t, id, x, y) => g.els.game.dispatch(t, { pointerId: id, clientX: x, clientY: y, preventDefault() {} });
  ev('pointerdown', 1, 200, 300); ev('pointermove', 1, 260, 300); g.step(1 / 60);
  assert.ok(g.G.leanIn > 0.5);
  ev('pointerdown', 2, 200, 300); // ignored
  ev('pointerup', 2, 200, 300);   // ignored
  assert.ok(g.T.pointer.down, 'primary pointer still down');
  g.win('blur', {});
  assert.strictEqual(g.T.pointer.down, false);
  assert.ok(Math.abs(g.G.leanIn) < 0.01, 'blur clears the lean input');
});

test('game over names the failure cause and the run summary', () => {
  const g = makeGame({ seed: 3 }); g.api.start();
  g.G.route.rep = 1; g.T.failDelivery('BOOM! STACK WIPED!');
  assert.ok(g.G.over);
  assert.ok(/BOOM! STACK WIPED!/.test(g.G.overReason), g.G.overReason);
  assert.ok(/3 FAILED DELIVERIES/.test(g.G.overReason));
  assert.ok(/STOP 1/.test(g.els.overBest.textContent), g.els.overBest.textContent);
});

test('the rival race waits while stopped and pays +200 only once per tower', () => {
  const g = makeGame({ seed: 1 }); g.api.start(); g.step(0.2, calm(g));
  g.G.rival.count = 3; g.G.rival.adding = false; g.G.rival.timer = 99;
  g.G.route.phase = 'count';
  g.step(1);
  assert.strictEqual(g.G.rival.count, 3, 'no rival progress while the player is locked at a stop');
  g.G.route.phase = 'ride';
  g.G.rival.count = 3; g.G.rival.adding = false; g.G.rival.passed = false; g.G.rival.cashed = false;
  g.G.rival.bias = 0; g.G.rival.biasTarget = 0; g.G.rival.biasT = 99; g.G.rival.timer = 99;
  g.G.stack = Array.from({ length: 5 }, () => crate('standard')); g.G.angle = 0; g.G.omega = 0;
  const b0 = g.G.bonus;
  g.step(1 / 60);
  assert.strictEqual(g.G.bonus - b0, 200, 'first pass pays +200');
  g.G.stack = [crate('standard')]; g.G.angle = 0; g.G.omega = 0;
  g.step(1 / 60);
  assert.strictEqual(g.G.rival.passed, false, 'behind again');
  g.G.stack = Array.from({ length: 5 }, () => crate('standard')); g.G.angle = 0; g.G.omega = 0;
  g.step(1 / 60);
  assert.strictEqual(g.G.rival.passed, true);
  assert.strictEqual(g.G.bonus, b0 + 200, 're-passing does not farm the bonus');
});

test('one freeze protects all the crates but announces each effect only once', () => {
  for (const [type, flag, text] of [['fragile', 'insulated', 'INSULATED'], ['explosive', 'defused', 'DEFUSED']]) {
    const g = makeGame(); g.api.start();
    g.G.stack = [type, type, 'icecream'].map(t => ({ ...crate(t), frozen: true }));
    g.T.syncSynergy();
    g.T.syncSynergy();
    assert.ok(g.G.stack[0][flag] && g.G.stack[1][flag]);
    assert.strictEqual(g.popups().filter(t => t === text).length, 1);
  }
});

test('overlapping popups stack instead of drawing on top of each other', () => {
  const g = makeGame({ seed: 1 }); g.api.start(); g.step(0.1);
  for (const p of g.T.POPS) p.on = false;
  g.T.popup(100, 300, 'FUSED +30', '#9fe8ff', 21);
  g.T.popup(100, 294, 'MULTIPLIER ×2', '#4ee3a5', 21);
  g.T.popup(100, 330, 'PERFECT +10', '#ffd447', 26);
  g.sandbox.R3D.project = () => ({ x: 110, y: 400, vis: true });
  g.step(0.2);
  const ys = g.drawnAt(g.T.drawPopups).map(p => p.ty);
  assert.strictEqual(ys.length, 3);
  assert.ok(ys[0] - ys[1] >= 36 && ys[1] - ys[2] >= 32, 'projected popups separated: ' + ys);
});

test('settings bind, persist and pause/help overlay stops the simulation', () => {
  const g = makeGame({ seed: 1 }); g.api.start(); g.step(0.2);
  g.els.setFlash.dispatch('change', { target: { checked: false } });
  g.els.setMotion.dispatch('change', { target: { checked: false } });
  g.els.setShake.dispatch('input', { target: { value: '40' } });
  g.els.setMute.dispatch('change', { target: { checked: true } });
  const st = g.store.get('parcelpanic.settings');
  assert.ok(st, 'settings saved');
  const s = JSON.parse(st);
  assert.strictEqual(s.flash, false); assert.strictEqual(s.motion, false);
  assert.ok(Math.abs(s.shake - 0.4) < 1e-9); assert.strictEqual(s.muted, true);
  assert.ok(g.sandbox.document.body.classList.contains('motion-off'));
  const t0 = g.G.t;
  g.T.openMenu();
  assert.strictEqual(g.G.paused, true);
  g.T.update(0.5);
  assert.strictEqual(g.G.t, t0, 'paused simulation does not advance');
  g.T.closeMenu();
  assert.strictEqual(g.G.paused, false);
  g.T.update(0.1);
  assert.ok(g.G.t > t0);
});

test('landscape and short viewports keep the design floor and bottom HUD on screen', () => {
  const g = makeGame({ seed: 1 });
  for (const [w, h] of [[844, 390], [1024, 600], [390, 844], [320, 568]]) {
    g.resize(w, h);
    const v = g.api.state().view, VH = v.VH, VW = v.VW;
    assert.ok(Math.abs(h / v.S - VH) < 0.2, 'VH matches the real viewport at ' + w + 'x' + h);
    assert.ok(VH >= 843.9, '844 design floor is kept at ' + w + 'x' + h);
    assert.ok(g.T.badgeToastRect(VW, 0).y + 40 <= VH, 'badge toast visible at ' + w + 'x' + h);
    const L = g.T.chooseLayout(VW, VH);
    assert.ok(L.deliver.y + L.deliver.h <= VH, 'choice buttons visible at ' + w + 'x' + h);
    assert.ok(g.T.roadWarnY() <= VH, 'road warning inside the frame at ' + w + 'x' + h);
  }
});

test('crate body/lid use one vertex-coloured material and state layers share cached materials', () => {
  const R = loadR3D();
  const a = R.buildParcel('standard'), b = R.buildParcel('standard');
  assert.ok(!Array.isArray(a.userData.body.material), 'body is one material');
  assert.strictEqual(a.userData.body.material, b.userData.body.material, 'material shared');
  assert.ok(a.userData.body.geometry.attributes.color, 'vertex colours drive the faces');
  assert.strictEqual(a.userData.band.material, b.userData.band.material, 'zebra band material cached');
  assert.strictEqual(a.userData.body.geometry, b.userData.body.geometry, 'geometry cached per type');
});

test('the GLB hero head reacts to happy, scared and sad moods', () => {
  const R = loadR3D(), T = R.THREE;
  const bone = R.customMoodProbe();
  const angle = q => 2 * Math.acos(Math.max(-1, Math.min(1, Math.abs(q.w))));
  const run = (sim, dt, n) => { R.setSim(sim); for (let i = 0; i < n; i++) R.turnHead(dt || 0.1); return angle(bone.quaternion); };
  const base = { t: 0, running: true, angle: 0, stack: [], settings: { motion: true } };
  assert.ok(run(Object.assign({}, base, { mood: { k: 'happy', t: 1 } }), 0.2, 6) > 0.02, 'happy nod');
  bone.quaternion.identity();
  assert.ok(run(Object.assign({}, base, { t: 0.13, angle: 0.28, mood: null }), 0.2, 6) > 0.01, 'scared glance');
  bone.quaternion.identity();
  assert.ok(run(Object.assign({}, base, { mood: { k: 'sad', t: 1 } }), 0.2, 6) > 0.02, 'sad droop');
  bone.quaternion.identity();
  const rest = run(Object.assign({}, base, { mood: null }), 0.5, 30);
  assert.ok(rest < 0.02, 'returns to the Drive pose: ' + rest);
});

test('the HUD no longer flashes the danger pointer or route countdown at 4 Hz', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8');
  assert.ok(!/G\.t \* 8/.test(src), 'no 8 rad/s blink');
  assert.ok(/SETTINGS\.flash/.test(src) && /SETTINGS\.motion/.test(src), 'accessibility settings are honoured');
});

test('perfect timing window is constant in time: wider in pixels at top speed', () => {
  const g = makeGame({ seed: 1 }); g.api.start(); g.step(0.5, calm(g));
  g.G.noHoles = true; g.G.rival.count = 1000; g.G.rival.cashed = true;
  const land = share => {
    const G = g.G, T = g.T, ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
    G.debris.push({ x: T.aimX() + share * T.PARCEL_W / 2, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
    const b = G.bonus; g.step(1 / 60); return G.bonus - b;
  };
  const reset = () => { g.G.stack = Array.from({ length: 4 }, () => crate('standard')); g.G.angle = 0; g.G.omega = 0; };
  reset(); g.G.speed = 6;
  assert.strictEqual(land(0.60), 0, 'a 60% landing is only GOOD at low speed');
  reset(); g.G.speed = 14;
  assert.ok(land(0.60) > 0, 'the same 60% landing is PERFECT at top speed (same time window)');
});

test('the delivery-stop sign is fixed in the road and scrolls at road speed', () => {
  const R = loadR3D();
  R.checkpointProbe();
  const xAt = legLeft => { R.setSim({ t: 0, route: { phase: 'ride', legLeft } }); R.syncCheckpoint(); return R.checkpointProbe().x(); };
  const x50 = xAt(50), x48 = xAt(48);
  assert.strictEqual(x50, 150 + 50 * 14, 'parked relative to the stop, not the rider');
  assert.strictEqual(x50 - x48, 28, '2 m of riding scrolls the sign 2 * PPM world units');
  R.setSim({ t: 0, route: { phase: 'count', legLeft: 0 } }); R.syncCheckpoint();
  assert.strictEqual(R.checkpointProbe().x(), 150, 'stays planted through the stop');
  assert.ok(R.checkpointProbe().visible(), 'visible while counting');
  R.setSim({ t: 0, route: { phase: 'done', legLeft: 0 } }); R.syncCheckpoint();
  assert.strictEqual(R.checkpointProbe().visible(), false, 'hidden during the delivery close-up');
});

test('shared terrain module agrees with the sim road height', () => {
  const vm = require('vm'), fs2 = require('fs');
  const s = {}; s.window = s; vm.createContext(s);
  vm.runInContext(fs2.readFileSync(path.join(__dirname, '..', 'src', 'terrain.js'), 'utf8'), s);
  const T = s.TERRAIN, prof = [{ a: 40, b: 100, g: 0.1 }, { a: 160, b: 220, g: -0.05 }];
  assert.strictEqual(T.PPM, 14); assert.strictEqual(T.XOFF, 41);
  assert.ok(Math.abs(T.worldX(60, 20) - (40 * 14 - 41)) < 1e-9);
  const pos = 50, x = T.worldX(80, pos);
  const expected = 14 * (T.profH(prof, pos + (x + 41) / 14) - T.profH(prof, pos + 41 / 14));
  assert.ok(Math.abs(T.relH(prof, pos, x) - expected) < 1e-9);
  assert.strictEqual(T.roadH(20, 300, prof, 30, 100), 0, 'flat before the first 30 m');
});

console.log(pass + ' passed');
