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
await page.evaluate(() => window.__game.start());
const st = () => page.evaluate(() => window.__game.state());
const wait = ms => page.waitForTimeout(ms);
const shot = n => page.screenshot({ path: `${OUT}/${n}.png` });
async function dropType(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 40; i++) { const p = await st(); if (p.parcel && p.parcel.type === type) break; await wait(50); }
  await page.evaluate(() => window.__game.drop());
  await wait(1300);
  return st();
}
const report = {};

// A) explosive on stack, tilt-detach => BOOM, run over
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard'); await dropType('explosive');
await page.evaluate(() => window.__game.setTilt(0.33));
await wait(900);
const a = await st(); await shot('g-boom');
report.explosiveDetach = { over: a.gameOver, reason: a.lastPopup, stack: a.stack.length, score: a.score };

// B) balloon top, moderate tilt (th=0.255): balloon floats away, run continues
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard'); await dropType('balloon');
await page.evaluate(() => window.__game.setTilt(0.27));
await wait(900);
const b = await st(); await shot('g-float');
report.balloonFloat = { over: b.gameOver, stack: b.stack.map(p=>p.type), popup: b.lastPopup, debrisKinds: null };

// C) explosive defused then re-armed when clump lost
await page.evaluate(() => window.__game.reset()); await wait(300);
for (const t of ['icecream','icecream','icecream']) await dropType(t);
await dropType('explosive');
const c0 = await st();
report.defuseState = { defused: c0.stack.map(p=>p.defused), clumps: c0.clumps };
// tilt enough to detach the explosive on top (th=0.30) but NOT the clump below
await page.evaluate(() => window.__game.setTilt(0.32));
await wait(800);
const c1 = await st(); await shot('g-rearm');
report.rearm = { over: c1.gameOver, stack: c1.stack.map(p=>({t:p.type,f:p.frozen})), popup: c1.lastPopup };

// D) miss-drop impossible? swing far and drop a standard
await page.evaluate(() => window.__game.reset()); await wait(300);
// wait for parcel, set strong lean to swing far? drop at swing extreme:
for (let i = 0; i < 30; i++) { const p = await st(); if (p.parcel) break; await wait(50); }
await page.evaluate(() => window.__game.drop());
await wait(1000);
const d = await st();
report.autoCatch = { stack: d.stack.length, popup: d.lastPopup };

fs.writeFileSync(`${OUT}/report3.json`, JSON.stringify({ report, logs }, null, 2));
console.log(JSON.stringify(report, null, 2));
await ctx.close(); await browser.close();
