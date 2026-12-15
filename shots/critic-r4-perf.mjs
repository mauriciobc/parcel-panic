import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const info = await page.evaluate(() => null).catch(() => null);
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 15000 });
const glInfo = await page.evaluate(() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2') || c.getContext('webgl'); if (!g) return 'NO-WEBGL'; const d = g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
for (let i = 0; i < 20; i++) { await page.evaluate(() => window.__game.spawn('standard')); await page.evaluate(() => window.__game.drop()); await page.waitForTimeout(150); }
const fps = [];
for (let i = 0; i < 8; i++) { fps.push((await page.evaluate(() => window.__game.state())).fps); await page.waitForTimeout(200); }
console.log(JSON.stringify({ glInfo, fpsAtTallStack: fps }));
await browser.close();
