// Level blockout for BRIEF.md: signature levels, and the rule changes, patched onto the game inside the test harness.
const D=Math.PI/180, m=(s,b,i,f,t)=>({standard:s/100,balloon:b/100,icecream:i/100,fragile:f/100,explosive:t/100});
// mix = crate shares; birds = share of ride time; ramps = [start m, length m, degrees]
const LEVELS={
  bridge:   {mix:m(42,16,16,14,12),req:'maxCrates',n:12,birds:[.6]},
  fireworks:{mix:m(44,8,22,6,20),  req:'tnt',n:3,birds:[.35,.7]},
  ice:      {mix:m(50,12,38,0,0),  req:'icecream',n:5,birds:[.4,.6,.8]},
  bank:     {mix:{standard:.5,balloon:.1,icecream:.12,fragile:.1,safe:.18},req:'crates',ramps:[[70,70,4],[190,70,-4]]},
};
// a safe steadies the tower in the bottom 8 places and drags it over above them
const SAFE={value:25,low:8,steady:.2,drag:.35};
const ORDER=['bridge','fireworks','bank','ice'];
const MIN=[3,3,4,6,7,8,9,10,12];
const levelAt=stop=>stop>=4&&(stop-4)%3===0?ORDER[(stop-4)/3%ORDER.length]:null;   // stops 4, 7, 10, 13, ...
function patch(g,pick){ const rand=require('vm').runInContext('Math.random',g.sandbox); const W=g.sandbox,G=g.G,T=g.T,st={collapses:0}; const L=()=>LEVELS[pick(G.route?G.route.stop:1)]||null;
  const or=(name,f)=>{const old=W[name];W[name]=(...a)=>L()?f(L(),old,...a):old(...a);};
  const nl=W.newLeg; W.newLeg=()=>{nl();const l=L();T.ROUTE.minCrates=Math.min(MIN[Math.min(9,G.route.stop)-1],l&&l.req==='maxCrates'?6:99);};
  const bf=W.birdsFor; W.birdsFor=s=>s===2||s===3?1:bf(s);
  // collapse: 3 crates tipped off within 4 s take a third of what is left
  const dt=W.detachTop; let ts=[],busy=false; W.detachTop=r=>{const s0=G.route.stop;dt(r);if(r!=='tilt'||busy||G.over||G.route.stop!==s0)return;ts=ts.filter(t=>G.t-t<4);ts.push(G.t);if(ts.length<3)return;ts=[];st.collapses++;busy=true;for(let i=Math.ceil(G.stack.length/3);i>0&&G.stack.length&&!G.over&&G.route.stop===s0;i--)dt('collapse');busy=false;};
  T.TYPES.safe={value:SAFE.value,w:0,from:99,name:'SAFE'};
  or('pickType',l=>{let r=rand(),a=0;for(const k in l.mix){a+=l.mix[k];if(r<=a)return k;}return'standard';});
  const sb=W.stepBalance; W.stepBalance=h=>{sb(h);const s=G.stack,n=s.length;if(G.route.phase!=='ride')return;let f=0;s.forEach((x,i)=>{if(x.type==='safe')f+=i<SAFE.low?-SAFE.steady:SAFE.drag;});if(f){f=Math.max(-.6,Math.min(.6,f));G.omega+=(1.5+Math.min(n,10)*.07+T.INSTAB.torque*T.instability(n))*f*Math.sin(G.angle)*h;}};
  or('makeProfile',l=>(l.ramps||[]).map(q=>({a:q[0],b:q[0]+q[1],g:q[2]*D})));
  or('planBirds',(l,o,h,len)=>{const t=W.legRideTime(len,0),q=(l.birds||[]).map(b=>({t:b*t,perch:false}));for(const b of q)for(let i=h.length-1;i>=0;i--)if(Math.abs(h[i].t-b.t)<.8)h.splice(i,1);return q;});
  or('makeRequest',(l,o,...a)=>{if(l.req!=='crates')return{kind:l.req,n:l.n};const b=G.route.lastTower||7;return{kind:'crates',n:Math.max(10,Math.min(40,Math.round(b*1.15)+2))};});
  const rs=W.requestStatus,rb=W.reqBonus,ft=W.freeToss,rl=W.requestLabel;
  W.requestStatus=q=>{if(q.kind==='maxCrates')return{have:G.stack.length,need:q.n,met:G.stack.length<=q.n,none:true};if(q.kind==='tnt'){const h=G.stack.filter(x=>x.type==='explosive'&&!x.cracked).length;return{have:h,need:q.n,met:h>=q.n,none:false};}return rs(q);};
  W.reqBonus=q=>q&&(q.kind==='maxCrates'||q.kind==='tnt')?2:rb(q); W.requestLabel=q=>rl(q)||q.kind;
  W.freeToss=t=>!!(G.route&&G.route.request&&G.route.request.kind==='maxCrates')||ft(t);
  T.requestStatus=W.requestStatus;T.freeToss=W.freeToss;
  const ar=W.arrive; W.arrive=()=>{ar();const l=L();if(l&&l.req==='maxCrates')while(G.stack.length>l.n)G.stack.pop();}; // the bridge knocks off the rest
  return st; }
module.exports={LEVELS,levelAt,patch};
