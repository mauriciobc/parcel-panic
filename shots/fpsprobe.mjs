import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
await page.evaluate(() => window.__game.setSpeed(9));
const rows = [];
for (let i = 0; i < 44; i++) {
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(740);
  const s = await page.evaluate(() => window.__game.state());
  rows.push({ n: s.stack.length, fps: s.fps, depth: +s.depth.toFixed(2) });
  if (s.gameOver) break;
}
console.log(JSON.stringify(rows));
await browser.close();
