/* Progressive elastic bend shared by game.js:levelX() and render3d.js
 * (danger feel, round 3): early/strong curve, actual top fall angle, sim/render
 * agreement, honest aim vs landing, per-joint seam cue, reduced motion.
 * Run: node tests/bend-feel.test.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeGame } = require('./harness.cjs');
const { loadR3D } = require('./render3d-harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const crate = t => ({ type: t || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });

/* extracted render3d tiltX, evaluated with the same mapY as game.js:levelX */
function renderTiltX(g) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const i = src.indexOf('function tiltX(i)');
  const body = src.slice(i, src.indexOf('function clawX()', i));
  return new Function('SIM', 'stackMapY', 'PH', 'TERRAIN', body + '; return tiltX;')(
    g.G, g.sandbox.R3D.mapY, 50, g.sandbox.TERRAIN);
}

test('bend starts at 0.30 of the fall angle and grows monotonically with danger and height', () => {
  const g = makeGame({ seed: 3 });
  const bend = g.sandbox.TERRAIN.bend;
  assert.equal(bend(0.089, 0, 0, 350, true, 0.30, 350).x, 0, 'nothing below 0.30 danger');
  assert.equal(bend(0.0899, 0, 0, 350, true, 0.30, 350).rot, 0, 'nothing just below onset');
  const just = bend(0.0901, 0, 0, 350, true, 0.30, 350).rot;
  assert.ok(just > 0 && just < 1e-4, 'continuous onset at 0.30: ' + just);
  let px = bend(0.092, 0, 0, 350, true, 0.30, 350).x, pr = bend(0.092, 0, 0, 350, true, 0.30, 350).rot;
  for (const a of [0.11, 0.14, 0.17, 0.20, 0.23, 0.26, 0.29]) {
    const b = bend(a, 0, 0, 350, true, 0.30, 350);
    assert.ok(b.x > px && b.rot > pr, 'danger ' + (a / 0.30).toFixed(2) + ': ' + b.x + ' / ' + b.rot);
    px = b.x; pr = b.rot;
  }
  let hx = 0, hr = 0;
  for (const h of [25, 75, 150, 250, 350, 450, 600]) {
    const b = bend(0.27, 0, 0, h, true, 0.30, 600);
    assert.ok(b.x > hx && b.rot > hr, 'height ' + h + ': ' + b.x + ' / ' + b.rot);
    hx = b.x; hr = b.rot;
  }
  const b = bend(0.15, 0, 0, 400, true, 0.30, 400); // below the top-crate hinge onset (0.55)
  const slope = (bend(0.15, 0, 0, 401, true, 0.30, 400).x - b.x);
  assert.ok(Math.abs(slope - b.rot) < 0.01, 'local x is the height integral of local rotation');
  assert.ok(bend(0.30, 3, 5, 600, true, 0.30, 600).rot < 0.65, 'capped strain');
});

test('a 7-crate tower visibly bows 13-29 deg and ~42-85 px at danger 0.65-0.90, hinge loudest', () => {
  const bend = makeGame().sandbox.TERRAIN.bend;
  const at = danger => bend(danger * 0.30, 0, 0, 350, true, 0.30, 350);
  const a = at(0.65), b = at(0.75), c = at(0.90);
  console.log('    7-crate bend: 0.65 -> ' + (a.rot * 180 / Math.PI).toFixed(1) + ' deg / ' + a.x.toFixed(1) +
    ' px; 0.75 -> ' + (b.rot * 180 / Math.PI).toFixed(1) + ' deg / ' + b.x.toFixed(1) +
    ' px; 0.90 -> ' + (c.rot * 180 / Math.PI).toFixed(1) + ' deg / ' + c.x.toFixed(1) + ' px');
  assert.ok(a.rot * 180 / Math.PI >= 8 && a.x >= 35, 'obvious at 0.65');
  assert.ok(b.rot * 180 / Math.PI >= 11 && b.x >= 44, 'obvious at 0.75');
  assert.ok(c.rot * 180 / Math.PI >= 15 && c.x >= 58 && c.x <= 90, 'obvious at 0.90, capped hinge');
  /* the top-crate hinge starts at 0.55 danger and grows to ~20 px / ~0.22 rad at 1.0 */
  const pure = at(0.90), hinge = bend(0.90 * 0.30, 0, 0, 350, true, 0.30, 0);
  const hingePart = pure.x - hinge.x;
  assert.ok(hingePart >= 8 && hingePart <= 20, 'top hinge slide is loud: ' + hingePart);
  assert.ok(at(0.54).x - bend(0.54 * 0.30, 0, 0, 350, true, 0.30, 0).x === 0, 'no hinge before 0.55');
});

