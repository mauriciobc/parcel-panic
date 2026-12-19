// R6 frost-clump harness: force-fuses a 3+ frozen ice-cream run and verifies
// the shared ice-block shell wraps every frozen slot, plus close/steady
// captures of the clump, the defuse hint banner and the in-hand explosive.
// Run: OUT=rounds/v6-frost node shots/frost.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v6-frost';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
async function land(type) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.waitForFunction(() => window.__game.state().incoming <= 0, null, { timeout: 6000 }).catch(() => {});
    const n0 = (await page.evaluate(() => window.__game.state())).stack.length;
    await page.evaluate(t => window.__game.spawn(t), type);
    await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, type, { timeout: 5000 });
    await page.waitForFunction(() => { const s = window.__game.state(); return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 10; }, null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => window.__game.drop());
    await page.waitForFunction(() => window.__game.state().parcel === null, null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(800);
    if ((await page.evaluate(() => window.__game.state())).stack.length > n0) return;
  }
}

// ---- fused 3+ run (3 ice creams bond over the standard base) ----
await land('icecream');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/f0-sheen-pop.png` });   // shell formation pop
await land('icecream');
await land('icecream');
await page.evaluate(() => window.__game.lean(0));
await page.evaluate(() => window.__game.setTilt(0));
await page.waitForTimeout(700);
const st = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/f1-clump-steady.png` });

// assertion: every frozen slot center sits inside a shell AABB, checked in the
// split-scale DISPLAY space the shells actually wrap (identity at low stacks)
const STACK_BASE = 49, PH = 50;
const dbg = await page.evaluate(() => window.R3D.info().dbg);
const disp = dbg.disp || null;
const M = s => !disp || disp.S >= disp.F - 0.01 ? s
  : (s >= disp.hCut && disp.hCut < disp.F ? disp.S - (disp.F - s) : disp.sLow * s);
const frozen = [];
let acc = 0;
st.stack.forEach((s, i) => {
  acc += s.offset;
  const h = M((i + 0.5) * PH);
  frozen.push({ i, type: s.type, frozen: !!s.frozen,
    x: acc * Math.cos(st.angle) + h * Math.sin(st.angle),
    y: h * Math.cos(st.angle) - acc * Math.sin(st.angle) });
});
const shells = dbg.clumps || [];
const shellCheck = frozen.filter(c => c.frozen).map(c => ({
  i: c.i, type: c.type,
  inside: shells.some(sh => Math.abs(c.x - sh.x) <= sh.w / 2 + 0.5 && Math.abs(c.y - sh.y) <= sh.h / 2 + 0.5),
}));
const fused = frozen.filter(c => c.frozen).length >= 3 && shells.length >= 1 && shellCheck.every(c => c.inside);

// ---- defuse teach hint banner + in-hand explosive crate read ----
await page.evaluate(() => window.__game.spawn('explosive'));
await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'explosive', null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/f2-defuse-hint.png` });
const hintShot = await page.evaluate(() => window.__game.state().lastPopup);
await land('explosive');                                       // defuses on the clump

// ---- taller stack with the fused clump at its base: coherence shot ----
for (let i = 0; i < 5; i++) await land('standard');
await page.evaluate(() => window.__game.lean(0));
await page.evaluate(() => window.__game.setTilt(0));
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/f4-clump-tall.png` });
const tall = await page.evaluate(() => window.__game.state());

// ---- in-hand explosive crate read on a fresh run ----
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
await page.evaluate(() => window.__game.spawn('explosive'));
await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'explosive', null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/f3-carry-explosive.png` });

const verdict = {
  errors: errs,
  fusedRun: { frozen: frozen.filter(c => c.frozen).length, shells: shells.length, shellCheck, ok: fused },
  clumpAABB: shells,
  defuseHintShown: hintShot,
  tall: { stack: tall.stack.length, frozen: tall.stack.filter(s => s.frozen).length, fps: tall.fps, over: tall.gameOver },
  shots: ['f0-sheen-pop.png', 'f1-clump-steady.png', 'f2-defuse-hint.png', 'f3-carry-explosive.png', 'f4-clump-tall.png'],
};
fs.writeFileSync(`${OUT}/frost-report.json`, JSON.stringify(verdict, null, 1));
console.log(JSON.stringify(verdict, null, 1));
await browser.close();
