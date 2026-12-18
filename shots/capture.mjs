import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/current';
const recordVideo = process.env.RECORD_VIDEO !== '0';
fs.mkdirSync(OUT, { recursive: true });
if (recordVideo) fs.mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(), args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const contextOptions = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
if (recordVideo) contextOptions.recordVideo = { dir: `${OUT}/video`, size: { width: 390, height: 844 } };
const ctx = await browser.newContext(contextOptions);
const page = await ctx.newPage();
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 }).catch(()=>{});
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/00-title.png` });
// start
await page.evaluate(() => window.__game?.start?.()).catch(()=>{});
await page.waitForTimeout(800);
const states = [];
async function snap(name, ms) {
  await page.waitForTimeout(ms);
  const st = await page.evaluate(() => window.__game?.state?.() ?? null);
  states.push({ name, st });
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
await snap('01-start', 300);
// play: drop parcels on a rhythm, lean a little
for (let i = 0; i < 14; i++) {
  await page.evaluate(() => window.__game?.drop?.()).catch(()=>{});
  await page.waitForTimeout(420);
  if (i % 4 === 2) await page.evaluate(() => window.__game?.lean?.(0.35)).catch(()=>{});
  if (i % 4 === 3) await page.evaluate(() => window.__game?.lean?.(-0.25)).catch(()=>{});
  await page.waitForTimeout(120);
}
await page.evaluate(() => window.__game?.lean?.(0)).catch(()=>{});
await snap('02-stack', 300);
await snap('03-mid', 1500);
// force a stronger tilt to exercise falls
await page.evaluate(() => window.__game?.setTilt?.(0.35)).catch(()=>{});
await snap('04-tilt', 900);
await page.evaluate(() => window.__game?.start?.()).catch(()=>{});
await page.waitForTimeout(600);
await snap('05-restart', 300);
fs.writeFileSync(`${OUT}/states.json`, JSON.stringify({ url: URL, logs, states }, null, 2));
console.log(JSON.stringify({ logs: logs.slice(0, 30), states: states.map(s => ({ name: s.name, score: s.st?.score, angle: s.st?.angle, stack: s.st?.stack?.length, fps: s.st?.fps, over: s.st?.gameOver })) }, null, 2));
await ctx.close();
await browser.close();
