import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v3-syn';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);

async function st() { return page.evaluate(() => window.__game.state()); }
async function land(type) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.waitForFunction(() => window.__game.state().incoming <= 0, null, { timeout: 6000 }).catch(() => {});
    const n0 = (await page.evaluate(() => window.__game.state())).stack.length;
    await page.evaluate(t => window.__game.spawn(t), type);
    await page.waitForFunction(t => window.__game.state().parcel && window.__game.state().parcel.type === t, type, { timeout: 5000 });
    await page.waitForFunction(() => { const s = window.__game.state(); return s.incoming <= 0 && Math.abs(s.clawX - s.stackX) < 10; }, null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => window.__game.drop());
    await page.waitForFunction(() => window.__game.state().parcel === null, null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(800);
    if ((await page.evaluate(() => window.__game.state())).stack.length > n0) return;
  }
}
// tilt until the stack shrinks to `target` (top parcel detaches each time)
async function tiltDown(target) {
  for (let i = 0; i < 8; i++) {
    const s = await st();
    if (s.stack.length <= target || s.gameOver) return s;
    await page.evaluate(() => window.__game.setTilt(0.34));
    await page.waitForTimeout(700);
  }
  return st();
}
const R = {};

// ---- 1. DEFUSE: explosive lands on a frozen clump -> defused, keeps 50 ----
await land('icecream');
await land('icecream');
let s = await st();
R.frozenPair = { frozen: s.stack.map(x => x.frozen), clumps: s.clumps };
await land('explosive');
s = await st();
R.defuse = {
  topType: s.stack.at(-1).type, defused: s.stack.at(-1).defused, value: s.stack.at(-1).value,
  lastPopup: s.lastPopup, running: s.running,
};
await page.screenshot({ path: `${OUT}/syn-1-defused.png` });

// ---- 2. forced fall of the DEFUSED explosive -> inert, run survives ----
await page.evaluate(() => window.__game.setTilt(0.34));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/syn-2-inert-fall.png` });
s = await st();
R.inertFall = { over: s.gameOver, running: s.running, stack: s.stack.length, frozenRemain: s.stack.filter(x => x.frozen).length };

// ---- 3. frozen clump removed -> explosive RE-ARMS, then detonates ----
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
await land('explosive');
await land('icecream');
await land('icecream');
s = await st();
R.rearmBefore = { stack: s.stack.map(x => x.type), defused: s.stack.map(x => x.defused) };
s = await tiltDown(2);
R.rearm = {
  stack: s.stack.map(x => x.type), defused: s.stack.map(x => x.defused),
  lastPopup: s.lastPopup, running: s.running,
};
await page.screenshot({ path: `${OUT}/syn-3-rearm.png` });
await page.evaluate(() => window.__game.setTilt(0.34));
await page.waitForTimeout(900);
s = await st();
R.rearmDetonates = { over: s.gameOver, reason: 'explosive no longer protected' };

// ---- 4. INSULATED: fragile on a frozen clump keeps the 0.30 threshold ----
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
await land('icecream');
await land('icecream');
await land('fragile');
s = await st();
R.insulatedFlag = { insulated: s.stack.at(-1).insulated, type: s.stack.at(-1).type };
await page.evaluate(() => window.__game.setTilt(0.21)); // cracks fragile at 0.195 when NOT insulated
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/syn-4-insulated.png` });
s = await st();
R.insulatedSurvives = { stack: s.stack.length, running: s.running };
await page.evaluate(() => window.__game.setTilt(0.34));
await page.waitForTimeout(900);
s = await st();
R.insulatedCracksAtNormal = { stack: s.stack.length, running: s.running };

// ---- 5. ice cream freezes a same-type RUN (2 standards + ice cream) ----
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
await land('standard');
await land('standard');
await land('icecream');
s = await st();
R.runFreeze = {
  stack: s.stack.map(x => x.type), frozen: s.stack.map(x => x.frozen),
  lastPopup: s.lastPopup, clumps: s.clumps,
};
await page.screenshot({ path: `${OUT}/syn-5-runfreeze.png` });

// ---- 6. lean(v) holds a steady angle for >= 2s; lean(0) clears ----
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
await page.evaluate(() => window.__game.lean(0.2));
await page.waitForTimeout(1000); // settle
const samples = [];
for (let i = 0; i < 6; i++) { samples.push((await st()).angle); await page.waitForTimeout(400); }
await page.evaluate(() => window.__game.lean(0));
await page.waitForTimeout(700);
s = await st();
const spread = Math.max(...samples) - Math.min(...samples);
const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
R.leanHold = { samples: samples.map(v => +v.toFixed(4)), spread: +spread.toFixed(4), mean: +mean.toFixed(4), afterClear: s.angle, heldSeconds: 6 * 0.4 + 1 };

// ---- 7. natural-input session (no forced types): synergy sightings ----
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(500);
let sight = { defused: 0, insulated: 0, clumps: 0, hints: [] }, drops = 0;
for (let i = 0; i < 36 && !(await st()).gameOver; i++) {
  await page.evaluate(() => window.__game.drop?.());
  await page.waitForTimeout(470);
  if (i % 6 === 2) await page.evaluate(() => window.__game.lean?.(0.22));
  if (i % 6 === 4) await page.evaluate(() => window.__game.lean?.(-0.18));
  await page.waitForTimeout(110);
  const s2 = await st();
  drops++;
  sight.clumps = Math.max(sight.clumps, s2.clumps);
  if (s2.stack.some(x => x.defused)) sight.defused++;
  if (s2.stack.some(x => x.insulated)) sight.insulated++;
  if (s2.lastPopup && /DEFUS|FROZEN|FUSED|INSULAT/.test(s2.lastPopup) && !sight.hints.includes(s2.lastPopup)) sight.hints.push(s2.lastPopup);
}
await page.evaluate(() => window.__game.lean(0));
s = await st();
R.naturalPlay = { ...sight, drops, finalStack: s.stack.length, over: s.gameOver, score: s.score };

R.errors = errs;
fs.writeFileSync(`${OUT}/synergy.json`, JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
await browser.close();
