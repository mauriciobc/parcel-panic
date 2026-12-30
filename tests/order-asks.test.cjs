/* Loop M6 (owner, Dec 30; pattern building): customers who ask for an order in
 * the tower, not a count. Run: node tests/order-asks.test.cjs */
const assert = require('assert');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const VAL = { standard: 10, fragile: 20, icecream: 15, balloon: 30, explosive: 50 };
const crate = (type, extra) => Object.assign({ type, value: VAL[type], offset: 0, frozen: false, squash: 0, bob: 0 }, extra);
function setup(list, lang) {
  const g = makeGame({ seed: 3, lang }); g.api.start(); g.step(0.5);
  g.G.stack = (list || []).map(t => typeof t === 'string' ? crate(t) : t);
  return g;
}
const st = (g, kind, n) => g.T.requestStatus({ kind, n: n === undefined ? (kind === 'iceTop' ? 1 : kind === 'balloonPair' ? 2 : 0) : n });

test('ICE CREAM ON TOP: met only while an intact ice cream is the top crate', () => {
  const g = setup(['standard', 'icecream', 'standard']);
  assert.strictEqual(st(g, 'iceTop').met, false, 'ice cream lower down');
  g.G.stack.push(crate('icecream'));
  assert.strictEqual(st(g, 'iceTop').met, true);
  g.G.stack.at(-1).cracked = true;
  assert.strictEqual(st(g, 'iceTop').met, false, 'a cracked one does not count');
});

test('TWO BALLOONS TOGETHER: two balloons side by side, anywhere', () => {
  const g = setup(['balloon', 'standard', 'balloon']);
  assert.strictEqual(st(g, 'balloonPair').met, false, 'split by a crate');
  g.G.stack.push(crate('balloon'));
  assert.strictEqual(st(g, 'balloonPair').met, true);
  assert.strictEqual(st(g, 'balloonPair').have, 2);
});

test('NO FRAGILE UNDER TNT: any fragile with a TNT anywhere above it breaks it', () => {
  const g = setup(['explosive', 'fragile', 'standard']);
  assert.strictEqual(st(g, 'fragileUnderTnt').met, true, 'TNT under the fragile is fine');
  g.G.stack.push(crate('standard'), crate('explosive'));
  const q = st(g, 'fragileUnderTnt');
  assert.strictEqual(q.met, false); assert.strictEqual(q.have, 1);
  assert.strictEqual(g.T.freeToss('explosive'), false, 'no free toss: holding back the TNT is your call');
});

test('order asks pay ×1.5 and unlock from stop 2 (ice cream, balloons) and 3 (fragile under TNT)', () => {
  const g = setup([]);
  for (const k of ['iceTop', 'balloonPair', 'fragileUnderTnt']) assert.strictEqual(g.T.reqBonus({ kind: k, n: 0 }), 1.5, k);
  g.G.route.delivered = 10;
  const kinds = stop => { const s = new Set(); for (let i = 0; i < 400; i++) s.add(g.T.makeRequest(stop, null).kind); return s; };
  const s2 = kinds(2), s3 = kinds(3);
  assert.ok(s2.has('iceTop') && s2.has('balloonPair') && !s2.has('fragileUnderTnt'));
  assert.ok(s3.has('fragileUnderTnt'));
});

test('the chip says yes or no right now, in both languages', () => {
  for (const [lang, a, b, c] of [['en', 'ICE CREAM ON TOP', 'TWO BALLOONS TOGETHER', 'NO FRAGILE UNDER TNT'], ['pt-BR', 'SORVETE NO TOPO', 'DOIS BALÕES JUNTOS', 'NENHUM FRÁGIL SOB TNT']]) {
    const g = setup(['standard', 'standard', 'icecream'], lang), r = g.G.route;
    r.level = null;
    r.request = { kind: 'iceTop', n: 1 }; assert.strictEqual(g.T.requestText(), a + ' · ✓', lang);
    r.request = { kind: 'balloonPair', n: 2 }; assert.strictEqual(g.T.requestText(), b + ' · ✗', lang);
    r.request = { kind: 'fragileUnderTnt', n: 0 }; assert.strictEqual(g.T.requestText(), c + ' · ✓', lang);
  }
});

/* a late stop (every crate type unlocked) with a chosen ask, planned */
function planFor(kind, seed) {
  const g = makeGame({ seed }); g.api.start();
  const r = g.G.route;
  r.stop = 7; r.delivered = 7; r.level = null; r.request = { kind, n: kind === 'iceTop' ? 1 : kind === 'balloonPair' ? 2 : 0 }; r.legLen = 500;
  g.G.stack = [crate('standard')];
  g.T.planQueue(r);
  return { g, r, plan: r.plan.map(t => t || '_').join(',') };
}

test('the queue brings what an order ask reads, but never already in order', () => {
  let ice = 0, pair = 0, trap = 0;
  for (let seed = 1; seed <= 60; seed++) {
    let { r, plan } = planFor('iceTop', seed);
    const L = r.plan.length, lateIce = r.plan.slice(Math.floor(L * 0.45), Math.ceil(L * 0.75)).filter(t => t === 'icecream').length;
    if (lateIce >= 1) ice++;
    ({ plan } = planFor('balloonPair', seed));
    assert.ok(!/balloon,balloon,balloon/.test(plan), 'no balloon trio run for TWO BALLOONS: ' + plan);
    if (/balloon,(standard|fragile|icecream|explosive),balloon/.test(plan)) pair++;
    ({ plan } = planFor('fragileUnderTnt', seed));
    if (/fragile,explosive/.test(plan)) trap++;
  }
  assert.ok(ice >= 55, 'ice cream late in the stop: ' + ice + '/60');
  assert.ok(pair >= 20 && pair <= 55, 'two balloons split by one crate on about half the stops (a cradle run also reads so): ' + pair + '/60');
  assert.ok(trap >= 55, 'a fragile right before a TNT: ' + trap + '/60');
});

test('a carried tower with a fragile under a TNT never gets that ask', () => {
  const g = setup(['standard', 'fragile', 'explosive']);
  g.G.route.delivered = 10;
  for (let i = 0; i < 300; i++) assert.notStrictEqual(g.T.makeRequest(6, null).kind, 'fragileUnderTnt');
});

console.log(pass + ' passed');
