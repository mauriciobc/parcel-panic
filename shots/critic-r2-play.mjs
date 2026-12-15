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
await page.waitForTimeout(500);
const report = {};

// -- 1: title/controls overlay via real touch tap (first gesture)
await page.screenshot({ path: `${OUT}/c2-title.png` });

// -- real touch: tap canvas to drop, drag to lean
async function carry() {
  await page.waitForFunction(() => window.__game.state().parcel !== null, null, { timeout: 5000 });
  await page.waitForTimeout(150);
}
// real touch drag (lean) then real tap (drop)
await page.touchscreen.tap(195, 500);
await page.waitForTimeout(900);
const stA = await page.evaluate(() => window.__game.state());
report.touchTapDrop = { stack: stA.stack.length, score: stA.score };
// drag: touch down left, move right, up
await page.evaluate(() => window.__game.spawn('standard'));
await carry();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 80, y: 600 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250, y: 600 }] });
await page.waitForTimeout(200);
const stDrag = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/c2-touchdrag.png` });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
report.touchLeanAngle = stDrag.angle;

// -- tilt meter readability: push tilt, screenshot with stack leaning + meter
await page.evaluate(() => { window.__game.spawn('standard'); });
await carry();
await page.evaluate(() => { window.__game.drop(); });
await page.waitForTimeout(700);
await page.evaluate(() => { window.__game.setTilt(0.26); window.__game.lean(0); });
await page.waitForTimeout(120);
await page.screenshot({ path: `${OUT}/c2-lean-readable.png` });
// lean counter: hard lean input the other way, measure recovery
const a0 = (await page.evaluate(() => window.__game.state())).angle;
await page.evaluate(() => window.__game.lean(-1));
await page.waitForTimeout(500);
const a1 = (await page.evaluate(() => window.__game.state())).angle;
await page.evaluate(() => window.__game.lean(0));
report.leanCounter = { a0: +a0.toFixed(3), a1: +a1.toFixed(3), recovers: Math.abs(a1) < Math.abs(a0) };

// -- top parcel fall: above fragile-free threshold (THFALL), standard top detaches
await page.evaluate(() => window.__game.spawn('standard'));
await carry();
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(700);
await page.evaluate(() => { window.__game.setTilt(0.45); window.__game.lean(0); });
await page.waitForTimeout(180);
await page.screenshot({ path: `${OUT}/c2-topfall.png` });
const stFall = await page.evaluate(() => window.__game.state());
report.topFall = { stackAfter: stFall.stack.length };

// -- balloon look + value
await page.evaluate(() => window.__game.spawn('balloon'));
await carry();
await page.screenshot({ path: `${OUT}/c2-balloon.png` });
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(800);

// -- fragile look + crack behavior
await page.evaluate(() => window.__game.spawn('fragile'));
await carry();
await page.screenshot({ path: `${OUT}/c2-fragile.png` });
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(800);

// -- ice cream fusion: two ice creams back to back
await page.evaluate(() => window.__game.spawn('icecream'));
await carry();
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(850);
await page.evaluate(() => window.__game.spawn('icecream'));
await carry();
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(350); // mid-burst
await page.screenshot({ path: `${OUT}/c2-fusion.png` });
await page.waitForTimeout(500);
const stFus = await page.evaluate(() => window.__game.state());
report.fusion = { stack: stFus.stack.map(s => [s.type, s.value, s.frozen]), score: stFus.score };

// -- explosive reward: perfect-ish drop gains 50*mult; then risk: tilt -> BOOM
const before = await page.evaluate(() => window.__game.state());
await page.evaluate(() => window.__game.spawn('explosive'));
await carry();
await page.screenshot({ path: `${OUT}/c2-explosive.png` });
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(850);
const after = await page.evaluate(() => window.__game.state());
report.explosiveReward = { gained: after.score - before.score, stack: after.stack.map(s => s.type) };
await page.evaluate(() => { window.__game.setTilt(0.5); window.__game.lean(0); });
await page.waitForTimeout(250);
await page.screenshot({ path: `${OUT}/c2-boom.png` });
const stBoom = await page.evaluate(() => window.__game.state());
report.explosiveRisk = { over: stBoom.gameOver, score: stBoom.score };

// -- restart via real tap on the game-over screen
await page.touchscreen.tap(195, 640);
await page.waitForTimeout(600);
const stRe = await page.evaluate(() => window.__game.state());
report.restart = { running: stRe.running, score: stRe.score, over: stRe.gameOver };
await page.screenshot({ path: `${OUT}/c2-restart.png` });

// -- ground-level route life: two frames of the road for motion check
const frames = [];
for (let i = 0; i < 2; i++) {
  await page.screenshot({ path: `${OUT}/c2-road-${i}.png` });
  frames.push(await page.evaluate(() => window.__game.state().distance));
  await page.waitForTimeout(600);
}
report.routeMotion = { distanceAdvancing: frames[1] > frames[0], speed: (await page.evaluate(() => window.__game.state())).speed };
// NPC / road-life screenshot while low
await page.screenshot({ path: `${OUT}/c2-ground.png` });

// -- balloon lift meas: bump response with 3 balloons vs none (synthetic)
const lift = await page.evaluate(async () => {
  const g = window.__game;
  g.spawn('balloon'); await new Promise(r => setTimeout(r, 600)); g.drop(); await new Promise(r => setTimeout(r, 900));
  g.spawn('balloon'); await new Promise(r => setTimeout(r, 600)); g.drop(); await new Promise(r => setTimeout(r, 900));
  g.spawn('balloon'); await new Promise(r => setTimeout(r, 600)); g.drop(); await new Promise(r => setTimeout(r, 900));
  return g.state().stack.map(s => s.type);
});
report.balloonStack = lift;
await page.evaluate(() => window.__game.setTilt(0.2));
await page.waitForTimeout(700);
const stLift = await page.evaluate(() => window.__game.state());
report.balloonHold = { angle: stLift.angle, over: stLift.gameOver };
await page.screenshot({ path: `${OUT}/c2-balloonlift.png` });

report.consoleErrors = logs.slice(0, 10);
console.log(JSON.stringify(report, null, 1));
await ctx.close(); await browser.close();
