import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const p = await b.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
await p.goto('http://127.0.0.1:8765/src/index.html', { waitUntil:'networkidle' });
await p.waitForFunction(()=>window.__game?.ready,null,{timeout:20000});
for (const v of [0.25, 0.5, 0.75, 1]) {
  await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(350);
  for (let i=0;i<5;i++){ await p.evaluate(()=>window.__game.spawn('standard')); await p.waitForFunction(()=>window.__game.state().parcel?.type==='standard',null,{timeout:4000}).catch(()=>{}); await p.evaluate(()=>window.__game.drop()); await p.waitForTimeout(600); }
  await p.evaluate(v=>window.__game.lean(v), v);
  let m=0, lost=0;
  for (let i=0;i<8;i++){ await p.waitForTimeout(250); const s=await p.evaluate(()=>window.__game.state()); m=Math.max(m,Math.abs(s.angle)); }
  const s=await p.evaluate(()=>window.__game.state());
  console.log('lean', v, '-> maxAngle', m.toFixed(3), 'stack', s.stack.length, 'over', s.gameOver);
}
await b.close();
