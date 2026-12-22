// Do new crate types create a real choice? Smart use must beat both always taking and always tossing them.
// Usage: node boxes.cjs [names,comma,separated] [first seed] [seeds]
// PASS = for the average bot, smart beats both by more than 2 standard errors (same seeds paired), and is not worse for the clumsy bot.
const {human,PROFILES,makeGame}=require('./sim.cjs'),{patch}=require('./levels.cjs');
const left=G=>G.route.legLeft/Math.max(4,G.speed), top=(G,k=1)=>G.stack.at(-k)?.type, soon=G=>[G.hold,G.preview].map(x=>x&&x.type);
const base={standard:.5,balloon:.1,icecream:.12,fragile:.1};
const each=(g,f)=>{const W=g.sandbox,sb=W.stepBalance;W.stepBalance=h=>{sb(h);if(g.G.route.phase==='ride')f(h,g.G.stack);};};
const cool=(g,rate)=>each(g,(h,s)=>s.forEach((x,i)=>{if(x.type==='pizza')x.value=Math.max(0,x.value-rate(s,i)*h);}));
const near=(s,i,t)=>[i-1,i+1].some(k=>s[k]?.type===t);
const glue=g=>{const W=g.sandbox,G=g.G,dt=W.detachTop;W.detachTop=r=>{if(G.stack.length>1&&(top(G)==='honey'||top(G,2)==='honey')){G.omega=-Math.sign(G.angle)*.4;return;}dt(r);};};
// own = the crates under test; smart returns true to toss; hold returns true to stop dropping
const BOX={
  safe: {own:{safe:25},mix:{...base,safe:.18},smart:(t,G)=>G.stack.length>=8},                    // physics in levels.cjs
  pizza:{own:{pizza:100},mix:{...base,pizza:.18},smart:(t,G)=>left(G)>35,init:g=>cool(g,()=>2)},   // loses 2 points a second
  honey:{own:{honey:5},mix:{...base,standard:.36,explosive:.14,honey:.18},init:glue,               // nothing at or below it can be tipped or blasted off
    smart:(t,G)=>G.stack.length<8||G.stack.slice(-6).some(x=>x.type==='honey')},
  crown:{own:{crown:60},mix:{...base,crown:.12},smart:()=>false,hold:G=>top(G)==='crown'&&left(G)<12,also:(t,G,smart)=>smart&&left(G)<15&&top(G)!=='crown', // triple if on top at arrival
    init:g=>{const W=g.sandbox,ar=W.arrive;W.arrive=()=>{ar();const t=g.G.stack.at(-1);if(t?.type==='crown')t.value*=3;};}},
  magnet:{own:{magnet:10},mix:{...base,standard:.4,magnet:.16,safe:.14},                           // centres the next crate; a safe slams on crooked
    smart:(t,G)=>soon(G).includes('safe'),also:(t,G,smart)=>t==='safe'&&(G.stack.length>=8||(smart&&top(G)==='magnet')),
    init:g=>{const W=g.sandbox,G=g.G,at=W.attach;W.attach=d=>{const m=top(G)==='magnet',ax=W.levelX(G.stack.length),s=Math.sign(d.x-ax)||1;if(m&&d.type!=='safe')d.x=ax+(d.x-ax)*.3;at(d);if(m&&d.type==='safe'){G.stack.at(-1).offset=s*32;G.omega+=s*1.6;}};}},
  egg:  {own:{egg:10},mix:{...base,egg:.18},smart:(t,G)=>left(G)>35||left(G)<20,                   // hatches after 20 s: worth 90, but kicks the tower
    init:g=>each(g,(h,s)=>{for(const x of s)if(x.type==='egg'){x.age=(x.age||0)+h;if(x.age>=20){x.value=90;x.k=(x.k||0)-h;if(x.k<=0){x.k=1.2;g.G.omega+=(g.rand()<.5?-1:1)*.6;}}}})},
  fireworks:{own:{fireworks:10},mix:{...base,standard:.36,explosive:.14,fireworks:.18},            // +250 each when a TNT blast takes it
    smart:(t,G)=>!G.stack.slice(-6).some(x=>x.type==='explosive'&&!x.cracked&&!x.defused),
    init:g=>{const W=g.sandbox,dt=W.detachTop;W.detachTop=r=>{const f=r==='blast'&&top(g.G)==='fireworks';dt(r);if(f)g.extra+=250;};}},
  'hive+honey':{own:{hive:15,honey:5},mix:{...base,standard:.36,hive:.16,honey:.16},               // honey touching a hive is worth 90
    smart:(t,G)=>t==='honey'?top(G)!=='hive'&&soon(G)[1]!=='hive':false,
    init:g=>{glue(g);each(g,(h,s)=>s.forEach((x,i)=>{if(x.type==='honey')x.value=near(s,i,'hive')?90:5;}));}},
  'pizza+ice':{own:{pizza:160,icecream:15},mix:{...base,icecream:.18,pizza:.18},                   // touching: pizza cools twice as fast, ice cream melts to 0
    smart:(t,G)=>t==='pizza'?left(G)>25||top(G)==='icecream':top(G)==='pizza',
    init:g=>{cool(g,(s,i)=>near(s,i,'icecream')?8:4);each(g,(h,s)=>s.forEach((x,i)=>{if(x.type==='icecream'&&near(s,i,'pizza')){x.value=0;x.frozen=false;}}));}},
};
const run=([b,s,p,k])=>{const B=BOX[b],g=makeGame({seed:k}),W=g.sandbox,G=g.G,T=g.T;g.extra=0;g.rand=require('vm').runInContext('Math.random',W);patch(g,()=>null);
  for(const t in B.own)T.TYPES[t]={...(T.TYPES[t]||{w:0,from:1,name:t}),value:B.own[t]};
  const sum=Object.values(B.mix).reduce((x,y)=>x+y);W.pickType=()=>{let r=g.rand()*sum;for(const t in B.mix){r-=B.mix[t];if(r<=0)return t;}return 'standard';};
  if(B.init)B.init(g);g.api.start();G.route.stop=5;G.route.delivered=5;G.route.lastTower=20;G.speed=0;W.newLeg();G.route.request={kind:'crates',n:20};G.hold=W.nextParcel();G.preview=W.nextParcel();
  const smart=s==='smart',rule=(t,G2)=>t in B.own?(s==='toss'||(smart&&B.smart(t,G2))):!!(B.also&&B.also(t,G2,smart));
  const bt=human(g,PROFILES[p],k,undefined,{rule,hold:smart?B.hold:null});let r=0;
  g.step(120,()=>{if(G.route.rep<3||G.over)return false;if(G.route.phase==='choose'){r=W.deliverPreview();return false;}bt();});return r+g.extra;};
