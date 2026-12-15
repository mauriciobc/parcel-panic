import { chromium } from 'playwright';
import fs from 'node:fs';
const URL = 'http://127.0.0.1:8765/src/index.html';
const OUT = 'rounds/critic4';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, recordVideo: { dir: `${OUT}/video2`, size: { width: 390, height: 844 } } });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() !== 'log') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 15000 });
await page.waitForTimeout(400);
const R = { console: logs };

// 1) Title -> tap the screen itself (real input path, not hook)
await page.screenshot({ path: `${OUT}/p0-title.png` });
await page.touchscreen.tap(195, 700).catch(e => logs.push('[tap title] ' + e.message));
await page.waitForTimeout(900);
R.startedByTap = await page.evaluate(() => window.__game.state().running);

// helper: pointer drag lean on lower half (real touch)
async function lean(dx, ms) {
  await page.mouse.move(195, 700);
  await page.mouse.down();
  await page.mouse.move(195 + dx, 700, { steps: 8 });
  await page.waitForTimeout(ms ?? 250);
  await page.mouse.up();
}
// helper: sample state over time
async function sample(n, dt) {
  const out = [];
  for (let i = 0; i < n; i++) { out.push(await page.evaluate(() => window.__game.state())); await page.waitForTimeout(dt); }
  return out;
}

// 2) Route motion: sample without dropping; does position/road move, do NPCs/pass events occur
const s0 = await page.evaluate(() => window.__game.state());
const route1 = await sample(8, 400);
const s1 = await page.evaluate(() => window.__game.state());
R.routeSpeed = s1.speed;
R.routeScoreDrift = s1.score - s0.score;

// 3) Real-touch drop rhythm: drop by tapping upper area (real input)
for (let i = 0; i < 6; i++) {
  await page.touchscreen.tap(195, 500).catch(e => logs.push('[tap drop] ' + e.message));
  await page.waitForTimeout(430);
}
const s2 = await page.evaluate(() => window.__game.state());
R.afterRealTaps = { running: s2.running, stack: s2.stack?.length, score: s2.score, combo: s2.combo };
await page.screenshot({ path: `${OUT}/p1-realtouch.png` });

// 4) Real drag lean: drag left then right, sample angle
await page.mouse.move(195, 720); await page.mouse.down();
await page.mouse.move(120, 720, { steps: 6 });
await page.waitForTimeout(300);
const angleLeft = (await page.evaluate(() => window.__game.state())).angle;
await page.screenshot({ path: `${OUT}/p2-leanleft.png` });
await page.mouse.move(280, 720, { steps: 10 });
await page.waitForTimeout(300);
const angleRight = (await page.evaluate(() => window.__game.state())).angle;
await page.screenshot({ path: `${OUT}/p3-leanright.png` });
await page.mouse.up();
R.leanResponse = { angleLeft, angleRight };

// 5) Five types: spawn each, screenshot
const types = ['standard', 'fragile', 'icecream', 'balloon', 'explosive'];
R.types = {};
for (const t of types) {
  await page.evaluate((tt) => window.__game.spawn(tt), t).catch(e => logs.push('[spawn] ' + e.message));
  await page.waitForTimeout(150);
  const st = await page.evaluate(() => window.__game.state());
  R.types[t] = { parcel: st.parcel?.type, value: st.parcel?.value };
}
await page.screenshot({ path: `${OUT}/p4-types.png` });

// 6) Explosive risk/reward: spawn explosive, drop it -> wipe/game over?
await page.evaluate(() => window.__game.spawn('explosive'));
await page.waitForTimeout(150);
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(1200);
const s3 = await page.evaluate(() => window.__game.state());
R.explosiveDrop = { over: s3.gameOver, stack: s3.stack?.length, reason: s3.gameOverReason ?? s3.reason ?? null };
await page.screenshot({ path: `${OUT}/p5-explosive.png` });

// 7) Ice cream fusion: restart, stack icecreams
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(700);
await page.evaluate(() => { window.__game.spawn('icecream'); window.__game.drop(); });
await page.waitForTimeout(500);
await page.evaluate(() => { window.__game.spawn('icecream'); window.__game.drop(); });
await page.waitForTimeout(500);
const s4 = await page.evaluate(() => window.__game.state());
R.iceCream = { stack: (s4.stack || []).map(p => p.type), flags: (s4.stack || []).map(p => p.frozen || p.flag || null), over: s4.gameOver };
await page.screenshot({ path: `${OUT}/p6-fusion.png` });

// 8) Synergy: ice cream clump + explosive adjacent -> defused
await page.evaluate(() => window.__game.spawn('explosive'));
await page.waitForTimeout(150);
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(600);
const s5 = await page.evaluate(() => window.__game.state());
R.synergyDefuse = { stack: (s5.stack || []).map(p => p.type), defused: (s5.stack || []).map(p => p.defused || null), over: s5.gameOver };
await page.screenshot({ path: `${OUT}/p7-defuse.png` });

// 9) Fragile insulation check via state flags
await page.evaluate(() => window.__game.spawn('fragile'));
await page.waitForTimeout(150);
await page.evaluate(() => window.__game.drop());
await page.waitForTimeout(600);
const s6 = await page.evaluate(() => window.__game.state());
R.synergyInsulate = { stack: (s6.stack || []).map(p => ({ t: p.type, ins: p.insulated || null, frz: p.frozen || null })) };
await page.screenshot({ path: `${OUT}/p8-insulate.png` });

// 10) Top-fall readability in real play: strong tilt, watch top detach
await page.evaluate(() => window.__game.setTilt(0.32));
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/p9-topfall.png` });
const s7 = await page.evaluate(() => window.__game.state());
R.topFall = { stack: s7.stack?.length, angle: s7.angle };

// 11) Long natural play: 60s of rhythm with alternating lean, no forced spawns
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
const hist = [];
for (let i = 0; i < 90; i++) {
  const dir = (i % 6 < 3) ? 1 : -1;
  if (i % 3 === 0) await page.evaluate((d) => window.__game.lean(d * 0.22), dir).catch(() => {});
  if (i % 5 === 4) await page.evaluate(() => window.__game.lean(0)).catch(() => {});
  if (i % 2 === 0) await page.evaluate(() => window.__game.drop()).catch(() => {});
  const st = await page.evaluate(() => window.__game.state());
  hist.push({ i, over: st.gameOver, stack: st.stack?.length, score: st.score, fps: st.fps, combo: st.combo });
  await page.waitForTimeout(480);
}
R.naturalEnd = hist.slice(-6);
R.naturalMaxStack = Math.max(...hist.map(h => h.stack || 0));
R.fpsSeen = hist.map(h => h.fps);
R.errorsDuringPlay = logs.filter(l => l.includes('error') || l.includes('pageerror'));
await page.screenshot({ path: `${OUT}/p10-natural.png` });

// 12) Game over & restart loop via real tap
const sOver = await page.evaluate(() => window.__game.state());
R.overScreen = { over: sOver.gameOver, score: sOver.score };
await page.screenshot({ path: `${OUT}/p11-over.png` });
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
R.restarted = (await page.evaluate(() => window.__game.state())).running && !(await page.evaluate(() => window.__game.state())).gameOver;
await page.screenshot({ path: `${OUT}/p12-restart.png` });

R.consoleFinal = logs.slice(0, 40);
fs.writeFileSync(`${OUT}/r4-play.json`, JSON.stringify(R, null, 2));
console.log(JSON.stringify(R, null, 2));
await ctx.close();
await browser.close();
