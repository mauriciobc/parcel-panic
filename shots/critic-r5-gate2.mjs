import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r5-gate';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
const report = {};
await page.evaluate(() => window.__game.start());
const st = () => page.evaluate(() => window.__game.state());
const shot = n => page.screenshot({ path: `${OUT}/${n}.png` });
const wait = ms => page.waitForTimeout(ms);

async function dropType(type) {
  await page.evaluate(t => window.__game.spawn(t), type);
  // wait until the swinging parcel is the forced type (appear takes <= 0.8s)
  for (let i = 0; i < 40; i++) {
    const p = await st();
    if (p.parcel && p.parcel.type === type) break;
    await wait(50);
  }
  const before = await st();
  if (!before.parcel) return null;
  await page.evaluate(() => window.__game.drop());
  await wait(1300);
  return st();
}

// 1. five types readability + values
for (const t of ['standard','fragile','icecream','balloon','explosive']) {
  await page.evaluate(() => window.__game.reset());
  await wait(300);
  const s = await dropType(t);
  await shot(`t-${t}`);
  report[`type_${t}`] = s ? { parcelValue: s.parcel, stack: s.stack.map(p=>p.type), score: s.score, over: s.gameOver, popup: s.lastPopup } : 'spawn/drop failed';
}

// 2. ice cream run fusion (3 same-type contiguous)
await page.evaluate(() => window.__game.reset()); await wait(300);
let s = null;
for (const t of ['icecream','icecream','icecream']) { s = await dropType(t); if (!s) break; }
await shot('g-fusion');
report.fusion = s ? { stack: s.stack, score: s.score, clumps: s.clumps, popup: s.lastPopup, over: s.gameOver } : 'fail';

// 3. frozen clump changes physics: hold strong lean, angle should stay small
if (s && !s.gameOver) {
  await page.evaluate(() => window.__game.lean(0.9));
  await wait(900);
  const aF = (await st()).angle;
  await page.evaluate(() => window.__game.lean(0));
  report.fusionPhysics = { angleUnderStrongLean: aF };
}

// 4. explosive dropped = wipe/game over
await page.evaluate(() => window.__game.reset()); await wait(300);
await page.evaluate(() => window.__game.start());
await wait(200);
let e1 = await dropType('explosive');
await shot('g-explosive-drop');
report.explosiveDrop = e1 ? { over: e1.gameOver, score: e1.score, stack: e1.stack.length, popup: e1.lastPopup } : 'fail';

// 5. defuse synergy: frozen clump + explosive on top
await page.evaluate(() => window.__game.reset()); await wait(300);
for (const t of ['icecream','icecream','icecream']) s = await dropType(t);
const d0 = await st();
report.clumpReady = { frozen: d0.stack.filter(p=>p.frozen).length, defuseReady: d0.defuseReady };
const e2 = await dropType('explosive');
await shot('g-defuse');
report.defuse = e2 ? { stack: e2.stack.map(p=>({t:p.type,f:p.frozen,def:p.defused})), over: e2.gameOver, popup: e2.lastPopup } : 'fail';

// 6. fragile cracks at 0.65x tilt (0.30*0.65 = 0.195)
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard'); await dropType('fragile');
await page.evaluate(() => window.__game.setTilt(0.22));
await wait(800);
const f1 = await st(); await shot('g-fragile');
report.fragile = { stack: f1.stack.map(p=>p.type), over: f1.gameOver, popup: f1.lastPopup };

// fragile insulated by clump: full 0.30 threshold
await page.evaluate(() => window.__game.reset()); await wait(300);
for (const t of ['icecream','icecream','icecream']) s = await dropType(t);
await dropType('fragile');
await page.evaluate(() => window.__game.setTilt(0.22));
await wait(800);
const f2 = await st(); await shot('g-insulated');
report.insulated = { stack: f2.stack.map(p=>({t:p.type,i:p.insulated})), over: f2.gameOver };

// 7. balloon: floats away instead of ruining run
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('standard');
let b1 = await dropType('balloon');
await page.evaluate(() => window.__game.setTilt(0.5));
await wait(1200);
const b2 = await st(); await shot('g-balloon');
report.balloon = { afterTiltStack: b2.stack.map(p=>p.type), over: b2.gameOver, popup: b2.lastPopup };

// 8. lean counters tilt visibly
await page.evaluate(() => window.__game.reset()); await wait(300);
for (let i=0;i<3;i++) await dropType('standard');
await page.evaluate(() => window.__game.setTilt(0.25));
await wait(400);
const beforeLean = (await st()).angle;
await page.evaluate(() => window.__game.lean(-0.9));
await wait(1000);
const afterLean = (await st()).angle;
await page.evaluate(() => window.__game.lean(0));
await shot('g-lean');
report.leanCounter = { beforeLean, afterLean };

// 9. top-parcel fall readable: medium tilt, watch stack shrink
await page.evaluate(() => window.__game.reset()); await wait(300);
for (let i=0;i<4;i++) await dropType('standard');
const n0 = (await st()).stack.length;
await page.evaluate(() => window.__game.setTilt(0.29));
await wait(1000);
const n1 = await st();
await shot('g-topfall');
report.topFall = { before: n0, after: n1.stack.length, over: n1.gameOver, popup: n1.lastPopup };

fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, logs: logs.slice(0,40) }, null, 2));
console.log(JSON.stringify(report, null, 2));
await ctx.close(); await browser.close();
