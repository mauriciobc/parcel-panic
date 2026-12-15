import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r5-gate';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
const st = () => page.evaluate(() => window.__game.state());
const wait = ms => page.waitForTimeout(ms);
async function dropType(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 40; i++) { const p = await st(); if (p.parcel && p.parcel.type === type) break; await wait(50); }
  await page.evaluate(() => window.__game.drop());
  await wait(1600);
  return st();
}
// steady fusion: 3 icecreams, wait 3s after last
for (const t of ['icecream','icecream','icecream']) await dropType(t);
await wait(2500);
await page.screenshot({ path: `${OUT}/steady-fusion.png` });
// steady mixed stack of 8
await page.evaluate(() => window.__game.reset()); await wait(300);
for (const t of ['standard','standard','standard','standard','standard','standard','standard']) await dropType(t);
await page.screenshot({ path: `${OUT}/steady-tall8.png` });
const s = await st();
console.log(JSON.stringify({ stack: s.stack.map(p=>p.type), score: s.score, angle: s.angle }));
await ctx.close(); await browser.close();
