import fs from "node:fs";
import { chromium } from 'playwright';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r2';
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
const report = {};

async function doSpawn(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => window.__game.state());
    if (s.parcel && s.parcel.type === type) return true;
    if (s.gameOver) return false;
    await page.waitForTimeout(120);
  }
  return false;
}
async function doDrop() { await page.evaluate(() => window.__game.drop()); await page.waitForTimeout(900); return await page.evaluate(() => window.__game.state()); }

// REAL TOUCH DRAG lean: set tilt, hold finger dragged to the left, measure angle trend
for (let i = 0; i < 3; i++) { await doSpawn('standard'); await doDrop(); }
await page.evaluate(() => { window.__game.setTilt(0.26); });
await page.waitForTimeout(100);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 620 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 120, y: 620 }] });
const samples = [];
for (let i = 0; i < 6; i++) { samples.push((await page.evaluate(() => window.__game.state())).angle); await page.waitForTimeout(250); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
report.touchLean = { a0: samples[0], samples: samples.map(v => +v.toFixed(3)), recovers: Math.abs(samples[samples.length-1]) < Math.abs(samples[0]) - 0.05 };
// finger on left = lean left, so it should push tilt further or catch? dragLean: x offset from center
await page.screenshot({ path: `${OUT}/c2-touchlean.png` });

// fragile ON STACK crack: fresh run via restart on overlay
await page.evaluate(() => window.__game.reset());
await page.waitForTimeout(700);
await doSpawn('fragile');
await doDrop(); // fragile now on stack (top)
await page.evaluate(() => { window.__game.setTilt(0.23); });
await page.waitForTimeout(150);
await page.screenshot({ path: `${OUT}/c2-crack.png` });
await page.waitForTimeout(500);
const stCrack = await page.evaluate(() => window.__game.state());
report.fragileCrack = { stack: stCrack.stack.map(s => s.type), over: stCrack.gameOver };

// explosive reward with decent landing: center by computing claw phase? just try repeated drops with standard and track combo/mult gain
await page.evaluate(() => window.__game.reset());
await page.waitForTimeout(700);
let gains = [];
for (let i = 0; i < 5; i++) {
  await doSpawn('standard');
  const before = await page.evaluate(() => window.__game.state());
  // sample claw x over a few frames by dropping at phase near center: poll claw via screenshot? use swing math: drop when |clawX - stackTop| minimal — approximate by timing loop
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(900);
  const after = await page.evaluate(() => window.__game.state());
  gains.push(after.score - before.score);
  if (after.gameOver) break;
}
report.standardGains = gains;

// explosive greed: land explosive (value 50) cleanly
await page.evaluate(() => window.__game.reset());
await page.waitForTimeout(700);
await doSpawn('explosive');
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(900);
const stEx = await page.evaluate(() => window.__game.state());
report.explosiveLand = { stack: stEx.stack.map(s => [s.type, s.value]), score: stEx.score };
await page.screenshot({ path: `${OUT}/c2-explosive-on.png` });

// speed ramp + events: watch distance/speed over 20s, screenshot for road life
await page.evaluate(() => window.__game.reset());
await page.waitForTimeout(500);
const obs = [];
for (let i = 0; i < 8; i++) { const s = await page.evaluate(() => window.__game.state()); obs.push({ d: s.distance, sp: s.speed, depth: +s.depth.toFixed(2) }); await page.waitForTimeout(2500); }
report.ramp = obs;
await page.screenshot({ path: `${OUT}/c2-ramp.png` });

report.consoleErrors = logs.slice(0, 10);
console.log(JSON.stringify(report, null, 1));
await ctx.close(); await browser.close();
