import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);

async function land(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, type, { timeout: 4000 });
  await page.evaluate(() => window.__game.drop());
  await page.waitForFunction(t => window.__game.state().parcel === null, null, { timeout: 3000 });
  await page.waitForTimeout(700);
}
await page.evaluate(() => window.__game.start());

// FRAGILE cracks at lower tilt
await land('fragile');
await page.evaluate(() => window.__game.setTilt(0.21));
await page.waitForTimeout(800);
const fragile = await page.evaluate(() => window.__game.state());
await page.evaluate(() => window.__game.setTilt(0));
await page.waitForTimeout(300);

// BALLOON floats away, stack survives
await land('balloon');
await page.evaluate(() => window.__game.setTilt(0.27));
await page.waitForTimeout(800);
const balloon = await page.evaluate(() => window.__game.state());
await page.evaluate(() => window.__game.setTilt(0));
await page.waitForTimeout(300);

// EXPLOSIVE wipe -> game over
await land('explosive');
await page.evaluate(() => window.__game.setTilt(0.35));
await page.waitForTimeout(900);
const boom = await page.evaluate(() => window.__game.state());
// restart via API
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(400);
const after = await page.evaluate(() => window.__game.state());
console.log(JSON.stringify({
  fragileCracked: { stackAfter: fragile.stack.length, running: fragile.running },
  balloonFloated: { stackAfter: balloon.stack.length, running: balloon.running, combo: balloon.combo },
  explosiveBoom: { over: boom.gameOver, stack: boom.stack.length },
  restart: { running: after.running, stack: after.stack.length, score: after.score },
  errors: errs,
}, null, 1));
await browser.close();
