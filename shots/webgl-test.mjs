import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const p = await b.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:1 });
const logs=[]; p.on('console',m=>logs.push(m.text())); p.on('pageerror',e=>logs.push('ERR '+e.message));
await p.goto('http://127.0.0.1:8765/shots/webgl-check.html');
await p.waitForTimeout(1200);
await p.screenshot({path:'shots/webgl-check.png'});
console.log(await p.evaluate(()=>({ok:window.__ok, webgl: !!document.createElement('canvas').getContext('webgl')})), logs);
await b.close();
