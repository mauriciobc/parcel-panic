/* Loop 6: customer requests. Each stop asks one simple thing ("8+ crates",
 * "2 fragile intact", "no TNT"...). Meeting it is ×1.5 on that delivery.
 * Kinds unlock with the stops and numbers grow; the chip under the sign
 * shows what is asked and where you stand. */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
function crate(type, extra) { return Object.assign({ type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra || {}); }
const calm = g => () => { g.G.noHoles = true; g.G.holeWarn = 0; };
/* req: the request every stop asks while the test runs */
function setup(types, req, seed) {
  const g = makeGame({ seed: seed || 5 }); g.api.start(); g.step(0.5);
  if (req) { g.sandbox.makeRequest = () => Object.assign({}, req); g.G.route.request = g.sandbox.makeRequest(); }
  if (types) g.G.stack = types.map(t => typeof t === 'string' ? crate(t) : t);
  g.G.angle = 0; g.G.omega = 0; g.G.noHoles = true; g.G.holeWarn = 0;
  g.G.rival.count = 1000; // keep the +200 pass bonus out of the numbers
  g.G.parcel = null; g.G.incoming = 9;
  return g;
}
function untilPhase(g, ph, max) {
  let t = 0;
  while (g.G.route.phase !== ph && t < (max || 15)) { g.step(1 / 30, calm(g)); g.G.incoming = 9; t += 1 / 30; }
  return g.G.route.phase === ph;
}
function toChoice(g) {
  g.G.route.legLeft = 0.01;
  assert.ok(untilPhase(g, 'choose', 5), 'reaches the choice, phase ' + g.G.route.phase);
}
function deliver(g) { // arrive, pick DELIVER, return what the delivery banked
  toChoice(g); g.step(0.3, calm(g));
  const b0 = g.G.bonus;
  g.T.chooseDelivery('deliver');
  assert.ok(untilPhase(g, 'done', 12), 'delivered, phase ' + g.G.route.phase);
  return g.G.bonus - b0;
}
const FIVE = ['standard', 'standard', 'fragile', 'standard', 'standard']; // sum 60, height ×1.0

test('kinds unlock with the stops; the same kind never comes twice in a row', () => {
  const g = setup();
  g.G.route.delivered = 10; // tier follows the stop
  const seen = {};
  for (let stop = 1; stop <= 6; stop++) {
    seen[stop] = new Set();
    let last = null;
    for (let i = 0; i < 300; i++) {
      const r = g.T.makeRequest(stop, last);
      if (stop > 1) assert.notStrictEqual(r.kind, last, 'no repeat at stop ' + stop);
      seen[stop].add(r.kind); last = r.kind;
    }
  }
  assert.deepStrictEqual([...seen[1]], ['crates']);
  assert.deepStrictEqual([...seen[2]].sort(), ['balloonPair', 'crates', 'fragile', 'iceTop', 'icecream', 'noBalloon']);
  assert.ok(seen[3].has('noTNT') && seen[3].has('fragileUnderTnt') && !seen[3].has('fewCracks'));
  assert.strictEqual(seen[4].size, 9, 'all nine kinds from stop 4 (three order asks since loop M6)');
  // and on the real route: each new leg asks something other than the last one
  let prev = g.G.route.request.kind;
  for (let i = 0; i < 30; i++) {
    g.G.route.stop = 1 + (i % 6);
    g.T.newLeg();
    assert.notStrictEqual(g.G.route.request.kind, prev);
    prev = g.G.route.request.kind;
  }
});

test('numbers follow your last tower: crates +15% +2 (10 to 40), fragile 13% (2 to 6), ice cream 25% + 1 (4 to 9; owner Dec 29: the crate queue now hands them all, owner Dec 30: ask one more); MAX 2 CRACKED', () => {
  const g = setup();
  g.G.route.delivered = 10; // tier follows the stop
  const n = (kind, stop) => {
    for (let i = 0; i < 400; i++) { const r = g.T.makeRequest(stop, null); if (r.kind === kind) return r.n; }
    throw new Error(kind + ' never picked at stop ' + stop);
  };
  assert.strictEqual(n('crates', 1), 10, 'no tower delivered yet: 7 × 1.15 + 2');
  g.G.route.lastTower = 23; assert.strictEqual(n('crates', 3), 28, 'last tower 23 → 26 + 2');
  g.G.route.lastTower = 4; assert.strictEqual(n('crates', 3), 10, 'never under 10');
  g.G.route.lastTower = 60; assert.strictEqual(n('crates', 3), 40, 'never over 40');
  const at = (kind, towers) => towers.map(t => { g.G.route.lastTower = t; return n(kind, 4); });
  assert.deepStrictEqual(at('fragile', [0, 15, 23, 31, 38, 60]), [2, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(at('icecream', [0, 15, 23, 31, 38, 60]), [4, 5, 7, 9, 9, 9]);
  // a carried tower is a head start: the ask is the carried crates plus 60% of a normal tower (loop 7a)
  g.G.route.lastTower = 10; g.G.stack = Array(20).fill(0).map(() => crate('standard'));
  assert.strictEqual(n('crates', 3), 14, 'not carrying: the leftover crates do not set the bar');
  g.G.route.carry = 1;
  assert.strictEqual(n('crates', 3), 32, 'carrying 20, last tower 10 → base 26 → 30 + 2');
  assert.strictEqual(n('fragile', 4), 3, 'base 26 × 13%');
  g.G.route.carry = 0;
  assert.strictEqual(n('fewCracks', 6), 2);
  assert.strictEqual(n('noTNT', 9), 0);
});

test('requestStatus counts what each kind asks for; cracked crates do not count as intact', () => {
  const g = setup(['standard', 'fragile', crate('fragile', { cracked: true }), 'icecream', 'balloon', 'explosive']);
  const s = req => JSON.parse(JSON.stringify(g.T.requestStatus(req))); // the game's objects live in another realm
  assert.deepStrictEqual(s({ kind: 'crates', n: 6 }), { have: 6, need: 6, met: true, none: false });
  assert.strictEqual(s({ kind: 'crates', n: 7 }).met, false);
  assert.strictEqual(s({ kind: 'fragile', n: 1 }).have, 1, 'the cracked fragile does not count');
  assert.strictEqual(s({ kind: 'fragile', n: 2 }).met, false);
  assert.strictEqual(s({ kind: 'icecream', n: 1 }).met, true);
  assert.strictEqual(s({ kind: 'noBalloon', n: 0 }).met, false);
  assert.strictEqual(s({ kind: 'noTNT', n: 0 }).have, 1);
  assert.strictEqual(s({ kind: 'fewCracks', n: 0 }).met, false);
  assert.strictEqual(s({ kind: 'fewCracks', n: 1 }).met, true, 'one crack is within MAX 1');
  g.G.stack = ['standard', 'standard'].map(t => crate(t));
  for (const k of ['noBalloon', 'noTNT', 'fewCracks']) assert.ok(s({ kind: k, n: 0 }).met && s({ kind: k, n: 0 }).none, k);
  g.G.stack[0].cracked = true;
  g.G.stack[1].cracked = true;
  assert.strictEqual(s({ kind: 'fewCracks', n: 1 }).met, false, 'two cracks break MAX 1 CRACKED');
  assert.strictEqual(s({ kind: 'fewCracks', n: 2 }).met, true);
  g.G.stack = [crate('icecream', { cracked: true })];
  assert.strictEqual(s({ kind: 'icecream', n: 1 }).met, false, 'cracked ice cream is not intact');
});

test('a met request pays ×1.5 on that delivery and says so', () => {
  const g = setup(FIVE, { kind: 'crates', n: 5 });
  assert.strictEqual(deliver(g), 90, '60 × 1.5');
  assert.ok(g.popups().includes('DELIVERED +90'), g.popups().join('|'));
  assert.ok(g.popups().includes('REQUEST MET × 1.5'), g.popups().join('|'));
  const st = g.api.state().route;
  assert.strictEqual(st.requestsMet, 1); assert.strictEqual(st.metStreak, 1); assert.strictEqual(st.lastMet, true);
});

test('a missed request pays the plain count and says it was missed', () => {
  const g = setup(FIVE, { kind: 'crates', n: 6 });
  assert.strictEqual(deliver(g), 60);
  assert.ok(g.popups().includes('REQUEST MISSED'), g.popups().join('|'));
  assert.ok(!g.popups().some(p => /REQUEST MET/.test(p)));
  const st = g.api.state().route;
  assert.strictEqual(st.requestsMet, 0); assert.strictEqual(st.lastMet, false);
});

test('the request is judged on what is delivered: no TNT met, then missed when a TNT is on the tower', () => {
  let g = setup(FIVE, { kind: 'noTNT', n: 0 });
  assert.strictEqual(deliver(g), 120, '60 × 2: a "no X" customer pays ×2');
  assert.ok(g.popups().includes('REQUEST MET × 2'), g.popups().join('|'));
  g = setup(FIVE.concat(['explosive']), { kind: 'noTNT', n: 0 });
  assert.strictEqual(deliver(g), Math.round(110 * 1.1), '(60 + 50) × 1.1 height for 6 crates, no request bonus');
});

test('request stacks with height and carry, and CARRY BONUS shows only what carrying added', () => {
  const g = setup(Array(10).fill('standard'), { kind: 'crates', n: 10 }); // sum 100, height ×1.5
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  // 10 crates × 15 = 150, × 1.5 height × 1.5 request
  assert.strictEqual(deliver(g), Math.round(150 * 1.5 * 1.5));
  const extra = Math.round(150 * 1.5 * 1.5) - Math.round(100 * 1.5 * 1.5);
  assert.ok(g.popups().includes('CARRY BONUS +' + extra), g.popups().join('|'));
  assert.ok(g.popups().includes('REQUEST MET × 1.5'));
});

test('a carried tower is judged by the request where it is delivered, not where it was carried from', () => {
  const asks = [{ kind: 'crates', n: 5 }, { kind: 'noBalloon', n: 0 }];
  const g = setup(FIVE.concat(['balloon'])); // sum 90
  let i = 0; g.sandbox.makeRequest = () => Object.assign({}, asks[Math.min(i++, 1)]);
  g.G.route.request = g.sandbox.makeRequest();
  toChoice(g);
  assert.ok(g.api.state().route.request.met, 'stop 1 is met (5+ crates)');
  g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  assert.strictEqual(g.G.route.request.kind, 'noBalloon', 'the next stop asks something new');
  // 6 crates × 1.5 carry × 1.1 height, request missed (a balloon on board)
  const got = deliver(g);
  assert.strictEqual(got, Math.round((15 * 4 + 30 + 45) * 1.1));
  assert.ok(g.popups().includes('REQUEST MISSED'));
});

test('the DELIVER button shows the request bonus: preview equals payout, met or not', () => {
  for (const req of [{ kind: 'crates', n: 5 }, { kind: 'crates', n: 9 }, { kind: 'icecream', n: 1 }]) {
    const types = ['standard', 'icecream', crate('icecream', { cracked: true }), 'fragile', 'balloon', 'standard', 'standard', 'standard'];
    const g = setup(types, req);
    toChoice(g); g.step(0.3, calm(g));
    const shown = g.api.state().route.deliverValue;
    const b0 = g.G.bonus;
    g.T.chooseDelivery('deliver');
    assert.ok(untilPhase(g, 'done', 12));
    assert.strictEqual(g.G.bonus - b0, shown, req.kind + ' ' + req.n);
  }
});

test('the chip under the sign draws the request with progress, then a check when met', () => {
  const g = setup(['standard', 'standard', 'standard'], { kind: 'crates', n: 5 });
  let t = g.drawn();
  assert.ok(t.includes('×1.5'));
  assert.ok(t.includes('5+ CRATES · 3/5'), t.join('|'));
  g.G.stack.push(crate('standard'), crate('standard'));
  t = g.drawn();
  assert.ok(t.includes('5+ CRATES · ✓'), t.join('|'));
  g.G.route.request = { kind: 'noTNT', n: 0 };
  assert.ok(g.drawn().includes('×2'));
  g.G.stack.push(crate('explosive'));
  assert.ok(g.drawn().includes('NO TNT · ✗ 1'));
  g.G.route.request = { kind: 'fragile', n: 2 };
  assert.ok(g.drawn().includes('2 FRAGILE INTACT · 0/2'));
});

function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
test('the request chip fits the screen and clears the sign, NEXT and the ring, from 320 to 520 px', () => {
  const g = setup();
  // the longest labels the game makes (at the 8 px per char the harness measures)
  const longest = ['8 ICE CREAM INTACT · 7/8', 'MAX 2 CRACKED · ✗ 12', '40+ CRATES · 39/40'];
  for (const vw of [320, 360, 390, 430, 520]) {
    for (const s of longest) {
      const tw = s.length * 8;
      const L = g.T.hudLayout(vw, 160, tw);
      assert.ok(!overlap(L.req, L.sign), 'sign at ' + vw);
      assert.ok(!overlap(L.req, L.next), 'NEXT at ' + vw);
      assert.ok(!overlap(L.req, L.ring), 'ring at ' + vw);
      assert.ok(L.req.x >= 12 && L.req.x + L.req.w <= vw - 12, 'on screen at ' + vw);
      assert.ok(L.req.y >= L.sign.y + L.sign.h, 'under the sign');
      assert.ok(tw <= L.reqMax, s + ' fits at ' + vw + ' (' + tw + ' > ' + L.reqMax + ')');
    }
  }
});

test('banners leave the drone clear and fit between the bike and bottom controls', () => {
  const g = setup();
  for (const hint of [true, false]) {
    const B = g.T.bannerYs(hint);
    assert.ok(B.feed - 15 > 690, 'clear of the rear wheel');
    assert.ok(B.hint + 13 < g.T.VH - 56, 'clear of the badge and toss control');
    if (hint) assert.ok(B.hint - 13 > B.feed + 15, 'separate rows');
  }
});

test('the banners and PASS! are drawn where the layout says', () => {
  const g = setup();
  g.T.showFeed('FEED X', '#fff', 2); g.T.showHint('HINT Y', '#fff', 2);
  const B = g.T.bannerYs(true);
  const at = g.drawnAt(() => g.T.drawBanners());
  assert.strictEqual(at.find(t => t.s === 'FEED X').ty, B.feed);
  assert.strictEqual(at.find(t => t.s === 'HINT Y').ty, B.hint);
  g.G.passFlash = 1;
  const pass = g.drawnAt(() => g.T.drawRoute()).find(t => t.s === 'PASS!');
  assert.ok(pass, 'PASS! drawn'); assert.strictEqual(pass.y, g.T.GAUGE.y - 14);
});

test('the buttons say what their numbers include: DELIVER marks a met request, CONTINUE warns of a new one', () => {
  const g = setup(FIVE, { kind: 'crates', n: 5 });
  toChoice(g);
  let t = g.drawn(), st = g.api.state().route;
  assert.ok(t.includes('5 CRATES · REQ ✓'), t.join('|'));
  assert.ok(t.includes('×1.5 → +' + st.continueValue + ' · NEW REQ'), t.join('|'));
  // CONTINUE leaves the next request out: same crates × 1.5, no request bonus
  assert.strictEqual(st.continueValue, 4 * 15 + 30);
  assert.strictEqual(st.deliverValue, 90, 'DELIVER has the request ×1.5 in it');
  g.G.route.request = { kind: 'crates', n: 9 };
  t = g.drawn();
  assert.ok(t.includes('5 CRATES') && !t.some(x => /REQ ✓/.test(x)), 'no mark when missed');
});

test('a new request pops the chip, at every new leg, and the pop fades', () => {
  const g = setup(FIVE, { kind: 'crates', n: 5 });
  g.step(1.5, calm(g));
  assert.strictEqual(g.G.route.reqPulse, 0, 'faded after 1.2 s');
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  assert.strictEqual(g.G.route.reqPulse, 1, 'continue brings a new ask');
  g.step(0.6, calm(g));
  assert.ok(g.G.route.reqPulse > 0.4 && g.G.route.reqPulse < 0.6, 'fades ' + g.G.route.reqPulse);
});

test('a carried tower never gets a "no X" ask it already breaks', () => {
  const cr = () => crate('standard', { cracked: true });
  const g = setup([cr(), cr(), cr(), 'balloon', 'fragile', 'explosive', 'standard']); // 3 cracks: past MAX 2
  g.G.route.delivered = 10; // tier follows the stop
  for (let i = 0; i < 300; i++) {
    const k = g.T.makeRequest(6, null).kind;
    assert.ok(!['noBalloon', 'noTNT', 'fewCracks', 'fragileUnderTnt'].includes(k), k);
  }
  g.G.stack = ['standard', 'standard'].map(t => crate(t));
  const kinds = new Set(); for (let i = 0; i < 300; i++) kinds.add(g.T.makeRequest(6, null).kind);
  assert.strictEqual(kinds.size, 9, 'a clean tower can get any kind');
});

test('NO TNT means no TNT crate at all: a cracked (dud) or defused TNT still breaks it', () => {
  const g = setup(['standard', crate('explosive', { cracked: true })]);
  assert.strictEqual(g.T.requestStatus({ kind: 'noTNT', n: 0 }).met, false, 'dud');
  g.G.stack = [crate('standard'), crate('explosive', { defused: true })];
  assert.strictEqual(g.T.requestStatus({ kind: 'noTNT', n: 0 }).met, false, 'defused');
});

test('streak and count: met, met, missed resets the streak; a failed delivery resets it too', () => {
  const g = setup(FIVE, { kind: 'crates', n: 5 });
  deliver(g); assert.ok(untilPhase(g, 'ride', 5));
  g.G.stack = FIVE.map(t => crate(t));
  deliver(g);
  let st = g.api.state().route;
  assert.strictEqual(st.metStreak, 2); assert.strictEqual(st.requestsMet, 2);
  assert.ok(untilPhase(g, 'ride', 5));
  g.G.stack = FIVE.map(t => crate(t));
  g.G.route.request = { kind: 'crates', n: 9 };
  deliver(g);
  st = g.api.state().route;
  assert.strictEqual(st.metStreak, 0, 'a miss breaks the streak'); assert.strictEqual(st.requestsMet, 2);
  assert.ok(untilPhase(g, 'ride', 5));
  g.G.stack = FIVE.map(t => crate(t));
  deliver(g); assert.strictEqual(g.api.state().route.metStreak, 1);
  assert.ok(untilPhase(g, 'ride', 5));
  g.G.route.failed = false;
  g.T.failDelivery('test');
  assert.strictEqual(g.api.state().route.metStreak, 0, 'a failed delivery breaks the streak');
  assert.strictEqual(g.api.state().route.requestsMet, 3, 'the count stays');
});

test('carrying past a stop neither adds to nor breaks the streak', () => {
  const g = setup(FIVE, { kind: 'crates', n: 5 });
  deliver(g); assert.ok(untilPhase(g, 'ride', 5));
  g.G.stack = FIVE.map(t => crate(t));
  assert.strictEqual(g.G.route.metStreak, 1);
  toChoice(g); g.step(0.3, calm(g)); g.T.chooseDelivery('continue');
  assert.strictEqual(g.G.route.metStreak, 1, 'unchanged by the carry');
  deliver(g);
  assert.strictEqual(g.G.route.metStreak, 2);
  assert.strictEqual(g.G.route.requestsMet, 2);
});

test('api.state() exposes the request with its label and progress', () => {
  const g = setup(['fragile', 'standard'], { kind: 'fragile', n: 2 });
  const r = g.api.state().route.request;
  assert.deepStrictEqual(
    { label: r.label, kind: r.kind, n: r.n, have: r.have, need: r.need, met: r.met, none: r.none },
    { label: '2 FRAGILE INTACT', kind: 'fragile', n: 2, have: 1, need: 2, met: false, none: false });
});

test('a new run starts with a stop-1 request and clean counters', () => {
  const g = setup();
  g.G.route.requestsMet = 4; g.G.route.metStreak = 3;
  g.api.start(); g.step(0.2);
  const st = g.api.state().route;
  assert.ok(['crates', 'fragile'].includes(st.request.kind), st.request.kind);
  assert.strictEqual(st.requestsMet, 0); assert.strictEqual(st.metStreak, 0);
});

console.log(pass + ' passed');
