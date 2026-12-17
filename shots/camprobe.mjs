import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const p = await b.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
await p.goto('http://127.0.0.1:8765/src/index.html', { waitUntil:'networkidle' });
await p.waitForFunction(()=>window.__game?.ready,null,{timeout:20000});
await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(400);
let tries=0;
while ((await p.evaluate(()=>window.__game.state().stack.length)) < 40 && tries++ < 90) {
  await p.evaluate(()=>window.__game.spawn('standard'));
  await p.waitForFunction(()=>window.__game.state().parcel?.type==='standard'&&window.__game.state().incoming<=0,null,{timeout:5000}).catch(()=>{});
  await p.waitForFunction(()=>{const s=window.__game.state();return Math.abs(s.clawX-s.stackX)<10;},null,{timeout:6000}).catch(()=>{});
  await p.evaluate(()=>window.__game.drop()); await p.waitForTimeout(700);
  if (await p.evaluate(()=>window.__game.state().gameOver)) { await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(400); }
}
for (let i=0;i<8;i++){
  const row = await p.evaluate(()=>{ const st=window.R3D.stackTopScreen(); const base=window.R3D.project(70,0,0); const s=window.__game.state(); return { n:s.stack.length, topY:Math.round(st.y), baseY:Math.round(base.y), S:window.R3D.info().dbg.disp.S, F:window.R3D.info().dbg.disp.F, locked:window.R3D.info().dbg.disp.locked, dist:window.R3D.info().dbg.dist }; });
  console.log(JSON.stringify(row));
  await p.waitForTimeout(300);
}
await b.close();
