// Plays authored legs headlessly by patching the game inside the test harness; src/ is never changed.
// Human-like bots for the test harness: real drag input, optional reaction delay. src/ is never changed.
const R=require('path').join(__dirname,'..','..','tests')+'/';
const { makeGame, mulberry32 } = require(R+'harness.cjs');
const PROFILES={ never:{s:.7,noise:22,lag:0,lean:false}, clumsy:{s:.4,noise:30,lag:.4,lean:true}, average:{s:.7,noise:22,lag:.25,lean:true}, late:{s:.7,noise:22,lag:.12,lean:true,delay:12}, skilled:{s:.95,noise:12,lag:.15,lean:true} };
// human bot through the real drag path (no lean() hook)
function human(g,p,seed,calm,st={}){ const H=[]; const rnd=mulberry32(seed*31+7),G=g.G,T=g.T,W=g.sandbox; let lean=0,err=0,last=null,down=false;
  return ()=>{ if(!G.running||G.over)return; const r=G.route;
    if(r.phase!=='ride'){ if(down){g.pointer('pointercancel',0,0);down=false;} lean=0; return; }
    if(p.lean){ H.push([G.angle,G.omega]);if(H.length>(p.delay||0)+1)H.shift(); const want=Math.max(-1,Math.min(1,H[0][0]*4*p.s+H[0][1]*.8*p.s)); lean+=(want-lean)*Math.min(1,(1/60)/p.lag);
      if(!down){g.pointer('pointerdown',195,600,{pointerId:1,pointerType:'touch'});down=true;}
      g.pointer('pointermove',195+(Math.abs(lean)<.02?0:Math.sign(lean)*(16.5+75*Math.abs(lean))),600,{pointerId:1,pointerType:'touch'}); }
    if(T.litTNT()&&G.parcel&&G.incoming<=0){ if(Math.abs(T.clawX()-T.aimX())<20)T.drop(); return; }
    if(G.parcel&&G.incoming<=0){ const ty=G.parcel.type,free=T.freeToss(ty);
      if(st.aware&&free&&G.route.request.kind!=='maxCrates'&&T.requestStatus(G.route.request).met){W.refuse();return;}
      if(st.swap&&G.parcel!==last&&G.preview&&st.swap(G.preview.type,G)>st.swap(ty,G)){const q=G.parcel;G.parcel=G.preview;G.preview=q;last=G.parcel;err=(rnd()*2-1)*p.noise;return;}
      if(st.rule&&(free||G.refuseLeft>0)&&st.rule(ty,G)){W.refuse();return;}
      if(st.noTNT&&ty==='explosive'&&(free||G.refuseLeft>0)){W.refuse();return;}
      if(st.curate&&G.parcel.value<20&&(free||G.refuseLeft>0)){W.refuse();return;} const q=G.route.request; if(st.obey&&q.kind==='maxCrates'&&G.stack.length>=q.n)return;
      if(st.cap&&G.stack.length>=st.cap)return; if(st.hold&&st.hold(G))return;
      if(G.parcel!==last){last=G.parcel;err=(rnd()*2-1)*p.noise;}
      const e=Math.abs(T.clawX()-(T.aimX()+err)); const ok=calm===undefined||(Math.abs(G.angle)<calm);
      if(e<4+(1-p.s)*28&&ok)T.drop(); } }; }
module.exports={makeGame,human,PROFILES};
