import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r6';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
const st = () => page.evaluate(() => window.__game.state());
const wait = ms => page.waitForTimeout(ms);
async function dropType(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 60; i++) { const p = await st(); if (p.parcel && p.parcel.type === type) break; await wait(50); }
  await page.evaluate(() => window.__game.drop());
}
async function waitStack(n, timeout = 12000) {
  for (let i = 0; i < timeout / 60; i++) { const s = await st(); if (s.stack.length === n && !s.parcel) return s; await wait(60); }
  return st();
}
const R = {};
// ---- 1. lean counteracts tilt ----
await page.evaluate(() => window.__game.reset()); await wait(300);
await page.evaluate(() => window.__game.setTilt(0.12));
await wait(400);
const noLean = (await st()).angle;
await page.evaluate(() => window.__game.lean(-1));
await wait(1200);
const leaned = (await st()).angle;
await page.evaluate(() => window.__game.lean(0));
R.lean = { tiltWithoutLean: noLean, angleWithLean: leaned, counteracts: Math.abs(leaned) < Math.abs(noLean) };
// ---- 2. five types + values ----
await page.evaluate(() => window.__game.reset()); await wait(300);
for (const t of ['standard','fragile','icecream','balloon','explosive']) await dropType(t);
const five = await waitStack(6);
R.fiveTypes = { stack: five.stack.map(p => ({ t: p.type, v: p.value, frozen: !!p.frozen, defused: !!p.defused, insulated: !!p.insulated })), score: five.score };
await page.screenshot({ path: `${OUT}/g-five.png` });
// ---- 3. top-fall on tilt ----
await page.evaluate(() => window.__game.setTilt(0.35));
await wait(1000);
const fell = await st();
R.topFall = { stackBefore: five.stack.length, stackAfter: fell.stack.length, popups: fell.lastPopup ?? fell.popup ?? null };
// ---- 4. ice cream fusion ----
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard'); await waitStack(2);
await dropType('standard'); await waitStack(3);
await dropType('icecream'); await waitStack(4);
await wait(600);
const fused = await st();
R.fusion = { stack: fused.stack.map(p => ({ t: p.type, v: p.value, frozen: !!p.frozen })), popup: fused.lastPopup ?? null };
await page.screenshot({ path: `${OUT}/g-fused3.png` });
// taller fused run: 2 more icecream? add standard then icecream for run of 3
await dropType('icecream'); const f4 = await waitStack(5); R.fusion2 = f4.stack.map(p => ({ t: p.type, v: p.value, frozen: !!p.frozen }));
// ---- 5. defuse synergy: explosive next to frozen clump ----
await dropType('explosive');
const def = await waitStack(6);
R.defuse = { stack: def.stack.map(p => ({ t: p.type, v: p.value, defused: !!p.defused })), popup: def.lastPopup ?? null };
await page.screenshot({ path: `${OUT}/g-defuse.png` });
// insulated: fragile next to frozen
await dropType('fragile');
const ins = await waitStack(7);
R.insulate = { stack: ins.stack.map(p => ({ t: p.type, v: p.value, insulated: !!p.insulated })) };
await page.screenshot({ path: `${OUT}/g-insulate.png` });
// explosive detaches while defused => inert fall, run survives
const beforeDet = (await st()).stack.length;
await page.evaluate(() => window.__game.setTilt(0.40));
await wait(1200);
const afterDet = await st();
R.defusedDetach = { before: beforeDet, after: afterDet.stack.length, over: afterDet.gameOver, stack: afterDet.stack.map(p=>p.type) };
// ---- 6. explosive wipe: rearm test -> explosive on plain stack detaches => BOOM ----
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard'); await waitStack(2);
await dropType('explosive'); await waitStack(3);
await wait(400);
await page.evaluate(() => window.__game.setTilt(0.35));
await wait(1200);
const boom = await st();
R.explosiveWipe = { over: boom.gameOver, score: boom.score, popup: boom.lastPopup ?? null };
await page.screenshot({ path: `${OUT}/g-boom.png` });
await page.evaluate(() => window.__game.reset()); await wait(300);
// ---- 7. tall camera run: screenshots at 7,10,25,41,60 ----
const marks = [7,10,25,41,60];
let n = 1;
for (const m of marks) {
  while ((await st()).stack.length < m && n < 70) { await dropType('standard'); await waitStack(n + 1, 15000); n++; }
  await wait(400);
  await page.screenshot({ path: `${OUT}/g-cam${m}.png` });
  R.camHeights = R.camHeights || {}; R.camHeights[m] = { len: (await st()).stack.length, score: (await st()).score };
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ R, logs }, null, 2));
console.log(JSON.stringify({ R, logs }, null, 2));
await ctx.close(); await browser.close();
