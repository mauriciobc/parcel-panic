import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(800);
// normal-input session: capture rhythm, no type forcing, no speed override, gentle lean pokes
let maxCombo = 0, maxMult = 1, maxDepth = 0, landings = 0, prevStack = 1, passes = 0, dur = 0;
for (let i = 0; i < 22; i++) {
  await page.evaluate(() => window.__game.drop?.());
  await page.waitForTimeout(420);
  if (i % 4 === 2) await page.evaluate(() => window.__game.lean?.(0.35));
  if (i % 4 === 3) await page.evaluate(() => window.__game.lean?.(-0.25));
  await page.waitForTimeout(120);
  const st = await page.evaluate(() => window.__game.state());
  maxCombo = Math.max(maxCombo, st.combo);
  maxMult = Math.max(maxMult, st.mult);
  maxDepth = Math.max(maxDepth, st.depth);
  if (st.stack.length > prevStack) landings += st.stack.length - prevStack;
  prevStack = st.stack.length;
  if (st.rival && st.rival.passed) passes++;
  dur += 0.54;
  if (st.gameOver) break;
}
const fin = await page.evaluate(() => window.__game.state());
console.log(JSON.stringify({ maxCombo, maxMult, maxDepth: +maxDepth.toFixed(2), landings, passes, seconds: +dur.toFixed(1), over: fin.gameOver, score: fin.score, errors: errs }, null, 1));
await browser.close();
