import fs from 'node:fs';
import { chromium } from 'playwright';
const OUT = process.env.OUT || 'rounds/v6-beauty'; fs.mkdirSync(OUT, {recursive:true});
const browser = await chromium.launch({ executablePath:'/usr/bin/chromium', args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const page = await (await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})).newPage();
const errs=[]; page.on('pageerror',e=>errs.push(e.message));
await page.goto('http://127.0.0.1:8765/src/index.html',{waitUntil:'networkidle'});
await page.waitForFunction(()=>window.__game&&window.__game.ready,null,{timeout:20000});
await page.evaluate(()=>window.__game.start()); await page.waitForTimeout(700);
const seq=['standard','standard','icecream','standard','fragile','standard','icecream','standard','explosive'];
for (const t of seq){
  await page.evaluate((tp)=>window.__game.spawn(tp), t);
  await page.waitForTimeout(650);
  await page.evaluate(()=>window.__game.drop());
  await page.waitForTimeout(950);
  if(await page.evaluate(()=>window.__game.state().gameOver)){ await page.evaluate(()=>window.__game.start()); await page.waitForTimeout(500); }
}
await page.waitForTimeout(600);
const st=await page.evaluate(()=>window.__game.state());
await page.screenshot({path:`${OUT}/b1.png`});
await page.waitForTimeout(1200);
await page.screenshot({path:`${OUT}/b2.png`});
console.log(JSON.stringify({stack:st.stack.map(s=>s.type), score:st.score, over:st.gameOver, fps:st.fps, errs}));
await browser.close();
