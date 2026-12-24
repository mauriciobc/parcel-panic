import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'gauntlet/blind/r4/2';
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
await page.waitForTimeout(400);
const states = [];
async function snap(name) {
  const st = await page.evaluate(() => window.__game.state());
  states.push({ name, st });
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
// Build a clean 7-crate standard tower on a quiet road: wait for the claw to
// swing over the centre and keep the tower upright with a held lean.
let built = 0, tries = 0;
while (built < 7 && tries < 45) {
  tries++;
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => { const s = window.__game.state(); return s.parcel && s.incoming <= 0; }, null, { timeout: 15000 });
  for (let k = 0; k < 80; k++) {
    const s = await page.evaluate(() => window.__game.state());
    await page.evaluate(v => window.__game.lean(v), Math.max(-0.6, Math.min(0.6, -s.angle * 2.5)));
    if (Math.abs(s.clawX - 181) < 9 && Math.abs(s.angle) < 0.10) break;
    await page.waitForTimeout(25);
  }
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(1100);
  built = await page.evaluate(() => window.__game.state().stack.length);
}
await page.evaluate(() => window.__game.lean(0));
await page.waitForTimeout(7000); // let landing popups and banners fade
// clean frames at the hinge onset (~0.55) and near the brink (~0.85): set the
// tilt, let exactly one simulation frame run so danger/G renders match, snap.
async function frameAt(name, rad) {
  await page.evaluate(a => window.__game.setTilt(a), rad);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await snap(name);
}
await frameAt('f1-055', 0.17);
await frameAt('f2-085', 0.255);
fs.writeFileSync(`${OUT}/states.json`, JSON.stringify({ logs, states }, null, 2));
console.log(JSON.stringify({ logs: logs.filter(l => !l.includes('deprecated') && !l.includes('colorSpace')), states: states.map(s => ({ name: s.name, angle: s.st.angle, danger: s.st.danger, stack: s.st.stack.length, score: s.st.score })) }, null, 2));
await ctx.close();
await browser.close();
