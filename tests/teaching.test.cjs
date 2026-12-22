/* Teaching: crates and requests unlock by tier, the one-time two-sided lean
 * lesson (touch, mouse and keys), and the TOSS button under a badge toast. */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeGame } = require('./harness.cjs');

const KEYS = ['standard', 'fragile', 'icecream', 'balloon', 'explosive'];
const crate = () => ({ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 });
const seen = g => JSON.parse(g.store.get('parcelpanic.seen') || '[]');
const TOUCH = { pointerType: 'touch' }, MOUSE = { pointerType: 'mouse' };

function until(g, done, max) {
  let t = 0;
  while (!done() && t < max) { g.step(1 / 60); t += 1 / 60; }
  assert.ok(done(), 'not reached in ' + max + ' s');
  return t;
}
/* a fresh player with 3 crates up: the lesson has just started */
function lesson(opts) {
  const g = makeGame(Object.assign({ seed: 7, lesson: true }, opts));
  g.api.start(); g.step(0.1);
  assert.equal(g.G.lesson.state, 'off');
  g.G.stack.push(crate(), crate()); g.step(1 / 60);
  assert.equal(g.G.lesson.state, 'right');
  return g;
}
const state = g => g.G.lesson.state;
const eased = g => g.step(g.T.LESSON.ease + 0.05);
function drag(g, from, to, props, y) {
  y = y || 500;
  g.pointer('pointerdown', from, y, props); g.pointer('pointermove', to, y, props);
}
function solveWithKeys(g) {
  eased(g); g.key('keydown', 'ArrowRight'); until(g, () => state(g) === 'left', 6); g.key('keyup', 'ArrowRight');
  eased(g); g.key('keydown', 'ArrowLeft'); until(g, () => state(g) === 'done', 6); g.key('keyup', 'ArrowLeft');
}

/* ---------- tiers ---------- */
test('crate types unlock by tier; standard takes the locked weight', () => {
  const g = makeGame({ seed: 2 }); g.api.start();
  const w = () => KEYS.map(k => +g.T.typeWeight(k).toFixed(3));
  assert.deepEqual(w(), [0.86, 0, 0, 0.14, 0]);
  g.G.route.stop = 2; g.G.route.delivered = 1;
  assert.deepEqual(w(), [0.53, 0.16, 0.17, 0.14, 0]);
  g.G.route.stop = 3; g.G.route.delivered = 2;
  assert.ok(w().every(x => x > 0));
  assert.ok(Math.abs(w().reduce((a, b) => a + b) - 1) < 1e-9);
});

test('a failed delivery does not advance the tier; a carry does; never past the stop', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); g.step(0.1);
  assert.equal(g.api.state().tier, 1);
  g.T.failDelivery('TEST');
  assert.equal(g.G.route.stop, 2);
  assert.equal(g.api.state().tier, 1, 'failed: still tier 1');
  assert.equal(g.T.typeWeight('fragile'), 0);
  g.G.route.phase = 'choose'; g.G.route.t = 1;
  assert.ok(g.T.chooseDelivery('continue'));
  assert.equal(g.api.state().tier, 2, 'carried');
  g.G.route.delivered = 9;
  assert.equal(g.api.state().tier, 3, 'capped by the stop');
});

test('requests never ask for a locked type and the pool is never empty', () => {
  const g = makeGame({ seed: 4 }); g.api.start();
  const locked = { fragile: 'fragile', icecream: 'icecream', noBalloon: null, noTNT: 'explosive' };
  for (let stop = 1; stop <= 6; stop++) {
    for (let delivered = 0; delivered < stop; delivered++) {
      g.G.route.stop = stop; g.G.route.delivered = delivered;
      const tier = g.T.tierAt(stop);
      let last = null;
      for (let i = 0; i < 200; i++) {
        const k = g.T.makeRequest(stop, last).kind;
        if (locked[k]) assert.ok(g.T.TYPES[locked[k]].from <= tier, k + ' at tier ' + tier);
        assert.ok(g.T.REQUEST_KINDS.find(r => r.kind === k).from <= tier, k + ' at tier ' + tier);
        last = k;
      }
      if (tier === 1) assert.equal(last, 'crates', 'the only kind may repeat');
    }
  }
});

