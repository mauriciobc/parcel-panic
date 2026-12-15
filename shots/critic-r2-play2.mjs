import fs from "node:fs";
import { chromium } from 'playwright';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r2';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error') logs.push(`[console.error] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(400);

async function revive() {
  const st = await page.evaluate(() => window.__game.state());
  if (st.gameOver || !st.running) { await page.touchscreen.tap(195, 620); await page.waitForTimeout(700); }
}
async function doSpawn(type) {
  await revive();
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => window.__game.state());
    if (s.parcel && s.parcel.type === type) return true;
    await page.waitForTimeout(120);
  }
  return false;
}
async function doDrop() {
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(900);
  return await page.evaluate(() => window.__game.state());
}
const report = {};

// tilt meter + lean readability (mid stack)
await doSpawn('standard'); await doSpawn('standard');
await doSpawn('standard'); await doDrop();
await page.evaluate(() => { window.__game.setTilt(0.26); window.__game.lean(0); });
await page.waitForTimeout(150);
await page.screenshot({ path: `${OUT}/c2-lean-readable.png` });
const a0 = (await page.evaluate(() => window.__game.state())).angle;
await page.evaluate(() => window.__game.lean(-1));
await page.waitForTimeout(500);
const a1 = (await page.evaluate(() => window.__game.state())).angle;
await page.evaluate(() => window.__game.lean(0));
report.leanCounter = { a0: +a0.toFixed(3), a1: +a1.toFixed(3), recovers: Math.abs(a1) < Math.abs(a0) };
await revive();

// balloon look + value
await doSpawn('balloon');
await page.screenshot({ path: `${OUT}/c2-balloon.png` });
await doDrop();
// fragile look
await doSpawn('fragile');
await page.screenshot({ path: `${OUT}/c2-fragile.png` });
await doDrop();
// ice cream fusion
await doSpawn('icecream'); await doDrop();
await doSpawn('icecream');
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(320);
await page.screenshot({ path: `${OUT}/c2-fusion.png` });
await page.waitForTimeout(600);
const stFus = await page.evaluate(() => window.__game.state());
report.fusion = { stack: stFus.stack.map(s => [s.type, s.value, s.frozen]), score: stFus.score };

// explosive reward then risk
const before = stFus.score;
await doSpawn('explosive');
await page.screenshot({ path: `${OUT}/c2-explosive.png` });
const after = await doDrop();
report.explosiveReward = { gained: after.score - before, stack: after.stack.map(s => s.type) };
await page.evaluate(() => { window.__game.setTilt(0.5); window.__game.lean(0); });
await page.waitForTimeout(260);
await page.screenshot({ path: `${OUT}/c2-boom.png` });
const stBoom = await page.evaluate(() => window.__game.state());
report.explosiveRisk = { over: stBoom.gameOver };

// top-parcel fall on a fresh run: stack of 4, tilt to 0.4 -> standard top falls, lean saves rest
await page.touchscreen.tap(195, 620); await page.waitForTimeout(700);
for (let i = 0; i < 3; i++) { await doSpawn('standard'); await doDrop(); }
await page.evaluate(() => { window.__game.setTilt(0.42); window.__game.lean(0); });
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/c2-topfall.png` });
await page.waitForTimeout(400);
const stFall = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/c2-topfall-after.png` });
report.topFall = { stackAfter: stFall.stack.length, over: stFall.gameOver, angle: stFall.angle };
await revive();

// balloon lift: 3 balloons then hard-ish tilt, should survive
await page.touchscreen.tap(195, 620); await page.waitForTimeout(700);
for (let i = 0; i < 3; i++) { await doSpawn('balloon'); await doDrop(); }
await page.evaluate(() => { window.__game.setTilt(0.35); window.__game.lean(0); });
await page.waitForTimeout(600);
const stLift = await page.evaluate(() => window.__game.state());
report.balloonHold = { stack: stLift.stack.map(s => s.type), angle: stLift.angle, over: stLift.gameOver };
await page.screenshot({ path: `${OUT}/c2-balloonlift.png` });

// fragile crack visible: fresh run, stack fragile on top, tilt past 0.65*0.30=0.195
await page.touchscreen.tap(195, 620); await page.waitForTimeout(700);
await doSpawn('fragile');
await page.evaluate(() => { window.__game.setTilt(0.22); window.__game.lean(0); });
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/c2-crack.png` });
const stCrack = await page.evaluate(() => window.__game.state());
report.fragileCrack = { stack: stCrack.stack.length, over: stCrack.gameOver };

// route life: ground frames + speed ramp
await page.touchscreen.tap(195, 620); await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/c2-ground-a.png` });
await page.waitForTimeout(2500);
await page.evaluate(() => window.__game.lean(0.6));
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/c2-ground-b.png` });
const stRoad = await page.evaluate(() => window.__game.state());
report.route = { distance: stRoad.distance, speed: stRoad.speed, depth: stRoad.depth };

report.consoleErrors = logs.slice(0, 10);
console.log(JSON.stringify(report, null, 1));
await ctx.close(); await browser.close();
