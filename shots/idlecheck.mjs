import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const p = await b.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
await p.goto('http://127.0.0.1:8765/src/index.html', { waitUntil:'networkidle' });
await p.waitForFunction(()=>window.__game?.ready,null,{timeout:20000});
await p.evaluate(()=>window.__game.start());
let m=0;
for (let i=0;i<20;i++){ await p.waitForTimeout(500); const s=await p.evaluate(()=>window.__game.state()); m=Math.max(m,Math.abs(s.angle)); }
const s=await p.evaluate(()=>window.__game.state());
console.log('idle 10s: maxAngle', m.toFixed(3), 'stack', s.stack.length, 'over', s.gameOver);
await b.close();
