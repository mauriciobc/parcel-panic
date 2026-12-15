import fs from 'node:fs';
import { chromium } from 'playwright';
const URL = process.env.URL || 'http://127.0.0.1:8765/src/index.html';
const OUT = process.env.OUT || 'rounds/v5-cam';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const page = await (await browser.newContext({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true })).newPage();
const errs=[]; page.on('pageerror',e=>errs.push(e.message)); page.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await page.goto(URL,{waitUntil:'networkidle'});
await page.waitForFunction(()=>window.__game&&window.__game.ready,null,{timeout:20000});
await page.evaluate(()=>window.__game.start());
await page.waitForTimeout(600);
const targets=[7,10,25,41,60]; let ti=0; const out=[];
const measure=async(tag)=>{ const m=await page.evaluate(()=>{ const st=window.__game.state(); const top=window.R3D.stackTopScreen(); const base=window.R3D.project(70,0,0); return {stack:st.stack.length, topY:Math.round(top.y), baseY:Math.round(base.y), fps:st.fps, over:st.gameOver, dist:window.R3D.info().dbg.dist}; }); out.push({tag,...m}); await page.screenshot({path:`${OUT}/cam-${tag}.png`}); };
let guard=0;
while(ti<targets.length && guard++<90){
  const n=await page.evaluate(()=>window.__game.state().stack.length);
  if(n>=targets[ti]){ await page.waitForTimeout(550); await measure(targets[ti]); ti++; continue; }
  await page.evaluate(()=>window.__game.spawn('standard'));
  await page.waitForFunction(()=>window.__game.state().parcel&&window.__game.state().parcel.type==='standard',null,{timeout:4000}).catch(()=>{});
  await page.evaluate(()=>window.__game.drop());
  await page.waitForTimeout(720);
  if(await page.evaluate(()=>window.__game.state().gameOver)){ await page.evaluate(()=>window.__game.start()); await page.waitForTimeout(400); }
}
const verdict=out.map(o=>({tag:o.tag,stack:o.stack,fit:o.topY>210&&o.baseY<720&&o.baseY>o.topY,topY:o.topY,baseY:o.baseY,over:o.over}));
console.log(JSON.stringify({errors:errs.slice(0,10),out,verdict},null,1));
await browser.close();
