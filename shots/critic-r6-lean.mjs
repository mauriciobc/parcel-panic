import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic-r6';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.evaluate(() => window.__game.start());
const st = () => page.evaluate(() => window.__game.state());
const wait = ms => page.waitForTimeout(ms);
const R = {};
// natural drift then lean both ways
await page.evaluate(() => window.__game.reset()); await wait(300);
await wait(2500);
const natural = (await st()).angle;
R.naturalDrift = natural;
await page.evaluate(v => window.__game.lean(v), natural > 0 ? -1 : 1);
await wait(1500);
const countered = (await st()).angle;
await page.evaluate(() => window.__game.lean(0));
R.counterLean = { before: natural, after: countered, reduces: Math.abs(countered) < Math.abs(natural) };
// wrong-way lean grows
await page.evaluate(v => window.__game.lean(v), natural > 0 ? 1 : -1);
await wait(1500);
const wrong = (await st()).angle;
await page.evaluate(() => window.__game.lean(0));
R.wrongWayLean = wrong;
// real touch drag: verify drag lean responds
await page.evaluate(() => window.__game.reset()); await wait(300);
await wait(2500);
const pre = (await st()).angle;
await page.touchscreen.tap(195, 400); // tap mid-screen = drop? just observe
await wait(800);
const postTap = await st();
R.touchTap = { angleAfter: postTap.angle, stack: postTap.stack.length, parcelCleared: !postTap.parcel };
// drag across screen
const t0 = await st();
await page.touchscreen.tap(60, 600);
await wait(100);

// use CDP drag via touchscreen? emulate with page.mouse isMobile context has touch; use page.touchscreen but drag unsupported -> dispatchEvent
await page.evaluate(() => {
  const c = document.querySelector('canvas') || document.body;
  const r = c.getBoundingClientRect();
  const mk = (type, x) => { c.dispatchEvent(new TouchEvent(type, { touches: [new Touch({ identifier: 1, target: c, clientX: x, clientY: 400 })], bubbles: true })); };
  mk('touchstart', r.left + 300); mk('touchmove', r.left + 300); mk('touchmove', r.left + 90); mk('touchmove', r.left + 90); mk('touchend', r.left + 90);
});
await wait(1500);
const postDrag = (await st()).angle;
R.touchDrag = { before: t0.angle, after: postDrag, moves: Math.abs(postDrag - t0.angle) };
// insulated retest: fragile directly adjacent to frozen clump
const dropType = async type => {
  await page.evaluate(t => window.__game.spawn(t), type);
  for (let i = 0; i < 60; i++) { const p = await st(); if (p.parcel && p.parcel.type === type) break; await wait(50); }
  await page.evaluate(() => window.__game.drop());
};
const waitStack = async (n, timeout = 12000) => { for (let i = 0; i < timeout / 60; i++) { const s = await st(); if (s.stack.length === n && !s.parcel) return s; await wait(60); } return st(); };
await page.evaluate(() => window.__game.reset()); await wait(300);
await dropType('icecream'); await waitStack(2);
await dropType('icecream'); await waitStack(3);
await wait(500);
const f2 = await st();
R.iceRunSelf = f2.stack.map(p => ({ t: p.type, v: p.value, frozen: !!p.frozen })); // icecream on icecream: fuses?
await dropType('fragile'); await waitStack(4);
await wait(400);
const ins2 = await st();
R.insulate2 = ins2.stack.map(p => ({ t: p.type, v: p.value, insulated: !!p.insulated }));
fs.writeFileSync(`${OUT}/report2.json`, JSON.stringify({ R, logs }, null, 2));
console.log(JSON.stringify({ R, logs }, null, 2));
await ctx.close(); await browser.close();
