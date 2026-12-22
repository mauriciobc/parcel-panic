// Which way of playing pays best on each signature level, in the real game? Mean delivery value; a failed delivery is 0.
const {human,PROFILES,makeGame}=require('./sim.cjs');
const NAMES=['bridge','fireworks','bank','ice'],first=+process.argv[2]||1901,seeds=+process.argv[3]||20;
const ST={fast:{},settle:{calm:.12},tossTNT:{noTNT:1},tossSafe:{rule:t=>t==='safe'},safeLow:{rule:(t,G)=>t==='safe'&&G.stack.length>=8},stopAtLimit:{obey:1},pickBest:{obey:1,curate:1}};
const run=([l,s,p,k])=>{const g=makeGame({seed:k}),W=g.sandbox,G=g.G;W.levelAt=()=>l;g.api.start();G.route.stop=6;G.route.delivered=6;G.route.lastTower=20;G.speed=0;W.newLeg();if(G.route.level!==l)throw Error('level not set');G.hold=W.nextParcel();G.preview=W.nextParcel();const b=human(g,PROFILES[p],k,ST[s].calm,ST[s]);let r=[0,0];
  g.step(120,()=>{if(G.route.rep<3||G.over)return false;if(G.route.phase==='choose'){r=[W.deliverPreview(),+W.requestStatus(G.route.request).met];return false;}b();});return r;};
const jobs=[];for(const p of ['late','clumsy'])for(const l of NAMES)for(const s in ST)if(l==='bank'?!/TNT|Limit/.test(s):!/afe/.test(s))for(let k=first;k<first+seeds;k++)jobs.push([l,s,p,k]);
require('./pool.cjs')(__filename,jobs,6,run,o=>{const c={};for(const [j,r] of o)(c[j.slice(0,3)]=c[j.slice(0,3)]||[]).push(r);const M=(a,i)=>a.reduce((x,y)=>x+y[i],0)/a.length,
  se=a=>{const m=M(a,0);return Math.sqrt(a.reduce((x,y)=>x+(y[0]-m)**2,0)/(a.length-1)/a.length);};
  for(const p of ['late','clumsy'])for(const l of NAMES)console.log(p.padEnd(7),l.padEnd(10),Object.keys(ST).filter(s=>c[[l,s,p]]).map(s=>s+' '+M(c[[l,s,p]],0).toFixed(0)+'±'+se(c[[l,s,p]]).toFixed(0)+' ('+(100*M(c[[l,s,p]],1)).toFixed(0)+'%)').join('  '));});
