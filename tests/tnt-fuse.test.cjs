/* TNT lit fuse (prototypes/tnt-fuse/BRIEF.md): a live TNT that tips too far
 * or is hit by a bird burns for 4 s; a crate dropped on it puts it out; the
 * blast takes a few crates, never the whole tower. Touch and keyboard must
 * both be able to beat it. Run: node tests/tnt-fuse.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const crate = (type, extra) => Object.assign({ type: type || 'standard', value: type === 'explosive' ? 50 : 10, offset: 0, frozen: false, squash: 0, bob: 0 }, extra);
const tnt = extra => crate('explosive', extra);
/* a calm road, nothing on the claw, the given crates on top of standards */
function setup(n, top, seed, opts) {
  const g = makeGame(Object.assign({ seed: seed || 3 }, opts)); g.api.start(); g.step(1.2);
  const G = g.G;
  G.stack = Array.from({ length: n }, () => crate());
  if (top) G.stack.push(...[].concat(top));
  G.noHoles = true; G.route.holes = []; G.route.birds = []; G.route.prof = []; G.bird = null;
  G.route.legLen = G.route.legLeft = 3000; G.angle = 0; G.omega = 0; G.detachCd = 0; G.hint = null;
  noParcel(g);
  return g;
}
function noParcel(g) { g.G.parcel = null; g.G.hold = null; g.G.incoming = 99; }
const top = g => g.G.stack.at(-1);
const tilt = (g, ratio) => { g.G.angle = ratio * g.T.fallAngle(top(g)); g.G.omega = 0; };
/* hold the tower at `ratio` of its fall angle for `s` s */
const hold = (g, ratio, s) => { for (let i = 0; i < Math.round(s * 60); i++) { tilt(g, ratio); g.step(1 / 60); } };
function light(g) { hold(g, 0.8, 0.3); assert.ok(top(g).fuse > 0, 'lit'); g.G.angle = 0; g.G.omega = 0; }
function dropOn(g, type) {
  const G = g.G, T = g.T;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX(), y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: type || 'standard', value: 10, kind: 'falling', frozen: false });
  g.step(1 / 60);
}
function watch(g, s) {
  const seen = new Set();
  g.step(s, () => { for (const p of g.popups()) seen.add(p); });
  return [...seen];
}

test('lit by tilt only past 0.72 and after 0.2 s of dwell', () => {
  const g = setup(4, tnt());
  hold(g, 0.68, 1); assert.ok(!top(g).fuse, 'under the line');
  hold(g, 0.8, 0.15); assert.ok(!top(g).fuse, 'too short');
  hold(g, 0.3, 0.1); hold(g, 0.8, 0.15); assert.ok(!top(g).fuse, 'the dwell restarts');
  hold(g, -0.8, 0.1); assert.ok(top(g).fuse > 3.8, 'either side');
  assert.strictEqual(g.G.hint.txt, 'FUSE LIT! COVER IT!');
  assert.ok(g.popups().includes('FUSE LIT! COVER IT!'));
  assert.ok(g.els.srStatus.textContent.startsWith('TNT fuse lit.'));
  assert.ok(g.api.state().fuse > 3.8);
});

test('no light while detachCd runs, outside the ride, or on a dud', () => {
  let g = setup(4, tnt()); g.G.detachCd = 99; hold(g, 0.8, 1); assert.ok(!top(g).fuse);
  g = setup(4, tnt()); g.G.route.phase = 'choose'; hold(g, 0.8, 1); assert.ok(!top(g).fuse);
  for (const dud of ['defused', 'cracked', 'soaked']) {
    g = setup(4, tnt({ [dud]: true }));
    if (dud === 'defused') g.G.stack[3].frozen = true;
    hold(g, 0.8, 1); assert.ok(!top(g).fuse, dud);
  }
});

test('lit by a bird: no push; a second hit does nothing; ice on top freezes the bird', () => {
  const g = setup(5, tnt());
  g.T.hitBird({ level: 5.5, dir: -1 }, 6, 0);
  assert.ok(top(g).fuse === 4 && g.G.omega === 0 && g.G.stack.length === 6);
  top(g).fuse = 2;
  g.T.hitBird({ level: 5.5, dir: -1 }, 6, 0);
  assert.ok(top(g).fuse === 2 && g.G.omega === 0);
  const h = setup(5, [tnt(), crate('icecream')]), b = { level: 6.5, dir: -1 };
  h.T.hitBird(b, 7, 0);
  assert.ok(b.frozen && !h.G.stack[5].fuse);
});