module.exports={BOX};
const names=(process.argv[2]&&process.argv[2]!=='w'?process.argv[2].split(','):Object.keys(BOX)),S0=+process.argv[3]||2001,N=+process.argv[4]||40,jobs=[];
if(process.argv[2]!=='w')for(const p of ['late','clumsy'])for(const b of names)for(const s of ['take','toss','smart'])for(let k=S0;k<S0+N;k++)jobs.push([b,s,p,k]);
require('./pool.cjs')(__filename,jobs,10,run,o=>{const c={};for(const [[b,s,p,k],v] of o)(c[[b,s,p]]=c[[b,s,p]]||[])[k-S0]=v;const M=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const cmp=(b,p,s)=>{const d=c[[b,'smart',p]].map((x,i)=>x-c[[b,s,p]][i]),m=M(d);return[m,Math.sqrt(M(d.map(x=>(x-m)**2))/(d.length-1))];};
  for(const b of names){const L=['take','toss'].map(s=>cmp(b,'late',s)),C=['take','toss'].map(s=>cmp(b,'clumsy',s)),ok=L.every(([m,e])=>m>2*e)&&C.every(([m,e])=>m>-e);
    console.log((ok?'PASS ':'fail ')+b.padEnd(11),['late','clumsy'].map(p=>p+' take/toss/smart '+['take','toss','smart'].map(s=>M(c[[b,s,p]]).toFixed(0)).join('/')+'  smart-take '+cmp(b,p,'take').map(x=>x.toFixed(0)).join('±')+' smart-toss '+cmp(b,p,'toss').map(x=>x.toFixed(0)).join('±')).join('  | '));}});
