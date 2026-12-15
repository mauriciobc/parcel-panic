import { chromium } from 'playwright';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r5-gate';
fs.mkdirSync(OUT, { recursive: true });
import fs from 'node:fs';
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
await page.waitForTimeout(500);
const st = () => page.evaluate(() => window.__game.state());
const shot = n => page.screenshot({ path: `${OUT}/${n}.png` });
const wait = ms => page.waitForTimeout(ms);

// --- 1. five types: values + visibility ---
for (const t of ['standard','fragile','icecream','balloon','explosive']) {
  await page.evaluate(t => window.__game.reset(), t);
  await page.waitForTimeout(200);
  const s0 = await st();
  await page.evaluate(t => window.__game.spawn(t), t);
  await page.waitForTimeout(100);
  const s1 = await st();
  await shot(`t-${t}`);
  report[`spawn_${t}`] = { parcel: s1.parcel, stackTypes: s1.stack.map(p=>p.type) };
}

// --- 2. top-parcel fall + lean counter readability ---
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
await page.evaluate(() => window.__game.setTilt(0.4));
await wait(700);
const sFall = await st();
await shot('g-fall');
// lean counter: hold lean and see angle respond
await page.evaluate(() => window.__game.lean(-0.6));
await wait(600);
const sLean = await st();
await shot('g-lean');
report.fall = { stack: sFall.stack.length, over: sFall.gameOver, score: sFall.score };
report.lean = { angle: sLean.angle };

// --- 3. ice cream freeze / fusion ---
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
for (const t of ['standard','standard','standard','icecream']) await page.evaluate(t => window.__game.spawn(t), t);
await page.evaluate(() => window.__game.drop());
await wait(400);
const sIce1 = await st();
await shot('g-ice1');
// land 3 same-type then ice cream on top run: contract says ice cream landing on contiguous same-type run fuses
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
for (const t of ['icecream','icecream','icecream']) { await page.evaluate(t => window.__game.spawn(t), t); await page.evaluate(() => window.__game.drop()); await wait(450); }
const sIce2 = await st();
await shot('g-ice2');
report.icecream = { stack: sIce2.stack, score: sIce2.score };

// --- 4. explosive: dropped = wipe / game over; and defuse synergy ---
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
await page.evaluate(() => window.__game.spawn('explosive'));
await page.evaluate(() => window.__game.drop());
await wait(700);
const sExp = await st();
await shot('g-explosive');
report.explosive = { over: sExp.gameOver, score: sExp.score, stack: sExp.stack.length };
// defuse: ice cream clump + explosive adjacent
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
for (const t of ['icecream','icecream','icecream']) { await page.evaluate(t => window.__game.spawn(t), t); await page.evaluate(() => window.__game.drop()); await wait(450); }
await page.evaluate(() => window.__game.spawn('explosive'));
await page.evaluate(() => window.__game.drop());
await wait(600);
const sDef = await st();
await shot('g-defuse');
report.defuse = { stack: sDef.stack, over: sDef.gameOver };

// --- 5. fragile cracks, balloon lift ---
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
for (const t of ['standard','fragile']) { await page.evaluate(t => window.__game.spawn(t), t); await page.evaluate(() => window.__game.drop()); await wait(400); }
await page.evaluate(() => window.__game.setTilt(0.24));
await wait(700);
const sFrag = await st();
await shot('g-fragile');
report.fragile = { stack: sFrag.stack.length, over: sFrag.gameOver, score: sFrag.score };
await page.evaluate(() => { window.__game.reset(); window.__game.start(); });
await wait(300);
for (const t of ['balloon','balloon','balloon']) { await page.evaluate(t => window.__game.spawn(t), t); await page.evaluate(() => window.__game.drop()); await wait(400); }
const sBal = await st();
await shot('g-balloon');
report.balloon = { stack: sBal.stack.map(p=>({t:p.type,f:p.frozen})), score: sBal.score };

fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, logs: logs.slice(0,40) }, null, 2));
console.log(JSON.stringify(report, null, 2));
await ctx.close(); await browser.close();