test('a crate put on the TNT puts the fuse out; it can be lit again when uncovered', () => {
  const g = setup(4, tnt()); light(g);
  dropOn(g, 'standard');
  assert.ok(g.popups().includes('FUSE OUT'));
  assert.ok(!g.G.stack[4].fuse && !g.G.hint, 'out, pill gone');
  assert.strictEqual(g.api.state().fuse, null);
  g.G.stack.pop(); g.G.detachCd = 0;
  light(g);
});

test('a TNT dropped on a lit TNT counts as cover', () => {
  const g = setup(4, tnt()); light(g);
  dropOn(g, 'explosive');
  assert.ok(!g.G.stack[4].fuse && !g.G.stack[5].fuse);
});

test('a crate that misses does not touch the fuse; steadying does not either', () => {
  const g = setup(4, tnt()); light(g);
  g.G.debris.push({ x: g.T.aimX() + 150, y: 100, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
  g.step(1.5);
  assert.ok(top(g).fuse > 2 && top(g).fuse < 2.6, 'still burning: ' + top(g).fuse);
});

test('ice cream soaks it: a dud for good, ICE ON THE FUSE, BOMB SQUAD still counts', () => {
  const g = setup(4, tnt()); light(g);
  dropOn(g, 'icecream');
  const it = g.G.stack[4];
  assert.ok(it.soaked && !it.fuse && !g.T.liveTNT(it));
  assert.ok(g.popups().includes('SOAKED! TNT IS A DUD'));
  assert.ok(g.api.state().badges.run.fuse && g.api.state().soaked === 1 && g.api.state().stack[4].soaked);
  g.G.stack.pop(); g.G.detachCd = 0;
  hold(g, 0.8, 1); assert.ok(!top(g).fuse, 'never lights again');
  g.T.detachTop('tilt'); g.step(2);
  assert.strictEqual(g.G.stack.length, 4, 'falls inert');
});

test('burnout: the TNT and N crates below, N by stop; no delivery lost', () => {
  for (const [stop, n] of [[1, 2], [4, 2], [5, 6], [7, 6], [8, 12], [10, 12]]) {
    const g = setup(16, tnt()); g.G.route.stop = stop;
    assert.strictEqual(g.T.blastCount(stop), n);
    light(g);
    const rep = g.G.route.rep;
    const seen = watch(g, 3.5); assert.strictEqual(g.G.stack.length, 17, 'not before 4 s');
    seen.push(...watch(g, 0.6));
    assert.strictEqual(g.G.stack.length, 16 - n, 'stop ' + stop);
    assert.ok(seen.includes('BOOM! -' + (n + 1) + ' CRATES'), 'stop ' + stop + ' ' + seen);
    assert.strictEqual(g.G.route.rep, rep);
    assert.ok(!g.G.hint || !g.G.hint.fuse);
  }
});

test('from stop 11 a blast takes the whole tower: a failed delivery', () => {
  const g = setup(16, tnt()); g.G.route.stop = 11; light(g);
  const rep = g.G.route.rep;
  g.step(4.2);
  assert.strictEqual(g.G.route.rep, rep - 1);
  assert.strictEqual(g.G.failReason, 'STACK COLLAPSED!');
});

test('a tick on each second', () => {
  const g = setup(8, tnt());
  light(g);
  const before = [];
  g.step(3.8, () => { const s = Math.ceil(top(g).fuse); if (before.at(-1) !== s) before.push(s); });
  assert.deepStrictEqual(before, [4, 3, 2, 1]);
});

test('a blast that leaves no crates fails the delivery', () => {
  for (const n of [0, 1, 2]) {
    const g = setup(n, tnt()); light(g);
    const rep = g.G.route.rep;
    g.step(4.2);
    assert.strictEqual(g.G.route.rep, rep - 1, n + ' below');
    assert.strictEqual(g.G.failReason, 'STACK COLLAPSED!');
  }
});

test('a TNT that tips off, lit or not, goes off on the street: N crates, no wipe', () => {
  for (const lit of [false, true]) {
    const g = setup(8, tnt()); if (lit) light(g);
    const rep = g.G.route.rep;
    g.T.detachTop('tilt');
    assert.ok(g.popups().includes('LOOK OUT!'));
    assert.ok(watch(g, 2).includes('BOOM! -2 CRATES'));
    assert.strictEqual(g.G.stack.length, 6);
    assert.strictEqual(g.G.route.rep, rep);
    assert.ok(!g.G.hint || !g.G.hint.fuse);
  }
});

test('full collapse past THHARD drops everything and fails for the collapse', () => {
  const g = setup(4, tnt()); light(g);
  const rep = g.G.route.rep;
  g.G.angle = 0.9; g.step(1 / 60);
  assert.strictEqual(g.G.route.rep, rep - 1);
  assert.strictEqual(g.G.failReason, 'STACK COLLAPSED!');
  assert.ok(!watch(g, 2).some(p => p.startsWith('BOOM')), 'no late blast on the new tower');
});

test('a missed TNT: the same street blast, N crates by stop', () => {
  for (const [stop, n] of [[1, 2], [5, 6], [8, 12]]) {
    const g = setup(16); g.G.route.stop = stop;
    g.G.debris.push({ x: g.T.aimX() + 150, y: 300, vx: 0, vy: 60, rot: 0, vr: 0, type: 'explosive', value: 50, kind: 'falling', frozen: false });
    assert.ok(watch(g, 2).includes('BOOM! -' + n + ' CRATES'));
    assert.strictEqual(g.G.stack.length, 16 - n);
  }
});

test('several TNTs: a blast takes the ones it reaches without a second blast', () => {
  const g = setup(5, [tnt(), tnt(), tnt()]); light(g);
  assert.ok(!g.G.stack[5].fuse && !g.G.stack[6].fuse, 'only the top one');
  const seen = watch(g, 4.2).concat(watch(g, 2));
  assert.strictEqual(g.G.stack.length, 5);
  assert.strictEqual(new Set(seen.filter(p => p.startsWith('BOOM'))).size, 1);
});

test('a falling TNT and a lit one resolve apart: the first blast removes the lit one', () => {
  const g = setup(5, tnt()); light(g);
  g.G.debris.push({ x: 40, y: 600, vx: 0, vy: 200, rot: 0, vr: 0, type: 'explosive', value: 50, kind: 'lost', frozen: false, bomb: true });
  g.step(5);
  assert.strictEqual(g.G.stack.length, 4);
  assert.ok(!g.G.hint || !g.G.hint.fuse);
});

test('arrival puts a lit fuse out; CONTINUE carries it unlit', () => {
  const g = setup(6, tnt()); light(g);
  g.T.arrive();
  assert.ok(g.popups().includes('SAFE AT THE DOOR') && !top(g).fuse);
  g.step(1.5);
  assert.strictEqual(g.G.route.phase, 'choose');
  g.G.route.t = 1; g.T.chooseDelivery('continue');
  assert.ok(top(g).type === 'explosive' && !top(g).fuse);
});

test('pause stops the fuse', () => {
  const g = setup(4, tnt()); light(g);
  const left = top(g).fuse;
  g.key('keydown', 'Escape'); assert.ok(g.G.paused);
  g.step(6);
  assert.strictEqual(top(g).fuse, left);
  g.key('keydown', 'Escape'); g.step(1);
  assert.ok(top(g).fuse < left - 0.9);
});

test('the countdown is drawn on the TNT crate, never above it, with flash and motion off too', () => {
  const g = setup(4, tnt()); light(g);
  for (const off of [false, true]) {
    if (off) for (const id of ['setFlash', 'setMotion']) g.els[id].dispatch('change', { target: { checked: false } });
    const d = g.drawnAt(() => g.T.drawHUD()).find(t => t.s === '4');
    assert.ok(d, 'digit drawn');
    const rowTop = g.T.RACK_Y + g.G.camOff - g.G.stack.length * g.T.PARCEL_H;
    assert.ok(d.y > rowTop && d.y < rowTop + g.T.PARCEL_H, 'inside the crate row: ' + d.y);
    assert.ok(Math.abs(d.x - g.T.crateX(4)) < g.T.PARCEL_W / 2);
  }
});

/* ---- fairness: a touch player has one finger ---- */
const lean = g => Math.max(-1, Math.min(1, g.G.angle * 4 + g.G.omega * 0.8));
function touch(g) {
  let down = false;
  return {
    /* finger down and dragged: lean v (-1..1), 75 px for full lean past the slop */
    drag(v) {
      if (!down) { g.pointer('pointerdown', 195, 700); down = true; }
      g.pointer('pointermove', 195 + Math.sign(v || 1) * (16 + Math.abs(v) * 75), 700);
    },
    release() { if (down) g.pointer('pointerup', 195 + 120, 700); down = false; },
    tap(x, y) { this.release(); g.pointer('pointerdown', x || 195, y || 700); g.pointer('pointerup', x || 195, y || 700); },
  };
}
function keys(g) {
  let held = null;
  const arrow = code => {
    if (code === held) return;
    if (held) g.key('keyup', held);
    held = code; if (code) g.key('keydown', code);
  };
  return {
    drag(v) { arrow(Math.abs(v) < 0.1 ? null : v > 0 ? 'ArrowRight' : 'ArrowLeft'); },
    release() {}, // the arrow stays down while Space drops
    tap() { g.key('keydown', 'Space'); },
  };
}
/* The fuse lights while a lean is held, at the worst moment: the claw has just
 * let go. Keep leaning until the claw is over the tower, release, tap, lean
 * again. Returns the seconds from the light to the landing (null: blew up). */
function rescue(input, seed, side) {
  const g = setup(5, tnt(), seed), G = g.G, p = input(g);
  G.incoming = 0; G.reload = 0.45; G.swingPhase = seed * 0.7;
  for (let i = 0; i < 60 && !top(g).fuse; i++) { p.drag(side); tilt(g, 0.8 * side); g.step(1 / 60); }
  assert.ok(top(g).fuse > 0, 'lit under a held lean');
  G.angle = 0.15 * side; G.omega = 0;
  let dropped = false;
  for (let i = 0; i < 300; i++) {
    if (!dropped && G.parcel && G.incoming <= 0) {
      G.parcel = { type: 'standard', value: 10 };
      if (Math.abs(g.T.clawX() - g.T.aimX()) < 14) {
        p.release(); g.step(2 / 60); p.tap(); dropped = true;
        assert.ok(G.debris.some(d => d.kind === 'falling'), 'the tap dropped');
        g.step(2 / 60);
      }
    }
    p.drag(lean(g));
    g.step(1 / 60);
    if (G.stack.length === 7) return i / 60;
    if (G.stack.length < 6) return null;
  }
  return null;
}
for (const [name, input] of [['touch: release the drag, tap, lean again', touch], ['keys: arrow held + Space', keys]]) {
  test(name + ' puts the fuse out in time', () => {
    let worst = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = rescue(input, seed, seed % 2 ? 1 : -1);
      assert.ok(s !== null, 'seed ' + seed);
      worst = Math.max(worst, s);
    }
    console.log('     slowest rescue ' + worst.toFixed(2) + ' s of 4');
  });
}

test('a tap on the cue, the pill or anywhere else still drops while the fuse burns', () => {
  const g = setup(4, tnt()); light(g);
  const d = g.drawnAt(() => g.T.drawHUD()).find(t => t.s === '4');
  const pill = g.T.bannerYs(true).hint;
  for (const [x, y] of [[d.x, d.y], [195, pill], [195, 300]]) {
    g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0; g.G.debris.length = 0; g.G.badgeToast = null;
    touch(g).tap(x, y);
    assert.ok(g.G.debris.some(c => c.kind === 'falling'), x + ',' + y);
  }
  g.G.parcel = { type: 'standard', value: 10 }; g.G.incoming = 0.3; g.G.debris.length = 0;
  touch(g).tap();
  assert.ok(g.G.dropBuf > 0, 'an early tap is buffered');
});

process.on('exit', () => console.log(pass + ' passed'));
