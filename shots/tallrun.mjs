import fs from "node:fs";
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v2-tall';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(), args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
await page.evaluate(() => {
  window.__game.setSpeed(12);
  // Keep the physics stable so this capture measures rendering at height,
  // rather than how long an automated player can balance.
  window.__reviewLevel = setInterval(() => window.__game.setTilt(0), 100);
});
const milestones = new Set([8, 16, 24, 32, 40]);
let lastShot = 0, successes = 0, attempts = 0, checkpointShot = false;
while (successes < 40 && attempts < 80) {
  attempts++;
  const start = await page.evaluate(() => window.__game.state());
  if (start.route.phase !== 'ride') break;
  const before = start.stack.length;
  await page.evaluate(() => { window.__game.spawn('standard'); });
  // Release inside the browser frame where the swinging claw is centered;
  // this avoids a delayed automation click after the target has moved away.
  await page.evaluate(() => {
    window.__reviewDropped = false;
    const release = () => {
      const s = window.__game.state();
      if (s.route.phase !== 'ride' || s.gameOver) { window.__reviewDropped = 'stop'; return; }
      if (s.parcel && s.incoming === 0 && Math.abs(s.clawX - s.aimX) < 10) {
        window.__game.drop(); window.__reviewDropped = true; return;
      }
      requestAnimationFrame(release);
    };
    release();
  });
  await page.waitForFunction(() => window.__reviewDropped !== false, null, { timeout: 15000 });
  if (await page.evaluate(() => window.__reviewDropped === 'stop')) break;
  const landed = await page.waitForFunction(n => { const s = window.__game.state(); return s.stack.length > n || s.gameOver; }, before, { timeout: 3500 }).then(() => true).catch(() => false);
  const st = await page.evaluate(() => window.__game.state());
  if (!landed) {
    console.log(JSON.stringify({ missed: attempts, stack: st.stack.length, parcel: st.parcel, incoming: st.incoming, route: st.route.phase, lastPopup: st.lastPopup }));
    if (st.gameOver || st.route.phase !== 'ride') break;
    continue;
  }
  successes++;
  if (milestones.has(st.stack.length) && st.stack.length > lastShot) {
    lastShot = st.stack.length;
    await page.screenshot({ path: `${OUT}/tall-${st.stack.length}.png` });
  }
  if (Math.floor(st.score / 500) > Math.floor(start.score / 500)) {
    await page.screenshot({ path: `${OUT}/milestone-${Math.floor(st.score / 500) * 500}.png` });
    console.log(JSON.stringify({ milestone: Math.floor(st.score / 500) * 500, lastPopup: st.lastPopup, stack: st.stack.length }));
  }
  if (!checkpointShot && st.route.phase === 'ride' && st.route.left <= 60 && st.route.left > 40) {
    checkpointShot = true;
    await page.screenshot({ path: `${OUT}/checkpoint-warning.png` });
  }
  if (st.gameOver || st.stack.length <= before) break;
}
await page.evaluate(() => clearInterval(window.__reviewLevel));
const fin = await page.evaluate(() => window.__game.state());
const render = await page.evaluate(() => window.R3D.info());
await page.screenshot({ path: `${OUT}/tall-final.png` });
const visibleCrates = render.dbg && render.dbg.slots.vis;
if (fin.stack.length < 20) throw new Error(`controlled run reached only ${fin.stack.length} crates`);
if (visibleCrates !== fin.stack.length) throw new Error(`visible crate models ${visibleCrates} != stack ${fin.stack.length}`);
console.log(JSON.stringify({ logs: logs.slice(0, 20), final: { attempts, stack: fin.stack.length, visibleCrates, score: fin.score, speed: fin.speed, route: fin.route, fps: fin.fps, over: fin.gameOver, render: render.dbg }, }, null, 1));
await ctx.close();
await browser.close();
