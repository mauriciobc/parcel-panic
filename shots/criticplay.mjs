import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = 'rounds/critic-r1';
fs.mkdirSync(`${OUT}/video2`, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, recordVideo: { dir: `${OUT}/video2`, size: { width: 390, height: 844 } } });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
page.on('requestfailed', r => logs.push(`[reqfail] ${r.url()}`));
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });

const tap = async () => { await page.touchscreen.tap(195, 500); };
const drag = async (dx, ms) => {
  await page.evaluate(() => {}); // flush
  // real touch drag
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 500 }] });
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195 + dx * i / steps, y: 500 }] });
    await page.waitForTimeout(ms / steps);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const st = async () => page.evaluate(() => window.__game.state());

// Start via real touch tap on title
await page.screenshot({ path: `${OUT}/t00-title.png` });
await page.touchscreen.tap(195, 420);
await page.waitForTimeout(700);
console.log('after tap start:', JSON.stringify(await st()));

// Run 1: rhythm play with occasional drags, 30 drops
let snaps = [];
for (let i = 0; i < 30; i++) {
  const before = await st();
  if (before.parcel && i % 7 === 5) await drag(120, 300);      // lean right
  else if (before.parcel && i % 7 === 6) await drag(-110, 300);
  if ((await st()).parcel) await tap();
  await page.waitForTimeout(380);
  const s = await st();
  snaps.push({ i, score: s.score, combo: s.combo, ang: s.angle, stack: s.stack.length, over: s.gameOver, speed: s.speed, dist: s.distance, type: s.parcel?.type, fps: s.fps });
  if (s.gameOver) { await page.screenshot({ path: `${OUT}/t-over1.png` }); await tap(); await page.waitForTimeout(600); }
}
console.log('run1:', JSON.stringify(snaps, null, 0));

// Run 2: stress tilt + drop fast, watch collapse & game over & restart loop
for (let i = 0; i < 12; i++) {
  const dir = (i % 2 ? 1 : -1); await page.evaluate((d) => window.__game.setTilt(0.6 * d), dir);
  await tap(); await page.waitForTimeout(300);
}
const s2 = await st();
console.log('after stress:', JSON.stringify(s2));
await page.screenshot({ path: `${OUT}/t-stress.png` });
// wait for game over
for (let k = 0; k < 20; k++) { const s = await st(); if (s.gameOver) break; await page.waitForTimeout(400); }
await page.screenshot({ path: `${OUT}/t-over2.png` });
// restart via touch tap
await page.touchscreen.tap(195, 420);
await page.waitForTimeout(700);
console.log('restart:', JSON.stringify(await st()));
await page.screenshot({ path: `${OUT}/t-restart.png` });

// Run 3: spawn all parcel types, screenshot each incoming for readability
for (const t of ['standard','fragile','icecream','balloon','explosive']) {
  await page.evaluate((ty) => window.__game.spawn(ty), t);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/t-type-${t}.png` });
  await tap(); await page.waitForTimeout(350);
}
console.log('logs:', logs.slice(0, 40));
await ctx.close(); await browser.close();
