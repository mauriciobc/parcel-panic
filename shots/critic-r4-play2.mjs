import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic4';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
page.on('console', m => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
const R = {};

// A) Real drag lean against a forced tilt: set tilt positive, then drag LEFT (should reduce/counter) and RIGHT (should worsen)
await page.evaluate(() => window.__game.setTilt(0.22));
await page.waitForTimeout(300);
const a0 = (await page.evaluate(() => window.__game.state())).angle;
await page.mouse.move(200, 730); await page.mouse.down();
for (let x = 200; x >= 110; x -= 10) { await page.mouse.move(x, 730); await page.waitForTimeout(30); }
await page.waitForTimeout(400);
const aLeft = (await page.evaluate(() => window.__game.state())).angle;
await page.mouse.move(300, 730, { steps: 12 });
await page.waitForTimeout(400);
const aRight = (await page.evaluate(() => window.__game.state())).angle;
await page.mouse.up();
await page.waitForTimeout(300);
const a1 = (await page.evaluate(() => window.__game.state())).angle;
R.dragLean = { tiltSet: 0.22, a0, aLeft, aRight, aAfterRelease: a1 };

// B) guaranteed adjacency fusion: land two icecreams by retrying drop until stack grows
async function land(type) {
  const before = (await page.evaluate(() => window.__game.state())).stack?.length ?? 0;
  await page.evaluate((t) => window.__game.spawn(t), type);
  for (let k = 0; k < 30; k++) {
    await page.waitForTimeout(180);
    const st = await page.evaluate(() => window.__game.state());
    if (st.gameOver) return { landed: false, over: true, st };
    if ((st.stack?.length ?? 0) > before) return { landed: true, st };
    await page.evaluate(() => window.__game.drop()).catch(() => {});
  }
  return { landed: false, st: await page.evaluate(() => window.__game.state()) };
}
const l1 = await land('icecream');
const l2 = await land('icecream');
await page.waitForTimeout(400);
const stFus = await page.evaluate(() => window.__game.state());
R.fusion = {
  l1: l1.landed, l2: l2.landed,
  stack: (stFus.stack || []).map(p => ({ t: p.type, v: p.value, frozen: p.frozen ?? p.frz ?? null, clump: p.clump ?? null })),
  over: stFus.gameOver, score: stFus.score
};
await page.screenshot({ path: `${OUT}/q1-fusion.png` });

// C) wobble physics change: sample angle jitter for 1.5s with clump vs after removing? compare damped settle
await page.evaluate(() => window.__game.lean(0.5));
await page.waitForTimeout(250);
await page.evaluate(() => window.__game.lean(0));
const settle = [];
for (let i = 0; i < 10; i++) { settle.push((await page.evaluate(() => window.__game.state())).angle); await page.waitForTimeout(150); }
R.frozenSettle = settle.map(a => Math.abs(a).toFixed(3));

// D) explosive detonation when it FALLS (not when placed): land explosive on stack, then force tilt so top falls
const l3 = await land('explosive');
R.explosiveLanded = { landed: l3.landed, over: l3.st?.gameOver, stack: (l3.st?.stack || []).map(p => p.type) };
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/q2-explosive-on.png` });
const stDef = await page.evaluate(() => window.__game.state());
R.defusedFlag = (stDef.stack || []).map(p => ({ t: p.type, def: p.defused ?? null }));
await page.evaluate(() => window.__game.setTilt(0.45));
await page.waitForTimeout(900);
const stBoom = await page.evaluate(() => window.__game.state());
R.explosiveFell = { over: stBoom.gameOver, stack: stBoom.stack?.length, reason: stBoom.reason ?? stBoom.gameOverReason ?? null };
await page.screenshot({ path: `${OUT}/q3-boom.png` });

// E) restart after boom
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
R.restartAfterBoom = (await page.evaluate(() => window.__game.state())).running;

// F) value feedback: popup / landing text — check HUD text via DOM? just screenshot during several drops
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
for (let i = 0; i < 3; i++) {
  await page.evaluate(() => { window.__game.spawn('fragile'); });
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(350);
}
await page.screenshot({ path: `${OUT}/q4-valuepop.png` });

// G) world life over 6s: count pass events / score drift with no input
const sc0 = (await page.evaluate(() => window.__game.state())).score;
const pos0 = await page.evaluate(() => window.__game.state().distance ?? window.__game.state().pos ?? null);
await page.waitForTimeout(6000);
const stW = await page.evaluate(() => window.__game.state());
R.worldLife = { scoreDrift6s: stW.score - sc0, distance: stW.distance ?? pos0, speed: stW.speed };
await page.screenshot({ path: `${OUT}/q5-world.png` });

R.errors = logs.slice(0, 20);
fs.writeFileSync(`${OUT}/r4-play2.json`, JSON.stringify(R, null, 2));
console.log(JSON.stringify(R, null, 2));
await ctx.close();
await browser.close();