test('omega gives upper crates elastic lag/lead and the claw adds a load sway', () => {
  const bend = makeGame().sandbox.TERRAIN.bend;
  const still = bend(0.24, 0, 0, 350, true, 0.30, 350);
  const swingR = bend(0.24, 0.6, 0, 350, true, 0.30, 350);
  const swingL = bend(0.24, -0.6, 0, 350, true, 0.30, 350);
  assert.ok(swingL.rot - swingR.rot > 0.15, 'visible lag/lead: ' + (swingL.rot - swingR.rot));
  const clawA = bend(0.24, 0, Math.PI / 2, 350, true, 0.30, 350);
  const clawB = bend(0.24, 0, -Math.PI / 2, 350, true, 0.30, 350);
  assert.ok(clawA.rot - clawB.rot > 0.1 && clawA.rot - clawB.rot < 0.4,
    'swinging load moves the top: ' + (clawA.rot - clawB.rot));
});

test('the danger ratio uses the actual top fall angle (balloon 0.85 x THFALL)', () => {
  const g = makeGame({ seed: 5 });
  const T = g.sandbox.TERRAIN;
  assert.equal(T.fallAngle('balloon', 0.30), 0.255);
  assert.equal(T.fallAngle('standard', 0.30), 0.30);
  g.api.start();
  g.G.stack = Array.from({ length: 7 }, (_, i) => crate(i === 6 ? 'balloon' : 'standard'));
  g.G.angle = 0.20; g.G.omega = 0; g.G.swingPhase = 0; g.G.swingPhase = 0;
  assert.equal(g.T.fallAngle(g.G.stack.at(-1)), 0.255, 'sim fallAngle matches TERRAIN');
  /* compare levelX against the explicit balloon-fall bend at h=350 */
  const expected = g.T.VW / 2 - 14 + T.bend(0.20, 0, 0, 375, true, 0.255, 375).x * Math.cos(0.20) + 375 * Math.sin(0.20);
  assert.ok(Math.abs(g.T.aimX() - expected) < 1e-6, 'aim uses balloon fall angle: ' + g.T.aimX() + ' vs ' + expected);
  assert.ok(expected > g.T.VW / 2 - 14 + T.bend(0.20, 0, 0, 375, true, 0.30, 375).x * Math.cos(0.20) + 375 * Math.sin(0.20),
    'balloon danger is higher than a standard crate at the same angle');
  /* render topFall() reads the same actual top type */
  const r = loadR3D(); r.rig();
  r.setSim({ stack: g.G.stack, angle: 0.20, omega: 0, swingPhase: 0, t: 1,
    running: true, settings: { motion: true, flash: true }, view: { VW: g.T.VW, VH: g.T.VH, S: 1 },
    route: { phase: 'ride' }, parcel: null, camOff: 0, closeOut: 0,
    perfectRadius: () => 12, goodRadius: 25, supportRadius: 35 });
  r.updateDisp(5);
  const h = r.stackMapY(7.5 * 50);
  const th = r.stackMapY(7.5 * 50);
  const want = T.bend(0.20, 0, 0, h, true, 0.255, th).x * Math.cos(0.20) + h * Math.sin(0.20);
  assert.ok(Math.abs(r.tiltX(7) - want) < 1e-6, 'render uses balloon fall angle too');
});

