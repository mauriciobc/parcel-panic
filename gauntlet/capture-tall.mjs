import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'gauntlet/blind/r2/2';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(), args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
const states = [];
async function snap(name) {
  const st = await page.evaluate(() => window.__game.state());
  states.push({ name, st });
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
// Build a tall tower: wait for each parcel to be ready in sim time (headless SwiftShader is slow).
for (let i = 0; i < 16; i++) {
  await page.waitForFunction(() => { const s = window.__game.state(); return s.parcel && s.incoming <= 0; }, null, { timeout: 15000 });
  const a = await page.evaluate(() => window.__game.state().angle);
  await page.evaluate(v => window.__game.lean(v), Math.max(-0.6, Math.min(0.6, -a * 2.5)));
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(900);
}
await page.evaluate(() => window.__game.lean(0));
await snap('f1');
await page.evaluate(() => window.__game.setTilt(0.20));
await page.waitForTimeout(250);
await snap('f2');
await page.evaluate(() => window.__game.setTilt(0.27));
await page.waitForTimeout(250);
await snap('f3');
await page.evaluate(() => window.__game.setTilt(-0.22));
await page.waitForTimeout(250);
await snap('f4');
fs.writeFileSync(`${OUT}/states.json`, JSON.stringify({ logs, states }, null, 2));
console.log(JSON.stringify({ logs: logs.filter(l => !l.includes('deprecated') && !l.includes('colorSpace')), states: states.map(s => ({ name: s.name, score: s.st.score, angle: s.st.angle, danger: s.st.danger, stack: s.st.stack.length })) }, null, 2));
await ctx.close();
await browser.close();
