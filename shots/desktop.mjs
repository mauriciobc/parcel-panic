import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v1';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });

/* ---- 1280x800 desktop: mouse drag lean + click drop ---- */
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
// click-drop x9 with drags between
for (let i = 0; i < 9; i++) {
  await page.mouse.click(640, 500);
  await page.waitForTimeout(430);
  if (i === 3 || i === 6) { // drag to lean
    await page.mouse.move(640, 500);
    await page.mouse.down();
    await page.mouse.move(640 + 150, 500, { steps: 6 });
    await page.mouse.up();
  }
}
const st1 = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/d1-desktop-play.png` });
// space key drop
await page.keyboard.press('Space');
await page.waitForTimeout(500);
const st2 = await page.evaluate(() => window.__game.state());
// keyboard lean
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(400);
const st3 = await page.evaluate(() => window.__game.state());
await page.keyboard.up('ArrowRight');
// force tilt to trigger falls
await page.evaluate(() => window.__game.setTilt(0.4));
await page.waitForTimeout(700);
const st4 = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/d2-desktop-tilt.png` });
console.log(JSON.stringify({ desktop: true, afterDrops: { stack: st1.stack.length, score: st1.score, angle: st1.angle, fps: st1.fps }, afterSpace: { stack: st2.stack.length }, leanRight: { angle: st3.angle }, afterTilt: { stack: st4.stack.length, over: st4.gameOver, angle: st4.angle }, logs: logs.slice(0, 10) }, null, 1));
await ctx.close();

/* ---- 390x844 touch: synthetic pointer drag (touch pointerType) + tap drop ---- */
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page2 = await ctx2.newPage();
await page2.goto(URL, { waitUntil: 'networkidle' });
await page2.waitForFunction(() => window.__game && window.__game.ready);
await page2.touchscreen.tap(195, 500); // starts run via tap
await page2.waitForTimeout(700);
// tap = short pointer down/up on canvas -> drop
for (let i = 0; i < 5; i++) { await page2.touchscreen.tap(195, 500); await page2.waitForTimeout(500); }
const t1 = await page2.evaluate(() => window.__game.state());
// synthetic touch drag to lean
await page2.evaluate(() => {
  const cv = document.getElementById('game');
  const fire = (type, x) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: 500, bubbles: true }));
  fire('pointerdown', 195);
  for (let k = 1; k <= 6; k++) fire('pointermove', 195 + k * 10);
  setTimeout(() => fire('pointerup', 255), 120);
});
await page2.waitForTimeout(500);
const t2 = await page2.evaluate(() => window.__game.state());
await page2.screenshot({ path: `${OUT}/m1-mobile-touch.png` });
console.log(JSON.stringify({ touch: true, afterTaps: { stack: t1.stack.length, score: t1.score }, afterDrag: { angle: t2.angle, running: t2.running } }, null, 1));
await ctx2.close();
await browser.close();
