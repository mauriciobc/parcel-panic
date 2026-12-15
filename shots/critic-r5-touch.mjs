import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r5-gate';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
const st = () => page.evaluate(() => window.__game.state());
const wait = ms => page.waitForTimeout(ms);
const report = {};

// tap title to start (real touch)
await page.touchscreen.tap(195, 400);
await wait(600);
let s = await st();
report.tapStart = { running: s.running, score: s.score };

// hold tap = drop; drag = lean
async function dragLean(dx, ms) {
  const cx = 195, cy = 500;
  await page.evaluate(`(() => { const cv = document.querySelector('canvas'); const r = cv.getBoundingClientRect(); window.__touchPt = { x: r.left + ${cx}, y: r.top + ${cy} }; })()`);
  // use mouse fallback drag through CDP input events on canvas
  const bx = await page.evaluate(() => { const cv = document.querySelector('canvas'); const r = cv.getBoundingClientRect(); return { x: r.left + 195, y: r.top + 500 }; });
  await page.mouse.move(bx.x, bx.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(bx.x + dx * i / 10, bx.y); await wait(ms / 10); }
  const a1 = (await st()).angle;
  await wait(200);
  await page.mouse.up();
  return { angleDuringDrag: a1 };
}
// build a small stack first
for (let i = 0; i < 3; i++) { s = await st(); if (s.parcel) { await page.touchscreen.tap(195, 500); await wait(1000); } }
// drag right: lean should push angle (player lean)
const r1 = await dragLean(140, 700);
await wait(400);
const a2 = (await st()).angle;
await page.screenshot({ path: `${OUT}/touch-drag.png` });
report.dragRight = { ...r1, angleAfterRelease: a2, angleBefore: (await st()) };
const r2 = await dragLean(-140, 700);
await wait(400);
const a3 = (await st()).angle;
report.dragLeft = { ...r2, angleAfter: a3 };
// tap to drop
s = await st();
const before = s.stack.length;
if (s.parcel) { await page.touchscreen.tap(195, 500); await wait(1100); }
s = await st();
report.tapDrop = { before, after: s.stack.length, score: s.score };
await page.screenshot({ path: `${OUT}/touch-after-drop.png` });
report.logs = logs.slice(0, 10);
fs.writeFileSync(`${OUT}/touch.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await ctx.close(); await browser.close();
