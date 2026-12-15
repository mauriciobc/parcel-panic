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
  return st();
}
async function waitStack(n, timeout = 8000) {
  for (let i = 0; i < timeout / 60; i++) { const s = await st(); if (s.stack.length === n && !s.parcel) return s; await wait(60); }
  return st();
}
const report = {};
// explosive stacked on 2, landed, then tilt-detach => BOOM
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard');
await waitStack(2);
await dropType('explosive');
const pre = await waitStack(3);
report.preLanded = { stack: pre.stack.map(p=>p.type), score: pre.score };
await page.evaluate(() => window.__game.setTilt(0.33));
await wait(900);
const a = await st();
await page.screenshot({ path: `${OUT}/g-boom.png` });
report.explosiveDetach = { over: a.gameOver, popup: a.lastPopup, stack: a.stack.length, score: a.score };
fs.writeFileSync(`${OUT}/report4.json`, JSON.stringify({ report }, null, 2));
console.log(JSON.stringify(report, null, 2));
await ctx.close(); await browser.close();
