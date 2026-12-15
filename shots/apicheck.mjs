import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const reqs = [];
page.on('request', r => reqs.push(r.url().replace('http://127.0.0.1:8765', '')));
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
// setSpeed
await page.evaluate(() => window.__game.setSpeed(12));
await page.waitForTimeout(600);
const s1 = await page.evaluate(() => window.__game.state());
// spawn: force next parcel type
await page.evaluate(() => window.__game.spawn('icecream'));
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(900);
const s2 = await page.evaluate(() => window.__game.state());
// spawn onto existing icecream to force fusion if chained: drop again
await page.evaluate(() => window.__game.spawn('icecream'));
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(900);
const s3 = await page.evaluate(() => window.__game.state());
// lean response check
const a0 = (await page.evaluate(() => window.__game.state())).angle;
await page.evaluate(() => window.__game.lean(0.6));
await page.waitForTimeout(350);
const a1 = (await page.evaluate(() => window.__game.state())).angle;
await page.evaluate(() => window.__game.lean(0));
console.log(JSON.stringify({
  speedAfterSet: s1.speed,
  spawnedIceCream: s2.parcel === null ? (s2.stack[s2.stack.length - 1]?.type) : s2.parcel.type,
  stackTypes: s3.stack.map(x => x.type),
  frozenFlags: s3.stack.map(x => !!x.frozen),
  leanDelta: +(a1 - a0).toFixed(3),
  requests: reqs,
  errors: errs,
}, null, 1));
await browser.close();
