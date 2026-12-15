import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
for (let i = 0; i < 4; i++) {
  await page.evaluate(() => window.__game.spawn('icecream'));
  // wait until carrying icecream
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'icecream', null, { timeout: 4000 });
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(950);
}
const st = await page.evaluate(() => window.__game.state());
console.log(JSON.stringify({ stack: st.stack.map(s => s.type), frozen: st.stack.map(s => !!s.frozen), score: st.score }, null, 1));
await browser.close();
