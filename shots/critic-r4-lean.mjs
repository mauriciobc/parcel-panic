import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
async function series(tag, fn, n = 8) {
  const out = [];
  await fn();
  for (let i = 0; i < n; i++) { out.push(Number(((await page.evaluate(() => window.__game.state())).angle).toFixed(3))); await page.waitForTimeout(140); }
  console.log(tag, out.join(' '));
  return out;
}
// control: hook lean both ways
await series('hook+ ', () => page.evaluate(() => window.__game.lean(0.6)), 6);
await series('hook- ', () => page.evaluate(() => window.__game.lean(-0.6)), 6);
await series('hook0 ', () => page.evaluate(() => window.__game.lean(0)), 4);
// keyboard control
await page.keyboard.down('ArrowLeft');
await series('keyL  ', () => {}, 5);
await page.keyboard.up('ArrowLeft');
await page.keyboard.down('ArrowRight');
await series('keyR  ', () => {}, 5);
await page.keyboard.up('ArrowRight');
// real drag: fresh tilt positive, then drag right (should counter if sign dx>0)
await page.evaluate(() => window.__game.setTilt(0.18));
await page.mouse.move(195, 740); await page.mouse.down();
await series('dragR ', () => page.mouse.move(320, 740, { steps: 10 }), 8);
await series('holdR ', () => {}, 4);
// then drag far left
await series('dragL ', () => page.mouse.move(60, 740, { steps: 10 }), 8);
await page.mouse.up();
await series('after ', () => {}, 4);
await browser.close();