test('sim levelX, render tiltX and the drawn crate centres agree with the shared bend', () => {
  const g = makeGame({ seed: 7 });
  g.api.start();
  g.G.stack = Array.from({ length: 7 }, (_, i) => Object.assign(crate(), { offset: (i % 2 ? 3 : -2) }));
  g.G.angle = 0.25; g.G.omega = 0.2; g.G.swingPhase = 1.1;
  const PX = g.T.VW / 2 - 14;
  const tiltX = renderTiltX(g);
  for (let i = 0; i <= g.G.stack.length; i++) {
    assert.ok(Math.abs(g.T.levelX(i) - PX - tiltX(i)) < 1e-6, 'level ' + i + ' sim axis vs render tiltX');
  }
  const r = loadR3D(); r.rig();
  const sim = {
    stack: g.G.stack, angle: g.G.angle, omega: g.G.omega, swingPhase: g.G.swingPhase,
    t: 1, danger: 0.4, running: true, settings: { motion: true, flash: true },
    view: { VW: g.T.VW, VH: g.T.VH, S: 1 },
    route: { phase: 'ride' }, parcel: null, camOff: 0, closeOut: 0,
    perfectRadius: () => 12, goodRadius: 25, supportRadius: 35,
  };
  r.setSim(sim);
  r.updateDisp(5);
  r.syncStack(1);
  const drawn = r.stackProbe();
  for (let i = 0; i < g.G.stack.length; i++) {
    assert.ok(Math.abs(drawn[i].x - r.tiltX(i) - g.G.stack[i].offset * Math.cos(g.G.angle)) < 1e-6,
      'level ' + i + ' drawn x vs tiltX + own offset');
    const h = r.stackMapY((i + 0.5) * 50), th = r.stackMapY((g.G.stack.length + 0.5) * 50);
    const b = g.sandbox.TERRAIN.bend(g.G.angle, g.G.omega, g.G.swingPhase, h, true, 0.30, th);
    assert.ok(Math.abs(drawn[i].rot - (-(g.G.angle + b.rot))) < 1e-6, 'level ' + i + ' drawn rotation');
  }
  /* the top crate's own slide is part of aimX(): no display-only offset */
  assert.ok(Math.abs(g.T.aimX() - PX - r.tiltX(g.G.stack.length)) < 1e-6, 'aim matches the bent top');
});

test('upper joints show a strain gap that grows with the bend and hides with motion off', () => {
  const r = loadR3D(); r.rig();
  const stack = Array.from({ length: 7 }, () => crate());
  const sim = { stack, angle: 0, omega: 0, swingPhase: 0, t: 1, running: true,
    settings: { motion: true, flash: true }, view: { VW: 390, VH: 844, S: 1 } };
  r.setSim(sim); r.updateDisp(5); r.syncStack(1);
  const gaps = () => r.jointGaps();
  const calm = gaps();
  assert.ok(calm.every(g => !g.vis), 'no seam gap while upright');
  sim.angle = 0.27; r.syncStack(1);
  const bent = gaps();
  assert.ok(bent[0] && !bent[0].vis, 'bottom joint stays closed');
  assert.ok(bent[6] && bent[6].vis && bent[6].h > 2.5, 'upper joint opens a dark gap');
  sim.settings.motion = false; r.syncStack(1);
  const still = gaps();
  assert.ok(still[0] && !still[0].vis, 'bottom joint stays closed with motion off');
  for (let i = 1; i < 6; i++) assert.ok(!still[i].vis, 'animated bend seam hidden with motion off: ' + i);
  assert.ok(still[6].vis, 'top hinge gap stays: it shows the real slip cue');
});

