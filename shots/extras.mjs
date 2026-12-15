import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready);

// mute tap during title must NOT start the run and must toggle audio
await page.touchscreen.tap(34, 36); // mute rect center
await page.waitForTimeout(300);
let st = await page.evaluate(() => window.__game.state());
const muteOnTitle = { started: st.running, muted: st.muted };
await page.touchscreen.tap(34, 36); // unmute, still title
await page.waitForTimeout(200);
st = await page.evaluate(() => window.__game.state());
const muteToggle = { started: st.running, muted: st.muted };

// start and verify pass beat fires: stack overtakes rival floors -> passed flips + score jump
await page.evaluate(() => window.__game.start());
await page.evaluate(() => window.__game.setSpeed(10));
let passSeen = false, scoreBefore = 0;
for (let i = 0; i < 22; i++) {
  await page.evaluate(() => window.__game.spawn('standard'));
  await page.waitForFunction(() => window.__game.state().parcel && window.__game.state().parcel.type === 'standard', null, { timeout: 5000 }).catch(() => {});
  scoreBefore = (await page.evaluate(() => window.__game.state())).score;
  await page.evaluate(() => window.__game.drop());
  await page.waitForTimeout(700);
  st = await page.evaluate(() => window.__game.state());
  if (st.rival && st.rival.passed) { passSeen = true; break; }
  if (st.gameOver) break;
}
const st2 = await page.evaluate(() => window.__game.state());
console.log(JSON.stringify({
  muteOnTitle, muteToggle,
  passBeat: { seen: passSeen, stack: st2.stack.length, rivalFloors: st2.rival && st2.rival.floors, score: st2.score, over: st2.gameOver },
  errors: errs,
}, null, 1));
await browser.close();
