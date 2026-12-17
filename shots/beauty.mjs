import fs from 'node:fs';
import { chromium } from 'playwright';
const OUT = process.env.OUT || 'rounds/v7-beauty'; fs.mkdirSync(OUT, {recursive:true});
const browser = await chromium.launch({ executablePath:'/usr/bin/chromium', args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const page = await (await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})).newPage();
const errs=[]; page.on('pageerror',e=>errs.push(e.message)); page.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await page.goto('http://127.0.0.1:8765/src/index.html',{waitUntil:'networkidle'});
await page.waitForFunction(()=>window.__game&&window.__game.ready,null,{timeout:20000});
async function land(type) {
  await page.waitForFunction(() => window.__game.state().incoming <= 0, null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(t=>window.__game.spawn(t), type);
  await page.waitForFunction(t=>window.__game.state().parcel&&window.__game.state().parcel.type===t, type, {timeout:5000}).catch(()=>{});
  await page.waitForFunction(()=>{const s=window.__game.state();return s.incoming<=0 && Math.abs(s.clawX-s.stackX)<18;},null,{timeout:6000}).catch(()=>{});
  await page.evaluate(()=>window.__game.drop());
  await page.waitForTimeout(900);
  if(await page.evaluate(()=>window.__game.state().gameOver)){ await page.evaluate(()=>window.__game.start()); await page.waitForTimeout(500); }
}
await page.evaluate(()=>window.__game.start()); await page.waitForTimeout(700);
// split-scale mid stack: 10-12 crates of mixed cargo, road + rider 1:1
const seq=['standard','icecream','standard','fragile','standard','balloon','standard','standard','icecream','standard','explosive','standard'];
for (const t of seq) await land(t);
await page.evaluate(()=>window.__game.lean(0));
await page.evaluate(()=>window.__game.setTilt(0));
await page.waitForTimeout(700);
const st=await page.evaluate(()=>window.__game.state());
await page.screenshot({path:`${OUT}/b1-split-mid.png`});
const m1=await page.evaluate(n=>{ const top=window.R3D.stackTopScreen(); const base=window.R3D.project(70,0,0);
  const head=window.R3D.project(88,111,0), foot=window.R3D.project(88,38,0);
  return {stack:n,topY:Math.round(top.y),baseY:Math.round(base.y),riderPx:Math.round(foot.y-head.y)}; }, st.stack.length);
// carried explosive readability frame: rim + tint + NEXT tag + defuse pill
await page.evaluate(()=>window.__game.spawn('explosive'));
await page.waitForFunction(()=>window.__game.state().parcel&&window.__game.state().parcel.type==='explosive',null,{timeout:5000}).catch(()=>{});
await page.waitForTimeout(400);
await page.screenshot({path:`${OUT}/b2-carried-explosive.png`});
const cs=await page.evaluate(()=>{ const c=window.R3D.carryScreen&&window.R3D.carryScreen(); return c?{x:Math.round(c.x),y:Math.round(c.y),vis:c.vis}:null; });
await page.evaluate(()=>window.__game.drop());
await page.waitForTimeout(1000);
await page.screenshot({path:`${OUT}/b3-after-drop.png`});
// tall split-scale frame: 30 crates, compression + route gauge readable
await page.evaluate(()=>window.__game.setSpeed(10));
for (let i=0;i<18;i++) { await land('standard'); if(await page.evaluate(()=>window.__game.state().gameOver)) break; }
await page.evaluate(()=>window.__game.lean(0));
await page.waitForTimeout(700);
const st2=await page.evaluate(()=>window.__game.state());
await page.screenshot({path:`${OUT}/b4-split-tall.png`});
const m2=await page.evaluate(n=>{ const top=window.R3D.stackTopScreen(); const base=window.R3D.project(70,0,0);
  const head=window.R3D.project(88,111,0), foot=window.R3D.project(88,38,0);
  const d=window.R3D.info().dbg.disp;
  return {stack:n,topY:Math.round(top.y),baseY:Math.round(base.y),riderPx:Math.round(foot.y-head.y),disp:{S:Math.round(d.S),sLow:+d.sLow.toFixed(3),spine:d.spine,gap:d.gap}}; }, st2.stack.length);
console.log(JSON.stringify({stack:st.stack.map(s=>s.type), score:st.score, fps:st.fps, over:st.gameOver,
  mid:m1, carry:cs, tall:m2, errs},null,1));
await browser.close();