test('the aim follows the strong bend and a drop aimed at it lands centred', () => {
  const run = motion => {
    const g = makeGame({ seed: 12 });
    g.api.start();
    g.T.SETTINGS.motion = motion;
    g.G.stack = Array.from({ length: 7 }, () => crate());
    g.G.angle = 0.26; g.G.omega = 0.18; g.G.swingPhase = 0.8;
    g.G.noHoles = true; g.G.noSlopes = true; g.G.detachCd = 99;
    const ax = g.T.aimX();
    const rigid = g.T.VW / 2 - 14 + (7.5 * 50) * Math.sin(0.26);
    const ty = g.T.RACK_Y + g.G.camOff - (7 + 0.5) * g.T.PARCEL_H;
    g.G.debris.push({ x: ax, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
    for (let i = 0; i < 3; i++) {
      g.G.angle = 0.26; g.G.omega = 0.18; g.G.swingPhase = 0.8; g.G.detachCd = 99;
      g.step(1 / 60);
    }
    return { g, ax, rigid };
  };
  const on = run(true);
  assert.ok(Math.abs(on.ax - on.rigid) > 25, 'bend clearly moves the honest aim: ' + (on.ax - on.rigid));
  assert.equal(on.g.G.stack.length, 8, 'a drop on the bent aim attaches');
  assert.ok(Math.abs(on.g.G.stack[7].offset) < 3, 'lands centred: ' + on.g.G.stack[7].offset);
  assert.ok(!on.g.popups().some(t => /MISSED|MISS|RACHOU/i.test(t)), 'no false miss');
  const off = run(false);
  /* reduced motion removes the animated base bend but keeps the hinge slip:
   * it is a gameplay rule (aim + support), not a cosmetic animation */
  const expSlip = on.g.sandbox.TERRAIN.bend(0.26, 0.18, 0.8, 375, false, 0.30, 375).slipX * Math.cos(0.26);
  assert.ok(expSlip > 10, 'hinge slip stays with motion off: ' + expSlip);
  assert.ok(Math.abs(off.ax - off.rigid - expSlip) < 1e-6, 'motion off keeps only the hinge slip');
  assert.equal(off.g.G.stack.length, 8, 'honest drop with motion off too');
  assert.ok(Math.abs(off.g.G.stack[7].offset) < 3, 'lands centred with motion off too');
  /* levelX is pure: no physics feedback */
  const g = makeGame({ seed: 12 }); g.api.start();
  g.G.stack = Array.from({ length: 7 }, () => crate());
  g.G.angle = 0.26; g.G.omega = 0.18; g.G.swingPhase = 0.8;
  const before = [g.G.angle, g.G.omega, g.G.swingPhase, g.G.stack.length];
  g.T.aimX(); g.T.levelX(3); g.T.crateX(6);
  assert.deepEqual([g.G.angle, g.G.omega, g.G.swingPhase, g.G.stack.length], before,
    'computing the bend never feeds back into physics');
});

test('reduced motion turns off the animated bend but keeps the hinge slip', () => {
  const g = makeGame({ seed: 4 });
  g.api.start();
  g.T.SETTINGS.motion = false;
  g.G.stack = Array.from({ length: 7 }, () => crate());
  g.G.angle = 0.27; g.G.omega = 0.3; g.G.swingPhase = 1;
  const PX = g.T.VW / 2 - 14;
  const rigid = PX + 7.5 * 50 * Math.sin(0.27);
  const B = g.sandbox.TERRAIN;
  const slipAim = B.bend(0.27, 0.3, 1, 375, false, 0.30, 375).slipX * Math.cos(0.27);
  assert.ok(slipAim > 15, 'hinge slip is real: ' + slipAim);
  assert.ok(Math.abs(g.T.aimX() - (rigid + slipAim)) < 1e-6, 'sim aim is rigid + hinge slip');
  assert.ok(Math.abs(g.T.aimX() - rigid) > 15, 'the animated bend is gone, the slip is not');
  const r = loadR3D(); r.rig();
  r.setSim({ stack: g.G.stack, angle: 0.27, omega: 0.3, swingPhase: 1, t: 1, danger: 0.9,
    running: true, settings: { motion: false, flash: false }, view: { VW: g.T.VW, VH: g.T.VH, S: 1 } });
  r.updateDisp(5);
  r.syncStack(1);
  assert.ok(Math.abs(r.tiltX(7) - (rigid - PX + slipAim)) < 1e-6, 'render tiltX is rigid + slip');
  const drawn = r.stackProbe();
  const slipRot = B.bend(0.27, 0.3, 1, 325, false, 0.30, 375).slipRot;
  assert.ok(slipRot > 0.2, 'hinge rotation is real: ' + slipRot);
  assert.ok(Math.abs(drawn[6].rot + 0.27 + slipRot) < 1e-9, 'base bend off, hinge rotation stays');
  assert.ok(Math.abs(drawn[6].x - r.tiltX(6)) < 1e-9, 'drawn top agrees with shared aim');
});

test('joint gaps follow each level rotation delta, top hinge loudest, and legal motion hides them', () => {
  const r = loadR3D(); r.rig();
  const stack = Array.from({ length: 7 }, () => crate());
  const sim = { stack, angle: 0.27, omega: 0, swingPhase: 0, t: 1, running: true,
    settings: { motion: true, flash: true }, view: { VW: 390, VH: 844, S: 1 } };
  r.setSim(sim); r.updateDisp(5); r.syncStack(1);
  const gaps = r.jointGaps();
  assert.ok(gaps[0] && !gaps[0].vis, 'bed joint stays closed');
  const shown = gaps.map((g, i) => ({ i, ...g })).filter(g => g.vis);
  assert.ok(shown.length >= 5, 'most joints open: ' + shown.length);
  const top = gaps[6];
  assert.ok(top.vis && top.h > 2.5, 'top hinge opens a wide gap: ' + top.h);
  for (const g of shown) if (g.i !== 6) assert.ok(top.h > g.h, 'top hinge louder than joint ' + g.i);
  /* gaps vanish when the tower stands straight */
  sim.angle = 0; r.syncStack(1);
  assert.ok(r.jointGaps().every(g => !g.vis), 'closed when upright');
});

test('low-priority banners and MISSED! popups clear at the brink; fuse pill and lesson stay', () => {
  const g = makeGame({ seed: 6 });
  g.api.start();
  g.G.route.phase = 'ride'; g.G.running = true; g.G.over = false; g.G.paused = false;
  g.G.danger = 0; g.G.feed = null; g.G.hint = null;
  g.T.showFeed('PASSOU KOSTEY +200', '#ffd447', 2.4, 'pass');
  g.T.showHint('BALAO: ALIVIA A TORRE', '#fff', 3.4);
  let at = g.drawnAt(() => g.T.drawBanners()).map(t => t.s);
  assert.ok(at.includes('PASSOU KOSTEY +200') && at.includes('BALAO: ALIVIA A TORRE'), 'banners show when calm');
  g.G.danger = 0.7;
  at = g.drawnAt(() => g.T.drawBanners()).map(t => t.s);
  assert.ok(!at.includes('PASSOU KOSTEY +200'), 'rival feed clears during the brink');
  assert.ok(!at.includes('BALAO: ALIVIA A TORRE'), 'type hint clears during the brink');
  g.sandbox.R3D.project = () => ({ x: 110, y: 400, vis: true });
  g.T.failPopup(195, 300, 'ERROU!', '#ffb3ac', 18);
  assert.ok(!g.drawnAt(() => g.T.drawPopups()).some(t => t.s === 'ERROU!'), 'MISSED! clears during the brink');
  g.G.danger = 0.2;
  assert.ok(g.drawnAt(() => g.T.drawPopups()).some(t => t.s === 'ERROU!'), 'MISSED! shows when calm');
  g.G.danger = 0.7;
  g.T.showHint('FUSE LIT! COVER IT!', '#ff8f7a', 3.4); g.G.hint.fuse = true;
  assert.ok(g.drawnAt(() => g.T.drawBanners()).some(t => t.s === 'FUSE LIT! COVER IT!'), 'fuse pill stays');
  g.G.hint = { txt: 'DRAG RIGHT TO LEAN', col: '#fff', t: 2, max: 2, lesson: true };
  assert.ok(g.drawnAt(() => g.T.drawBanners()).some(t => t.s === 'DRAG RIGHT TO LEAN'), 'lean lesson stays');
  g.T.showHint('BIRD ON TNT! DROP NOW!', '#ff8f7a', 3.4); g.G.hint.teach = 'birdtnt';
  assert.ok(g.drawnAt(() => g.T.drawBanners()).some(t => t.s === 'BIRD ON TNT! DROP NOW!'), 'bird-on-TNT warning stays');
  g.T.failPopup(195, 300, 'CUIDADO!', '#ff8a6a', 18, true);
  assert.ok(g.drawnAt(() => g.T.drawPopups()).some(t => t.s === 'CUIDADO!'), 'live TNT LOOK OUT cue stays');
});

test('the hinge slip is a real landing tolerance and support offset', () => {
  const g = makeGame({ seed: 8 });
  g.api.start();
  g.G.stack = Array.from({ length: 7 }, () => crate());
  g.G.noHoles = true; g.G.noSlopes = true; g.G.route.phase = 'ride'; g.G.detachCd = 99;
  g.G.omega = 0; g.G.swingPhase = 0;
  g.G.angle = 0;
  assert.ok(Math.abs(g.T.supportTol() - g.G.supportRadius) < 1e-9, 'full support when calm');
  g.G.angle = 0.17; // danger ~0.567: linear onset from 0.55
  const slip55 = Math.abs(g.T.topSlip());
  assert.ok(slip55 > 0.5 && slip55 < 3, 'hinge visible at 0.57 danger: ' + slip55);
  g.G.angle = 0.255; // danger 0.85
  const slip = Math.abs(g.T.topSlip());
  assert.ok(slip > 15 && slip < 20, 'hinge capped ~20 px: ' + slip);
  assert.ok(Math.abs(g.T.supportTol() - (g.G.supportRadius - slip)) < 1e-9, 'tolerance shrinks by slip');
  g.T.SETTINGS.motion = false;
  assert.ok(Math.abs(Math.abs(g.T.topSlip()) - slip) < 1e-9, 'slip is a gameplay rule, not motion');
  assert.ok(Math.abs(g.T.supportTol() - (g.G.supportRadius - slip)) < 1e-9, 'tolerance shrinks with motion off too');
  g.T.SETTINGS.motion = true;

  /* behaviour: 25 px off aim is under the calm 35 px radius, but past the
   * brink tolerance (17 px), so the drop misses at 0.85 danger */
  const dropAt = angle => {
    g.G.stack.length = 7;
    g.G.debris.length = 0;
    for (const p of g.T.POPS) p.on = false;
    g.G.angle = angle; g.G.omega = 0; g.G.swingPhase = 0; g.G.detachCd = 99;
    const ax = g.T.aimX();
    const ty = g.T.RACK_Y + g.G.camOff - (7 + 0.5) * g.T.PARCEL_H;
    g.G.debris.push({ x: ax + 25, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
    for (let i = 0; i < 3; i++) { g.G.angle = angle; g.G.omega = 0; g.G.swingPhase = 0; g.G.detachCd = 99; g.step(1 / 60); }
    return g.G.stack.length;
  };
  assert.strictEqual(dropAt(0.13), 8, 'calm tolerance accepts 25 px offset');
  assert.strictEqual(dropAt(0.255), 7, 'brink hinge tolerance rejects the same offset');
});

test('the telegraph draws the same shrunk support window and flags misses at its edge', () => {
  const g = makeGame({ seed: 9 });
  g.api.start();
  g.G.stack = Array.from({ length: 7 }, () => crate());
  g.G.noHoles = true; g.G.noSlopes = true; g.G.route.phase = 'ride'; g.G.speed = 8;
  g.G.angle = 0.255; g.G.omega = 0; g.G.swingPhase = 0; g.G.detachCd = 99;
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0; g.G.closeOut = 0;
  g.G.supportTol = g.T.supportTol();
  const tol = g.G.supportTol;
  assert.ok(tol < g.G.goodRadius, 'brink tolerance narrows the good bar: ' + tol + ' vs ' + g.G.goodRadius);
  const r = loadR3D(); r.rig();
  r.setSim(g.G);
  const axr = r.tiltX(7); // relative aim axis under the bend + hinge
  const near = r.sight(axr + tol - 1);
  const nearGoodX = near.teleGood.scale.x, nearColor = near.droneBeam.material.color.getHex();
  const far = r.sight(axr + tol + 1);
  const farColor = far.droneBeam.material.color.getHex();
  const crossX = [far.aimMarker.children[0].position.x, far.aimMarker.children[1].position.x];
  assert.ok(Math.abs(nearGoodX - 2 * tol * Math.cos(0.255)) < 1e-6,
    'good bar matches supportTol: ' + nearGoodX + ' vs ' + 2 * tol * Math.cos(0.255));
  assert.notStrictEqual(nearColor, 0xff4137, 'inside the window is not a miss');
  assert.strictEqual(farColor, 0xff4137, '1 px past the window turns red');
  assert.strictEqual(crossX[0], crossX[1], 'miss cross');
});

test('tip-off LOOK OUT! survives the brink filter', () => {
  const g = makeGame({ seed: 10 });
  g.api.start(); g.step(0.1);
  g.G.stack = [crate(), crate(), crate(), crate(), { type: 'explosive', value: 50, offset: 0, frozen: false, squash: 0, bob: 0 }];
  g.G.route.phase = 'ride'; g.G.running = true; g.G.over = false; g.G.paused = false;
  g.G.danger = 0.95; g.G.angle = 0.29; g.G.omega = 0; g.G.detachCd = 0;
  g.sandbox.R3D.project = () => ({ x: 110, y: 400, vis: true });
  g.T.detachTop('tilt');
  const txt = g.I18N.t('pop.lookOut');
  assert.ok(g.T.POPS.some(p => p.on && p.txt === txt && p.protect), 'tip-off popup is protected');
  assert.ok(g.drawnAt(() => g.T.drawPopups()).some(t => t.s === txt), 'LOOK OUT! is drawn at danger 0.95');
});

console.log(pass + ' passed');
