/* Loop 2: base fixes 4-6 (teach each type once, reliable tap, one name). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
/* waits for a crate on the claw and swaps in `type`; types the run taught on
 * its own while waiting are forgotten unless keep is set */
function onClaw(g, type, keep) {
  const before = new Set(g.T.SEEN);
  g.step(1.5, () => (g.G.parcel && g.G.incoming <= 0 ? false : undefined));
  if (!keep) for (const t of [...g.T.SEEN]) if (!before.has(t)) g.T.SEEN.delete(t);
  g.G.hint = null;
  g.G.parcel = { type, value: g.T.TYPES[type].value };
}
const ROOT = path.join(__dirname, '..');

const LINES = {
  fragile: /^FRAGILE: /, icecream: /^ICE CREAM: /, balloon: /^BALLOON: /, explosive: /^TNT: /,
};

test('first time a type is on the claw, its rule shows; it counts as seen after ~2 s', () => {
  const g = makeGame({ seed: 4 });
  g.api.start();
  onClaw(g, 'fragile');
  g.step(1 / 60);
  assert.ok(g.G.hint && /FRAGILE: CRACKS EASILY/.test(g.G.hint.txt), 'hint ' + (g.G.hint && g.G.hint.txt));
  assert.ok(!g.T.SEEN.has('fragile'), 'not seen yet');
  g.step(2);
  assert.ok(JSON.parse(g.store.get('parcelpanic.seen')).includes('fragile'));
  g.G.hint = null; g.T.drop(); onClaw(g, 'fragile', true);
  g.step(1 / 60);
  assert.ok(!g.G.hint || !/FRAGILE/.test(g.G.hint.txt), 'not shown again');
});

test('a type already seen in an earlier session is not taught again', () => {
  const g = makeGame({ seed: 4, storage: { 'parcelpanic.seen': '["explosive"]' } });
  g.api.start();
  onClaw(g, 'explosive', true);
  g.step(1 / 60);
  assert.ok(!g.G.hint || !/TNT/.test(g.G.hint.txt));
});

test('teaching waits for a free hint slot instead of hiding a synergy hint', () => {
  const g = makeGame({ seed: 4 });
  g.api.start();
  onClaw(g, 'balloon');
  g.G.hint = { txt: 'DEFUSER! DROP IT ON ICE', col: '#fff', t: 0.5, max: 0.5 };
  g.step(1 / 60);
  assert.strictEqual(g.G.hint.txt, 'DEFUSER! DROP IT ON ICE');
  g.step(0.6);
  assert.ok(g.G.hint && /BALLOON/.test(g.G.hint.txt), 'taught after: ' + (g.G.hint && g.G.hint.txt));
});

test('a synergy hint does not cut a fresh lesson; a cut lesson is not marked seen', () => {
  const g = makeGame({ seed: 4 });
  g.api.start();
  // pair of standards on top + ice cream on the claw: the synergy hint wants the slot
  g.G.stack = [0, 1, 2].map(() => ({ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }));
  onClaw(g, 'icecream');
  g.step(1 / 60);
  assert.ok(/ICE CREAM: DROP ON A PAIR/.test(g.G.hint.txt));
  g.step(1.0);
  assert.ok(/ICE CREAM: DROP ON A PAIR/.test(g.G.hint.txt), 'lesson kept, got ' + g.G.hint.txt);
  // something else replaces it early anyway: it must not count as seen
  const g2 = makeGame({ seed: 5 });
  g2.api.start(); onClaw(g2, 'balloon'); g2.step(0.5);
  g2.G.hint = { txt: 'OTHER', col: '#fff', t: 3, max: 3 };
  g2.step(3.5);
  assert.ok(!g2.T.SEEN.has('balloon'), 'cut lesson not seen');
});

