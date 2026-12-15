import fs from "node:fs";
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v2-tall';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
await page.evaluate(() => window.__game.setSpeed(9));

const marks = { cloud: false, space: false, combo2: false };
let shotN = 0;
for (let i = 0; i < 40; i++) {
  await page.evaluate(() => { window.__game.spawn('standard'); });
  // wait until carrying
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 5000 }).catch(() => {});
  const st0 = await page.evaluate(() => window.__game.state());
  if (st0.combo >= 2) marks.combo2 = true;
  const d = st0.depth;
  if (d > 0.35 && !marks.cloud) { marks.cloud = true; }
  if (d > 0.7 && !marks.space) { marks.space = true; }
  // screenshot on key beats
  if ((d > 0.3 && d < 0.45 && shotN < 1) || (d > 0.75 && shotN < 2) || (d > 0.95 && shotN < 3)) {
    shotN++;
    await page.screenshot({ path: `${OUT}/tall-${shotN}-depth${d.toFixed(2)}.png` });
  }
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(760);
  if (i % 7 === 3) await page.evaluate(() => window.__game.lean(0.3));
  if (i % 7 === 5) await page.evaluate(() => window.__game.lean(-0.3));
  const st1 = await page.evaluate(() => window.__game.state());
  if (st1.gameOver) break;
}
await page.evaluate(() => window.__game.lean(0));
// final tall frame with drone in flight over clouds
const fin = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/tall-final.png` });
console.log(JSON.stringify({ logs: logs.slice(0, 20), marks, final: { stack: fin.stack.length, score: fin.score, combo: fin.combo, mult: fin.mult, depth: fin.depth, rival: fin.rival, fps: fin.fps, over: fin.gameOver } }, null, 1));
await ctx.close();
await browser.close();
