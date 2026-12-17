import fs from 'node:fs';
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v4-3d';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });
await page.waitForTimeout(800);

// 1. WebGL context actually renders (3D build is the default; no fallback shipped)
const gl = await page.evaluate(() => {
  // fresh offscreen canvas for the raw-context probe: the live canvas is
  // owned by the renderer (webgl2), re-getting it would warn
  const probe = document.createElement('canvas');
  const g = probe.getContext('webgl2') || probe.getContext('webgl');
  const c = document.getElementById('gl');
  return {
    webglWorks: !!g,
    liveCanvasSized: c.width > 0 && c.height > 0,
    webglFlag: window.__game.state().webgl,
    info: window.R3D ? window.R3D.info() : null,
    scripts: [...document.scripts].map(s => s.src.split('/').pop()),
  };
});
await page.screenshot({ path: `${OUT}/3d-00-title.png` });

// 2. gameplay: several drops so the rig + stack + drone show
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
for (let i = 0; i < 6; i++) {
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(700);
}
await page.waitForTimeout(400);
const mid = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/3d-01-play.png` });

// 3. trailer tilt + parcel detaching in 3D
await page.evaluate(() => window.__game.setTilt(0.28));
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/3d-02-tilt.png` });
const tiltSt = await page.evaluate(() => window.__game.state());
await page.evaluate(() => window.__game.setTilt(0));

// 4. tall stack: camera rides up, bike still framed, biome shifts
// clear whatever is already in hand so a stray explosive can't wipe the run
await page.evaluate(() => { if (window.__game.state().parcel) window.__game.drop(); });
await page.waitForTimeout(900);
for (let i = 0; i < 8; i++) {
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(() => { const s = window.__game.state(); return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 18; }, null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(760);
}
const tall = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${OUT}/3d-03-tall.png` });

// 5. render stats after activity
const stats = await page.evaluate(() => window.R3D.info());

console.log(JSON.stringify({
  gl,
  midState: { stack: mid.stack.length, score: mid.score, webgl: mid.webgl, fps: mid.fps },
  tilt: { stack: tiltSt.stack.length, angle: tiltSt.angle },
  tall: { stack: tall.stack.length, depth: tall.depth, score: tall.score, webgl: tall.webgl, fps: tall.fps },
  stats, errors: errs,
}, null, 1));
await browser.close();
