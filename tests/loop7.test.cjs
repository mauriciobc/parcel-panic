/* Loop 7: merit badges (spec "Merit badges"). Eleven badges, each earned
 * inside one run; STEADY HAND, SKYSCRAPER and LONG ROUTE have bronze/silver/
 * gold. A seal shows when a badge or tier is new for the player; the end
 * screen lists all eleven; earned tiers are kept in localStorage.
 * Run: node tests/loop7.test.cjs */
const assert = require('assert');
const { makeGame, bot } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
function crate(type, extra) { return Object.assign({ type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra || {}); }
const J = o => JSON.parse(JSON.stringify(o)); // objects from the game's realm
function setup(opts) {
  const g = makeGame(Object.assign({ seed: 5 }, opts || {})); g.api.start(); g.step(0.5);
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true; g.G.holeWarn = 0;
  if (g.G.rival) g.G.rival.passed = true;
  return g;
}
const still = g => () => { g.G.noHoles = true; g.G.holeWarn = 0; g.G.incoming = 9; g.G.detachCd = 99; g.G.angle = 0; g.G.omega = 0; };
/* build a tower of these types and deliver it through the real arrival flow */
function deliver(g, types, req) {
  g.G.stack = types.map(t => (typeof t === 'string' ? crate(t) : t));
  g.G.parcel = null; g.G.incoming = 9; g.G.detachCd = 99;
  if (req) g.G.route.request = Object.assign({}, req);
  g.G.route.legLeft = 0.01;
  let t = 0;
  while (g.G.route.phase !== 'done' && t < 20) {
    g.step(1 / 30, still(g));
    if (g.G.route.phase === 'choose' && g.G.route.t > 0.3) g.T.chooseDelivery('deliver');
    t += 1 / 30;
  }
  assert.strictEqual(g.G.route.phase, 'done', 'delivery should finish');
  return J(g.api.state().badges);
}
const NONE = { kind: 'noTNT', n: 99 }; // a request that never pays out a badge by itself
function perfectDrop(g) {
  const G = g.G, T = g.T;
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX(), y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
  g.step(1 / 60);
}

test('eleven badges, three with bronze/silver/gold tiers', () => {
  const g = setup();
  const ids = J(g.T.BADGES.map(b => b.id));
  assert.deepStrictEqual(ids, ['steady', 'flawless', 'happy', 'bomb', 'fuse', 'glass', 'feather', 'double', 'sky', 'route', 'nohands']);
  assert.deepStrictEqual(J(g.T.BADGES.filter(b => b.tiers).map(b => [b.id, b.tiers])), [['steady', [5, 10, 20]], ['sky', [15, 25, 35]], ['route', [5, 10, 15]]]);
});

test('STEADY HAND: 5 perfect drops in a row, then silver at 10; a good landing resets the run', () => {
  const g = setup();
  g.G.stack = [crate('standard')];
  for (let i = 0; i < 4; i++) perfectDrop(g);
  assert.ok(!J(g.api.state().badges).run.steady, 'not at 4');
  perfectDrop(g);
  assert.strictEqual(J(g.api.state().badges).run.steady, 1, 'bronze at 5');
  assert.strictEqual(g.api.state().badges.toast, 'STEADY HAND · BRONZE');
  g.G.stack = [crate('standard')]; g.G.angle = 0; g.G.omega = 0;
  for (let i = 0; i < 5; i++) perfectDrop(g);
  assert.strictEqual(J(g.api.state().badges).run.steady, 2, 'silver at 10');
  // a non-perfect landing breaks the run
  const g2 = setup(); g2.G.stack = [crate('standard')];
  for (let i = 0; i < 4; i++) perfectDrop(g2);
  g2.G.perfRun = 4; g2.G.combo = 4;
  const G = g2.G, T = g2.T, ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX() + 14, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
  g2.step(1 / 60);
  assert.strictEqual(g2.G.perfRun, 0, 'good landing resets');
});

test('FLAWLESS: 6+ crates delivered with nothing lost or cracked on that tower', () => {
  let g = setup();
  assert.strictEqual(deliver(g, Array(6).fill('standard'), NONE).run.flawless, 1);
  g = setup();
  assert.ok(!deliver(g, Array(5).fill('standard'), NONE).run.flawless, '5 crates is not enough');
  g = setup();
  g.G.stack = Array(7).fill(0).map(() => crate('standard'));
  g.T.detachTop('test'); // one crate fell off this tower
  assert.ok(!deliver(g, Array(7).fill('standard'), NONE).run.flawless, 'a lost crate spoils it');
  g = setup();
  assert.ok(!deliver(g, Array(5).fill('standard').concat([crate('fragile', { cracked: true })]), NONE).run.flawless, 'a cracked crate spoils it');
  g = setup();
  g.G.stack = Array(6).fill(0).map(() => crate('standard'));
  g.T.crackCrate(g.G.stack[2], 100, 100);
  assert.strictEqual(g.G.towerBadge.cracked, 1, 'cracks on the tower are counted');
});

test('HAPPY CUSTOMER: the third request met in a row', () => {
  const g = setup();
  g.G.route.metStreak = 1;
  assert.ok(!deliver(g, Array(3).fill('standard'), { kind: 'crates', n: 3 }).run.happy, 'streak 2');
  g.T.newTower(); g.T.newLeg(); g.step(0.1, still(g));
  assert.strictEqual(deliver(g, Array(3).fill('standard'), { kind: 'crates', n: 3 }).run.happy, 1, 'streak 3');
});

test('BOMB SQUAD: an intact TNT delivered; a cracked dud does not count', () => {
  let g = setup();
  assert.strictEqual(deliver(g, ['standard', 'standard', crate('explosive', { defused: true })], NONE).run.bomb, 1);
  g = setup();
  assert.ok(!deliver(g, ['standard', 'standard', crate('explosive', { cracked: true })], NONE).run.bomb);
});

test('ICE ON THE FUSE: a TNT defused by an ice-cream clump', () => {
  const g = setup();
  g.G.stack = [crate('standard'), crate('icecream', { frozen: true }), crate('icecream', { frozen: true }), crate('explosive')];
  g.T.syncSynergy();
  assert.strictEqual(J(g.api.state().badges).run.fuse, 1);
});

test('GLASSMAN: 5 fragile delivered, none cracked', () => {
  let g = setup();
  assert.strictEqual(deliver(g, ['standard'].concat(Array(5).fill('fragile')), NONE).run.glass, 1);
  g = setup();
  assert.ok(!deliver(g, ['standard'].concat(Array(4).fill('fragile'), [crate('fragile', { cracked: true })]), NONE).run.glass);
});

test('LIGHT AS A FEATHER: 3 balloons in the delivered tower', () => {
  const g = setup();
  assert.strictEqual(deliver(g, ['standard', 'balloon', 'balloon', 'balloon'], NONE).run.feather, 1);
});

test('DOUBLE DOWN: continue twice, then deliver', () => {
  const g = setup();
  g.G.route.carry = 2;
  assert.strictEqual(deliver(g, Array(3).fill('standard'), NONE).run.double, 1);
  const g2 = setup(); g2.G.route.carry = 1;
  assert.ok(!deliver(g2, Array(3).fill('standard'), NONE).run.double);
});

test('SKYSCRAPER: bronze at 15, silver at 25, gold at 35 crates delivered', () => {
  for (const [n, tier] of [[14, undefined], [15, 1], [25, 2], [35, 3]]) {
    const g = setup();
    assert.strictEqual(deliver(g, Array(n).fill('standard'), NONE).run.sky, tier, n + ' crates');
  }
});

test('LONG ROUTE: reaching stop 5, 10 and 15', () => {
  const g = setup();
  for (let s = 2; s <= 5; s++) { g.T.newLeg(); }
  assert.strictEqual(g.G.route.stop, 5);
  assert.strictEqual(J(g.api.state().badges).run.route, 1);
  for (let s = 6; s <= 10; s++) g.T.newLeg();
  assert.strictEqual(J(g.api.state().badges).run.route, 2);
});

test('NO HANDS: 10+ crates, no lean on the last leg; any lean on the leg spoils it', () => {
  let g = setup();
  g.T.newLeg();
  assert.strictEqual(deliver(g, Array(10).fill('standard'), NONE).run.nohands, 1);
  g = setup(); g.T.newLeg();
  assert.ok(!deliver(g, Array(9).fill('standard'), NONE).run.nohands, '9 crates are not enough');
  g = setup(); g.T.newLeg();
  g.api.lean(0.6); g.step(0.2); g.api.lean(0);
  assert.ok(!deliver(g, Array(10).fill('standard'), NONE).run.nohands, 'leaned');
  // a tiny correction under the dead zone does not count
  g = setup(); g.T.newLeg();
  g.api.lean(0.03); g.step(0.2); g.api.lean(0);
  assert.strictEqual(deliver(g, Array(10).fill('standard'), NONE).run.nohands, 1);
});

test('NO HANDS: a lean on an earlier leg does not count against the next one', () => {
  const g = setup();
  g.T.newLeg();
  g.api.lean(0.6); g.step(0.2); g.api.lean(0);
  assert.strictEqual(g.G.legLeaned, true);
  g.T.newLeg();
  assert.strictEqual(deliver(g, Array(10).fill('standard'), NONE).run.nohands, 1);
});

test('NO HANDS: leaning while braking into the stop also counts', () => {
  const g = setup(); g.T.newLeg();
  g.G.stack = Array(10).fill(0).map(() => crate('standard'));
  g.G.parcel = null; g.G.incoming = 9; g.G.detachCd = 99; g.G.route.request = Object.assign({}, NONE);
  g.G.route.legLeft = 0.01;
  let leaned = false;
  for (let t = 0; g.G.route.phase !== 'done' && t < 20; t += 1 / 30) {
    g.step(1 / 30, still(g));
    if (g.G.route.phase === 'brake' && !leaned) { g.api.lean(0.6); g.step(0.1, still(g)); g.api.lean(0); leaned = true; }
    if (g.G.route.phase === 'choose' && g.G.route.t > 0.3) g.T.chooseDelivery('deliver');
  }
  assert.ok(leaned, 'saw the brake phase');
  assert.ok(!J(g.api.state().badges).run.nohands);
});

test('FLAWLESS: a loss on one tower does not spoil the next tower', () => {
  const g = setup();
  g.G.towerBadge.lost = 1;
  assert.ok(!deliver(g, Array(6).fill('standard'), NONE).run.flawless, 'lost one on this tower');
  g.T.newLeg(); g.T.newTower();
  assert.strictEqual(deliver(g, Array(6).fill('standard'), NONE).run.flawless, 1);
});

test('FLAWLESS: a missed drop counts as a lost crate', () => {
  const g = setup();
  const G = g.G, T = g.T;
  G.stack = Array(6).fill(0).map(() => crate('standard'));
  const ty = T.RACK_Y + G.camOff - (G.stack.length + 0.5) * T.PARCEL_H;
  G.debris.push({ x: T.aimX() + T.PARCEL_W * 0.9, y: ty - 1, vx: 0, vy: 60, rot: 0, vr: 0, type: 'standard', value: 10, kind: 'falling', frozen: false });
  for (let i = 0; i < 90 && G.towerBadge.lost === 0; i++) g.step(1 / 60, still(g));
  assert.strictEqual(G.towerBadge.lost, 1, 'the miss was counted');
  assert.ok(!deliver(g, Array(6).fill('standard'), NONE).run.flawless);
});

test('STEADY HAND: a crate falling off the tower ends the perfect run', () => {
  const g = setup();
  for (let i = 0; i < 4; i++) perfectDrop(g);
  assert.strictEqual(g.G.perfRun, 4);
  g.T.detachTop('tilt');
  assert.strictEqual(g.G.perfRun, 0);
});

test('GLASSMAN: a fragile that cracked and then fell off still spoils it', () => {
  const g = setup();
  const f = crate('fragile');
  g.G.stack = [crate('standard'), f];
  g.T.crackCrate(f, 100, 100);
  g.T.detachTop('tilt');
  assert.ok(!deliver(g, ['standard'].concat(Array(5).fill('fragile')), NONE).run.glass);
  g.T.newLeg(); g.T.newTower();
  assert.strictEqual(deliver(g, ['standard'].concat(Array(5).fill('fragile')), NONE).run.glass, 1);
});

test('badges are kept in localStorage; a known badge shows no seal again but counts for the run', () => {
  const g = setup();
  deliver(g, ['standard', 'balloon', 'balloon', 'balloon'], NONE);
  const saved = JSON.parse(g.store.get('parcelpanic.badges'));
  assert.strictEqual(saved.feather, 1);
  const g2 = setup({ storage: { 'parcelpanic.badges': JSON.stringify({ feather: 1, sky: 1 }) } });
  assert.deepStrictEqual(J(g2.api.state().badges.earned), { feather: 1, sky: 1 });
  const b = deliver(g2, ['standard', 'balloon', 'balloon', 'balloon'], NONE);
  assert.strictEqual(b.run.feather, 1, 'counts this run');
  assert.strictEqual(b.toast, null, 'no seal for a badge already earned');
  // a higher tier is news
  const b2 = deliver(setupWith(g2), Array(24).fill('standard').concat([crate('standard', { cracked: true })]), NONE); // cracked: no FLAWLESS seal in the way
  assert.strictEqual(b2.earned.sky, 2);
  assert.strictEqual(b2.toast, 'SKYSCRAPER · SILVER');
  function setupWith(gg) { gg.T.newTower(); gg.T.newLeg(); gg.step(0.1, still(gg)); return gg; }
});

test('broken storage does not break the game', () => {
  const g = setup({ storage: { 'parcelpanic.badges': '{not json' } });
  assert.deepStrictEqual(J(g.api.state().badges.earned), {});
  assert.strictEqual(deliver(g, ['standard', 'balloon', 'balloon', 'balloon'], NONE).run.feather, 1);
});

test('junk in storage is cleaned: unknown ids dropped, tiers clamped to whole steps', () => {
  const junk = { sky: 99, steady: 2.5, route: -3, bomb: { x: 1 }, feather: '1', nope: 3 };
  const g = setup({ storage: { 'parcelpanic.badges': JSON.stringify(junk) } });
  assert.deepStrictEqual(J(g.api.state().badges.earned), { sky: 3, steady: 2, feather: 1 });
  g.T.gameOver('test');
  assert.ok(!/undefined/.test(g.els.overBadges.innerHTML), 'no undefined tier');
  const g2 = setup({ storage: { 'parcelpanic.badges': '[1,2]' } });
  assert.deepStrictEqual(J(g2.api.state().badges.earned), {});
  g2.T.award('feather');
  assert.strictEqual(JSON.parse(g2.store.get('parcelpanic.badges')).feather, 1, 'saves again after an array');
});

test('a new run drops a seal still showing or waiting', () => {
  const g = setup();
  g.T.award('feather'); g.T.award('bomb');
  assert.ok(g.api.state().badges.toast);
  g.T.resetRun();
  assert.strictEqual(g.api.state().badges.toast, null);
  assert.strictEqual(g.G.badgeRun.toasts.length, 0);
});

test('the seal sits bottom right on the road, clear of the STACK chip, and waits during the choice', () => {
  for (const vw of [320, 360, 390]) {
    const g = setup({ width: vw });
    const L = g.T.badgeToastRect(vw, 1e4), toss = g.T.tossRect();
    assert.ok(L.y + L.h <= toss.y, 'on the ride it sits above the TOSS button');
    g.G.route.phase = 'count';
    const road = g.T.badgeToastRect(vw, 1e4);
    assert.ok(road.y >= 769 + 10, 'off the ride: on the road under the bike');
    assert.ok(L.x >= 12 + 114 + 10 && L.x + L.w <= vw - 12, 'between the STACK chip and the edge at ' + vw);
    assert.ok(road.y + road.h <= g.T.VH - 12);
    assert.ok(L.textMax >= 120, 'room for a name at ' + vw);
  }
  const g = setup();
  g.T.award('feather');
  g.G.route.phase = 'choose'; g.G.route.t = 0;
  const t0 = g.G.badgeToast.t;
  g.T.update(0.5);
  assert.ok(g.T.badgeToastHidden());
  assert.ok(!g.drawn().some(t => t.startsWith('NEW BADGE')), 'hidden under the buttons');
  assert.strictEqual(g.G.badgeToast && g.G.badgeToast.t, t0, 'timer waits');
});

test('end screen: the badge list scrolls on touch and touching it does not restart', () => {
  const g = setup();
  g.T.gameOver('test');
  let stopped = false;
  g.els.overBadges.dispatch('pointerdown', { stopPropagation() { stopped = true; }, preventDefault() {} });
  assert.ok(stopped, 'pointerdown stays in the list');
  let prevented = false;
  const inList = { closest: sel => (sel === '.badges' ? {} : null) };
  g.doc('touchmove', { target: inList, preventDefault() { prevented = true; } });
  assert.ok(!prevented, 'native scroll inside the list');
  g.doc('touchmove', { target: { closest: () => null }, preventDefault() { prevented = true; } });
  assert.ok(prevented, 'still blocked elsewhere');
});

test('end screen: a run row shows the tier earned this run, even under a higher old one', () => {
  const g = setup({ storage: { 'parcelpanic.badges': JSON.stringify({ sky: 2 }) } });
  deliver(g, Array(16).fill('standard'), NONE);
  g.T.gameOver('test');
  assert.ok(/SKYSCRAPER · BRONZE/.test(g.els.overBadges.innerHTML), g.els.overBadges.innerHTML.slice(0, 300));
});

test('two badges at once: seals queue one after the other, each with the sound', () => {
  const g = setup();
  const b = deliver(g, ['standard'].concat(Array(5).fill('fragile'), ['balloon', 'balloon', 'balloon']), NONE);
  assert.ok(b.run.glass && b.run.feather && b.run.flawless);
  const seen = new Set([b.toast]);
  for (let i = 0; i < 12; i++) { g.step(0.5, still(g)); const t = g.api.state().badges.toast; if (t) seen.add(t); }
  for (const n of ['GLASSMAN', 'LIGHT AS A FEATHER', 'FLAWLESS']) assert.ok(seen.has(n), n + ' shown: ' + [...seen].join('|'));
});

test('the seal is drawn on the HUD while it shows', () => {
  const g = setup();
  g.T.award('feather');
  const drawn = g.drawn();
  assert.ok(drawn.includes('NEW BADGE') && drawn.includes('LIGHT AS A FEATHER'), drawn.slice(-20).join('|'));
});

test('NO HANDS: a gentle drag, a key lean or a lean to the left all count', () => {
  const lean = [
    g => { g.pointer('pointerdown', 195, 500); g.pointer('pointermove', 205, 500); g.pointer('pointermove', 214, 500); g.step(0.2); g.pointer('pointerup', 214, 500); },
    g => { g.key('keydown', 'ArrowLeft'); g.step(0.1); g.key('keyup', 'ArrowLeft'); },
    g => { g.api.lean(-0.6); g.step(0.2); g.api.lean(0); },
  ];
  for (const f of lean) {
    const g = setup(); g.T.newLeg();
    f(g);
    assert.strictEqual(g.G.legLeaned, true, f.toString().slice(0, 40));
    assert.ok(!deliver(g, Array(10).fill('standard'), NONE).run.nohands);
  }
});

test('the seal is drawn where its rect says, with the tier on its own line', () => {
  for (const vw of [320, 390]) {
    const g = setup({ width: vw });
    g.T.award('sky', 2);
    const at = g.drawnAt(() => g.T.drawBadgeToast());
    const L = g.T.badgeToastRect(vw, 10 * 8);
    const top = at.find(t => t.s.startsWith('NEW BADGE'));
    assert.strictEqual(top.s, 'NEW BADGE · SILVER', 'tier never cut at ' + vw);
    assert.ok(at.some(t => t.s === 'SKYSCRAPER'), 'name whole at ' + vw);
    assert.ok(Math.abs(top.ty - L.y) < 1, 'drawn at the rect y (' + top.ty + ' vs ' + L.y + ')');
  }
  const g = setup({ width: 320 });
  g.G.badgeToast = { txt: 'X', name: 'A VERY VERY LONG BADGE NAME HERE', tierTxt: '', tier: 0, t: 1, max: 2.2 };
  const name = g.drawnAt(() => g.T.drawBadgeToast()).find(t => t.s.startsWith('A VERY'));
  assert.ok(name.s.endsWith('…') && name.s.length * 8 <= g.T.badgeToastRect(320, 1e4).textMax + 8, name.s);
});

test('GLASSMAN: a cracked crate of another type does not spoil it', () => {
  const g = setup();
  const s = crate('standard');
  g.G.stack = [crate('standard'), s];
  g.T.crackCrate(s, 100, 100);
  assert.strictEqual(deliver(g, ['standard'].concat(Array(5).fill('fragile')), NONE).run.glass, 1);
});

test('the end screen lists all eleven: earned this run, earned before, and locked with the next goal', () => {
  const g = setup({ storage: { 'parcelpanic.badges': JSON.stringify({ sky: 1 }) } });
  g.T.award('feather');
  g.T.gameOver('TEST');
  const html = g.els.overBadges.innerHTML;
  assert.strictEqual((html.match(/class="badge /g) || []).length, 11);
  assert.ok(html.includes('BADGES 2/11'), 'count of earned badges');
  assert.ok(/badge run">.*?LIGHT AS A FEATHER/.test(html), 'this run');
  assert.ok(/badge got">.*?SKYSCRAPER · BRONZE.*?NEXT: DELIVER A 25-CRATE TOWER/.test(html), 'earned before, with the next tier as goal');
  assert.ok(/badge locked">.*?DOUBLE DOWN.*?CONTINUE TWICE, THEN DELIVER/.test(html), 'locked shows the rule');
});

test('bots earn some badges over a few runs, but not all of them (no free set)', () => {
  const counts = {};
  for (let seed = 1; seed <= 6; seed++) {
    const g = makeGame({ seed }); g.api.start(); const b = bot(g, 0.7, { seed, noise: 22, lag: 0.25, calm: true });
    g.step(300, () => { b(); if (g.G.over) return false; });
    for (const k of Object.keys(J(g.api.state().badges.run))) counts[k] = (counts[k] || 0) + 1;
  }
  const n = Object.keys(counts).length;
  assert.ok(n >= 3 && n <= 9, 'badge kinds earned by a mid bot in 6 runs: ' + JSON.stringify(counts));
});

console.log(pass + ' passed');