test('every special type has its own line, 25 characters max; standard has none', () => {
  const g = makeGame({ seed: 1 });
  for (const t of Object.keys(LINES)) {
    g.api.start(); onClaw(g, t); g.step(1 / 60);
    assert.ok(g.G.hint && LINES[t].test(g.G.hint.txt), t + ': ' + (g.G.hint && g.G.hint.txt));
    assert.ok(g.G.hint.txt.length <= 25, 'too long: ' + g.G.hint.txt);
    g.step(2);
  }
  const seen = JSON.parse(g.store.get('parcelpanic.seen'));
  for (const t of Object.keys(LINES)) assert.ok(seen.includes(t), t);
  assert.ok(!seen.includes('standard'));
});

function press(g, x1, y1, ms) {
  g.pointer('pointerdown', 200, 300); g.advanceClock(ms);
  g.pointer('pointermove', x1, y1); g.pointer('pointerup', x1, y1);
}
test('a slow tap (500 ms) still drops; a resting thumb (700 ms) does not', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); onClaw(g, 'standard');
  press(g, 200, 300, 500);
  assert.strictEqual(g.G.parcel, null);
  onClaw(g, 'standard');
  press(g, 200, 300, 700);
  assert.ok(g.G.parcel);
});
test('sideways boundary: 15 px release drops; a quick 18 px wobble stays a tap; a held 18 px drag leans', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); onClaw(g, 'standard');
  press(g, 215, 300, 120);
  assert.strictEqual(g.G.parcel, null);
  onClaw(g, 'standard');
  press(g, 218, 300, 120); // quick jitter is a tap, not a silent lean
  assert.strictEqual(g.G.parcel, null);
  onClaw(g, 'standard');
  press(g, 218, 300, 320); // held past the jitter window: a real lean, no drop
  assert.ok(g.G.parcel);
});
test('lean starts from zero past the dead zone (no jump)', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); onClaw(g, 'standard');
  g.pointer('pointerdown', 200, 300); g.pointer('pointermove', 218, 300);
  g.step(1 / 60);
  assert.ok(g.G.leanIn > 0 && g.G.leanIn < 0.05, 'lean ' + g.G.leanIn);
});
test('a wobbly tap (15 px sideways, 10 px down) still drops', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); onClaw(g, 'standard');
  press(g, 215, 310, 150);
  assert.strictEqual(g.G.parcel, null);
});
test('a real sideways drag (40 px) leans and does not drop', () => {
  const g = makeGame({ seed: 2 }); g.api.start(); onClaw(g, 'standard');
  g.pointer('pointerdown', 200, 300); g.pointer('pointermove', 240, 302);
  g.step(1 / 60);
  assert.ok(g.G.leanIn > 0);
  g.pointer('pointerup', 240, 302);
  assert.ok(g.G.parcel);
});

test('one name: page title, logo, README, package and best-score key', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  assert.ok(/<title>Parcel Panic<\/title>/.test(html));
  const logo = html.match(/<img class="logo" src="([^"]+)" alt="Parcel Panic"/);
  assert.ok(logo && fs.existsSync(path.join(ROOT, 'src', logo[1])), 'accessible logo shipped with the game');
  assert.ok(!/TOWER|Tower Run/.test(html));
  assert.ok(/^# Parcel Panic/.test(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).name, 'parcel-panic');
  const g = makeGame({ seed: 1, storage: { 'towerrun.best': '777' } });
  assert.strictEqual(g.G.best, 777, 'old best score is kept');
  g.api.start(); g.T.gameOver('TEST');
  assert.strictEqual(g.store.get('parcelpanic.best'), '777');
});

test('title screen teaches the toss gesture', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  const title = html.slice(html.indexOf('id="titleOverlay"'), html.indexOf('id="overOverlay"'));
  assert.match(title, /swipe (↓|&darr;).*toss/i);
});

test('a lesson cut by the end of the run is not marked seen', () => {
  const g = makeGame({ seed: 6 });
  g.api.start(); onClaw(g, 'explosive'); g.step(0.3);
  g.T.gameOver('TEST');
  g.step(2);
  assert.ok(!g.T.SEEN.has('explosive'));
});

console.log(pass + ' passed');