/* ---------- lesson: rules ---------- */
test('starts at 3 crates or 8 s, pinned right with an arrow from the first frame', () => {
  const g = makeGame({ seed: 7, lesson: true }); g.api.start();
  g.step(7.9);
  assert.equal(state(g), 'off');
  g.step(0.2);
  assert.equal(state(g), 'right');
  assert.ok(g.drawn().includes('▶'), 'arrow');
  eased(g);
  assert.ok(Math.abs(g.G.angle - 0.18) < 1e-9);
  g.step(1);
  assert.ok(Math.abs(g.G.angle - 0.18) < 1e-9, 'holds with no input');
  assert.equal(g.api.state().lesson, 'right');
});

test('both halves with the arrow keys: marked, released, neither over in a flash', () => {
  const g = lesson();
  eased(g);
  assert.equal(g.G.hint.txt, 'HOLD → TO LEAN');
  g.key('keydown', 'ArrowRight');
  const right = until(g, () => state(g) === 'left', 6);
  g.key('keyup', 'ArrowRight');
  assert.ok(right > 0.7 && right < 2, 'right half ' + right);
  assert.ok(!seen(g).includes('lean'), 'one half is not enough');
  assert.equal(g.G.hint.txt, 'NOW HOLD ←');
  assert.ok(g.drawn().includes('◀'));
  eased(g);
  assert.ok(Math.abs(g.G.angle + 0.18) < 1e-9);
  g.key('keydown', 'ArrowLeft');
  const left = until(g, () => state(g) === 'done', 6);
  assert.ok(left > 0.7 && left < 2, 'left half ' + left);
  assert.ok(seen(g).includes('lean'));
  assert.equal(g.G.angle, 0); assert.equal(g.G.omega, 0);
  assert.ok(g.popups().includes('YOU GOT IT!'));
  g.key('keyup', 'ArrowLeft'); g.step(1);
  assert.equal(g.G.stack.length, 3);
});

test('brief key taps add up', () => {
  const g = lesson(); eased(g);
  const tap = () => { g.key('keydown', 'ArrowRight'); g.step(0.08); g.key('keyup', 'ArrowRight'); g.step(0.5); };
  tap();
  const a1 = g.G.angle;
  assert.ok(a1 < 0.175, 'progress ' + a1);
  tap();
  assert.ok(g.G.angle < a1, 'kept and added');
});

test('real touch drag: a small thumb finishes, and reverses without lifting', () => {
  const g = lesson(); eased(g);
  drag(g, 200, 240, TOUCH); // 40 px
  assert.equal(g.api.state().input, 'touch');
  g.step(1 / 60);
  assert.equal(g.G.hint.txt, 'DRAG RIGHT TO LEAN');
  const right = until(g, () => state(g) === 'left', 4);
  assert.ok(right > 0.7, 'right half ' + right);
  assert.equal(g.G.hint.txt, 'NOW DRAG LEFT');
  g.pointer('pointermove', 200, 500, TOUCH); // 40 px back, same finger
  until(g, () => state(g) === 'done', 5);
  assert.ok(seen(g).includes('lean'));
  g.pointer('pointerup', 200, 500, TOUCH);
  assert.equal(g.G.debris.length, 0, 'a lean never drops');
});

test('a finger held near the right edge or far over can still reverse', () => {
  for (const [from, to] of [[20, 200], [200, 385], [5, 45]]) {
    const g = lesson(); eased(g);
    drag(g, from, to, TOUCH);
    until(g, () => state(g) === 'left', 6);
    g.pointer('pointermove', to - 40, 500, TOUCH);
    until(g, () => state(g) === 'done', 6);
  }
});

test('lifting and dragging again works for the second half (mouse)', () => {
  const g = lesson(); eased(g);
  drag(g, 200, 300, MOUSE);
  assert.equal(g.api.state().input, 'mouse');
  g.step(1 / 60);
  assert.equal(g.G.hint.txt, 'DRAG RIGHT TO LEAN');
  until(g, () => state(g) === 'left', 4);
  g.pointer('pointerup', 300, 500, MOUSE);
  drag(g, 250, 150, MOUSE);
  until(g, () => state(g) === 'done', 4);
  assert.ok(seen(g).includes('lean'));
});

test('the wrong way tips further, capped under the danger line, and loses nothing', () => {
  const g = lesson(); eased(g);
  g.key('keydown', 'ArrowLeft');
  g.step(0.1);
  assert.ok(g.G.angle > 0.18);
  g.step(2);
  assert.ok(Math.abs(g.G.angle - 0.21) < 1e-9);
  assert.equal(g.G.stack.length, 3);
  assert.ok(!g.G.stack.some(s => s.cracked));
  assert.equal(state(g), 'right');
});

