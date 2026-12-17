import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const p = await b.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
await p.goto('http://127.0.0.1:8765/src/index.html', { waitUntil:'networkidle' });
await p.waitForFunction(()=>window.__game?.ready,null,{timeout:20000});
await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(500);
for (const n of [1,5,10,20]) {
  while ((await p.evaluate(()=>window.__game.state().stack.length)) < n) {
    await p.evaluate(()=>window.__game.spawn('standard'));
    await p.waitForFunction(()=>window.__game.state().parcel?.type==='standard',null,{timeout:4000}).catch(()=>{});
    await p.evaluate(()=>window.__game.drop()); await p.waitForTimeout(700);
    if (await p.evaluate(()=>window.__game.state().gameOver)) { await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(400); }
  }
  const m = await p.evaluate(()=>({ stack: window.R3D.stackTopScreen(), rival: window.R3D.rivalTopScreen(), carry: window.R3D.carryScreen(), disp: window.R3D.info().dbg.disp }));
  console.log(n, JSON.stringify(m));
}
await b.close();
