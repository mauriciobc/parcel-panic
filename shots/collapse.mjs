import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const p = await b.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
await p.goto('http://127.0.0.1:8765/src/index.html', { waitUntil:'networkidle' });
await p.waitForFunction(()=>window.__game?.ready,null,{timeout:20000});
await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(400);
// A: dump 30 parcels in a row, never lean -> does tilt ever exceed and does the stack collapse?
let maxAng=0, fallen=0, over=false;
for (let i=0;i<30;i++){
  await p.evaluate(()=>window.__game.spawn('standard'));
  await p.waitForFunction(()=>window.__game.state().parcel?.type==='standard',null,{timeout:4000}).catch(()=>{});
  await p.evaluate(()=>window.__game.drop());
  await p.waitForTimeout(650);
  const s = await p.evaluate(()=>window.__game.state());
  maxAng=Math.max(maxAng,Math.abs(s.angle)); fallen+=s.fallen||0; over = over || s.gameOver;
  if (over) { console.log('game over at drop', i); break; }
}
console.log('A no-lean:', JSON.stringify({maxAng:+maxAng.toFixed(3), fallen, over, stack:(await p.evaluate(()=>window.__game.state().stack.length))}));
// B: huge lean to one side continuously -> tilt should blow past limit
await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(400);
await p.evaluate(()=>window.__game.lean(1));
let m2=0;
for (let i=0;i<10;i++){ await p.waitForTimeout(250); const s=await p.evaluate(()=>window.__game.state()); m2=Math.max(m2,Math.abs(s.angle)); }
console.log('B max lean angle:', m2.toFixed(3), 'stack', await p.evaluate(()=>window.__game.state().stack.length));
// C: setTilt far beyond limit with several parcels
await p.evaluate(()=>window.__game.start()); await p.waitForTimeout(300);
for (let i=0;i<4;i++){ await p.evaluate(()=>window.__game.spawn('standard')); await p.waitForFunction(()=>window.__game.state().parcel?.type==='standard',null,{timeout:4000}).catch(()=>{}); await p.evaluate(()=>window.__game.drop()); await p.waitForTimeout(600); }
await p.evaluate(()=>window.__game.setTilt(0.6));
for (let i=0;i<6;i++){ await p.waitForTimeout(250); const s=await p.evaluate(()=>window.__game.state()); console.log('C', i, 'angle', s.angle.toFixed(3), 'stack', s.stack.length); }
await b.close();