test('a lean already held counts, but holding one side cannot finish both halves', () => {
  const g = lesson();
  g.key('keydown', 'ArrowRight');
  until(g, () => state(g) === 'left', 3);
  until(g, () => state(g) === 'timeout', 7);
  assert.ok(!seen(g).includes('lean'));
});

test('6 s without solving: eases to 0, releases, not marked, returns next run', () => {
  const g = lesson();
  g.step(5.9);
  assert.equal(state(g), 'right');
  g.step(0.2);
  assert.equal(state(g), 'timeout');
  assert.ok(g.G.angle > 0 && g.G.angle < 0.18);
  g.step(0.7);
  assert.equal(g.G.lesson.on, false);
  assert.ok(Math.abs(g.G.angle) < 0.02);
  assert.ok(!seen(g).includes('lean'));
  g.step(2);
  assert.equal(state(g), 'timeout', 'once per run');
  g.api.start(); g.step(0.1);
  assert.equal(state(g), 'off', 'restart clears it');
  g.G.stack.push(crate(), crate()); g.step(1 / 60);
  assert.equal(state(g), 'right');
});

test('returning players skip it', () => {
  for (const tag of ['lean', 'tall']) {
    const g = makeGame({ seed: 7, lesson: true, storage: { 'parcelpanic.seen': JSON.stringify([tag]) } });
    g.api.start(); g.G.stack.push(crate(), crate()); g.step(9);
    assert.equal(state(g), 'off', tag);
  }
});

test('reaching the stop mid-lesson releases at once and does not mark it', () => {
  const g = lesson(); eased(g);
  g.G.route.legLeft = 0.01; g.step(1 / 30);
  assert.equal(g.G.route.phase, 'brake');
  assert.equal(g.G.lesson.on, false);
  assert.equal(g.G.angle, 0);
  assert.equal(g.G.hint, null);
  assert.ok(!seen(g).includes('lean'));
});

test('the lesson leans do not spoil NO HANDS; pause stops its clock', () => {
  const g = lesson();
  solveWithKeys(g);
  assert.equal(g.G.legLeaned, false);
  const p = lesson();
  p.T.openMenu(); p.step(10); p.T.closeMenu();
  assert.equal(state(p), 'right');
});

/* ---------- lesson: words follow the input ---------- */
test('input starts from the pointer type and follows the last real input mid-lesson', () => {
  assert.equal(makeGame({ seed: 1 }).api.state().input, 'keys');
  assert.equal(makeGame({ seed: 1, coarse: true }).api.state().input, 'touch');
  const g = lesson({ coarse: true });
  const sr = () => g.els.srStatus.textContent;
  assert.equal(g.G.hint.txt, 'DRAG RIGHT TO LEAN');
  assert.match(sr(), /Drag right/);
  g.key('keydown', 'ArrowRight'); g.step(0.05); g.key('keyup', 'ArrowRight');
  assert.equal(g.G.hint.txt, 'HOLD → TO LEAN');
  assert.match(sr(), /Hold the Right Arrow/);
  g.pointer('pointerdown', 200, 500, MOUSE); g.pointer('pointercancel', 200, 500, MOUSE); g.step(0.05);
  assert.equal(g.api.state().input, 'mouse');
  assert.equal(g.G.hint.txt, 'DRAG RIGHT TO LEAN');
  eased(g);
  drag(g, 100, 250, TOUCH);
  until(g, () => state(g) === 'left', 4);
  g.pointer('pointerup', 250, 500, TOUCH);
  assert.equal(g.G.hint.txt, 'NOW DRAG LEFT');
  g.key('keydown', 'ArrowLeft'); g.step(0.05);
  assert.equal(g.G.hint.txt, 'NOW HOLD ←');
  until(g, () => state(g) === 'done', 4);
});

