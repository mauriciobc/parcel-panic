/* Not a test: bot survival per skill (10 seeds x 300 s), perfect and
 * human-ish (aim noise + lean lag). Bots ignore requests, so 'met/asked
 * by kind' is the request-blind rate (loop 6b gate: no kind above ~70% for
 * the human profiles); human-aware tosses what a customer forbids and should
 * score at least as well as human (break-even gate). Usage: node tests/balance-probe.cjs */
const { makeGame, bot } = require('./harness.cjs');
const PROFILES = [['perfect', {}], ['human', { noise: 22, lag: 0.25 }], ['human-carry1', { noise: 22, lag: 0.25, carry: 1 }],
  ['human-calm', { noise: 22, lag: 0.25, calm: 0.06 }], ['human-aware', { noise: 22, lag: 0.25, aware: true }]];
for (const [label, opts] of PROFILES) {
  for (const skill of [0.4, 0.7, 0.95]) {
    const res = {}; const kinds = {}, towers = []; let met = 0, score = 0, tAlive = 0, maxStack = 0, blasts = 0, misses = 0, stops = 0, deliv = 0, fails = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const g = makeGame({ seed });
      g.api.start();
      const b = bot(g, skill, Object.assign({ seed }, opts));
      let t = 0, ms = 0, seen = new Set(), prevPhase = '';
      g.step(300, () => {
        b(); t++; ms = Math.max(ms, g.G.stack.length);
        const ph = g.G.route.phase;
        if (ph === 'count' && prevPhase !== 'count') towers.push(g.G.stack.length);
        if (ph === 'done' && prevPhase !== 'done') { // a delivery just banked: which ask, met or not
          const k = kinds[g.G.route.request.kind] || (kinds[g.G.route.request.kind] = [0, 0]);
          k[1]++; if (g.G.route.lastMet) k[0]++;
        }
        prevPhase = ph;
        const ps = g.popups();
        for (const p of ps) if (!seen.has(p)) { if (p.startsWith('BOOM! -')) blasts++; if (p === 'MISSED!' || p === 'LOOK OUT!') misses++; }
        seen = new Set(ps);
        if (g.G.over) return false;
      });
      const r = g.G.over ? g.G.overReason.replace(/ · \d+ DELIVERED/, '') : 'alive';
      if (g.G.route) { stops += g.G.route.stop; deliv += g.G.route.delivered; fails += 3 - g.G.route.rep; met += g.G.route.requestsMet; }
      res[r] = (res[r] || 0) + 1; score += g.api.state().score; tAlive += t / 60; maxStack += ms;
    }
    console.log(label, skill, JSON.stringify(res), 'avg s', (tAlive / 10).toFixed(0), 'avg max stack', (maxStack / 10).toFixed(1), 'misses', misses, 'blasts', blasts,
      'stops', (stops / 10).toFixed(1), 'delivered', (deliv / 10).toFixed(1), 'failed', (fails / 10).toFixed(1), 'tower at delivery', towers.length ? (towers.reduce((a, b) => a + b, 0) / towers.length).toFixed(1) : '-', 'met', (met / 10).toFixed(1), 'score', Math.round(score / 10));
    // gate for loop 6b: a request-blind bot should meet no kind more than ~70% of the time
    console.log('   met/asked by kind', Object.entries(kinds).map(([k, [m, a]]) => k + ' ' + m + '/' + a).join(', '));
  }
}
