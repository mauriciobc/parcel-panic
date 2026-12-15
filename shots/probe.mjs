import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
for (let i = 0; i < 16; i++) {
  const st = await page.evaluate(() => { const s = window.__game.state(); window.__game.drop(); return s; });
  console.log(i, JSON.stringify({ p: st.parcel?.type, stack: st.stack.length, score: st.score, ang: st.angle }));
  await page.waitForTimeout(420);
}
await browser.close();