test('a lean still held at YOU GOT IT does not tip the straight tower', () => {
  for (const mode of ['keys', 'touch']) for (const held of [0.15, 0.25, 0.6, 1.5]) {
    const g = lesson({ noHoles: true }); g.G.noHoles = true;
    eased(g);
    if (mode === 'keys') g.key('keydown', 'ArrowRight'); else drag(g, 150, 230, TOUCH);
    until(g, () => state(g) === 'left', 6);
    if (mode === 'keys') { g.key('keyup', 'ArrowRight'); g.key('keydown', 'ArrowLeft'); }
    else g.pointer('pointermove', 90, 500, TOUCH);
    until(g, () => state(g) === 'done', 6);
    const n = g.G.stack.length;
    g.step(held);
    if (mode === 'keys') g.key('keyup', 'ArrowLeft'); else g.pointer('pointerup', 90, 500, TOUCH);
    g.step(2);
    assert.equal(g.G.stack.length, n, mode + ' held ' + held);
    assert.equal(g.G.route.rep, 3);
    g.key('keydown', 'ArrowRight'); g.step(0.05);
    assert.ok(g.G.leanIn > 0, 'leaning works again after a new press');
  }
});

test('the screen reader gets the lesson once per half, not at every metre', () => {
  const g = lesson();
  let writes = 0, last = g.els.srStatus.textContent;
  g.step(3, () => { g.T.syncSR(); const t = g.els.srStatus.textContent; if (t !== last) { writes++; last = t; } });
  assert.equal(writes, 0);
  assert.match(last, /^Tipping right\./);
});

/* ---------- TOSS under a badge toast ---------- */
function tossing(props) {
  const g = makeGame({ seed: 9 }); g.api.start(); g.step(1.2);
  g.T.award('feather');
  assert.ok(g.G.badgeToast && g.G.parcel);
  return g;
}
test('TOSS stays drawn, uncovered and tappable with a toast up; a tap there never drops', () => {
  for (const props of [TOUCH, MOUSE]) {
    const g = tossing();
    const t = g.T.tossRect(), toast = g.T.badgeToastRect(g.T.VW, 1e4);
    assert.ok(t && t.h >= 44);
    assert.ok(toast.y + toast.h <= t.y, 'toast above the button');
    assert.ok(g.T.bannerYs(true).hint + 12 <= toast.y, 'hint pill clears the toast');
    assert.ok(g.drawn().some(s => s.startsWith('↓ TOSS')));
    const x = t.x + t.w / 2, y = t.y + t.h / 2;
    const tap = () => { g.pointer('pointerdown', x, y, props); g.advanceClock(80); g.pointer('pointerup', x, y, props); };
    const stack = g.G.stack.length, left = g.G.refuseLeft;
    tap();
    assert.ok(g.G.refuseLeft === left - 1 || g.popups().includes('TOSSED! FREE'), 'tossed');
    assert.equal(g.G.stack.length, stack);
    assert.ok(!g.G.debris.some(d => d.kind === 'falling'), 'nothing dropped');
    g.step(1); g.G.refuseLeft = 0;
    const held = g.G.parcel;
    g.T.award('double'); tap();
    assert.equal(g.G.parcel, held);
    assert.equal(g.G.dropBuf, 0);
    assert.ok(g.popups().includes('NO TOSSES LEFT'));
  }
});

test('swipe down and Arrow Down still toss with a toast up', () => {
  const g = tossing();
  g.pointer('pointerdown', 200, 400, TOUCH); g.advanceClock(120);
  g.pointer('pointermove', 200, 500, TOUCH); g.pointer('pointerup', 200, 500, TOUCH);
  assert.equal(g.G.refuseLeft, 2);
  g.step(1); g.key('keydown', 'ArrowDown');
  assert.equal(g.G.refuseLeft, 1);
});

test('a slow press on TOSS tosses; a slow press elsewhere still does nothing', () => {
  const g = tossing(), n = g.G.stack.length, t = g.T.tossRect();
  const press = (x, y) => { g.pointer('pointerdown', x, y, TOUCH); g.advanceClock(900); g.pointer('pointerup', x, y, TOUCH); };
  press(200, 400);
  assert.equal(g.G.refuseLeft, 3); assert.ok(g.G.parcel);
  press(t.x + t.w / 2, t.y + t.h / 2);
  assert.equal(g.G.refuseLeft, 2); assert.equal(g.G.stack.length, n);
});

test('a tap handled late by a slow frame is timed by the touch itself', () => {
  const g = tossing();
  g.pointer('pointerdown', 200, 400, { ...TOUCH, timeStamp: 1000 }); g.advanceClock(900);
  g.pointer('pointerup', 200, 400, { ...TOUCH, timeStamp: 1080 }); g.step(0.05);
  assert.ok(!g.G.parcel, 'dropped');
});
