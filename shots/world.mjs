// R5 world-presentation beauty harness: grounded street, stack believability,
// rival readability, biome depth, HUD nits. Run: OUT=rounds/v5-world node shots/world.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v5-world';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });
await page.screenshot({ path: `${OUT}/w0-title.png` });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);

// mixed-type low stack: street life + grounded rig + straps
const mixTypes = ['standard', 'icecream', 'balloon', 'fragile'];
for (const t of mixTypes) {
  await page.evaluate(t => window.__game.spawn(t), t);
  await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, t, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(820);
}
await page.waitForTimeout(500);
const low = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/w1-street.png` });

// tall mid-stack with rival in frame
for (let i = 0; i < 10; i++) {
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(780);
}
const mid = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/w2-tall-rival.png` });

// push into cloud tier
for (let i = 0; i < 10; i++) {
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(760);
  if (await page.evaluate(() => window.__game.state().gameOver)) break;
}
const high = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/w3-cloud.png` });

// camera-fit regression: at 41+ crates the stack top must sit below the top
// HUD band and the bike/base must stay on-screen
for (let tries = 0; tries < 150 && (await page.evaluate(() => window.__game.state().stack.length)) < 41; tries++) {
  if (await page.evaluate(() => window.__game.state().gameOver)) { await page.evaluate(() => window.__game.start()); await page.waitForTimeout(500); }
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => { const s = window.__game.state(); return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 10; }, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(760);
}
await page.waitForTimeout(700);
const fit = await page.evaluate(() => {
  const st = window.R3D.stackTopScreen();
  const base = window.R3D.project(70, 0, 0);
  return { stack: window.__game.state().stack.length, topY: Math.round(st.y), baseY: Math.round(base.y) };
});
await page.screenshot({ path: `${OUT}/w5-fit41.png` });
const fitOk = fit.topY > 210 && fit.baseY < 700 && fit.baseY > fit.topY;

// defuse telegraph on the HUD: frozen clump + explosive incoming
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
for (const t of ['icecream', 'icecream']) {
  await page.evaluate(t => window.__game.spawn(t), t);
  await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, t, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(800);
}
await page.evaluate(() => window.__game.spawn('explosive'));
await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'explosive', null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(250);
const def = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/w4-defuse-hud.png` });

// fps probe: 3s of steady play at current stack
const fps = await page.evaluate(() => new Promise(res => {
  const s0 = window.__game.state().fps;
  setTimeout(() => res({ instant: s0, ema: window.__game.state().fps }), 3000);
}));
const info = await page.evaluate(() => window.R3D.info());
console.log(JSON.stringify({
  errors: errs,
  low: { stack: low.stack.length, score: low.score, depth: +low.depth.toFixed(2), fps: low.fps },
  mid: { stack: mid.stack.length, depth: +mid.depth.toFixed(2), fps: mid.fps },
  high: { stack: high.stack.length, depth: +high.depth.toFixed(2), fps: high.fps, over: high.gameOver },
  defuse: { stack: def.stack.map(s => s.type), carrying: def.parcel && def.parcel.type, fps: def.fps },
  fit, fitOk,
  fpsProbe: fps,
  r3d: info,
}, null, 1));
await browser.close();
