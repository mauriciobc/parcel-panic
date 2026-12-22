// Whole runs to stop 15 on the same seeds: this version, and an older copy of the repo if its path is given.
//   node full-run.cjs [path to older copy] [first seed] [seeds]
const old=process.argv[2]==='w'?process.env.OLD:process.argv[2]||'';process.env.OLD=old;const first=+process.argv[3]||1801,seeds=+process.argv[4]||12;
const run=([m,p,seed])=>{const {human,PROFILES,makeGame}=require(m==='old'?old+'/prototypes/levels/sim.cjs':'./sim.cjs');const g=makeGame({seed}),G=g.G;g.api.start();const b=human(g,PROFILES[p],seed,undefined,{aware:1,obey:1,rule:(t,G)=>t==='safe'&&G.stack.length>=8});let t=0,f=0;
  g.step(1300,()=>{b();t++;if(!f&&G.route.rep<3)f=t/3600;if(G.over||G.route.stop>15)return false;});return{stop:Math.min(15,G.route.stop),done:G.route.stop>15,rep:G.route.rep,score:g.api.state().score,min:t/3600,f:f||99};};
const jobs=[];for(const m of old?['old','new']:['new'])for(const p of ['late','clumsy','never'])for(let s=first;s<first+seeds;s++)jobs.push([m,p,s]);
require('./pool.cjs')(__filename,jobs,8,run,o=>{const k={};for(const [j,r] of o)(k[j[1]+' '+j[0]]=k[j[1]+' '+j[0]]||[]).push(r);for(const n of Object.keys(k).sort()){const a=k[n],md=f=>a.map(f).sort((x,y)=>x-y)[a.length>>1],M=f=>a.reduce((x,y)=>x+f(y),0)/a.length;
  console.log(n.padEnd(11),'median stop',md(x=>x.stop),'finished',a.filter(x=>x.done).length+'/'+a.length,'failed deliveries',M(x=>3-x.rep).toFixed(1),'mean score',M(x=>x.score).toFixed(0),'median min',md(x=>x.min).toFixed(1),'first fail min',md(x=>x.f).toFixed(1),'|',a.map(x=>x.stop).sort((x,y)=>x-y).join(' '));}});
