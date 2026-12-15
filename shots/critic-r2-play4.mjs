import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(400);
const report = {};
async function doSpawn(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => window.__game.state());
    if (s.parcel && s.parcel.type === type) return true;
    if (s.gameOver) return false;
    await page.waitForTimeout(120);
  }
  return false;
}
async function doDrop() { await page.evaluate(() => window.__game.drop()); await page.waitForTimeout(900); return await page.evaluate(() => window.__game.state()); }
for (let i = 0; i < 3; i++) { await doSpawn('standard'); await doDrop(); }
await page.evaluate(() => { window.__game.setTilt(0.26); });
await page.waitForTimeout(100);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 80, y: 620 }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 620 }] });
const samples = [];
for (let i = 0; i < 6; i++) { samples.push((await page.evaluate(() => window.__game.state())).angle); await page.waitForTimeout(250); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
report.dragRight = samples.map(v => +v.toFixed(3));
// keyboard lean: hold ArrowLeft
await page.evaluate(() => { window.__game.setTilt(0.26); });
await page.keyboard.down('ArrowLeft');
const ks = [];
for (let i = 0; i < 5; i++) { ks.push((await page.evaluate(() => window.__game.state())).angle); await page.waitForTimeout(200); }
await page.keyboard.up('ArrowLeft');
report.keyLean = ks.map(v => +v.toFixed(3));
report.consoleErrors = logs.slice(0, 5);
console.log(JSON.stringify(report, null, 1));
await ctx.close(); await browser.close();
