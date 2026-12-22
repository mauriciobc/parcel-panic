// Do crate combos pay, and does swapping with NEXT let players aim for them?
const {human,PROFILES,makeGame}=require('./sim.cjs'),{LEVELS,patch}=require('./levels.cjs');
LEVELS.mixed={mix:{standard:.34,balloon:.14,icecream:.16,fragile:.12,explosive:.12,safe:.12},req:'crates',birds:[.35,.7]};
function combos(g){ const W=g.sandbox,G=g.G; // the safe's drag is added in levels.cjs, so AIRLIFT hides it by marking the crate
  const dt=W.detachTop; W.detachTop=r=>{if(r==='blast'&&G.stack.at(-1)?.type==='safe')return;dt(r);};                       // BUNKER: a blast stops at a safe
  const cc=W.crackCrate; W.crackCrate=(it,x,y)=>{const i=G.stack.indexOf(it);if(it.type==='fragile'&&[i-1,i+1].some(k=>G.stack[k]?.type==='balloon'))return false;return cc(it,x,y);}; // PADDED
  const sb=W.stepBalance; W.stepBalance=h=>{const s=G.stack,hid=s.filter((x,i)=>x.type==='safe'&&i>=8&&[i-1,i+1].some(k=>s[k]?.type==='balloon'));hid.forEach(x=>x.type='safe*');sb(h);hid.forEach(x=>{if(x.type==='safe*')x.type='safe';});}; } // AIRLIFT
// how good is this crate as the next one? (what a player reading the tower would think)
const plan=on=>(t,G)=>{const s=G.stack,n=s.length,a=s.at(-1),b=s.at(-2);if(!a)return 0;
  if(t==='icecream')return a.type==='icecream'||(b&&a.type===b.type&&!a.frozen)||(a.type==='explosive'&&!a.defused)?90:15;
  if(t==='explosive')return a.frozen?95:on&&a.type==='safe'?92:5; if(t==='fragile')return a.frozen||(on&&a.type==='balloon')?60:12;
  if(t==='safe')return n<8?70:on&&a.type==='balloon'?40:0; if(t==='balloon')return on&&a.type==='safe'&&n>8?85:30; return 20;};
const M4={'today, no swap':[0,0],'today + swap':[0,1],'new combos, no swap':[1,0],'new combos + swap':[1,1]};
const run=([m,p,k])=>{const [on,sw]=M4[m],g=makeGame({seed:k}),W=g.sandbox,G=g.G;patch(g,()=>'mixed');if(on)combos(g);g.api.start();G.route.stop=6;G.route.delivered=6;G.route.lastTower=20;G.speed=0;W.newLeg();G.hold=W.nextParcel();G.preview=W.nextParcel();
  const b=human(g,PROFILES[p],k,undefined,{rule:(t,G)=>t==='safe'&&G.stack.length>=8&&!(on&&G.stack.at(-1).type==='balloon'),swap:sw?plan(on):null});let r=[0,0,0],lost=0,pn=1;
  g.step(120,()=>{if(G.route.rep<3||G.over)return false;if(G.route.phase==='choose'){r=[W.deliverPreview(),G.stack.length,lost];return false;}b();const n=G.stack.length;if(n<pn)lost+=pn-n;pn=n;});return r;};
const jobs=[];for(const p of ['late','clumsy'])for(const m in M4)for(let k=1401;k<=1500;k++)jobs.push([m,p,k]);
require('./pool.cjs')(__filename,jobs,6,run,o=>{const c={};for(const [j,r] of o)(c[j.slice(0,2)]=c[j.slice(0,2)]||[]).push(r);const A=(a,i)=>a.reduce((x,y)=>x+y[i],0)/a.length;
  for(const p of ['late','clumsy'])for(const m in M4){const a=c[[m,p]],v=A(a,0),se=Math.sqrt(a.reduce((x,y)=>x+(y[0]-v)**2,0)/a.length/(a.length-1));console.log(p.padEnd(7),m.padEnd(20),v.toFixed(0)+'±'+se.toFixed(0),'tower',A(a,1).toFixed(0),'lost',A(a,2).toFixed(1));}});
