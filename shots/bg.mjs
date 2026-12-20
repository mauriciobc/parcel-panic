// Background-asset capture: title, street day, cloud tier, space tier.
// Run: OUT=rounds/bg-before node shots/bg.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/bg';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await (await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
})).newPage();
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/bg0-title.png` });

await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
async function settle() {
  await page.evaluate(() => { window.__game.lean(0); window.__game.setTilt(0); });
  await page.waitForTimeout(350);
}
async function land(type) {
  await page.waitForFunction(() => window.__game.state().incoming <= 0, null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(t => window.__game.spawn(t), type);
  await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, type, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => { const s = window.__game.state(); return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 18; }, null, { timeout: 6000 }).catch(() => {});
  await settle();
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(820);
  if (await page.evaluate(() => window.__game.state().gameOver)) {
    await page.evaluate(() => window.__game.start());
    await page.waitForTimeout(500);
  }
}

// street tier: 6 crates, day sky + skyline
for (let i = 0; i < 6; i++) await land('standard');
await settle();
await page.screenshot({ path: `${OUT}/bg1-street.png` });

// cloud tier: ~22 crates -> depth ~0.42
for (let i = 0; i < 16; i++) await land('standard');
await settle();
await page.screenshot({ path: `${OUT}/bg2-cloud.png` });

// space tier: 32 crates -> depth 1
for (let i = 0; i < 12; i++) await land('standard');
await settle();
await page.screenshot({ path: `${OUT}/bg3-space.png` });
const st = await page.evaluate(() => window.__game.state());
console.log('final stack', st.stack.length, 'depth', st.depth);

// desktop street frame (1280x800) for background composition
const dpage = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
dpage.on('pageerror', e => errs.push('[desktop pageerror] ' + e.message));
await dpage.goto(URL, { waitUntil: 'networkidle' });
await dpage.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });
await dpage.evaluate(() => window.__game.start());
await dpage.waitForTimeout(1600);
await dpage.evaluate(() => { window.__game.lean(0); window.__game.setTilt(0); });
await dpage.waitForTimeout(400);
await dpage.screenshot({ path: `${OUT}/bg4-desktop.png` });

console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await browser.close();
