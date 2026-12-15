import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
await p.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await p.waitForFunction(() => window.__game && window.__game.ready);
await p.evaluate(() => window.__game.start());
await p.waitForTimeout(900);
for (const t of ['fragile','icecream','balloon','explosive','standard']) {
  await p.evaluate((ty) => window.__game.spawn(ty), t);
  await p.waitForTimeout(900);
  await p.screenshot({ path: `rounds/critic-r1/tt-${t}.png` });
  console.log(t, JSON.stringify((await p.evaluate(() => window.__game.state())).parcel));
  await p.evaluate(() => window.__game.drop());
  await p.waitForTimeout(500);
}
await b.close();
