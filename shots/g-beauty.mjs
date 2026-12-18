import fs from 'node:fs';
import { chromium } from 'playwright';
const OUT = process.env.OUT || 'rounds/g0-baseline';
fs.mkdirSync(OUT, { recursive: true });
const chrome = process.env.CHROME ||
  (process.platform === 'win32'
    ? `${process.env.LOCALAPPDATA}\\ms-playwright\\chromium-1228\\chrome-win64\\chrome.exe`
    : '/usr/bin/chromium');
const browser = await chromium.launch({
  executablePath: chrome,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await (await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
})).newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto('http://127.0.0.1:8765/src/index.html', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 20000 });

async function revive() {
  if (await page.evaluate(() => window.__game.state().gameOver)) {
    await page.evaluate(() => window.__game.start());
    await page.waitForTimeout(500);
  }
}

async function stabilize() {
  await page.evaluate(() => {
    window.__game.lean(0);
    window.__game.setTilt(0);
  });
}

async function land(type) {
  await revive();
  await stabilize();
  await page.waitForFunction(() => {
    const s = window.__game.state();
    return s.incoming <= 0 && s.route && s.route.phase === 'ride';
  }, null, { timeout: 8000 }).catch(() => {});
  const before = await page.evaluate(() => window.__game.state().stack.length);
  await page.evaluate(t => window.__game.spawn(t), type);
  await page.waitForFunction(t => {
    const s = window.__game.state();
    return s.parcel && s.parcel.type === t && s.incoming <= 0;
  }, type, { timeout: 5000 }).catch(() => {});
  await stabilize();
  await page.waitForFunction(() => {
    const s = window.__game.state();
    return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 14;
  }, null, { timeout: 7000 }).catch(() => {});
  await page.evaluate(() => window.__game.drop());
  await page.waitForFunction(n => {
    const s = window.__game.state();
    return s.stack.length > n || s.gameOver;
  }, before, { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(700);
  await revive();
  await stabilize();
}

await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/00-start.png` });

/* short mid stack for critic street compare (lean 0, calm composition) */
const streetSeq = ['standard', 'standard', 'icecream', 'standard', 'fragile', 'standard', 'standard', 'standard'];
for (const t of streetSeq) await land(t);
await stabilize();
await page.waitForTimeout(600);
let mid = await page.evaluate(() => window.__game.state().stack.length);
/* top up to ~6–10 if a drop missed */
for (const t of ['standard', 'standard', 'standard', 'standard']) {
  mid = await page.evaluate(() => window.__game.state().stack.length);
  if (mid >= 6) break;
  await land(t);
}
await stabilize();
await page.waitForTimeout(500);
/* G7: quiet HUD, force shadows, lock street speed, wait until city + store on screen */
await page.evaluate(() => {
  window.__beauty = true;
  window.__game.setSpeed?.(6);
  window.R3D?.forceQuality?.();
});
await page.waitForFunction(() => {
  const r = window.R3D;
  if (!r || !r.info) return false;
  const dbg = r.info().dbg;
  if (!dbg || !dbg.city) return false;
  return typeof r.streetReady === 'function' ? r.streetReady() : true;
}, null, { timeout: 10000 }).catch(() => {});
/* settle camera after quality/speed poke */
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/04-street.png` });
const streetGate = await page.evaluate(() => {
  const r = window.R3D;
  return {
    city: !!(r && r.info && r.info().dbg && r.info().dbg.city),
    streetReady: !!(r && r.streetReady && r.streetReady()),
    depth: r && r.info ? r.info().dbg.depth : null,
    stack: window.__game.state().stack.length,
  };
});
await page.evaluate(() => { window.__beauty = false; });

const seq = ['balloon', 'standard', 'standard', 'icecream', 'standard', 'explosive', 'standard'];
for (const t of seq) await land(t);
await stabilize();
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/01-stack.png` });

await page.evaluate(() => window.__game.spawn('explosive'));
await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'explosive', null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/02-carry.png` });
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(1000);

await page.evaluate(() => window.__game.setSpeed(10));
for (let i = 0; i < 18; i++) {
  await land('standard');
  if (await page.evaluate(() => window.__game.state().gameOver)) break;
}
await stabilize();
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/03-tall.png` });

const st = await page.evaluate(() => window.__game.state());
console.log(JSON.stringify({
  stack: st.stack.length,
  streetStack: mid,
  streetGate,
  score: st.score,
  fps: st.fps,
  over: st.gameOver,
  errs,
}, null, 1));
await browser.close();
