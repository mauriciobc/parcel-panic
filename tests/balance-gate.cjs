/* Not a unit test: the loop 6b balance gate, printed as PASS/FAIL lines.
 * Over 30 seeds x 300 s per skill (0.4 / 0.7 / 0.95):
 *  1. a request-blind human bot, pooled over the three skills, meets no
 *     single request kind more than 70% of the time (asks are not free);
 *     The first ask of a run is an easy win on purpose: shown, not judged;
 *  2. a request-aware bot (tosses what a customer forbids) scores at least
 *     98% of the blind bot at every skill (honouring a "no X" ask is not a trap).
 * Usage: node tests/balance-gate.cjs [seeds] [firstSeed] */
const { makeGame, bot } = require('./harness.cjs');
const N = +process.argv[2] || 30, S0 = +process.argv[3] || 101;
const run = (skill, opts) => {
  let score = 0; const kinds = {};
  for (let seed = S0; seed < S0 + N; seed++) {
    const g = makeGame({ seed }); g.api.start();
    const b = bot(g, skill, Object.assign({ seed }, opts)); let prev = '';
    g.step(300, () => {
      b(); const ph = g.G.route.phase;
      // level legs (the bridge is met by design) stay out of the blind rates
      if (ph === 'done' && prev !== 'done' && !g.G.route.level) { const id = g.G.route.stop === 1 ? 'first ask' : g.G.route.request.kind, k = kinds[id] || (kinds[id] = [0, 0]); k[1]++; if (g.G.route.lastMet) k[0]++; }
      prev = ph; if (g.G.over) return false;
    });
    score += g.api.state().score;
  }
  return { score: score / N, kinds };
};
const pooled = {}; let ok = true;
for (const skill of [0.4, 0.7, 0.95]) {
  const blind = run(skill, { noise: 22, lag: 0.25 }), aware = run(skill, { noise: 22, lag: 0.25, aware: true });
  for (const [k, [m, a]] of Object.entries(blind.kinds)) { const p = pooled[k] || (pooled[k] = [0, 0]); p[0] += m; p[1] += a; }
  const ratio = aware.score / blind.score, pass = ratio >= 0.98; ok = ok && pass;
  console.log((pass ? 'PASS' : 'FAIL') + ' skill ' + skill + ' aware/blind score ' + Math.round(aware.score) + '/' + Math.round(blind.score) + ' = ' + ratio.toFixed(3));
}
for (const [k, [m, a]] of Object.entries(pooled)) {
  if (k === 'first ask') { console.log('INFO blind met ' + k + ' ' + m + '/' + a + ' (easy on purpose, not judged)'); continue; }
  const rate = m / a, pass = rate <= 0.70; ok = ok && pass;
  console.log((pass ? 'PASS' : 'FAIL') + ' blind met ' + k + ' ' + m + '/' + a + ' = ' + Math.round(rate * 100) + '%');
}
console.log(ok ? 'GATE PASS' : 'GATE FAIL');
