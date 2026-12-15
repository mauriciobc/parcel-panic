import { chromium } from 'playwright';
import fs from 'node:fs';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
const R = {};
async function land(type) {
  const before = (await page.evaluate(() => window.__game.state())).stack?.length ?? 0;
  await page.evaluate((t) => window.__game.spawn(t), type);
  for (let k = 0; k < 40; k++) {
    await page.waitForTimeout(200);
    const st = await page.evaluate(() => window.__game.state());
    if (st.gameOver) return { landed: false, over: true };
    if ((st.stack?.length ?? 0) > before) return { landed: true };
    await page.evaluate(() => window.__game.drop()).catch(() => {});
  }
  return { landed: false, over: (await page.evaluate(() => window.__game.state())).gameOver };
}
// 1) two icecreams adjacent
R.ic1 = await land('icecream');
await page.waitForTimeout(400);
R.ic2 = await land('icecream');
await page.waitForTimeout(500);
let st = await page.evaluate(() => window.__game.state());
R.fusionStack = (st.stack || []).map(p => ({ t: p.type, v: p.value, fz: p.frozen ?? null, cl: p.clump ?? null }));
await page.screenshot({ path: 'rounds/critic4/s1-frozen.png' });
// 2) stiffening: bump response with clump — sample angle jitter 2s no input
const jit = [];
for (let i = 0; i < 12; i++) { jit.push(Number((await page.evaluate(() => window.__game.state())).angle.toFixed(3))); await page.waitForTimeout(160); }
R.frozenJitter = jit;
// 3) explosive adjacent -> defused
R.ex1 = await land('explosive');
await page.waitForTimeout(400);
st = await page.evaluate(() => window.__game.state());
R.defuseStack = (st.stack || []).map(p => ({ t: p.type, df: p.defused ?? null }));
await page.screenshot({ path: 'rounds/critic4/s2-defused.png' });
// 4) force top to fall: explosive should fall INERT while clump protects
await page.evaluate(() => window.__game.setTilt(0.4));
await page.waitForTimeout(700);
st = await page.evaluate(() => window.__game.state());
R.afterTilt40 = { over: st.gameOver, stack: (st.stack || []).map(p => p.type) };
await page.screenshot({ path: 'rounds/critic4/s3-inertfall.png' });
// 5) keep pushing: when clump lost -> rearm -> detonate
await page.evaluate(() => window.__game.setTilt(0.55));
await page.waitForTimeout(900);
st = await page.evaluate(() => window.__game.state());
R.finalBoom = { over: st.gameOver, stack: st.stack?.length };
await page.screenshot({ path: 'rounds/critic4/s4-boom.png' });
// 6) fragile insulation on a fresh run
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
R.fr1 = await land('icecream');
await page.waitForTimeout(300);
R.fr2 = await land('icecream');
await page.waitForTimeout(300);
R.fr3 = await land('fragile');
await page.waitForTimeout(400);
st = await page.evaluate(() => window.__game.state());
R.insStack = (st.stack || []).map(p => ({ t: p.type, ins: p.insulated ?? null }));
await page.screenshot({ path: 'rounds/critic4/s5-insulated.png' });
// 7) fragile alone cracks at low tilt? fresh run, land fragile, gentle setTilt 0.2 -> should crack (0.65x)
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
await land('fragile');
await page.evaluate(() => window.__game.setTilt(0.21));
await page.waitForTimeout(700);
st = await page.evaluate(() => window.__game.state());
R.fragileAlone = { over: st.gameOver, stack: st.stack?.length };
R.errors = logs.slice(0, 10);
fs.writeFileSync('rounds/critic4/r4-syn.json', JSON.stringify(R, null, 2));
console.log(JSON.stringify(R, null, 2));
await ctx.close(); await browser.close();
