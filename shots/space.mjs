// Full space tier (depth -> 1) with top-up until32 crates stick.
import fs from 'node:fs';
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/bg-after';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await (await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
})).newPage();
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);

async function land(type) {
  await page.waitForFunction(() => window.__game.state().incoming <= 0, null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(t => window.__game.spawn(t), type);
  await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, type, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => { const s = window.__game.state(); return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 18; }, null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(() => { window.__game.lean(0); window.__game.setTilt(0); });
  await page.waitForTimeout(320);
  const n = await page.evaluate(() => window.__game.state().stack.length);
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(840);
  const s = await page.evaluate(() => window.__game.state());
  if (s.gameOver) { await page.evaluate(() => window.__game.start()); await page.waitForTimeout(500); }
  return s.stack.length > n;
}
let tries = 0;
while (tries < 60) {
  const n = await page.evaluate(() => window.__game.state().stack.length);
  if (n >= 32) break;
  tries++;
  if (await page.evaluate(() => window.__game.state().gameOver)) {
    // restart loses the tower; only bail out after many tries
    if (tries > 45) break;
    await page.evaluate(() => window.__game.start());
    await page.waitForTimeout(500);
  }
  await land('standard');
}
await page.evaluate(() => { window.__game.lean(0); window.__game.setTilt(0); });
await page.waitForTimeout(900);
const st = await page.evaluate(() => window.__game.state());
console.log('stack', st.stack.length, 'depth', st.depth, 'tries', tries);
await page.screenshot({ path: `${OUT}/bg5-space-full.png` });
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await browser.close();
