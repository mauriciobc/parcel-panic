/* Tower Run — Parcel Panic. v2
 * Portrait arcade: endless delivery run + tower balancing on the bike rack.
 * Canvas 2D + WebAudio synth. No network, no external assets.
 * v2: rival tower race (NPC crane + tenants), layered living city, early
 * biome escalation (city -> cloud sea -> aurora/space), camera zoom/drift,
 * telegraphed perfect window + chained multiplier ring, procedural music.
 * v3: cross-type synergies — DEFUSE (explosive vs frozen clump), INSULATED
 * (fragile vs frozen clump), ice cream freezes a same-type run; lean(v)
 * hook holds a steady lean; deep-space spectacle; rival on a floating
 * platform in cloud/space; route inset keeps the biker readable.
 */
'use strict';

/* ============================== utils ============================== */
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const wrap = (v, m) => ((v % m) + m) % m;
const ease = t => t * t * (3 - 2 * t);
const TAU = Math.PI * 2;

/* ============================== canvas ============================= */
const cv = document.getElementById('game');
const cx2 = cv.getContext('2d');
let DPR = 1, VW = 390, VH = 844, S = 1;   // design height fixed 844, width adapts
function resize() {
  DPR = clamp(window.devicePixelRatio || 1, 1, 2.5);
  const w = window.innerWidth, h = window.innerHeight;
  cv.width = Math.round(w * DPR);
  cv.height = Math.round(h * DPR);
  S = clamp(h / 844, 0.72, 1.6);
  VW = w / S;
  VH = 844;
  invalidateGrads();
}
window.addEventListener('resize', resize);

/* cached gradients (rebuilt on resize) — cuts per-frame allocation churn */
let GRADS = {};
function grad(name, build) {
  let g = GRADS[name];
  if (!g) { g = build(cx2); GRADS[name] = g; }
  return g;
}
function invalidateGrads() { GRADS = {}; }
resize();

/* ============================ parcel types ========================= */
/* look = draw(ctx, s) at local origin, parcel centered, s=scale */
const TYPES = {
  standard: { value: 10, w: 0.39, name: 'STANDARD' },
  fragile:  { value: 20, w: 0.16, name: 'FRAGILE' },
  icecream: { value: 15, w: 0.17, name: 'ICE CREAM' },
  balloon:  { value: 12, w: 0.14, name: 'BALLOON' },
  explosive:{ value: 50, w: 0.14, name: 'EXPLOSIVE' },
};
const TYPE_KEYS = Object.keys(TYPES);

function pickType() {
  let r = Math.random(), acc = 0;
  for (const k of TYPE_KEYS) { acc += TYPES[k].w; if (r <= acc) return k; }
  return 'standard';
}

/* Chunky rounded parcel body with thick outline. */
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function dotEye(c, x, y) { c.fillStyle = '#26201a'; c.beginPath(); c.arc(x, y, 2.6, 0, TAU); c.fill(); }

/* Deluxe 2.5D parcel: front face + lit top + shaded side + contact seam */
function box3(c, w, h, d, front, top, side, line) {
  const dx = d * 0.9, dy = -d * 0.62;
  const x = -w / 2, y = -h / 2;
  c.strokeStyle = line; c.lineWidth = 3; c.lineJoin = 'round';
  c.fillStyle = side;
  c.beginPath(); c.moveTo(x + w, y + 3); c.lineTo(x + w + dx, y + dy + 3); c.lineTo(x + w + dx, y + h + dy); c.lineTo(x + w, y + h - 3); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = top;
  c.beginPath(); c.moveTo(x + 3, y); c.lineTo(x + dx + 3, y + dy); c.lineTo(x + w + dx - 2, y + dy); c.lineTo(x + w - 3, y); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = front;
  rr(c, x, y, w, h, 6); c.fill(); c.stroke();
  c.save(); rr(c, x, y, w, h, 6); c.clip();
  c.fillStyle = 'rgba(25,12,0,0.16)';
  c.fillRect(x, y + h - 7, w, 7);
  c.restore();
}

function frostOverlay(c, x, y, W, H) {
  c.fillStyle = 'rgba(190,228,255,0.20)';
  rr(c, x + 2, y + 2, W - 4, H - 4, 5); c.fill();
  c.strokeStyle = 'rgba(215,242,255,0.9)'; c.lineWidth = 3;
  rr(c, x + 2, y + 2, W - 4, H - 4, 5); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 2;
  for (const [ox, oy] of [[x + 9, y + 9], [x + W - 10, y + 8], [x + 10, y + H - 9], [x + W - 9, y + H - 10]]) {
    c.beginPath(); c.moveTo(ox - 3, oy); c.lineTo(ox + 3, oy); c.moveTo(ox, oy - 3); c.lineTo(ox, oy + 3); c.stroke();
  }
}
function drawParcelBody(c, type, frozen, flags) {
  const W = PARCEL_W, H = PARCEL_H, x = -W / 2, y = -H / 2, D = 13;
  const fx = flags || null;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (type === 'standard') {
    box3(c, W, H, D, '#f0a63c', '#ffc568', '#c9801f', '#5b3413');
    c.fillStyle = '#fff3d6';
    c.fillRect(x + W / 2 - 5, y + 3, 10, H - 6);
    c.strokeStyle = 'rgba(91,52,19,0.55)'; c.lineWidth = 2;
    c.strokeRect(x + W / 2 - 5, y + 3, 10, H - 6);
    c.strokeStyle = '#5b3413'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x + 4, y + H * 0.34); c.lineTo(x + W - 4, y + H * 0.34); c.stroke();
    dotEye(c, x + W / 2 - 14, -6); dotEye(c, x + W / 2 + 14, -6);
    c.strokeStyle = '#26201a'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 4, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
  } else if (type === 'explosive') {
    box3(c, W, H, D, '#f04a3e', '#ff8574', '#b92c22', '#5e0f0a');
    c.save(); rr(c, x + 2, y + 2, W - 4, H - 4, 5); c.clip();
    c.fillStyle = '#ffd447';
    c.beginPath(); c.moveTo(x + 2, y + H); c.lineTo(x + 16, y - 2); c.lineTo(x + 24, y - 2); c.lineTo(x + 10, y + H); c.closePath(); c.fill();
    c.fillStyle = '#26201a';
    c.beginPath(); c.moveTo(x + 10, y + H); c.lineTo(x + 24, y - 2); c.lineTo(x + 28, y - 2); c.lineTo(x + 14, y + H); c.closePath(); c.fill();
    c.restore();
    c.strokeStyle = '#5e0f0a'; c.lineWidth = 3; rr(c, x, y, W, H, 6); c.stroke();
    // fuse nub on top
    c.fillStyle = '#7a4a1e';
    c.fillRect(x + W / 2 + D * 0.9 - 3, y - D * 0.62 - 5, 6, 6);
    c.fillStyle = '#fff'; c.font = '900 16px system-ui, sans-serif';
    c.fillText('!', -18, 1);
  } else if (type === 'icecream') {
    // waffle cone with shading
    c.fillStyle = '#e89a4e';
    c.beginPath(); c.moveTo(-12, y + H * 0.42); c.lineTo(12, y + H * 0.42); c.lineTo(0, y + H + 3); c.closePath(); c.fill();
    c.strokeStyle = '#7c4a16'; c.lineWidth = 3; c.lineJoin = 'round'; c.stroke();
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-8, y + H * 0.52); c.lineTo(3, y + H * 0.78); c.moveTo(-4, y + H * 0.5); c.lineTo(6, y + H * 0.66);
    c.moveTo(8, y + H * 0.52); c.lineTo(-3, y + H * 0.78); c.moveTo(4, y + H * 0.5); c.lineTo(-6, y + H * 0.66);
    c.stroke();
    // scoop: lit top-left, shaded bottom-right
    const sco = frozen ? '#aee6ff' : '#ff9ecb';
    const scoD = frozen ? '#7cc4e8' : '#e87fae';
    const scoL = frozen ? '#eafaff' : '#ffd3e6';
    c.fillStyle = sco;
    c.beginPath(); c.arc(0, y + 4, 15, 0, TAU); c.fill();
    c.fillStyle = scoD;
    c.beginPath(); c.arc(0, y + 4, 15, -0.25 * Math.PI, 0.65 * Math.PI); c.lineTo(0, y + 4); c.closePath(); c.fill();
    c.fillStyle = scoL;
    c.beginPath(); c.arc(-5, y - 1, 5.5, 0, TAU); c.fill();
    c.strokeStyle = frozen ? '#3f7fae' : '#c2508a'; c.lineWidth = 3; c.lineJoin = 'round';
    c.beginPath(); c.arc(0, y + 4, 15, 0, TAU); c.stroke();
    c.fillStyle = '#e0244a'; c.beginPath(); c.arc(6, y - 7, 4, 0, TAU); c.fill();
    c.strokeStyle = '#8e1620'; c.lineWidth = 1.5; c.stroke();
    if (frozen) {
      c.strokeStyle = '#eafaff'; c.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        c.beginPath(); c.moveTo(i * 9 - 2, y + 15); c.lineTo(i * 9 + 2, y + 21); c.moveTo(i * 9 + 2, y + 15); c.lineTo(i * 9 - 2, y + 21); c.stroke();
      }
    }
  } else if (type === 'fragile') {
    box3(c, W, H, D, '#c9a0f5', '#e2caff', '#9a6fd4', '#5b3a8f');
    c.fillStyle = '#a676e0';
    c.fillRect(x + 5, y + 5, W - 10, 6);
    c.fillStyle = '#f2ebff';
    c.beginPath(); c.moveTo(-7, -7); c.lineTo(7, -7); c.lineTo(4, 7); c.lineTo(-4, 7); c.closePath(); c.fill();
    c.strokeStyle = '#5b3a8f'; c.lineWidth = 2.5; c.stroke();
    dotEye(c, -14, -9); dotEye(c, 14, -9);
    c.strokeStyle = '#26201a'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-5, 5); c.lineTo(-2, 2); c.moveTo(5, 5); c.lineTo(2, 2); c.stroke();
    c.fillStyle = '#fff'; c.font = '900 9px system-ui, sans-serif';
    c.fillText('FRAGILE', 0, y + H - 8);
  } else if (type === 'balloon') {
    const bw = W * 0.78, bh = H * 0.7;
    // (value label appended after this branch — see end of function)
    c.save();
    c.translate(0, 6);
    box3(c, bw, bh, 10, '#8fd07c', '#bdf3a4', '#5f9e4a', '#2f6e22');
    dotEye(c, -6, 0); dotEye(c, 6, 0);
    c.strokeStyle = '#26201a'; c.lineWidth = 2; c.beginPath(); c.arc(0, 3, 3.5, 0.1 * Math.PI, 0.9 * Math.PI); c.stroke();
    c.restore();
    // string
    c.strokeStyle = '#b3404a'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, y + 8); c.quadraticCurveTo(4, y, 0, y - 8); c.stroke();
    // balloon: lit + shaded
    c.fillStyle = '#ff5a68';
    c.beginPath(); c.ellipse(0, y - 20, 12, 14, 0, 0, TAU); c.fill();
    c.fillStyle = '#d23846';
    c.beginPath(); c.ellipse(0, y - 20, 12, 14, 0, 0.15 * Math.PI, 0.85 * Math.PI); c.closePath(); c.fill();
    c.strokeStyle = '#8e1620'; c.lineWidth = 3; c.lineJoin = 'round';
    c.beginPath(); c.ellipse(0, y - 20, 12, 14, 0, 0, TAU); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.6)';
    c.beginPath(); c.ellipse(-4, y - 25, 3.5, 5, -0.4, 0, TAU); c.fill();
  }
  // synergy dress: ice cap on a defused explosive, frost rim on insulated fragile
  if (fx && fx.defused) {
    c.fillStyle = '#eafaff';
    rr(c, x + W / 2 + D * 0.9 - 7, y - D * 0.62 - 9, 14, 11, 4); c.fill();
    c.strokeStyle = '#7cc4e8'; c.lineWidth = 2.5; c.stroke();
    c.strokeStyle = 'rgba(200,240,255,0.95)'; c.lineWidth = 3;
    rr(c, x + 2, y + 2, W - 4, H - 4, 5); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 2;
    for (const [ox, oy] of [[x + 8, y + 8], [x + W - 10, y + H - 12], [x + W - 14, y + 9]]) {
      c.beginPath(); c.moveTo(ox - 3, oy); c.lineTo(ox + 3, oy); c.moveTo(ox, oy - 3); c.lineTo(ox, oy + 3); c.stroke();
    }
  }
  if (fx && fx.insulated) {
    c.strokeStyle = 'rgba(205,240,255,0.95)'; c.lineWidth = 3.5;
    rr(c, x - 1.5, y - 1.5, W + 3, H + 3, 8); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath(); c.arc(x + 7, y + 3, 1.8, 0, TAU); c.arc(x + W - 9, y + H - 6, 1.8, 0, TAU); c.fill();
  }
  // a frozen non-ice-cream parcel wears frost so the clump reads at a glance
  if (frozen && type !== 'icecream') frostOverlay(c, x, y, W, H);
  // contract: every parcel shows its value
  c.font = '900 10px system-ui, sans-serif';
  c.lineWidth = 3; c.strokeStyle = 'rgba(20,28,44,0.85)';
  c.strokeText(String(TYPES[type].value), -19, -15);
  c.fillStyle = '#fff';
  c.fillText(String(TYPES[type].value), -19, -15);
}

/* ============================== audio ============================== */
const AUDIO = {
  ctx: null, master: null, engineGain: null, engineOsc: null, muted: false, noiseBuf: null,
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      // engine: saw + lowpass, gain driven per-frame
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = 70;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 2;
      const g = this.ctx.createGain(); g.gain.value = 0;
      const lfo = this.ctx.createOscillator(); lfo.frequency.value = 9;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.35;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      osc.connect(lp); lp.connect(g); g.connect(this.master);
      osc.start(); lfo.start();
      this.engineOsc = osc; this.engineGain = g;
      // echo bus for sparkle sounds
      const dl = this.ctx.createDelay(1); dl.delayTime.value = 0.16;
      const fb = this.ctx.createGain(); fb.gain.value = 0.3;
      const wet = this.ctx.createGain(); wet.gain.value = 0.16;
      dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(this.master);
      this.echoIn = dl;
      // noise buffer
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (e) { this.ctx = null; }
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); },
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; },
  env(g, t0, a, peak, dec) { g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec); },
  tone(type, f0, f1, dur, peak, delay, echo) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
    this.env(g, t0, 0.008, peak, dur);
    o.connect(g); g.connect(this.master);
    if (echo && this.echoIn) g.connect(this.echoIn);
    o.start(t0); o.stop(t0 + dur + 0.05);
  },
  noise(dur, peak, filterF, delay) {
    if (!this.ctx || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterF;
    const g = this.ctx.createGain();
    this.env(g, t0, 0.005, peak, dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t0); s.stop(t0 + dur + 0.05);
  },
  engine(norm, running) {
    if (!this.ctx) return;
    const g = this.engineGain.gain, t = this.ctx.currentTime;
    const target = running ? 0.028 + 0.05 * norm : 0;
    g.setTargetAtTime(target, t, 0.1);
    this.engineOsc.frequency.setTargetAtTime(46 + 80 * norm, t, 0.1);
  },
  click() { this.tone('square', 900, 700, 0.06, 0.25); },
  whoosh() { this.noise(0.18, 0.12, 900); },
  land(quality) { // 1 = perfect, 0 = sloppy
    this.tone('sine', 120 - quality * 40, 55, 0.14, 0.5);
    this.noise(0.07, 0.18, 500 + quality * 400);
  },
  perfect(combo) {
    const lift = Math.pow(1.0595, Math.min(combo || 0, 10) * 2); // pitch climbs with the chain
    this.tone('square', 660 * lift, 660 * lift, 0.09, 0.22, 0, true);
    this.tone('square', 990 * lift, 990 * lift, 0.12, 0.22, 0.07, true);
    this.tone('square', 1320 * lift, 1320 * lift, 0.16, 0.18, 0.14, true);
  },
  comboUp(n) {
    const f = 520 + n * 90;
    this.tone('square', f, f, 0.08, 0.2, 0, true);
    this.tone('square', f * 1.5, f * 1.5, 0.14, 0.2, 0.08, true);
  },
  fall() { this.tone('sine', 800, 160, 0.5, 0.22); this.noise(0.16, 0.3, 700, 0.45); },
  shatter() { this.noise(0.2, 0.3, 3500); this.tone('triangle', 1800, 900, 0.1, 0.15); },
  boom() { this.noise(0.5, 0.7, 300); this.tone('sine', 90, 30, 0.6, 0.8); this.tone('square', 200, 40, 0.25, 0.3); },
  freezeSfx() { this.tone('triangle', 1200, 1600, 0.12, 0.15, 0, true); this.tone('triangle', 1600, 2100, 0.14, 0.13, 0.06, true); },
  defuse() { this.tone('triangle', 1500, 700, 0.25, 0.2, 0, true); this.noise(0.15, 0.12, 4200, 0.05); },
  rearm() { this.tone('square', 240, 240, 0.09, 0.22); this.tone('square', 190, 190, 0.12, 0.22, 0.12); },
  insulate() { this.tone('sine', 900, 1500, 0.16, 0.14, 0, true); },
  inertFall() { this.tone('sine', 700, 120, 0.4, 0.16); this.noise(0.2, 0.22, 3000, 0.35); this.tone('triangle', 1600, 700, 0.12, 0.1, 0.38); },
  pop() { this.tone('sine', 500, 900, 0.08, 0.2); },
  crane() { this.tone('triangle', 300, 380, 0.1, 0.08); this.noise(0.08, 0.06, 1200); },
  milestone() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('square', f, f, 0.1, 0.16, i * 0.07, true));
  },
  fanfare() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone('square', f, f, 0.12, 0.2, i * 0.06, true));
    this.noise(0.3, 0.12, 3000, 0.1);
  },
  gameover() {
    [392, 330, 262, 196].forEach((f, i) => this.tone('sawtooth', f, f * 0.97, 0.22, 0.2, i * 0.16));
    this.noise(0.4, 0.2, 300, 0.5);
  },
};

/* ---------- procedural layered music (lookahead scheduler) ---------- */
const MUSIC = {
  started: false, gain: null, nextT: 0, step: 0,
  start() {
    if (!AUDIO.ctx || this.started) return;
    this.started = true;
    this.gain = AUDIO.ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(AUDIO.master);
    this.nextT = AUDIO.ctx.currentTime + 0.2;
  },
  tick(intensity, running) {
    if (!this.started || !AUDIO.ctx) return;
    const t = AUDIO.ctx.currentTime;
    const target = running ? 0.3 + 0.12 * intensity : 0.08;
    this.gain.gain.setTargetAtTime(target, t, 0.5);
    if (AUDIO.ctx.state !== 'running') { this.nextT = t + 0.2; return; }
    const bpm = 106 + intensity * 34;
    const spb = 30 / bpm; // one eighth note
    let guard = 8;
    while (this.nextT < t + 0.3 && guard-- > 0) {
      this.schedule(this.step, this.nextT, intensity);
      this.step = (this.step + 1) % 32;
      this.nextT += spb;
    }
    if (guard <= 0) this.nextT = t + 0.1; // never falls behind after a stall
  },
  schedule(step, t0, inten) {
    const s8 = step % 8, bar = (step / 8) | 0;
    // kick
    if (s8 === 0 || step === 22) {
      const o = AUDIO.ctx.createOscillator(), g = AUDIO.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(150, t0);
      o.frequency.exponentialRampToValueAtTime(42, t0 + 0.14);
      AUDIO.env(g, t0, 0.004, 0.34 + inten * 0.2, 0.16);
      o.connect(g); g.connect(this.gain); o.start(t0); o.stop(t0 + 0.25);
    }
    // hat
    {
      const s = AUDIO.ctx.createBufferSource(); s.buffer = AUDIO.noiseBuf;
      const f = AUDIO.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6500;
      const g = AUDIO.ctx.createGain();
      AUDIO.env(g, t0, 0.002, step % 2 ? 0.05 + inten * 0.06 : 0.025, 0.05);
      s.connect(f); f.connect(g); g.connect(this.gain);
      s.start(t0); s.stop(t0 + 0.08);
    }
    // snare
    if (s8 === 4) {
      const s = AUDIO.ctx.createBufferSource(); s.buffer = AUDIO.noiseBuf;
      const f = AUDIO.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800;
      const g = AUDIO.ctx.createGain();
      AUDIO.env(g, t0, 0.003, 0.09 + inten * 0.09, 0.11);
      s.connect(f); f.connect(g); g.connect(this.gain);
      s.start(t0); s.stop(t0 + 0.16);
    }
    // bass: C-G-A-F feel
    const roots = [65.41, 49.0, 55.0, 43.65];
    const root = roots[bar];
    if (s8 === 0) this.bass(t0, root, 0.26, 0.16 + inten * 0.07);
    if (s8 === 3) this.bass(t0, root, 0.15, 0.1 + inten * 0.05);
    if (s8 === 6) this.bass(t0, root * 1.5, 0.18, 0.09 + inten * 0.05);
    // lead arp joins as intensity rises (speed + combo)
    if (inten > 0.4 && step % 2 === 0) {
      const penta = [523.25, 587.33, 659.26, 783.99, 880, 1046.5];
      const pat = [0, 2, 4, 3, 5, 4, 2, 1];
      const note = penta[pat[(step >> 1) % 8]] * (inten > 0.75 && bar % 2 === 1 ? 2 : 1);
      const o = AUDIO.ctx.createOscillator(), g = AUDIO.ctx.createGain();
      o.type = 'square'; o.frequency.value = note;
      AUDIO.env(g, t0, 0.006, 0.035 + inten * 0.045, 0.11);
      o.connect(g); g.connect(this.gain);
      if (AUDIO.echoIn) g.connect(AUDIO.echoIn);
      o.start(t0); o.stop(t0 + 0.2);
    }
  },
  bass(t0, f, dur, peak) {
    const o = AUDIO.ctx.createOscillator(), g = AUDIO.ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    AUDIO.env(g, t0, 0.008, peak, dur);
    o.connect(g); g.connect(this.gain); o.start(t0); o.stop(t0 + dur + 0.06);
  },
};
function buzz(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* no haptics */ }
}

/* ============================== state ============================== */
const PARCEL_W = 64, PARCEL_H = 50;
const RACK_Y = 690;            // design-space rack top (world y=0 here)
const ROAD_Y = 706;
const PXM = 14;                // world pixels per meter
const THFALL = 0.30;           // tilt (rad) where the top parcel detaches
const THHARD = 0.55;           // instant collapse
const PERF_ACC = 0.38;         // perfect window: |off| < 0.38 * half parcel width (~12px)
const GOOD_ACC = 0.80;         // good window keeps the combo alive

const G = {
  running: false, over: false, overReason: '',
  angle: 0, omega: 0, leanIn: 0,
  speed: 6, speedOverride: null, dist: 0,
  scoreF: 0, bonus: 0, best: 0, combo: 0, stackCount: 0,
  swingPhase: 0, parcel: null, droneX: 0, droneT: 0, incoming: 0, reload: 0,
  hold: null, preview: null,
  leanHold: null,          // lean(v) hook: held lean until lean(0) clears it
  hintDefuse: false, hintFreeze: false, lastPop: '',
  stack: [],             // {type,value,offset,frozen,squash,bob}
  debris: [],            // falling parcels
  camOff: 0, shakeT: 0, shakeMag: 0,
  freezeClumps: 0, bumpTimer: 2, detachCd: 0,
  t: 0, fps: 60, milestone: 500,
  nextForced: null,
  // v2: spectacle + escalation
  depth: 0, intensity: 0, zoomPunch: 0, drift: 0,
  flashT: 0, flashCol: '#fff7d0', passFlash: 0, ringPulse: 0, scorePulse: 0,
  rival: null,
};

/* ---------- particles (pooled) ---------- */
const POOL = [];
for (let i = 0; i < 380; i++) POOL.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, life: 0, max: 1, size: 3, col: '#fff', grav: 0, shape: 0 });
let poolIdx = 0;
function spawnP(x, y, vx, vy, life, size, col, grav, shape, vr) {
  const p = POOL[poolIdx]; poolIdx = (poolIdx + 1) % POOL.length;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life;
  p.size = size; p.col = col; p.grav = grav || 0; p.shape = shape || 0; p.r = 0; p.vr = vr || 0;
}
function burst(x, y, n, fn) { for (let i = 0; i < n; i++) fn(i); }

/* ---------- popups (pooled) ---------- */
const POPS = [];
for (let i = 0; i < 18; i++) POPS.push({ on: false, x: 0, y: 0, txt: '', col: '#fff', life: 0, max: 1, size: 20 });
let popIdx = 0;
function popup(x, y, txt, col, size) {
  const p = POPS[popIdx]; popIdx = (popIdx + 1) % POPS.length;
  p.on = true; p.x = x; p.y = y; p.txt = txt; p.col = col; p.life = 0.9; p.max = 0.9; p.size = size || 20;
  G.lastPop = txt;
}

/* cached HUD strings */
const hud = { score: -1, scoreTxt: '0', speed: -1, speedTxt: '', dist: -1, distTxt: '', stack: -1, stackTxt: '' };

/* ============================ background =========================== */
const clouds = [];
for (let i = 0; i < 9; i++) clouds.push({ x: Math.random() * 900, y: 60 + Math.random() * 260, s: 0.55 + Math.random() * 0.9, sp: 4 + Math.random() * 7 });
const stars = [];
for (let i = 0; i < 56; i++) stars.push({ x: Math.random(), y: Math.random() * 0.75, r: 0.8 + Math.random() * 1.7, tw: 1 + Math.random() * 3, ph: Math.random() * TAU });
const birds = [];
for (let i = 0; i < 3; i++) birds.push({ t: Math.random() * 10, on: false, x: 0, y: 0, vx: 0 });
let birdTimer = 4;
const props = []; // roadside props: 0 lamp, 1 bush, 2 hydrant
for (let i = 0; i < 6; i++) props.push({ x: i * 260 + rnd(0, 90), k: (Math.random() * 3) | 0 });

/* foreground cloud puffs (drift between camera and drone) */
const FGCL = [];
for (let i = 0; i < 3; i++) FGCL.push({ x: Math.random() * 1200, y: 800 + ((i * 53) % 90), s: 1.0 + Math.random() * 0.55, sp: 20 + Math.random() * 22 });

/* deterministic city scenery */
const FAR_B = [];  // hazy silhouette layer
for (let i = 0; i < 11; i++) FAR_B.push({ x: i * 230 + (i * 67) % 60, w: 58 + (i * 53) % 52, h: 80 + (i * 97) % 130 });
const FAR_SPAN = 2530;
const MID_B = [];  // main colorful skyline
for (let i = 0; i < 10; i++) MID_B.push({
  x: i * 205 + (i * 137) % 70,
  w: 64 + (i * 61) % 56,
  h: 110 + (i * 89) % 165,
  tone: (i * 31) % 4,
  roof: (i * 7) % 3,
  sign: i % 3 === 0,
});
const MID_SPAN = 2050;
const MID_TONES = ['#d97b6c', '#e8a94f', '#7fc4c9', '#c9b8e8'];
const MID_TONES_D = ['#b65f52', '#c98a3a', '#63a7ac', '#a896cf'];
const CARS = [];   // elevated highway traffic
for (let i = 0; i < 9; i++) CARS.push({ x: i * 260 + (i * 67) % 120, dir: i % 2 ? 1 : -1, sp: 40 + (i * 37) % 60, col: ['#e05548', '#4ea3e0', '#f0b23e', '#8fd07c', '#d8dce4'][(i * 13) % 5], truck: i % 4 === 0 });
const CAR_SPAN = 2340;
const PEDS = [];   // street-level pedestrians
for (let i = 0; i < 6; i++) PEDS.push({ x: i * 330 + (i * 97) % 140, sp: 10 + (i * 29) % 14, col: ['#e05548', '#4a6fd0', '#f0a63c', '#54b86a', '#c9a0f5'][(i * 7) % 5], ph: i * 1.7 });
const PED_SPAN = 1980;

/* sky life: plane, blimp, shooting stars, satellites */
const PLANE = { on: false, x: 0, y: 0, t: 7 };
const BLIMP = { on: false, x: 0, y: 0, t: 18 };
const SHOOTS = [];
for (let i = 0; i < 3; i++) SHOOTS.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0 });
let shootTimer = 5;
const SATS = [{ u: 0.15, y: 120, vx: 7, ph: 0 }, { u: 0.7, y: 210, vx: -5, ph: 2 }];
/* deep-space props (pooled, deterministic) */
const ASTS = [];
for (let i = 0; i < 4; i++) ASTS.push({
  x: (i * 173) % 400, y: 80 + (i * 91) % 260, s: 7 + (i * 31) % 10,
  rot: i * 0.8, vr: (i % 2 ? 1 : -1) * (0.35 + i * 0.12), sp: 9 + i * 4,
  cr: [[0.35, -0.2, 0.4], [-0.3, 0.25, 0.3], [0.05, 0.4, 0.22]],
});
const UFO = { on: false, x: 0, y: 0, t: 11 };
const STATION = { x: 220, y: 208 };

/* sky palettes: city -> cloud sea -> space */
const SKY_CITY = [[86, 164, 235], [141, 206, 246], [205, 238, 255]];
const SKY_CLOUD = [[36, 110, 205], [90, 158, 226], [168, 214, 246]];
const SKY_SPACE = [[6, 9, 34], [19, 15, 58], [43, 27, 88]];
function colMix3(c1, c2, c3, f1, f2) {
  const a = [0, 1, 2].map(i => Math.round(lerp(lerp(c1[i], c2[i], f1), c3[i], f2)));
  return 'rgb(' + a[0] + ',' + a[1] + ',' + a[2] + ')';
}

/* ============================ run control ========================== */
const RIVAL_NAMES = ['KOSTEY', 'MAYA', 'BRUNO', 'ZAZA', 'OTTO', 'LU'];
function resetRun() {
  G.running = true; G.over = false; G.overReason = '';
  G.angle = 0; G.omega = 0; G.leanIn = 0;
  G.speed = 6; G.speedOverride = null; G.dist = 0;
  G.scoreF = 0; G.bonus = 0; G.combo = 0;
  G.swingPhase = rnd(0, TAU); G.parcel = null; G.reload = 0.2; G.incoming = 1;
  G.hold = nextParcel(); G.preview = nextParcel();
  G.stack = [{ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }];
  G.debris.length = 0; G.camOff = 0; G.shakeT = 0; G.freezeClumps = 0; G.bumpTimer = 2; G.detachCd = 0;
  G.milestone = 500; G.nextForced = null;
  G.leanHold = null; G.hintDefuse = false; G.hintFreeze = false; G.lastPop = '';
  G.depth = 0; G.intensity = 0.35; G.zoomPunch = 0; G.drift = 0;
  G.flashT = 0; G.passFlash = 0; G.ringPulse = 0; G.scorePulse = 0;
  G.rival = {
    name: RIVAL_NAMES[(Math.random() * RIVAL_NAMES.length) | 0],
    count: 3, timer: 2.4, bias: 0, biasTarget: rnd(-1.5, 0.6), biasT: 6,
    adding: false, addAnim: 0, passed: false, ph: rnd(0, TAU),
    tenants: [{ ph: 0, col: '#f2b98c' }, { ph: 2.1, col: '#8fd07c' }, { ph: 4.2, col: '#7fc4ff' }],
  };
  for (const p of POOL) p.on = false;
  for (const p of POPS) p.on = false;
  hud.score = hud.speed = hud.dist = hud.stack = -1;
}
function startRun() {
  resetRun();
  hide(overOverlay);
  hide(titleOverlay);
}
function gameOver(reason) {
  if (G.over) return;
  G.over = true; G.running = false; G.overReason = reason;
  G.best = Math.max(G.best, Math.floor(G.scoreF + G.bonus));
  try { localStorage.setItem('towerrun.best', String(G.best)); } catch (e) { /* private mode */ }
  AUDIO.gameover(); buzz(220);
  overReason.textContent = reason;
  overScore.textContent = String(Math.floor(G.scoreF + G.bonus));
  overBest.textContent = 'BEST ' + G.best;
  overOverlay.classList.remove('hidden');
}
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }

/* ============================ parcels ============================== */
function nextParcel() {
  const type = G.nextForced || pickType();
  G.nextForced = null;
  return { type, value: TYPES[type].value };
}
function droneBaseY() {
  const top = RACK_Y - G.stack.length * PARCEL_H + G.camOff;
  return clamp(top - 300, 178, 620);
}
function clawX() {
  const amp = 120 * (0.72 + clamp((G.speed - 6) / 10, 0, 1) * 0.35);
  return VW / 2 + Math.sin(G.swingPhase) * amp;
}
function clawVX() {
  const amp = 120 * (0.72 + clamp((G.speed - 6) / 10, 0, 1) * 0.35);
  return Math.cos(G.swingPhase) * amp * (2.2 + G.speed * 0.08);
}

function drop() {
  if (!G.running || G.over) return;
  if (!G.parcel || G.incoming > 0) return;
  const x = clawX(), y = droneBaseY() + 96;
  G.debris.push({
    x, y, vx: clawVX() * 0.35, vy: 40, rot: Math.sin(G.swingPhase) * 0.5, vr: clawVX() * 0.001,
    type: G.parcel.type, value: G.parcel.value, kind: 'falling', frozen: false,
  });
  G.parcel = null;
  G.reload = 0.45;
  AUDIO.click(); AUDIO.whoosh();
}

function stackTopX(i) { // screen x of parcel i center (chain offsets)
  let x = VW / 2 - 14;
  for (let k = 0; k <= i && k < G.stack.length; k++) x += G.stack[k].offset;
  return x;
}

function attach(d) {
  const n = G.stack.length;
  // aim at the unrotated chain point of the new level
  const ax = stackTopX(n - 1), ay = RACK_Y + G.camOff - (n + 0.5) * PARCEL_H;
  let off = clamp(d.x - ax, -PARCEL_W * 0.55, PARCEL_W * 0.55);
  const item = { type: d.type, value: d.value, offset: off, frozen: false, squash: 1, bob: 0 };
  G.stack.push(item);
  const below = G.stack[n - 1];
  if (below) below.squash = Math.max(below.squash, 0.7); // impact travels down the stack
  const di = G.debris.indexOf(d);
  if (di >= 0) G.debris.splice(di, 1);

  // fusion: ice cream freezes the same-type run beneath it (up to 3) + itself
  if (item.type === 'icecream' && n > 0) {
    const run = [];
    for (let i = n - 1; i >= 0 && run.length < 3; i--) {
      if (G.stack[i].type !== G.stack[n - 1].type) break;
      run.push(G.stack[i]);
    }
    const allIce = run.every(s => s.type === 'icecream');
    if (run.length >= 2 || allIce) {
      for (const s of run) s.frozen = true;
      item.frozen = true;
      burst(ax, ay, 18, () => spawnP(ax + rnd(-34, 34), ay + rnd(-24, 24), rnd(-70, 70), rnd(-150, -30), 0.8, rnd(2, 5), '#bff0ff', 60, 0, rnd(-4, 4)));
      popup(ax, ay - 30, allIce ? 'FUSED +30' : 'FROZEN +30', '#7fe3ff', 20);
      G.bonus += 30;
      AUDIO.freezeSfx(); buzz([10, 30, 10]);
    }
  }
  // scoring: chained multiplier, combo kept alive by decent landings
  const acc = Math.abs(off) / (PARCEL_W * 0.5);
  const prevMult = Math.min(6, 1 + Math.floor(G.combo / 2));
  let pts, quality;
  if (acc < PERF_ACC) {
    quality = 1; G.combo++;
    item.offset *= 0.5; // auto-center assist
    pts = Math.round(item.value * 2 * prevMult);
    popup(ax, ay - 34, 'PERFECT +' + pts, '#ffd447', 26);
    burst(ax, ay - 6, 12, () => spawnP(ax + rnd(-20, 20), ay + rnd(-14, 6), rnd(-130, 130), rnd(-190, -60), 0.6, rnd(2, 4), '#ffe98a', 120, 1, rnd(-8, 8)));
    spawnP(ax, ay, 0, 0, 0.45, 22, '#ffe98a', 0, 3, 0); // shock ring
    G.flashT = 0.14; G.flashCol = '#fff7d0';
    G.zoomPunch = 0.04;
    AUDIO.perfect(G.combo); buzz([12, 40, 12]);
  } else if (acc < GOOD_ACC) {
    quality = 0.7;
    G.combo++;
    pts = Math.round(item.value * prevMult);
    popup(ax, ay - 30, '+' + pts, '#ffffff', 19);
    AUDIO.land(0.7); buzz(15);
  } else {
    quality = 0.3;
    G.combo = 0;
    pts = Math.round(item.value * 0.5);
    popup(ax, ay - 30, '+' + pts, '#d8e6ff', 17);
    AUDIO.land(0.2); buzz(30);
  }
  G.bonus += pts;
  G.scorePulse = 1;
  G.shakeT = 0.16; G.shakeMag = 2 + acc * 6;
  item.squash = 1; // squash anim from 1 down
  const newMult = Math.min(6, 1 + Math.floor(G.combo / 2));
  if (newMult > prevMult) {
    G.ringPulse = 1;
    popup(ax, ay - 58, 'MULTIPLIER ×' + newMult, '#4ee3a5', 21);
    AUDIO.comboUp(newMult);
  }
  // physics reaction
  G.omega += Math.sign(off || rnd(-1, 1)) * Math.min(0.5, acc * 0.38 * (1 + G.speed * 0.012)) + rnd(-0.03, 0.03);
  syncSynergy();
  // milestone confetti
  const total = Math.floor(G.scoreF + G.bonus);
  if (total >= G.milestone) {
    G.milestone += 500;
    popup(VW / 2, 300, 'MILESTONE!', '#4ee3a5', 26);
    burst(0, 0, 26, () => spawnP(rnd(60, VW - 60), rnd(140, 360), rnd(-70, 70), rnd(-40, 90), 1.1, rnd(3, 5), ['#ffd447', '#ff6a5e', '#4ee3a5', '#7fc4ff'][(Math.random() * 4) | 0], 40, 1, rnd(-9, 9)));
    AUDIO.milestone();
  }
}

/* ----- cross-type synergy sync: DEFUSE + INSULATED -----
 * An explosive directly adjacent to a frozen clump is defused (keeps its 50,
 * falls inert if it detaches). A fragile adjacent to a frozen clump keeps the
 * normal 0.30 tilt threshold (insulated). Losing the protecting clump
 * re-arms the explosive / exposes the fragile. Runs after any stack change. */
function syncSynergy() {
  const s = G.stack;
  let clumps = 0, prevF = false;
  for (const it of s) {
    if (it.frozen && !prevF) clumps++;
    prevF = it.frozen;
  }
  G.freezeClumps = clumps;
  for (let i = 0; i < s.length; i++) {
    const it = s[i];
    if (it.type !== 'explosive' && it.type !== 'fragile') continue;
    const near = (i > 0 && s[i - 1].frozen) || (i < s.length - 1 && s[i + 1].frozen);
    const px = stackTopX(i), py = RACK_Y + G.camOff - (i + 0.5) * PARCEL_H;
    if (it.type === 'explosive') {
      if (near && !it.defused) {
        it.defused = true;
        popup(px, py - 34, 'DEFUSED', '#9fe8ff', 22);
        burst(px, py, 10, () => spawnP(px + rnd(-18, 18), py + rnd(-14, 14), rnd(-50, 50), rnd(-120, -20), 0.6, rnd(2, 4), '#d5f4ff', 50, 0, rnd(-3, 3)));
        AUDIO.defuse(); buzz(20);
      } else if (!near && it.defused) {
        it.defused = false;
        popup(px, py - 34, 'RE-ARMED!', '#ff8f7a', 21);
        G.flashT = 0.16; G.flashCol = '#ffb3a0';
        AUDIO.rearm(); buzz([40, 40, 40]);
      }
    } else { // fragile
      if (near && !it.insulated) {
        it.insulated = true;
        popup(px, py - 34, 'INSULATED', '#bfeaff', 19);
        AUDIO.insulate();
      } else if (!near && it.insulated) {
        it.insulated = false;
        popup(px, py - 34, 'EXPOSED!', '#e3b7ff', 16);
      }
    }
  }
}

function detachTop(reason) {
  const n = G.stack.length;
  if (n === 0) return;
  const x = stackTopX(n - 1);
  const top = G.stack.pop();
  const y = RACK_Y + G.camOff - (n - 0.5) * PARCEL_H;
  const sway = Math.sign(G.omega || G.angle || 1);
  const d = {
    x, y, vx: sway * (60 + Math.abs(G.omega) * 90), vy: -120, rot: G.angle, vr: sway * rnd(2, 4),
    type: top.type, value: top.value, kind: 'lost', frozen: top.frozen,
    defused: top.defused, insulated: top.insulated,
  };
  G.debris.push(d);
  G.combo = 0;
  G.omega = -Math.sign(G.angle || sway) * 0.4; // losing the top mass lets the stack swing back upright
  G.shakeT = 0.3; G.shakeMag = 6;
  AUDIO.fall(); buzz(60);

  if (top.type === 'explosive' && !top.defused) { explode(x, y); return; }
  if (top.type === 'balloon') {
    d.kind = 'float'; d.vy = -170; d.vx = sway * 30;
    popup(x, y - 26, 'FLOATED!', '#7fe3ff', 18);
    AUDIO.pop();
  } else if (top.type === 'explosive') {
    // defused: tumbles down inert — no detonation, no stack wipe
    popup(x, y - 26, 'INERT!', '#9fe8ff', 20);
    d.vr *= 0.35; // slow icy tumble
    AUDIO.inertFall();
  } else if (top.type === 'fragile') {
    popup(x, y - 26, 'CRACKED!', '#e3b7ff', 18);
  } else {
    popup(x, y - 26, 'LOST!', '#ffb3ac', 18);
  }
  syncSynergy();
  if (G.stack.length === 0) gameOver('STACK COLLAPSED!');
}

function explode(x, y) {
  AUDIO.boom(); buzz([80, 40, 80]);
  G.shakeT = 0.7; G.shakeMag = 18;
  burst(0, 0, 46, () => spawnP(x + rnd(-30, 30), y + rnd(-30, 30), rnd(-260, 260), rnd(-320, 40), rnd(0.5, 1.1), rnd(3, 7), ['#ff6a3e', '#ffd447', '#7a7a85', '#f04a3e'][(Math.random() * 4) | 0], 240, rnd(0, 1) | 0, rnd(-10, 10)));
  burst(0, 0, 14, () => spawnP(x, y, rnd(-80, 80), rnd(-60, 20), 1.2, rnd(8, 14), 'rgba(90,90,100,0.5)', -40, 2, rnd(-3, 3)));
  // wipe remaining stack
  const n = G.stack.length;
  for (let i = 0; i < n; i++) {
    const sx = stackTopX(i) - 0, sy = RACK_Y + G.camOff - (i + 0.5) * PARCEL_H;
    burst(sx, sy, 3, () => spawnP(sx + rnd(-16, 16), sy, rnd(-200, 200), rnd(-280, -60), 0.9, rnd(3, 5), '#c9a06a', 260, 0, rnd(-8, 8)));
  }
  G.stack.length = 0;
  G.freezeClumps = 0;
  gameOver('BOOM! STACK WIPED!');
}

/* ============================ rival tower =========================== */
const RIV_FH = 42;              // rival floor height
const RIV_W = 96;               // 1.5x parcel width
function rivalCX() { return VW - 84; }
/* floating tier: as the camera rides high the rival lifts off on a hover
 * platform so the race stays visible in every biome — no fade, clamped
 * base, floors compacted when the tower is very tall */
function rivalFloating() { return G.camOff > 32; }
function rivalFloorH() {
  const r = G.rival;
  if (!r || !rivalFloating()) return RIV_FH;
  return clamp((VH * 0.72) / Math.max(1, r.count), 15, RIV_FH);
}
function rivalBaseS(cam) { return Math.min(ROAD_Y + (cam === undefined ? G.camOff : cam) + 4, VH - 96); }
function rivalTopY(cam) { return rivalBaseS(cam) - G.rival.count * rivalFloorH(); }
function drawFloatPlatform(x0, baseY, w) {
  const st = clamp((G.depth - 0.62) / 0.38, 0, 1);
  const cl = clamp((G.depth - 0.2) / 0.42, 0, 1);
  cx2.fillStyle = '#5c6570';
  rr(cx2, x0 - 30, baseY - 2, w + 60, 16, 7); cx2.fill();
  cx2.strokeStyle = '#39404c'; cx2.lineWidth = 3; cx2.stroke();
  cx2.fillStyle = 'rgba(255,255,255,0.25)';
  cx2.fillRect(x0 - 30, baseY - 2, w + 60, 4);
  // underside: cloud puffs in the cloud tier, thruster flames in space
  if (cl > 0.2 && st < 0.5) {
    cx2.fillStyle = 'rgba(255,255,255,0.92)';
    for (const ox of [-18, 16, 46]) {
      cx2.beginPath();
      cx2.ellipse(x0 + w / 2 + ox, baseY + 20, 22, 11, 0, 0, TAU);
      cx2.fill();
    }
  }
  if (st > 0.35) {
    const fl2 = 6 + Math.sin(G.t * 21) * 3;
    for (const ox of [-16, w + 8]) {
      cx2.fillStyle = '#ffd447';
      cx2.beginPath();
      cx2.moveTo(x0 + ox, baseY + 14); cx2.lineTo(x0 + ox + 8, baseY + 14);
      cx2.lineTo(x0 + ox + 4, baseY + 14 + fl2 + 8); cx2.closePath(); cx2.fill();
      cx2.fillStyle = '#ff6a3e';
      cx2.beginPath();
      cx2.moveTo(x0 + ox + 2, baseY + 14); cx2.lineTo(x0 + ox + 6, baseY + 14);
      cx2.lineTo(x0 + ox + 4, baseY + 14 + fl2); cx2.closePath(); cx2.fill();
    }
  }
  cx2.fillStyle = 'rgba(130,205,255,0.18)';
  cx2.beginPath(); cx2.ellipse(x0 + w / 2, baseY + 26, w * 0.9, 12, 0, 0, TAU); cx2.fill();
}
function rivalEff() { return G.rival.count + (G.rival.adding ? 1 : 0); }

function updateRival(dt, pn) {
  const r = G.rival;
  if (!G.running || G.over || !r) return;
  r.ph += dt * (2.0 + G.speed * 0.06);
  if (r.adding) {
    r.addAnim -= dt / 0.85;
    if (r.addAnim <= 0) {
      r.adding = false; r.count++;
      const bx = rivalCX(), by = rivalTopY(G.camOff);
      if (by > -40 && by < VH + 40) {
        burst(bx, by, 8, () => spawnP(bx + rnd(-30, 30), by + rnd(-6, 8), rnd(-60, 60), rnd(-90, -20), 0.5, rnd(2, 3.5), '#d8e6f2', 200, 0, rnd(-5, 5)));
      }
      AUDIO.crane();
    }
  } else {
    r.timer -= dt;
    if (r.timer <= 0) {
      r.timer = 1.6 + Math.random() * 1.1;
      const target = Math.min(40, Math.round(pn + r.bias));
      if (r.count < target) { r.adding = true; r.addAnim = 1; }
      else if (r.count > target + 3) r.count--; // never falls hopelessly behind
    }
  }
  // race bias drifts so the lead swings both ways
  r.biasT -= dt;
  if (r.biasT <= 0) { r.biasT = 5 + Math.random() * 6; r.biasTarget = rnd(-2.4, 1.4); }
  r.bias += (r.biasTarget - r.bias) * dt * 0.12;
  // named beat: overtaking the rival
  const eff = rivalEff();
  if (pn > eff && !r.passed) {
    r.passed = true;
    G.bonus += 200;
    G.passFlash = 1;
    G.flashT = 0.18; G.flashCol = '#ffe9a0';
    G.zoomPunch = Math.max(G.zoomPunch, 0.05);
    popup(VW / 2, 250, 'PASSED ' + r.name + ' +200', '#ffd447', 27);
    const ty = rivalTopY(G.camOff);
    burst(rivalCX(), ty, 18, () => spawnP(rivalCX() + rnd(-40, 40), ty + rnd(-14, 10), rnd(-110, 110), rnd(-170, -40), 0.8, rnd(2.5, 4.5), ['#ffd447', '#4ee3a5', '#7fc4ff', '#ff9d6a'][(Math.random() * 4) | 0], 90, 1, rnd(-8, 8)));
    AUDIO.fanfare(); buzz([20, 50, 20, 50, 40]);
  } else if (pn + 1 < eff && r.passed) {
    r.passed = false;
    popup(rivalCX(), rivalTopY(G.camOff) - 36, r.name + ' AHEAD!', '#ff9d94', 17);
  }
}

function drawTinyPerson(x, y, t, ph, col, s, walking) {
  // s ~ 1: ~15px tall cartoon citizen
  cx2.save();
  cx2.translate(x, y);
  cx2.scale(s, s);
  const bob = walking ? Math.abs(Math.sin(t * 7 + ph)) * 1.6 : Math.sin(t * 3 + ph) * 1.2;
  const sw = walking ? Math.sin(t * 7 + ph) * 2.4 : 0;
  cx2.strokeStyle = '#31435e'; cx2.lineWidth = 2.4; cx2.lineCap = 'round';
  cx2.beginPath(); // legs
  cx2.moveTo(-1.5, -6 + bob * 0.3); cx2.lineTo(-2 + sw, 0);
  cx2.moveTo(1.5, -6 + bob * 0.3); cx2.lineTo(2 - sw, 0);
  cx2.stroke();
  cx2.fillStyle = col;
  rr(cx2, -3.4, -11 + bob, 6.8, 6.4, 2.6); cx2.fill();
  cx2.fillStyle = '#f2c89c';
  cx2.beginPath(); cx2.arc(0, -13.6 + bob, 3.1, 0, TAU); cx2.fill();
  if (!walking && Math.sin(t * 2 + ph) > 0.72) { // idle wave
    cx2.strokeStyle = col; cx2.lineWidth = 2;
    cx2.beginPath(); cx2.moveTo(2.6, -10 + bob); cx2.lineTo(5.4, -15 + bob); cx2.stroke();
  }
  cx2.restore();
}

function drawRival(cam) {
  const r = G.rival;
  if (!r) return;
  const w = RIV_W, cx0 = rivalCX(), x0 = cx0 - w / 2;
  const fl = rivalFloating();
  const bobY = fl ? Math.sin(G.t * 1.3) * 3 : 0;
  const baseY = rivalBaseS(cam) + bobY;
  const fh = rivalFloorH();
  const topY = baseY - r.count * fh;
  // contact shadow on the street, hover platform once it lifts off
  if (!fl) {
    cx2.fillStyle = 'rgba(20,30,40,0.22)';
    cx2.beginPath(); cx2.ellipse(cx0, baseY + 4, w * 0.62, 9, 0, 0, TAU); cx2.fill();
  } else {
    drawFloatPlatform(x0, baseY, w);
  }
  // floors
  for (let f = 0; f < r.count; f++) {
    const fy = baseY - (f + 1) * fh;
    if (fy > VH + 50 || fy < -60) continue;
    const tone = f % 2 ? '#3fb8c9' : '#35a2b3';
    cx2.fillStyle = tone;
    cx2.fillRect(x0, fy, w, fh);
    // directional sun: lit left edge, shaded right edge
    cx2.fillStyle = 'rgba(255,255,255,0.22)';
    cx2.fillRect(x0, fy, 7, fh);
    cx2.fillStyle = 'rgba(16,40,52,0.28)';
    cx2.fillRect(x0 + w - 9, fy, 9, fh);
    // windows 3 x 2 (single row when floors are compacted)
    const rows = fh >= 30 ? 2 : 1;
    for (let wy = 0; wy < rows; wy++) {
      const wyy = rows === 2 ? fy + 7 + wy * 19 : fy + (fh - 12) / 2;
      for (let wx = 0; wx < 3; wx++) {
        const lit = ((f * 5 + wy * 3 + wx * 7 + r.name.length) % 7) < 3;
        cx2.fillStyle = lit ? '#ffe28a' : 'rgba(18,58,70,0.85)';
        cx2.fillRect(x0 + 12 + wx * 26, wyy, 14, 12);
        if (lit) {
          cx2.fillStyle = 'rgba(255,226,138,0.25)';
          cx2.fillRect(x0 + 10 + wx * 26, wyy - 2, 18, 16);
        }
      }
    }
    cx2.strokeStyle = '#1d5f6d'; cx2.lineWidth = 2.5;
    cx2.strokeRect(x0 + 1, fy + 1, w - 2, fh - 2);
    // floor seam
    cx2.fillStyle = 'rgba(16,40,52,0.35)';
    cx2.fillRect(x0, fy + fh - 3, w, 3);
  }
  // roof parapet
  cx2.fillStyle = '#2b8d9e';
  cx2.fillRect(x0 - 5, topY - 7, w + 10, 8);
  cx2.strokeStyle = '#1d5f6d'; cx2.lineWidth = 2.5;
  cx2.strokeRect(x0 - 5, topY - 7, w + 10, 8);
  // tenants idle-bobbing on the roof
  if (topY > -20 && topY < VH + 20) {
    drawTinyPerson(x0 + 18, topY - 7, G.t, r.tenants[0].ph, r.tenants[0].col, 1.05, false);
    drawTinyPerson(x0 + 48, topY - 7, G.t * 1.1, r.tenants[1].ph, r.tenants[1].col, 1, false);
    if (r.count >= 6) drawTinyPerson(x0 + 76, topY - 7, G.t * 0.9, r.tenants[2].ph, r.tenants[2].col, 0.95, false);
  }
  // NPC crane above the roof
  const mastX = x0 + w - 14;
  const jibY = topY - 60;
  cx2.strokeStyle = '#c9880f'; cx2.lineWidth = 5; cx2.lineCap = 'round';
  cx2.beginPath(); cx2.moveTo(mastX, topY - 5); cx2.lineTo(mastX, jibY); cx2.stroke();
  cx2.lineWidth = 5;
  cx2.beginPath(); cx2.moveTo(mastX + 12, jibY); cx2.lineTo(mastX - 64, jibY + 4); cx2.stroke();
  // counterweight
  cx2.fillStyle = '#8a5a2e';
  rr(cx2, mastX + 8, jibY - 4, 14, 12, 3); cx2.fill();
  // trolley
  const jx = mastX - 34 + Math.sin(r.ph) * 14;
  cx2.fillStyle = '#e8b23c';
  cx2.fillRect(jx - 4, jibY - 3, 8, 7);
  if (r.adding) {
    // block descending onto the roof, cable pays out to reach it
    const bY = topY - 12 - 52 * ease(clamp(r.addAnim, 0, 1));
    const sway = Math.sin(r.ph) * 6 * r.addAnim;
    cx2.strokeStyle = '#54371b'; cx2.lineWidth = 2.5;
    cx2.beginPath(); cx2.moveTo(jx, jibY + 4); cx2.lineTo(jx + sway, bY - 12); cx2.stroke();
    cx2.fillStyle = '#3fb8c9';
    rr(cx2, jx + sway - 16, bY - 12, 32, 24, 4); cx2.fill();
    cx2.strokeStyle = '#1d5f6d'; cx2.lineWidth = 2.5; cx2.stroke();
    cx2.fillStyle = '#ffe28a';
    cx2.fillRect(jx + sway - 9, bY - 6, 8, 9);
    cx2.fillRect(jx + sway + 3, bY - 6, 8, 9);
  } else {
    const hookY = jibY + 4 + 30 + Math.sin(r.ph * 1.3) * 3;
    cx2.strokeStyle = '#54371b'; cx2.lineWidth = 2.5;
    cx2.beginPath(); cx2.moveTo(jx, jibY + 4); cx2.lineTo(jx, hookY); cx2.stroke();
    cx2.strokeStyle = '#8a5a2e'; cx2.lineWidth = 3; cx2.lineCap = 'round';
    const open = 3;
    cx2.beginPath(); cx2.moveTo(jx - open, hookY); cx2.lineTo(jx - open - 2, hookY + 6); cx2.stroke();
    cx2.beginPath(); cx2.moveTo(jx + open, hookY); cx2.lineTo(jx + open + 2, hookY + 6); cx2.stroke();
  }
  // name plate floats by the roof while in view
  if (topY > 30 && topY < VH) {
    cx2.font = '900 11px system-ui, sans-serif';
    cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
    cx2.lineWidth = 4; cx2.strokeStyle = 'rgba(16,28,48,0.85)';
    cx2.strokeText(r.name, cx0, topY - 78);
    cx2.fillStyle = '#ff9d94';
    cx2.fillText(r.name, cx0, topY - 78);
  }
  cx2.globalAlpha = 1;
}

/* ============================== update ============================= */
function updateSkyLife(dt, depth) {
  const st = clamp((depth - 0.62) / 0.38, 0, 1);
  if (!PLANE.on) {
    PLANE.t -= dt;
    if (PLANE.t <= 0 && st < 0.8) { PLANE.on = true; PLANE.x = VW + 90; PLANE.y = rnd(50, 150); PLANE.t = rnd(15, 26); }
  } else {
    PLANE.x -= (150 + G.speed * 7) * dt;
    if (PLANE.x < -180) PLANE.on = false;
  }
  if (!BLIMP.on) {
    BLIMP.t -= dt;
    if (BLIMP.t <= 0 && st < 0.7) { BLIMP.on = true; BLIMP.x = VW + 120; BLIMP.y = rnd(150, 230); BLIMP.t = rnd(38, 55); }
  } else {
    BLIMP.x -= (16 + G.speed * 1.6) * dt;
    if (BLIMP.x < -180) BLIMP.on = false;
  }
  shootTimer -= dt;
  if (shootTimer <= 0) {
    // deep space: a comet streak every couple of seconds
    shootTimer = st > 0.6 ? rnd(1.2, 3) : rnd(3, 8);
    const s = SHOOTS.find(s => !s.on);
    if (s && st > 0.3) { s.on = true; s.x = rnd(VW * 0.2, VW + 60); s.y = rnd(40, 300); s.vx = -rnd(380, 560); s.vy = rnd(120, 220); s.life = 0.6; }
  }
  // drifting asteroids + UFO patrol + delivery station glide
  for (const a of ASTS) {
    a.x -= a.sp * dt;
    if (a.x < -40) { a.x = VW + 40; a.y = 70 + Math.random() * 280; }
    a.rot += a.vr * dt;
  }
  if (!UFO.on) {
    UFO.t -= dt;
    if (UFO.t <= 0 && st > 0.55) { UFO.on = true; UFO.x = VW + 70; UFO.y = rnd(120, 260); UFO.t = rnd(10, 18); }
  } else {
    UFO.x -= (55 + G.speed * 2) * dt;
    if (UFO.x < -90) UFO.on = false;
  }
  STATION.x -= 7.5 * dt;
  if (STATION.x < -130) STATION.x = VW + 130;
  for (const s of SHOOTS) {
    if (!s.on) continue;
    s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
    if (s.life <= 0) s.on = false;
  }
  for (const sa of SATS) {
    sa.u += sa.vx * dt / 1400;
    if (sa.u > 1.1) sa.u = -0.1;
    if (sa.u < -0.1) sa.u = 1.1;
  }
}

function update(dt) {
  G.t += dt;
  // lean input: keyboard wins, then active drag, then held hook lean, else decay
  if (keyLean !== 0) G.leanIn = keyLean;
  else if (pointer.down && pointer.dragged) G.leanIn = dragLean;
  else if (G.leanHold !== null) G.leanIn = G.leanHold;
  else G.leanIn *= Math.exp(-7 * dt);
  // speed
  if (G.running) {
    if (G.speedOverride !== null) G.speed = lerp(G.speed, G.speedOverride, 1 - Math.exp(-3 * dt));
    else G.speed = 6 + Math.min(8, G.dist * 0.01);
    G.dist += G.speed * dt;
    G.scoreF += G.speed * dt * 0.5;
  }
  const norm = clamp((G.speed - 6) / 8, 0, 1);

  // swing
  if (G.running) {
    G.swingPhase += (2.1 + G.speed * 0.09) * dt;
    if (G.parcel) {
      // carrying
    } else if (G.incoming > 0) {
      G.incoming -= dt / 0.35;
      if (G.incoming <= 0) { G.incoming = 0; G.parcel = G.hold || nextParcel(); G.hold = null; if (!G.preview) G.preview = nextParcel(); AUDIO.pop(); }
    } else {
      G.reload -= dt;
      if (G.reload <= 0) { G.incoming = 1; G.reload = 999; G.hold = G.hold || nextParcel(); if (!G.preview) G.preview = nextParcel(); }
    }
  }

  // pendulum physics
  if (G.running && !G.over) {
    const n = G.stack.length;
    // gravity torque, shifted by placement imbalance (bias): sloppy stacking tips the equilibrium
    let gTorq = 1.5 + Math.min(n, 10) * 0.07;
    const balloons = G.stack.reduce((a, s) => a + (s.type === 'balloon' ? 1 : 0), 0);
    gTorq *= Math.max(0.5, 1 - 0.1 * balloons);
    let mean = 0;
    const L = Math.min(4, n);
    for (let i = n - L; i < n; i++) mean += G.stack[i].offset;
    mean /= L;
    const bias = clamp(mean / 35, -1, 1) * 0.42 * (0.5 + 0.5 * Math.min(n, 8) / 8);
    const leanT = G.leanIn * (0.7 + 1.1 * Math.abs(G.leanIn));
    // self-righting spring: strong center, weak brink plateau, none past the threshold
    const a = Math.abs(G.angle);
    let k;
    if (a < 0.27) k = 3.4 * (1 - 0.3 * Math.min(n, 12) / 12) * (1 - 0.7 * Math.abs(G.leanIn));
    else if (a < 0.30) k = 0.9;
    else k = 0;
    let damp = 2.2 + Math.min(1, G.freezeClumps * 0.25); // ice cream fusion stiffens the stack
    if (a > 0.19 && a < 0.30) damp = 4.2;               // brink brake: teeter at the edge
    // automation only: while the lean(v) hook holds, firm the pendulum so the
    // angle settles fast and stays put for deterministic captures. Real
    // pointer/keyboard lean never sets leanHold and is untouched.
    if (G.leanHold !== null && keyLean === 0 && !(pointer.down && pointer.dragged)) {
      k *= 1.8; damp *= 2.0;
    }
    G.omega += (gTorq * (Math.sin(G.angle) - Math.sin(bias)) - leanT - damp * G.omega) * dt;
    G.omega += -G.angle * k * dt;
    // road bumps
    G.bumpTimer -= dt * (0.6 + norm * 0.8);
    if (G.bumpTimer <= 0) {
      G.bumpTimer = 1.6 + Math.random() * 1.6;
      G.omega += rnd(-1, 1) * (0.08 + G.speed * 0.006) * (1 + n * 0.03);
    }
    G.omega = clamp(G.omega, -3, 3);
    // taller stack = more inertia: heavier to start, heavier to stop
    G.angle += G.omega * dt / (1 + Math.min(n, 12) * 0.05);
    G.angle = clamp(G.angle, -1.1, 1.1);

    // detach checks
    if (G.detachCd > 0) G.detachCd -= dt;
    if (n > 0 && G.detachCd <= 0) {
      const top = G.stack[n - 1];
      let th = THFALL;
      if (top.type === 'fragile' && !top.insulated) th *= 0.65;
      if (top.type === 'balloon') th *= 0.85;
      if (Math.abs(G.angle) > THHARD) {
        // full collapse: everything goes
        let k = G.stack.length;
        while (k > 0 && G.stack.length) { detachTop('collapse'); k--; if (G.over) break; }
      } else if (Math.abs(G.angle) > th) {
        detachTop('tilt');
        G.detachCd = 0.35;
      }
    }
    // synergy teach hints (once per run, in the player's terms)
    const nxt = G.parcel || G.hold || G.preview;
    if (nxt) {
      const hasClump = G.stack.some(s => s.frozen);
      if (hasClump && nxt.type === 'explosive' && !G.hintDefuse) {
        G.hintDefuse = true;
        popup(VW / 2, 215, 'DEFUSER! DROP IT ON ICE', '#9fe8ff', 21);
        AUDIO.pop();
      }
      const nn = G.stack.length;
      if (nxt.type === 'icecream' && !G.hintFreeze && nn >= 2 && !G.stack[nn - 1].frozen &&
          G.stack[nn - 1].type === G.stack[nn - 2].type) {
        G.hintFreeze = true;
        popup(VW / 2, 215, 'ICE CREAM FREEZES PAIRS', '#9fe8ff', 20);
        AUDIO.pop();
      }
    }
    // relax offsets, decay squash, balloon bob
    for (const s of G.stack) {
      s.offset *= Math.exp(-0.35 * dt);
      if (s.squash > 0) s.squash = Math.max(0, s.squash - dt * 4);
      if (s.type === 'balloon') s.bob = Math.sin(G.t * 3 + s.offset) * 2;
    }
  }

  // camera
  const topUn = RACK_Y - G.stack.length * PARCEL_H;
  const target = Math.max(0, 320 - topUn);
  G.camOff = lerp(G.camOff, target, 1 - Math.exp(-6 * dt));

  // biome escalation tracks the tower height: visible within a normal run
  // eased so the living city lingers, then cloud sea, then space
  if (G.running && !G.over) {
    const targetDepth = Math.pow(clamp((G.stack.length - 3) / 9, 0, 1), 1.25);
    G.depth = lerp(G.depth, targetDepth, 1 - Math.exp(-1.5 * dt));
  }
  G.intensity = clamp(0.35 + norm * 0.45 + Math.min(G.combo, 6) * 0.07, 0, 1);
  updateRival(dt, G.stack.length);
  updateSkyLife(dt, G.depth);
  if (!MUSIC.started && AUDIO.ctx) MUSIC.start();
  MUSIC.tick(G.intensity, G.running && !G.over);

  // debris
  const groundY = ROAD_Y + G.camOff + 10;
  for (let i = G.debris.length - 1; i >= 0; i--) {
    const d = G.debris[i];
    if (d.kind === 'float') {
      d.y += d.vy * dt; d.x += d.vx * dt + Math.sin(G.t * 4) * 20 * dt; d.rot += dt;
      if (d.y < -60) G.debris.splice(i, 1);
      continue;
    }
    d.vy += 1500 * dt;
    d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.vr * dt;
    if (d.x < -90 || d.x > VW + 90) { G.debris.splice(i, 1); continue; }
    if (d.kind === 'falling') {
      const ty = RACK_Y + G.camOff - (G.stack.length + 0.5) * PARCEL_H;
      if (d.y >= ty) { attach(d); continue; }
    }
    if (d.y > groundY - 10) {
      if (d.defused) {
        // distinct ice-shatter for a defused explosive hitting the street
        burst(d.x, groundY - 8, 14, () => spawnP(d.x + rnd(-16, 16), groundY - 14, rnd(-150, 150), rnd(-240, -40), 0.7, rnd(2, 4.5), '#d5f4ff', 300, 0, rnd(-8, 8)));
        burst(d.x, groundY - 8, 5, () => spawnP(d.x + rnd(-20, 20), groundY - 10, rnd(-60, 60), rnd(-140, -30), 0.8, rnd(4, 7), 'rgba(210,240,255,0.8)', 60, 2, rnd(-2, 2)));
        AUDIO.shatter(); AUDIO.pop();
      } else if (d.type === 'fragile') {
        burst(d.x, groundY - 8, 12, () => spawnP(d.x + rnd(-12, 12), groundY - 12, rnd(-160, 160), rnd(-220, -40), 0.6, rnd(2, 4), '#c9a0f5', 300, 0, rnd(-9, 9)));
        AUDIO.shatter();
      } else {
        burst(d.x, groundY - 6, 6, () => spawnP(d.x + rnd(-14, 14), groundY - 10, rnd(-70, 70), rnd(-120, -30), 0.5, rnd(2, 4), '#b9a48a', 260, 0, 0));
        AUDIO.land(0.1);
      }
      G.debris.splice(i, 1);
    }
  }

  // particles
  for (const p of POOL) {
    if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.r += p.vr * dt;
  }
  for (const p of POPS) { if (p.on) { p.life -= dt; if (p.life <= 0) p.on = false; } }

  if (G.shakeT > 0) G.shakeT -= dt;
  G.zoomPunch *= Math.exp(-4.5 * dt);
  G.ringPulse = Math.max(0, G.ringPulse - dt * 3);
  G.scorePulse = Math.max(0, G.scorePulse - dt * 4);
  G.passFlash = Math.max(0, G.passFlash - dt * 1.1);
  if (G.flashT > 0) G.flashT -= dt;

  // birds
  birdTimer -= dt;
  if (birdTimer <= 0) {
    birdTimer = rnd(4, 9);
    const b = birds.find(b => !b.on);
    if (b) { b.on = true; b.x = -40; b.y = rnd(90, 260); b.vx = rnd(40, 80); b.t = 0; }
  }
  for (const b of birds) {
    if (!b.on) continue;
    b.t += dt; b.x += (b.vx + G.speed * 2) * dt;
    if (b.x > VW + 60) b.on = false;
  }

  // engine sound
  AUDIO.engine(norm, G.running && !G.over);

  // HUD string cache
  const sc = Math.floor(G.scoreF + G.bonus);
  if (sc !== hud.score) { hud.score = sc; hud.scoreTxt = String(sc); }
  const kmh = Math.round(G.speed * 3.6);
  if (kmh !== hud.speed) { hud.speed = kmh; hud.speedTxt = kmh + ' km/h'; }
  const dm = Math.floor(G.dist);
  if (dm !== hud.dist) { hud.dist = dm; hud.distTxt = dm >= 1000 ? (dm / 1000).toFixed(1) + ' km' : dm + ' m'; }
  if (G.stack.length !== hud.stack) { hud.stack = G.stack.length; hud.stackTxt = '×' + G.stack.length; }
}

/* ============================== drawing ============================ */
function drawBG(cam) {
  const depth = G.depth;
  const st = clamp((depth - 0.62) / 0.38, 0, 1);   // space factor
  const cl = clamp((depth - 0.2) / 0.42, 0, 1);    // cloud-sea factor
  const cityA = clamp(1 - depth / 0.42, 0, 1);     // ground/city fade
  // sky: day city -> cloud sea -> stratospace
  const f1 = clamp(depth / 0.3, 0, 1), f2 = clamp((depth - 0.3) / 0.7, 0, 1);
  const gr = cx2.createLinearGradient(0, 0, 0, VH);
  gr.addColorStop(0, colMix3(SKY_CITY[0], SKY_CLOUD[0], SKY_SPACE[0], f1, f2));
  gr.addColorStop(0.55, colMix3(SKY_CITY[1], SKY_CLOUD[1], SKY_SPACE[1], f1, f2));
  gr.addColorStop(1, colMix3(SKY_CITY[2], SKY_CLOUD[2], SKY_SPACE[2], f1, f2));
  cx2.fillStyle = gr;
  cx2.fillRect(-80, -80, VW + 160, VH + 160);

  // nebula glows (space)
  if (st > 0.05) {
    cx2.save();
    cx2.globalCompositeOperation = 'lighter';
    cx2.globalAlpha = st * 0.3;
    cx2.fillStyle = grad('neb1', c => {
      const g = c.createRadialGradient(VW * 0.2, VH * 0.2, 10, VW * 0.2, VH * 0.2, 260);
      g.addColorStop(0, 'rgba(90,60,200,0.5)'); g.addColorStop(1, 'rgba(90,60,200,0)');
      return g;
    });
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
    cx2.fillStyle = grad('neb2', c => {
      const g = c.createRadialGradient(VW * 0.85, VH * 0.3, 10, VW * 0.85, VH * 0.3, 220);
      g.addColorStop(0, 'rgba(30,160,200,0.4)'); g.addColorStop(1, 'rgba(30,160,200,0)');
      return g;
    });
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
    // third nebula layer: magenta wisp low over the sea of stars
    cx2.fillStyle = grad('neb3', c => {
      const g = c.createRadialGradient(VW * 0.5, VH * 0.72, 10, VW * 0.5, VH * 0.72, 300);
      g.addColorStop(0, 'rgba(200,60,180,0.30)'); g.addColorStop(1, 'rgba(200,60,180,0)');
      return g;
    });
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
    cx2.restore();
  }
  // stars
  if (st > 0) {
    for (const s of stars) {
      const tw = 0.55 + 0.45 * Math.sin(G.t * s.tw + s.ph);
      cx2.globalAlpha = st * tw;
      cx2.fillStyle = '#dfeaff';
      cx2.beginPath(); cx2.arc(s.x * VW, s.y * VH + cam * 0.05, s.r, 0, TAU); cx2.fill();
    }
    cx2.globalAlpha = 1;
  }
  // aurora bands in space
  if (st > 0.25) {
    cx2.save();
    cx2.globalCompositeOperation = 'lighter';
    const cols = ['rgba(58,255,195,0.16)', 'rgba(127,108,255,0.14)', 'rgba(57,196,255,0.13)'];
    for (let i = 0; i < 3; i++) {
      cx2.strokeStyle = cols[i];
      cx2.lineWidth = 40 + i * 12;
      cx2.beginPath();
      for (let x = -20; x <= VW + 20; x += 24) {
        const y = 130 + i * 80 + Math.sin(x * 0.008 + G.t * 0.5 + i * 2) * 34;
        if (x <= -20) cx2.moveTo(x, y); else cx2.lineTo(x, y);
      }
      cx2.stroke();
    }
    cx2.restore();
  }
  // sun fades, moon rises
  const orbY = 96 + cam * 0.08;
  cx2.globalAlpha = 1 - st;
  // warm sun glow (directional light cue)
  const sg = cx2.createRadialGradient(VW * 0.78, orbY, 6, VW * 0.78, orbY, 85);
  sg.addColorStop(0, 'rgba(255,236,150,0.3)'); sg.addColorStop(1, 'rgba(255,236,150,0)');
  cx2.fillStyle = sg;
  cx2.fillRect(-80, -80, VW + 160, 260);
  cx2.fillStyle = 'rgba(255,236,150,0.95)';
  cx2.beginPath(); cx2.arc(VW * 0.78, orbY, 28, 0, TAU); cx2.fill();
  cx2.fillStyle = 'rgba(255,236,150,0.25)';
  cx2.beginPath(); cx2.arc(VW * 0.78, orbY, 40, 0, TAU); cx2.fill();
  cx2.globalAlpha = 1;
  if (st > 0) {
    cx2.globalAlpha = st;
    cx2.fillStyle = 'rgba(200,214,240,0.2)';
    cx2.beginPath(); cx2.arc(VW * 0.78, orbY, 58, 0, TAU); cx2.fill();
    cx2.fillStyle = '#dfe6f2';
    cx2.beginPath(); cx2.arc(VW * 0.78, orbY, 40, 0, TAU); cx2.fill();
    cx2.fillStyle = '#c2ccdf';
    cx2.beginPath(); cx2.arc(VW * 0.78 - 12, orbY - 8, 8, 0, TAU); cx2.arc(VW * 0.78 + 14, orbY + 12, 6, 0, TAU); cx2.arc(VW * 0.78 + 4, orbY - 18, 5, 0, TAU); cx2.fill();
    cx2.globalAlpha = 1;
  }
  // ringed planet rises in space
  if (st > 0.1) {
    const px = VW * 0.82, py = VH * 0.58 + cam * 0.06, pr = 105;
    cx2.save();
    cx2.globalAlpha = st;
    const pg = cx2.createRadialGradient(px - pr * 0.35, py - pr * 0.35, pr * 0.15, px, py, pr);
    pg.addColorStop(0, '#f0a05a'); pg.addColorStop(0.6, '#c96f3a'); pg.addColorStop(1, '#7e3d22');
    cx2.fillStyle = pg;
    cx2.beginPath(); cx2.arc(px, py, pr, 0, TAU); cx2.fill();
    // bands
    cx2.save();
    cx2.beginPath(); cx2.arc(px, py, pr, 0, TAU); cx2.clip();
    cx2.fillStyle = 'rgba(120,60,30,0.35)';
    cx2.fillRect(px - pr, py - pr * 0.45, pr * 2, pr * 0.16);
    cx2.fillRect(px - pr, py + pr * 0.1, pr * 2, pr * 0.22);
    cx2.fillRect(px - pr, py - pr * 0.05, pr * 2, pr * 0.1);
    cx2.restore();
    // ring
    cx2.strokeStyle = 'rgba(240,210,160,0.75)';
    cx2.lineWidth = 9;
    cx2.save();
    cx2.translate(px, py); cx2.rotate(-0.35); cx2.scale(1, 0.32);
    cx2.beginPath(); cx2.arc(0, 0, pr * 1.5, 0, TAU); cx2.stroke();
    cx2.restore();
    cx2.restore();
  }
  // shooting stars + satellites (space)
  if (st > 0.3) {
    for (const s of SHOOTS) {
      if (!s.on) continue;
      cx2.globalAlpha = clamp(s.life / 0.6, 0, 1) * st;
      cx2.strokeStyle = '#eaf2ff'; cx2.lineWidth = 2.5; cx2.lineCap = 'round';
      cx2.beginPath(); cx2.moveTo(s.x, s.y); cx2.lineTo(s.x - s.vx * 0.09, s.y - s.vy * 0.09); cx2.stroke();
      cx2.fillStyle = '#fff';
      cx2.beginPath(); cx2.arc(s.x, s.y, 2.4, 0, TAU); cx2.fill();
      cx2.globalAlpha = 1;
    }
    for (const sa of SATS) {
      cx2.globalAlpha = st * 0.9;
      const sx = sa.u * (VW + 80) - 40, sy = sa.y + cam * 0.04;
      cx2.fillStyle = '#cfd8ea';
      cx2.fillRect(sx - 3, sy - 3, 6, 6);
      cx2.fillStyle = '#4a6fd0';
      cx2.fillRect(sx - 11, sy - 1.5, 7, 3);
      cx2.fillRect(sx + 4, sy - 1.5, 7, 3);
      cx2.globalAlpha = 1;
    }
    // drifting asteroids
    for (const a of ASTS) {
      const ay2 = a.y + Math.sin(G.t * 0.5 + a.rot) * 9 + cam * 0.03;
      cx2.save();
      cx2.translate(a.x, ay2);
      cx2.rotate(a.rot);
      cx2.fillStyle = '#8b8398';
      cx2.beginPath();
      for (let k2 = 0; k2 < 7; k2++) {
        const ang = (k2 / 7) * TAU;
        const rr2 = a.s * (1 + 0.22 * Math.sin(k2 * 2.4 + a.rot));
        const px3 = Math.cos(ang) * rr2, py3 = Math.sin(ang) * rr2;
        if (k2 === 0) cx2.moveTo(px3, py3); else cx2.lineTo(px3, py3);
      }
      cx2.closePath(); cx2.fill();
      cx2.strokeStyle = '#57506b'; cx2.lineWidth = 2; cx2.stroke();
      cx2.fillStyle = 'rgba(240,160,90,0.3)';
      cx2.beginPath(); cx2.arc(-a.s * 0.3, -a.s * 0.3, a.s * 0.5, 0, TAU); cx2.fill();
      cx2.fillStyle = 'rgba(60,52,80,0.5)';
      for (const crr of a.cr) {
        cx2.beginPath(); cx2.arc(crr[0] * a.s, crr[1] * a.s, crr[2] * a.s * 0.45, 0, TAU); cx2.fill();
      }
      cx2.restore();
    }
    // UFO patrol
    if (UFO.on) {
      const uy = UFO.y + Math.sin(G.t * 2.2) * 7 + cam * 0.04;
      cx2.globalAlpha = st;
      cx2.fillStyle = '#9aa4b8';
      cx2.beginPath(); cx2.ellipse(UFO.x, uy, 26, 8, 0, 0, TAU); cx2.fill();
      cx2.fillStyle = 'rgba(170,255,220,0.85)';
      cx2.beginPath(); cx2.arc(UFO.x - 2, uy - 6, 8, Math.PI, 0); cx2.fill();
      cx2.strokeStyle = '#5a6478'; cx2.lineWidth = 2; cx2.stroke();
      for (let k2 = 0; k2 < 3; k2++) {
        const lx = UFO.x - 14 + k2 * 14;
        cx2.fillStyle = (G.t * 6 + k2) % 3 < 1 ? '#ffd447' : '#7fe3ff';
        cx2.beginPath(); cx2.arc(lx, uy + 3, 2.2, 0, TAU); cx2.fill();
      }
      cx2.globalAlpha = 1;
    }
  }
  // floating delivery station: a rest stop on the route (cloud + space tiers)
  const stFade = clamp((st - 0.12) / 0.25, 0, 1);
  if (stFade > 0.02) {
    const sx = STATION.x, sy = STATION.y + Math.sin(G.t * 0.7) * 5 + cam * 0.05;
    cx2.globalAlpha = stFade;
    cx2.fillStyle = '#8a5a2e';
    rr(cx2, sx - 34, sy, 68, 10, 4); cx2.fill();
    cx2.strokeStyle = '#54371b'; cx2.lineWidth = 2.5; cx2.stroke();
    cx2.fillStyle = '#e8544a';
    cx2.beginPath(); cx2.moveTo(sx - 26, sy); cx2.quadraticCurveTo(sx, sy - 22, sx + 26, sy); cx2.closePath(); cx2.fill();
    cx2.strokeStyle = '#a02c24'; cx2.lineWidth = 2; cx2.stroke();
    cx2.fillStyle = '#fff3d6';
    cx2.font = '900 8px system-ui, sans-serif'; cx2.textAlign = 'center';
    cx2.fillText('DELIVERY', sx, sy - 12);
    cx2.strokeStyle = '#54371b'; cx2.lineWidth = 2;
    cx2.beginPath(); cx2.moveTo(sx + 22, sy); cx2.lineTo(sx + 22, sy - 18); cx2.stroke();
    cx2.fillStyle = (G.t * 3 | 0) % 2 ? '#ff5a68' : '#ffd447';
    cx2.beginPath(); cx2.arc(sx + 22, sy - 20, 2.6, 0, TAU); cx2.fill();
    cx2.fillStyle = '#4ee3a5';
    rr(cx2, sx - 12, sy - 6, 10, 5, 2); cx2.fill();
    cx2.strokeStyle = 'rgba(255,255,255,0.7)'; cx2.lineWidth = 1.5;
    cx2.beginPath(); cx2.moveTo(sx - 14, sy - 8); cx2.lineTo(sx - 8, sy - 8); cx2.stroke();
    drawTinyPerson(sx + 10, sy - 2, G.t, 1.2, '#f2b98c', 0.9, false);
    cx2.fillStyle = 'rgba(140,210,255,0.16)';
    cx2.beginPath(); cx2.ellipse(sx, sy + 12, 44, 8, 0, 0, TAU); cx2.fill();
    cx2.globalAlpha = 1;
  }
  // drifting clouds fade out with altitude
  const clA = 1 - st;
  if (clA > 0.02) {
    cx2.globalAlpha = clA * 0.95;
    for (const c of clouds) {
      c.x -= (c.sp + G.speed * 1.2) * 0.023;
      if (c.x < -140) { c.x = VW + 120; c.y = 60 + Math.random() * 280; }
      drawCloud(c.x, c.y + cam * 0.12, c.s);
    }
    cx2.globalAlpha = 1;
  }
  // birds
  if (clA > 0.02) {
    cx2.globalAlpha = clA;
    for (const b of birds) {
      if (!b.on) continue;
      drawBird(b.x, b.y + cam * 0.15, b.t);
    }
    cx2.globalAlpha = 1;
  }
  // plane with contrail
  if (PLANE.on && clA > 0.05) {
    cx2.globalAlpha = clA;
    const px = PLANE.x, py = PLANE.y;
    const cg = cx2.createLinearGradient(px - 130, py, px, py);
    cg.addColorStop(0, 'rgba(255,255,255,0)'); cg.addColorStop(1, 'rgba(255,255,255,0.55)');
    cx2.strokeStyle = cg; cx2.lineWidth = 4;
    cx2.beginPath(); cx2.moveTo(px - 130, py + 2); cx2.lineTo(px - 10, py + 1); cx2.stroke();
    cx2.fillStyle = '#e8edf4';
    cx2.beginPath(); cx2.ellipse(px, py, 16, 5, 0, 0, TAU); cx2.fill();
    cx2.fillStyle = '#c2ccd9';
    cx2.beginPath(); cx2.moveTo(px - 2, py - 1); cx2.lineTo(px - 14, py - 10); cx2.lineTo(px - 8, py - 1); cx2.closePath(); cx2.fill();
    cx2.beginPath(); cx2.moveTo(px - 2, py + 1); cx2.lineTo(px - 14, py + 8); cx2.lineTo(px - 8, py + 1); cx2.closePath(); cx2.fill();
    cx2.fillStyle = '#ff6a5e';
    cx2.fillRect(px + 14, py - 2, 4, 3);
    cx2.globalAlpha = 1;
  }
  // blimp with banner
  if (BLIMP.on && clA > 0.05) {
    cx2.globalAlpha = clA;
    const bx = BLIMP.x, by = BLIMP.y + cam * 0.1;
    cx2.fillStyle = '#e05548';
    cx2.beginPath(); cx2.ellipse(bx, by, 34, 13, 0, 0, TAU); cx2.fill();
    cx2.fillStyle = 'rgba(255,255,255,0.25)';
    cx2.beginPath(); cx2.ellipse(bx - 8, by - 4, 18, 5, -0.1, 0, TAU); cx2.fill();
    cx2.fillStyle = '#a83428';
    cx2.beginPath(); cx2.moveTo(bx + 30, by); cx2.lineTo(bx + 44, by - 9); cx2.lineTo(bx + 44, by + 9); cx2.closePath(); cx2.fill();
    cx2.fillStyle = '#54371b';
    cx2.fillRect(bx - 8, by + 12, 16, 6);
    cx2.fillStyle = '#fff3d6';
    cx2.fillRect(bx - 26, by - 5, 24, 10);
    cx2.fillStyle = '#a83428'; cx2.font = '900 8px system-ui, sans-serif';
    cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
    cx2.fillText('TOWER', bx - 14, by);
    cx2.globalAlpha = 1;
  }
  // hills + skyline fade away with altitude
  const gA = cityA;
  if (gA > 0.02) {
    cx2.globalAlpha = gA;
    const hy = 470 + cam * 0.3;
    cx2.fillStyle = '#79c96e';
    cx2.beginPath();
    cx2.moveTo(0, hy + 60);
    for (let i = 0; i <= 4; i++) {
      const hx = ((i * 230 - G.dist * PXM * 0.18) % (VW + 460) + VW + 460) % (VW + 460) - 230;
      cx2.quadraticCurveTo(hx + 90, hy - 50, hx + 200, hy + 60);
    }
    cx2.lineTo(VW, VH); cx2.lineTo(0, VH); cx2.closePath(); cx2.fill();
    cx2.fillStyle = '#5fae55';
    cx2.beginPath();
    cx2.moveTo(0, hy + 120);
    for (let i = 0; i <= 4; i++) {
      const hx = ((i * 310 + 150 - G.dist * PXM * 0.26) % (VW + 620) + VW + 620) % (VW + 620) - 310;
      cx2.quadraticCurveTo(hx + 120, hy + 10, hx + 260, hy + 120);
    }
    cx2.lineTo(VW, VH); cx2.lineTo(0, VH); cx2.closePath(); cx2.fill();
    // far skyline: hazy silhouettes
    const fy = 512 + cam * 0.32;
    cx2.globalAlpha = gA * 0.7;
    cx2.fillStyle = '#b3cde8';
    for (const b of FAR_B) {
      const bx = wrap(b.x - G.dist * PXM * 0.12, FAR_SPAN) - 300;
      cx2.fillRect(bx, fy - b.h, b.w, b.h + 140);
      cx2.fillRect(bx + b.w * 0.3, fy - b.h - 12, 5, 12);
    }
    // atmospheric haze over the distance
    const hz = cx2.createLinearGradient(0, fy - 170, 0, fy + 70);
    hz.addColorStop(0, 'rgba(230,242,252,0)');
    hz.addColorStop(1, 'rgba(230,242,252,' + 0.55 * gA + ')');
    cx2.fillStyle = hz;
    cx2.fillRect(-80, fy - 170, VW + 160, 240 + 80);
    // mid skyline: colorful lit buildings
    cx2.globalAlpha = gA;
    const my = 548 + cam * 0.42;
    for (const b of MID_B) {
      const bx = wrap(b.x - G.dist * PXM * 0.28, MID_SPAN) - 300;
      if (bx > VW + 60 || bx + b.w < -60) continue;
      cx2.fillStyle = MID_TONES[b.tone];
      cx2.fillRect(bx, my - b.h, b.w, b.h + 80);
      cx2.fillStyle = 'rgba(255,255,255,0.22)';    // sun-lit left face
      cx2.fillRect(bx, my - b.h, 5, b.h + 80);
      cx2.fillStyle = 'rgba(30,25,50,0.22)';       // shaded right face
      cx2.fillRect(bx + b.w - 8, my - b.h, 8, b.h + 80);
      cx2.strokeStyle = 'rgba(40,30,60,0.55)'; cx2.lineWidth = 2;
      cx2.strokeRect(bx + 1, my - b.h + 1, b.w - 2, b.h + 78);
      // windows: some lit gold, some dark glass
      const cols = Math.max(1, Math.floor((b.w - 12) / 15));
      const rows = Math.max(1, Math.floor((b.h - 16) / 17));
      for (let rI = 0; rI < rows; rI++) {
        for (let cI = 0; cI < cols; cI++) {
          const lit = ((rI * 7 + cI * 13 + b.x) % 9) < 3;
          cx2.fillStyle = lit ? '#ffd76e' : 'rgba(38,52,80,0.75)';
          cx2.fillRect(bx + 8 + cI * 15, my - b.h + 9 + rI * 17, 7, 9);
        }
      }
      // vertical neon sign
      if (b.sign && b.h > 150) {
        cx2.fillStyle = ['#ff6a5e', '#4ee3a5', '#ffd447'][b.tone];
        cx2.fillRect(bx + b.w - 16, my - b.h + 12, 9, Math.min(64, b.h - 30));
        cx2.fillStyle = 'rgba(255,255,255,0.85)';
        cx2.fillRect(bx + b.w - 14, my - b.h + 16, 5, Math.min(56, b.h - 38));
      }
      // roof props
      if (b.roof === 0) {
        cx2.fillStyle = '#6a7280';
        cx2.fillRect(bx + b.w * 0.55, my - b.h - 12, 12, 12);
        cx2.fillRect(bx + b.w * 0.55 + 2, my - b.h - 4, 2, 4);
        cx2.fillRect(bx + b.w * 0.55 + 8, my - b.h - 4, 2, 4);
      } else if (b.roof === 1) {
        cx2.strokeStyle = '#6a7280'; cx2.lineWidth = 2.5;
        cx2.beginPath(); cx2.moveTo(bx + b.w * 0.4, my - b.h); cx2.lineTo(bx + b.w * 0.4, my - b.h - 22); cx2.stroke();
        if (Math.sin(G.t * 3 + b.x) > 0.6) {
          cx2.fillStyle = '#ff5a68';
          cx2.beginPath(); cx2.arc(bx + b.w * 0.4, my - b.h - 24, 2.4, 0, TAU); cx2.fill();
        }
      } else {
        cx2.fillStyle = '#3455c9';
        cx2.fillRect(bx + b.w * 0.2, my - b.h - 10, 26, 10);
        cx2.fillStyle = '#fff';
        cx2.fillRect(bx + b.w * 0.2 + 3, my - b.h - 8, 20, 3);
      }
    }
    // elevated highway with live traffic
    const ey = 468 + cam * 0.5;
    cx2.fillStyle = '#4d5563'; // piers
    for (let i = 0; i < 16; i++) {
      const px2 = wrap(i * 190 - G.dist * PXM * 0.28, 3040) - 300;
      cx2.fillRect(px2, ey + 12, 12, my - ey + 40);
    }
    cx2.fillStyle = '#565e6e';
    cx2.fillRect(-80, ey, VW + 160, 13);
    cx2.fillStyle = '#6c7484';
    cx2.fillRect(-80, ey, VW + 160, 4);
    cx2.fillStyle = 'rgba(20,26,38,0.4)';
    cx2.fillRect(-80, ey + 13, VW + 160, 4);
    // guard rail
    cx2.fillStyle = '#8a92a2';
    cx2.fillRect(-80, ey - 6, VW + 160, 3);
    // cars (two directions)
    for (const c of CARS) {
      const px2 = wrap(c.x - G.dist * PXM * 0.28 + (c.dir > 0 ? G.t * c.sp : -G.t * c.sp * 1.7), CAR_SPAN) - 120;
      if (px2 > VW + 40 || px2 < -40) continue;
      const cyy = ey + (c.dir > 0 ? 4 : 8);
      cx2.fillStyle = 'rgba(20,30,40,0.3)';
      cx2.beginPath(); cx2.ellipse(px2 + 9, cyy + 9, 10, 2.5, 0, 0, TAU); cx2.fill();
      if (c.truck) {
        cx2.fillStyle = c.col;
        cx2.fillRect(px2, cyy - 9, 24, 9);
        cx2.fillStyle = '#dfe6f2';
        cx2.fillRect(px2 + 18, cyy - 7, 6, 4);
      } else {
        cx2.fillStyle = c.col;
        rr(cx2, px2, cyy - 7, 19, 7, 2.5); cx2.fill();
        cx2.fillStyle = '#dfe6f2';
        cx2.fillRect(px2 + 4, cyy - 6, 5, 3);
      }
      cx2.fillStyle = '#2b2f38';
      cx2.fillRect(px2 + 3, cyy, 3, 3);
      cx2.fillRect(px2 + 13, cyy, 3, 3);
    }
    cx2.globalAlpha = 1;
  }
  // cloud sea below when high up
  if (cl > 0.01) {
    const seaY = VH * 0.86 - clamp(G.camOff * 0.5, 0, 300);
    cx2.globalAlpha = cl * 0.9;
    // back bank (slower parallax, tinted)
    for (let i = 0; i < 6; i++) {
      const px = ((i * 220 - G.dist * PXM * 0.3) % (VW + 440) + VW + 440) % (VW + 440) - 220;
      cx2.fillStyle = '#cfe4f5';
      cx2.beginPath();
      cx2.ellipse(px, seaY - 26, 130, 24, 0, 0, TAU);
      cx2.ellipse(px + 70, seaY - 40, 80, 18, 0, 0, TAU);
      cx2.fill();
    }
    // front bank
    for (let i = 0; i < 7; i++) {
      const px = ((i * 170 - G.dist * PXM * 0.5) % (VW + 340) + VW + 340) % (VW + 340) - 170;
      const pw = 110 + (i * 53) % 60;
      cx2.fillStyle = '#ffffff';
      cx2.beginPath();
      cx2.ellipse(px, seaY, pw, 26, 0, 0, TAU);
      cx2.ellipse(px + pw * 0.5, seaY - 12, pw * 0.6, 20, 0, 0, TAU);
      cx2.fill();
      cx2.fillStyle = 'rgba(150,190,230,0.35)';
      cx2.beginPath(); cx2.ellipse(px, seaY + 14, pw * 0.8, 10, 0, 0, TAU); cx2.fill();
    }
    cx2.fillStyle = 'rgba(255,255,255,0.92)';
    cx2.fillRect(-80, seaY + 18, VW + 160, VH + 160);
    cx2.globalAlpha = 1;
  }
}

function drawCloud(x, y, s) {
  cx2.fillStyle = 'rgba(255,255,255,0.92)';
  cx2.beginPath();
  cx2.arc(x, y, 18 * s, 0, TAU);
  cx2.arc(x + 20 * s, y - 8 * s, 22 * s, 0, TAU);
  cx2.arc(x + 44 * s, y, 17 * s, 0, TAU);
  cx2.arc(x + 24 * s, y + 8 * s, 18 * s, 0, TAU);
  cx2.fill();
}
function drawBird(x, y, t) {
  const f = Math.sin(t * 12) * 5;
  cx2.strokeStyle = '#33465e'; cx2.lineWidth = 3; cx2.lineCap = 'round';
  cx2.beginPath();
  cx2.moveTo(x - 9, y - f); cx2.quadraticCurveTo(x, y + 3, x, y);
  cx2.quadraticCurveTo(x, y + 3, x + 9, y - f);
  cx2.stroke();
}

function drawRoad(cam) {
  const y = ROAD_Y + cam;
  const fade = 1 - clamp((G.camOff - 280) / 240, 0, 1);
  if (fade <= 0.02) return;
  cx2.globalAlpha = fade;
  // grass shoulder
  cx2.fillStyle = '#66b95c';
  cx2.fillRect(-80, y - 16, VW + 160, 16);
  // asphalt
  cx2.fillStyle = '#4a4f5c';
  cx2.fillRect(-80, y, VW + 160, VH + 80);
  cx2.fillStyle = '#3d424e';
  cx2.fillRect(-80, y + 52, VW + 160, VH + 80);
  // curb
  cx2.fillStyle = '#d8dce4'; cx2.fillRect(-80, y - 4, VW + 160, 5);
  // center dashes
  cx2.fillStyle = '#f4f6fa';
  const off = (G.dist * PXM) % 90;
  for (let x = -off; x < VW + 90; x += 90) cx2.fillRect(x, y + 34, 46, 7);
  // roadside props
  for (const p of props) {
    const px = ((p.x - G.dist * PXM) % (VW + 520) + VW + 520) % (VW + 520) - 260;
    if (p.k === 0) { // lamp
      cx2.fillStyle = '#5a6270'; cx2.fillRect(px, y - 66, 6, 66);
      cx2.fillRect(px - 10, y - 70, 26, 7);
      cx2.fillStyle = '#ffd447'; cx2.fillRect(px - 9, y - 63, 24, 5);
    } else if (p.k === 1) { // bush
      cx2.fillStyle = '#3f8f3a';
      cx2.beginPath(); cx2.arc(px, y - 10, 12, 0, TAU); cx2.arc(px + 12, y - 6, 9, 0, TAU); cx2.fill();
    } else { // hydrant
      cx2.fillStyle = '#e05548'; cx2.fillRect(px, y - 16, 10, 16);
      cx2.fillRect(px - 3, y - 20, 16, 6);
    }
    cx2.fillStyle = 'rgba(20,30,40,0.2)';
    cx2.beginPath(); cx2.ellipse(px + 10, y + 6, 16, 4, 0, 0, TAU); cx2.fill();
  }
  // street-level pedestrians on the far sidewalk
  const cityA = clamp(1 - G.depth / 0.42, 0, 1);
  if (cityA > 0.05) {
    for (const p of PEDS) {
      const px = wrap(p.x + G.t * p.sp - G.dist * PXM, PED_SPAN) - 200;
      if (px > VW + 30 || px < -30) continue;
      drawTinyPerson(px, y - 18, G.t, p.ph, p.col, 1, true);
    }
  }
  // low haze hugging the street
  const hg = cx2.createLinearGradient(0, y - 120, 0, y);
  hg.addColorStop(0, 'rgba(235,246,255,0)');
  hg.addColorStop(1, 'rgba(235,246,255,' + 0.3 * cityA * fade + ')');
  cx2.fillStyle = hg;
  cx2.fillRect(-80, y - 120, VW + 160, 120);
  cx2.globalAlpha = 1;
}

function drawBike(cam) {
  const px = VW / 2 - 14, py = RACK_Y + cam;
  const fade = 1 - clamp((G.camOff - 280) / 240, 0, 1);
  if (py > VH + 80 || fade <= 0.02) return;
  cx2.globalAlpha = fade;
  const bob = Math.sin(G.t * 11) * 1.6;
  const leanA = G.angle * 0.45 + G.leanIn * 0.14;
  cx2.save();
  cx2.translate(px, py + 40 + bob);
  cx2.rotate(leanA * 0.5);
  cx2.translate(-px, -(py + 40));
  // shadow
  cx2.fillStyle = 'rgba(20,30,40,0.25)';
  cx2.beginPath(); cx2.ellipse(px, py + 66, 46, 8, 0, 0, TAU); cx2.fill();
  // wheels
  wheel(px + 40, py + 58, 21, G.dist * PXM);
  wheel(px - 36, py + 58, 21, G.dist * PXM);
  // frame / deck
  cx2.strokeStyle = '#e8544a'; cx2.lineWidth = 7; cx2.lineCap = 'round';
  cx2.beginPath();
  cx2.moveTo(px - 36, py + 58); cx2.lineTo(px - 8, py + 26); cx2.lineTo(px + 24, py + 26); cx2.lineTo(px + 40, py + 58);
  cx2.stroke();
  cx2.lineWidth = 6;
  cx2.beginPath(); cx2.moveTo(px + 24, py + 26); cx2.lineTo(px + 36, py + 6); cx2.stroke(); // steering column
  // rack (parcel platform)
  cx2.fillStyle = '#8a5a2e';
  rr(cx2, px - 42, py - 4, 62, 9, 3); cx2.fill();
  cx2.strokeStyle = '#54371b'; cx2.lineWidth = 2.5; cx2.stroke();
  cx2.beginPath(); cx2.moveTo(px - 34, py + 5); cx2.lineTo(px - 30, py + 24); cx2.moveTo(px - 12, py + 5); cx2.lineTo(px - 14, py + 22); cx2.stroke();
  // rider
  drawRider(px, py);
  cx2.restore();
  cx2.globalAlpha = 1;
}

function wheel(x, y, r, rot) {
  cx2.fillStyle = '#2b2f38';
  cx2.beginPath(); cx2.arc(x, y, r, 0, TAU); cx2.fill();
  cx2.fillStyle = '#c7ccd6';
  cx2.beginPath(); cx2.arc(x, y, r - 6, 0, TAU); cx2.fill();
  cx2.strokeStyle = '#6a7280'; cx2.lineWidth = 3;
  cx2.save(); cx2.translate(x, y); cx2.rotate(rot * 0.09);
  for (let i = 0; i < 3; i++) {
    cx2.rotate(TAU / 3);
    cx2.beginPath(); cx2.moveTo(0, 0); cx2.lineTo(0, -(r - 7)); cx2.stroke();
  }
  cx2.restore();
  cx2.fillStyle = '#39404c';
  cx2.beginPath(); cx2.arc(x, y, 4, 0, TAU); cx2.fill();
}

function drawRider(px, py) {
  // seated facing right, clear of the stack on the rack behind
  cx2.strokeStyle = '#3455c9'; cx2.lineWidth = 8; cx2.lineCap = 'round'; // body suit
  cx2.beginPath(); // hip to shoulder
  cx2.moveTo(px - 4, py + 4); cx2.quadraticCurveTo(px + 12, py - 14, px + 22, py - 22);
  cx2.stroke();
  cx2.beginPath(); // arm to handlebar
  cx2.moveTo(px + 16, py - 18); cx2.quadraticCurveTo(px + 32, py - 8, px + 40, py + 2);
  cx2.lineWidth = 6; cx2.stroke();
  cx2.beginPath(); // leg
  cx2.moveTo(px - 4, py + 4); cx2.quadraticCurveTo(px + 6, py + 24, px + 14, py + 34);
  cx2.stroke();
  cx2.fillStyle = '#26201a'; // shoe
  rr(cx2, px + 10, py + 32, 12, 6, 3); cx2.fill();
  // backpack
  cx2.fillStyle = '#ff8f3e';
  rr(cx2, px - 18, py - 12, 16, 20, 5); cx2.fill();
  cx2.strokeStyle = '#a34e12'; cx2.lineWidth = 2.5; cx2.stroke();
  // head + helmet
  cx2.fillStyle = '#f2b98c';
  cx2.beginPath(); cx2.arc(px + 28, py - 32, 8.5, 0, TAU); cx2.fill();
  cx2.fillStyle = '#e8544a';
  cx2.beginPath(); cx2.arc(px + 28, py - 34, 10, Math.PI * 0.95, Math.PI * 2.05); cx2.fill();
  cx2.fillRect(px + 26, py - 38, 14, 5);
  cx2.fillStyle = '#26201a';
  cx2.beginPath(); cx2.arc(px + 32, py - 30, 1.8, 0, TAU); cx2.fill();
  // handlebar grip
  cx2.strokeStyle = '#39404c'; cx2.lineWidth = 5;
  cx2.beginPath(); cx2.moveTo(px + 30, py + 2); cx2.lineTo(px + 42, py - 2); cx2.stroke();
}

/* stack rendering: chain offsets + tilt bend about pivot */
function drawStack(cam) {
  const px = VW / 2 - 14, py = RACK_Y + cam;
  const n = G.stack.length;
  let accX = px;
  const pos = [];
  // draw top-down so carried balloons (which reach up) stay visible
  for (let ii = 0; ii < n; ii++) {
    const i = n - 1 - ii;
    const it = G.stack[i];
    accX = px;
    for (let k = 0; k <= i; k++) accX += G.stack[k].offset;
    const lvl = i + 1;
    const bend = G.angle * (1 + 0.3 * lvl / Math.max(2, n));
    const dy = -((i + 0.5) * PARCEL_H) - (it.type === 'balloon' ? 6 + it.bob : 0);
    const cos = Math.cos(bend), sin = Math.sin(bend);
    const rx = (accX - px) * cos - dy * sin + px;
    const ry = (accX - px) * sin + dy * cos + py;
    pos[i] = { x: rx, y: ry };
    if (ry < -80 || ry > VH + 80) continue;
    cx2.save();
    cx2.translate(rx, ry);
    cx2.rotate(bend);
    cx2.scale(1 + 0.25 * it.squash, 1 - 0.25 * it.squash); // landing squash pop
    drawParcelBody(cx2, it.type, it.frozen, it);
    cx2.restore();
  }
  // frost web: strands visibly bond adjacent frozen parcels into one clump
  cx2.strokeStyle = 'rgba(215,242,255,0.9)'; cx2.lineWidth = 2.5; cx2.lineCap = 'round';
  for (let i = 1; i < n; i++) {
    if (!G.stack[i].frozen || !G.stack[i - 1].frozen) continue;
    const a = pos[i], b = pos[i - 1];
    if (!a || !b) continue;
    const dx2 = b.x - a.x, dy2 = b.y - a.y, len = Math.hypot(dx2, dy2) || 1;
    const nx2 = -dy2 / len, ny2 = dx2 / len;
    cx2.beginPath();
    cx2.moveTo(a.x, a.y);
    for (let k2 = 1; k2 <= 3; k2++) {
      const t2 = k2 / 3;
      const off = Math.sin(G.t * 3 + i * 2 + k2 * 2) * 4;
      cx2.lineTo(a.x + dx2 * t2 + nx2 * off, a.y + dy2 * t2 + ny2 * off);
    }
    cx2.stroke();
  }
  // landing target zone telegraph on top of the stack
  if (G.parcel && n > 0) {
    const ax = stackTopX(n - 1), ay = py - n * PARCEL_H;
    cx2.globalAlpha = 0.5;
    cx2.fillStyle = '#ffb03a';
    cx2.fillRect(ax - GOOD_ACC * PARCEL_W * 0.5, ay - 4, GOOD_ACC * PARCEL_W, 5);
    cx2.globalAlpha = 0.85;
    cx2.fillStyle = '#54d977';
    cx2.fillRect(ax - PERF_ACC * PARCEL_W * 0.5, ay - 5, PERF_ACC * PARCEL_W, 6);
    // pulsing edge ticks on the perfect window
    const tick = 3 + Math.sin(G.t * 9) * 1.6;
    cx2.fillStyle = '#eafff0';
    cx2.fillRect(ax - PERF_ACC * PARCEL_W * 0.5 - 1.5, ay - 5 - tick, 3, tick);
    cx2.fillRect(ax + PERF_ACC * PARCEL_W * 0.5 - 1.5, ay - 5 - tick, 3, tick);
    cx2.globalAlpha = 1;
  }
  // pivot bolt
  cx2.fillStyle = '#39404c';
  cx2.beginPath(); cx2.arc(px, py - 2, 5, 0, TAU); cx2.fill();
}

function drawDebris(cam) {
  const groundY = ROAD_Y + cam + 10;
  for (const d of G.debris) {
    cx2.save();
    cx2.translate(d.x, d.y);
    cx2.rotate(d.rot);
    if (d.kind === 'float') {
      const sw = Math.sin(G.t * 5) * 0.15;
      cx2.rotate(sw);
      cx2.translate(0, -14);
    }
    drawParcelBody(cx2, d.type, d.frozen, d);
    cx2.restore();
    void groundY;
  }
}

/* foreground cloud puffs: drawn before the drone so the drone stays visible */
function drawFGClouds(cam) {
  const cl = clamp((G.depth - 0.2) / 0.42, 0, 1);
  if (cl <= 0.02) return;
  cx2.globalAlpha = cl * 0.55;
  for (const f of FGCL) {
    f.x -= f.sp * 0.016 * (1 + G.speed * 0.06);
    if (f.x < -120) { f.x = VW + 110; f.y = 790 + Math.random() * 90; }
    const y = f.y - clamp(cam * 0.5, 0, 300);
    if (y > VH + 60) continue;
    cx2.fillStyle = 'rgba(255,255,255,0.95)';
    cx2.beginPath();
    cx2.arc(f.x, y, 18 * f.s, 0, TAU);
    cx2.arc(f.x + 20 * f.s, y - 8 * f.s, 21 * f.s, 0, TAU);
    cx2.arc(f.x + 44 * f.s, y, 17 * f.s, 0, TAU);
    cx2.arc(f.x + 23 * f.s, y + 8 * f.s, 18 * f.s, 0, TAU);
    cx2.fill();
    cx2.fillStyle = 'rgba(165,200,235,0.4)';
    cx2.beginPath(); cx2.ellipse(f.x + 21 * f.s, y + 14 * f.s, 32 * f.s, 6 * f.s, 0, 0, TAU); cx2.fill();
  }
  cx2.globalAlpha = 1;
}

function drawDrone(cam) {
  if (!G.running) return;
  const top = RACK_Y - G.stack.length * PARCEL_H + cam;
  const baseY = clamp(top - 300, 178, 620);
  let dx = clawX();
  let carrying = false;
  if (G.parcel && G.incoming <= 0) carrying = true;
  if (G.incoming > 0) {
    dx = lerp(VW + 80, clawX(), 1 - clamp(G.incoming, 0, 1));
  }
  const clawY = baseY + 96;
  // landing light beam while carrying: points at the target zone
  if (carrying && G.stack.length > 0) {
    const ax = stackTopX(G.stack.length - 1);
    const ay = RACK_Y + cam - G.stack.length * PARCEL_H;
    const lg = cx2.createLinearGradient(0, clawY + 30, 0, ay);
    lg.addColorStop(0, 'rgba(255,220,120,0.28)');
    lg.addColorStop(1, 'rgba(255,220,120,0.02)');
    cx2.fillStyle = lg;
    cx2.beginPath();
    cx2.moveTo(dx - 8, clawY + 30);
    cx2.lineTo(dx + 8, clawY + 30);
    cx2.lineTo(ax + 26, ay - 2);
    cx2.lineTo(ax - 26, ay - 2);
    cx2.closePath();
    cx2.fill();
  }
  // rope
  cx2.strokeStyle = '#39404c'; cx2.lineWidth = 3;
  cx2.beginPath(); cx2.moveTo(dx, baseY + 26); cx2.lineTo(dx, clawY - 14); cx2.stroke();
  // parcel hanging
  if (carrying) {
    cx2.save();
    cx2.translate(dx, clawY + 16);
    cx2.rotate(Math.sin(G.swingPhase) * 0.28);
    drawParcelBody(cx2, G.parcel.type, false);
    cx2.restore();
  }
  // claw
  cx2.strokeStyle = '#8a5a2e'; cx2.lineWidth = 4; cx2.lineCap = 'round';
  const open = carrying ? 0 : 1;
  cx2.beginPath(); cx2.moveTo(dx - 8 - open * 4, clawY - 12); cx2.lineTo(dx - 4 - open * 7, clawY + 2); cx2.stroke();
  cx2.beginPath(); cx2.moveTo(dx + 8 + open * 4, clawY - 12); cx2.lineTo(dx + 4 + open * 7, clawY + 2); cx2.stroke();
  // drone body
  cx2.save();
  cx2.translate(dx, baseY);
  cx2.rotate(Math.sin(G.swingPhase) * 0.12);
  cx2.fillStyle = '#4ee3a5';
  rr(cx2, -26, -8, 52, 30, 10); cx2.fill();
  cx2.strokeStyle = '#146b4c'; cx2.lineWidth = 3; cx2.stroke();
  cx2.fillStyle = '#dffbf0';
  cx2.beginPath(); cx2.arc(8, 4, 7, 0, TAU); cx2.fill();
  cx2.strokeStyle = '#146b4c'; cx2.lineWidth = 2; cx2.stroke();
  cx2.fillStyle = '#26201a';
  cx2.beginPath(); cx2.arc(10, 5, 2.5, 0, TAU); cx2.fill();
  // status LED
  if (Math.sin(G.t * 6) > 0.3) {
    cx2.fillStyle = '#ff5a68';
    cx2.beginPath(); cx2.arc(-14, 2, 2.5, 0, TAU); cx2.fill();
  }
  // rotors
  const spin = G.t * 40;
  cx2.strokeStyle = 'rgba(255,255,255,0.75)'; cx2.lineWidth = 3;
  for (const sx of [-24, 24]) {
    cx2.beginPath(); cx2.moveTo(sx - 2, -8); cx2.lineTo(sx - 2, -16); cx2.stroke();
    cx2.save(); cx2.translate(sx - 2, -17);
    cx2.rotate(spin);
    cx2.beginPath(); cx2.moveTo(-14, 0); cx2.lineTo(14, 0); cx2.stroke();
    cx2.restore();
  }
  cx2.restore();
}

function drawParticles() {
  for (const p of POOL) {
    if (!p.on) continue;
    const a = clamp(p.life / p.max, 0, 1);
    cx2.globalAlpha = a;
    cx2.fillStyle = p.col;
    if (p.shape === 1) { // star
      cx2.save(); cx2.translate(p.x, p.y); cx2.rotate(p.r);
      cx2.fillRect(-p.size, -p.size * 0.35, p.size * 2, p.size * 0.7);
      cx2.fillRect(-p.size * 0.35, -p.size, p.size * 0.7, p.size * 2);
      cx2.restore();
    } else if (p.shape === 2) { // puff
      cx2.beginPath(); cx2.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, TAU); cx2.fill();
    } else if (p.shape === 3) { // shock ring
      cx2.strokeStyle = p.col; cx2.lineWidth = 3.5;
      cx2.beginPath(); cx2.arc(p.x, p.y, 6 + p.size * (1.5 - a), 0, TAU); cx2.stroke();
    } else {
      cx2.save(); cx2.translate(p.x, p.y); cx2.rotate(p.r);
      cx2.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      cx2.restore();
    }
  }
  cx2.globalAlpha = 1;
}

function drawPopups() {
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  for (const p of POPS) {
    if (!p.on) continue;
    const a = clamp(p.life / p.max, 0, 1);
    const age = p.max - p.life;
    const sc = age < 0.16 ? 0.5 + (age / 0.16) * 0.65 : 1.15 - Math.min(1, (age - 0.16) / 0.14) * 0.15;
    const y = p.y - (1 - a) * 34;
    cx2.globalAlpha = a;
    cx2.save();
    cx2.translate(p.x, y);
    cx2.scale(sc, sc);
    cx2.translate(-p.x, -y);
    cx2.font = '900 ' + p.size + 'px system-ui, sans-serif';
    cx2.lineWidth = 5; cx2.strokeStyle = 'rgba(20,28,44,0.85)';
    cx2.strokeText(p.txt, p.x, y);
    cx2.fillStyle = p.col;
    cx2.fillText(p.txt, p.x, y);
    cx2.restore();
  }
  cx2.globalAlpha = 1;
}

/* overtaking beat: twin expanding rings on both towers */
function drawPassFX(cam) {
  if (G.passFlash <= 0) return;
  const a = clamp(G.passFlash, 0, 1);
  const rad = 24 + (1 - a) * 110;
  cx2.globalAlpha = a * 0.85;
  cx2.strokeStyle = '#ffd447'; cx2.lineWidth = 5;
  cx2.beginPath(); cx2.arc(rivalCX(), rivalTopY(cam), rad, 0, TAU); cx2.stroke();
  const pTop = RACK_Y + cam - G.stack.length * PARCEL_H;
  cx2.strokeStyle = '#4ee3a5';
  cx2.beginPath(); cx2.arc(VW / 2 - 14, pTop, rad * 0.8, 0, TAU); cx2.stroke();
  cx2.globalAlpha = 1;
}

/* ------------------------------- HUD ------------------------------- */
function roundChip(x, y, w, h, r, fill, stroke) {
  cx2.fillStyle = fill; rr(cx2, x, y, w, h, r); cx2.fill();
  if (stroke) { cx2.strokeStyle = stroke; cx2.lineWidth = 3; cx2.stroke(); }
}

function drawHUD() {
  const mTop = 14;
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  // score plate (pops on every landing)
  const sp = 1 + Math.max(0, G.scorePulse) * 0.07;
  cx2.save();
  cx2.translate(VW / 2, mTop + 22);
  cx2.scale(sp, sp);
  roundChip(-92, -22, 184, 44, 14, 'rgba(16,28,48,0.72)', '#ffd447');
  cx2.font = '900 28px system-ui, sans-serif';
  cx2.fillStyle = '#fff';
  cx2.fillText(hud.scoreTxt, 0, 1);
  cx2.restore();
  // row 2: speed chip | tilt meter | distance chip (centered cluster)
  const row2 = 66;
  const mw2 = 148;
  const speedX = VW / 2 - mw2 / 2 - 84;
  cx2.font = '800 13px system-ui, sans-serif';
  roundChip(speedX, row2, 72, 28, 10, 'rgba(16,28,48,0.6)');
  cx2.fillStyle = '#bfe0ff'; cx2.fillText(hud.speedTxt, speedX + 36, row2 + 15);
  roundChip(VW / 2 + mw2 / 2 + 12, row2, 72, 28, 10, 'rgba(16,28,48,0.6)');
  cx2.fillStyle = '#bfe0ff'; cx2.fillText(hud.distTxt, VW / 2 + mw2 / 2 + 48, row2 + 15);
  // tilt meter (balance) with safe zone
  const mw = mw2, mh = 15, mx = VW / 2 - mw2 / 2, my = row2 + 2;
  roundChip(mx - 4, my - 4, mw + 8, mh + 8, 10, 'rgba(16,28,48,0.72)', '#ffd447');
  const half = mw / 2;
  cx2.fillStyle = '#e04b3e'; cx2.fillRect(mx, my, mw, mh);
  cx2.fillStyle = '#ffb03a'; cx2.fillRect(mx + half * 0.62, my, mw - half * 1.24, mh);
  cx2.fillStyle = '#54d977'; cx2.fillRect(mx + half * 0.3, my, mw - half * 0.6, mh);
  cx2.fillStyle = 'rgba(16,28,48,0.35)';
  for (let i = 1; i < 8; i++) cx2.fillRect(mx + i * mw / 8, my, 1.5, mh);
  const nx = mx + half + clamp(G.angle / THFALL, -1.15, 1.15) * half;
  const danger = Math.abs(G.angle) > THFALL * 0.72;
  cx2.fillStyle = danger && (G.t * 8 | 0) % 2 === 0 ? '#fff' : '#26201a';
  cx2.beginPath();
  cx2.moveTo(nx, my + mh + 7);
  cx2.lineTo(nx - 6, my + mh + 15);
  cx2.lineTo(nx + 6, my + mh + 15);
  cx2.closePath(); cx2.fill();
  cx2.fillStyle = '#26201a';
  cx2.fillRect(mx + half - 1, my - 3, 2, mh + 6);
  // next parcel preview — always populated (never '...'), top-right mirroring the mute button
  const nxr = VW - 74, nyr = mTop;
  roundChip(nxr, nyr, 62, 62, 14, 'rgba(16,28,48,0.72)', '#ffd447');
  cx2.font = '900 10px system-ui, sans-serif';
  cx2.fillStyle = '#ffd447'; cx2.fillText('NEXT', nxr + 31, nyr + 10);
  const pv = G.preview || G.hold || G.parcel;
  if (pv) {
    cx2.save();
    cx2.translate(nxr + 31, nyr + 44);
    cx2.scale(0.55, 0.55);
    drawParcelBody(cx2, pv.type, false);
    cx2.restore();
  } else {
    cx2.font = '900 15px system-ui, sans-serif';
    cx2.fillStyle = '#9fb6d8';
    cx2.fillText('…', nxr + 31, nyr + 40);
  }
  // live defuse telegraph: frozen clump on the stack + explosive incoming
  const hasClump = G.stack.some(s => s.frozen);
  if (hasClump && pv && pv.type === 'explosive') {
    cx2.globalAlpha = 0.75 + 0.25 * Math.sin(G.t * 7);
    roundChip(nxr + 1, nyr + 66, 60, 20, 8, 'rgba(20,80,110,0.85)', '#9fe8ff');
    cx2.font = '900 10px system-ui, sans-serif';
    cx2.fillStyle = '#d5f4ff';
    cx2.fillText('❄ DEFUSE', nxr + 31, nyr + 77);
    cx2.globalAlpha = 1;
  }
  // chained multiplier ring (Deluxe-style), right side under NEXT
  drawMultRing(VW - 43, nyr + 92, 25);
  // altitude / race gauge (left edge)
  drawRace();
  // stack count
  roundChip(12, VH - 52, 114, 34, 12, 'rgba(16,28,48,0.72)', '#ffd447');
  cx2.font = '900 16px system-ui, sans-serif';
  cx2.fillStyle = '#fff'; cx2.textAlign = 'left';
  cx2.fillText('STACK', 22, VH - 35);
  cx2.textAlign = 'right'; cx2.fillStyle = '#ffd447';
  cx2.fillText(hud.stackTxt, 116, VH - 35);
  cx2.textAlign = 'center';
  // mute button
  drawMute();
  // speed streaks
  if (G.speed > 9 && G.running) {
    cx2.strokeStyle = 'rgba(255,255,255,0.35)'; cx2.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const sy = (i * 173 + (G.t * 900) % 173) % VH;
      const sx = (i * 97 + G.t * 60) % VW;
      cx2.beginPath(); cx2.moveTo(sx, sy); cx2.lineTo(sx + 26 + G.speed, sy); cx2.stroke();
    }
  }
  drawRouteInset();
}

/* route inset: a mini live view of the biker + road so the route stays
 * readable when the camera rides high with a tall stack */
function drawRouteInset() {
  if (G.camOff <= 300 || !G.running || G.over) return;
  const w = 96, h = 74, x = VW - w - 12, y = VH - h - 64;
  cx2.save();
  roundChip(x, y, w, h, 12, 'rgba(16,28,48,0.78)', '#ffd447');
  rr(cx2, x + 3, y + 3, w - 6, h - 6, 9); cx2.clip();
  const ry = y + h - 22;
  const f1 = clamp(G.depth / 0.3, 0, 1), f2 = clamp((G.depth - 0.3) / 0.7, 0, 1);
  cx2.fillStyle = colMix3(SKY_CITY[1], SKY_CLOUD[1], SKY_SPACE[1], f1, f2);
  cx2.fillRect(x, y, w, h);
  cx2.fillStyle = '#66b95c'; cx2.fillRect(x, ry - 12, w, 12);
  cx2.fillStyle = '#4a4f5c'; cx2.fillRect(x, ry, w, h);
  cx2.fillStyle = '#f4f6fa';
  const off = (G.dist * PXM) % 30;
  for (let mx = x - off; mx < x + w + 30; mx += 30) cx2.fillRect(mx, ry + 8, 14, 3);
  const bx = x + w / 2, tilt = clamp(G.angle, -0.6, 0.6) * 0.6;
  cx2.save();
  cx2.translate(bx, ry);
  cx2.rotate(tilt * 0.5);
  for (const wx of [-13, 13]) {
    cx2.fillStyle = '#2b2f38';
    cx2.beginPath(); cx2.arc(wx, 3, 6, 0, TAU); cx2.fill();
    cx2.fillStyle = '#c7ccd6';
    cx2.beginPath(); cx2.arc(wx, 3, 3.4, 0, TAU); cx2.fill();
    cx2.strokeStyle = '#6a7280'; cx2.lineWidth = 1.5;
    cx2.beginPath(); cx2.moveTo(wx - 3, 3); cx2.lineTo(wx + 3, 3); cx2.stroke();
  }
  cx2.strokeStyle = '#e8544a'; cx2.lineWidth = 3; cx2.lineCap = 'round';
  cx2.beginPath(); cx2.moveTo(-13, 3); cx2.lineTo(0, -6); cx2.lineTo(13, 3); cx2.stroke();
  cx2.fillStyle = '#f2b98c';
  cx2.beginPath(); cx2.arc(4, -12, 3.4, 0, TAU); cx2.fill();
  cx2.fillStyle = '#e8544a';
  cx2.beginPath(); cx2.arc(4, -13, 4, Math.PI * 0.95, Math.PI * 2.05); cx2.fill();
  cx2.restore();
  cx2.restore();
  cx2.font = '900 9px system-ui, sans-serif'; cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  cx2.fillStyle = '#ffd447';
  cx2.fillText('ROUTE', x + w / 2, y + 9);
}

function drawMultRing(x, y, R) {
  const mult = Math.min(6, 1 + Math.floor(G.combo / 2));
  const prog = mult >= 6 ? 1 : (G.combo % 2) / 2;
  cx2.save();
  cx2.translate(x, y);
  const ps = 1 + 0.24 * G.ringPulse;
  cx2.scale(ps, ps);
  cx2.fillStyle = 'rgba(16,28,48,0.72)';
  cx2.beginPath(); cx2.arc(0, 0, R, 0, TAU); cx2.fill();
  cx2.strokeStyle = '#ffd447'; cx2.lineWidth = 3;
  cx2.beginPath(); cx2.arc(0, 0, R, 0, TAU); cx2.stroke();
  if (prog > 0) {
    cx2.strokeStyle = '#4ee3a5'; cx2.lineWidth = 5;
    cx2.beginPath(); cx2.arc(0, 0, R - 5, -Math.PI / 2, -Math.PI / 2 + prog * TAU); cx2.stroke();
  }
  cx2.font = '900 17px system-ui, sans-serif';
  cx2.fillStyle = '#ffd447';
  cx2.fillText('×' + mult, 0, 1);
  cx2.restore();
  if (G.combo >= 2) {
    cx2.font = '900 10px system-ui, sans-serif';
    cx2.fillStyle = 'rgba(255,255,255,0.9)';
    cx2.fillText('COMBO ' + G.combo, x, y + R + 11);
  }
}

/* altitude gauge doubles as the live race ladder vs the rival tower */
function drawRace() {
  const gx = 16, gy = 240, gh = 300;
  const eff = G.rival ? rivalEff() : 0;
  const maxF = Math.max(20, G.stack.length + 2, eff + 2);
  const yF = n => gy + gh - clamp(n / maxF, 0, 1) * gh;
  roundChip(gx, gy, 17, gh, 8, 'rgba(16,28,48,0.72)', '#ffd447');
  const fh = clamp(G.stack.length / maxF, 0, 1) * gh;
  if (fh > 2) {
    const ag = cx2.createLinearGradient(0, gy + gh, 0, gy);
    ag.addColorStop(0, '#54d977');
    ag.addColorStop(0.6, '#ffd447');
    ag.addColorStop(1, '#b58cff');
    cx2.fillStyle = ag;
    rr(cx2, gx + 3, gy + gh - fh, 11, fh, 4); cx2.fill();
  }
  // rival marker rides the right column
  const ey = yF(eff);
  cx2.fillStyle = '#ff6a5e';
  cx2.fillRect(gx + 9, ey - 5, 8, 10);
  cx2.strokeStyle = 'rgba(20,28,44,0.9)'; cx2.lineWidth = 1.5;
  cx2.strokeRect(gx + 9, ey - 5, 8, 10);
  // player marker: gold arrow on the left
  const py = yF(G.stack.length);
  cx2.fillStyle = '#ffd447';
  cx2.beginPath();
  cx2.moveTo(gx - 4, py);
  cx2.lineTo(gx + 6, py - 5);
  cx2.lineTo(gx + 6, py + 5);
  cx2.closePath(); cx2.fill();
  cx2.strokeStyle = 'rgba(20,28,44,0.9)';
  cx2.stroke();
  cx2.font = '900 9px system-ui, sans-serif';
  cx2.fillStyle = '#ffd447';
  cx2.fillText('ALT', gx + 8, gy + gh + 14);
  if (G.passFlash > 0) {
    cx2.font = '900 11px system-ui, sans-serif';
    cx2.fillStyle = '#ffd447';
    cx2.fillText('PASS!', gx + 8, py - 14);
  }
}

let muteRect = { x: 12, y: 14, w: 44, h: 44 };
function drawMute() {
  const { x, y, w, h } = muteRect;
  roundChip(x, y, w, h, 12, 'rgba(16,28,48,0.72)', '#ffd447');
  cx2.fillStyle = '#fff';
  cx2.font = '900 20px system-ui, sans-serif';
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  cx2.fillText(AUDIO.muted ? '✕' : '♪', x + w / 2, y + h / 2 + 1);
  if (AUDIO.muted) {
    cx2.strokeStyle = '#ff6a5e'; cx2.lineWidth = 3;
    cx2.beginPath(); cx2.moveTo(x + 8, y + 8); cx2.lineTo(x + w - 8, y + h - 8); cx2.stroke();
  }
}

/* atmosphere tint + flash + vignette, above the world, under the HUD */
function drawTints() {
  const st = clamp((G.depth - 0.62) / 0.38, 0, 1);
  if (st > 0) {
    cx2.fillStyle = 'rgba(22,14,60,' + st * 0.16 + ')';
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
  }
  if (G.flashT > 0) {
    cx2.globalAlpha = clamp(G.flashT / 0.15, 0, 1) * 0.4;
    cx2.fillStyle = G.flashCol;
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
    cx2.globalAlpha = 1;
  }
  cx2.fillStyle = grad('vignette', c => {
    const g = c.createRadialGradient(VW / 2, VH * 0.45, VH * 0.3, VW / 2, VH * 0.5, VH * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(8,12,30,0.3)');
    return g;
  });
  cx2.fillRect(-80, -80, VW + 160, VH + 160);
}

/* ============================== input ============================== */
let pointer = { down: false, x0: 0, y0: 0, x: 0, t0: 0, dragged: false };
let dragLean = 0, keyLean = 0;
function firstGesture() {
  AUDIO.init(); AUDIO.resume();
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  firstGesture();
  const x = e.clientX / S, y = e.clientY / S;
  pointer.down = true; pointer.x0 = x; pointer.y0 = y; pointer.x = x; pointer.t0 = performance.now(); pointer.dragged = false;
  if (x > muteRect.x - 6 && x < muteRect.x + muteRect.w + 6 && y > muteRect.y - 6 && y < muteRect.y + muteRect.h + 6) {
    AUDIO.setMuted(!AUDIO.muted);
    pointer.down = false;
    return;
  }
  if (!G.running) { tryStartFromTap(); pointer.down = false; }
}, { passive: false });
cv.addEventListener('pointermove', e => {
  if (!pointer.down) return;
  const x = e.clientX / S;
  const dx = x - pointer.x0;
  if (Math.abs(dx) > 12) pointer.dragged = true;
  pointer.x = x;
  if (pointer.dragged) {
    dragLean = clamp(dx / 85, -1, 1);
  }
}, { passive: false });
function pointerEnd(e) {
  if (!pointer.down) return;
  pointer.down = false;
  if (pointer.dragged) return; // lean decays in update
  const dt = performance.now() - pointer.t0;
  if (dt < 350) drop();
}
cv.addEventListener('pointerup', e => { e.preventDefault(); pointerEnd(e); }, { passive: false });
cv.addEventListener('pointercancel', () => { pointer.down = false; G.leanIn = 0; });

window.addEventListener('keydown', e => {
  firstGesture();
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); if (!G.running) tryStartFromTap(); else drop(); }
  else if (e.code === 'ArrowLeft') keyLean = -1;
  else if (e.code === 'ArrowRight') keyLean = 1;
  else if (e.code === 'KeyM') AUDIO.setMuted(!AUDIO.muted);
  else if (e.code === 'KeyR' && G.over) startRun();
});
window.addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' && keyLean < 0) keyLean = 0;
  if (e.code === 'ArrowRight' && keyLean > 0) keyLean = 0;
});

function tryStartFromTap() {
  if (G.over) { startRun(); return; }
  if (!G.running) startRun();
}
titleOverlay.addEventListener('pointerdown', e => { e.preventDefault(); firstGesture(); startRun(); });
overOverlay.addEventListener('pointerdown', e => { e.preventDefault(); firstGesture(); startRun(); });
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

/* ============================ __game API =========================== */
const api = {
  ready: false,
  start() { firstGesture(); startRun(); },
  reset() { firstGesture(); startRun(); },
  drop() { drop(); },
  // lean(v): the given lean holds steadily until lean(0) clears it.
  // Real pointer/keyboard lean is untouched (keyboard > drag > hold > decay).
  lean(v) {
    const n = Number(v);
    if (!isFinite(n) || n === 0) { G.leanHold = null; return; }
    G.leanHold = clamp(n, -1, 1);
    G.leanIn = G.leanHold;
  },
  setTilt(rad) { G.angle = clamp(Number(rad) || 0, -1.2, 1.2); G.omega *= 0.3; },
  spawn(type) {
    if (!TYPES[type]) return;
    const v = { type, value: TYPES[type].value };
    G.nextForced = type;
    if (G.parcel && G.incoming <= 0) G.parcel = v;
    else if (G.hold) G.hold = v;
  },
  setSpeed(v) { const n = Number(v); if (isFinite(n)) G.speedOverride = clamp(n, 3, 22); },
  state() {
    return {
      running: G.running && !G.over,
      score: Math.floor(G.scoreF + G.bonus),
      combo: G.combo,
      speed: +G.speed.toFixed(2),
      angle: +G.angle.toFixed(4),
      stack: G.stack.map(s => ({ type: s.type, value: s.value, offset: +s.offset.toFixed(2), frozen: !!s.frozen, defused: !!s.defused, insulated: !!s.insulated })),
      parcel: G.parcel ? { type: G.parcel.type, value: G.parcel.value } : null,
      fps: Math.round(G.fps),
      gameOver: G.over,
      best: G.best,
      distance: Math.floor(G.dist),
      next: G.preview ? G.preview.type : null,
      mult: Math.min(6, 1 + Math.floor(G.combo / 2)),
      rival: G.rival ? { name: G.rival.name, floors: rivalEff(), passed: !!G.rival.passed } : null,
      depth: +G.depth.toFixed(3),
      muted: AUDIO.muted,
      lastPopup: G.lastPop || null,
      clumps: G.freezeClumps,
      defuseReady: !!(G.stack.some(s => s.frozen) &&
        ((G.parcel && G.parcel.type === 'explosive') || (G.hold && G.hold.type === 'explosive') || (G.preview && G.preview.type === 'explosive'))),
    };
  },
};
window.__game = api;

/* ============================== main loop ========================== */
let last = performance.now(), fpsEma = 60;
try { G.best = parseInt(localStorage.getItem('towerrun.best') || '0', 10) || 0; } catch (e) { /* ignore */ }

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 1 / 20) dt = 1 / 20;
  fpsEma = fpsEma * 0.95 + (1 / Math.max(dt, 1e-4)) * 0.05;
  G.fps = fpsEma;

  update(dt);

  // render
  cx2.setTransform(DPR * S, 0, 0, DPR * S, 0, 0);
  const cam = G.camOff;
  cx2.save();
  if (G.shakeT > 0) {
    const m = G.shakeMag * clamp(G.shakeT / 0.3, 0, 1);
    cx2.translate(rnd(-m, m), rnd(-m, m));
  }
  // camera zoom-out with stack height + landing punch + gentle drift
  const zoom = (1 - 0.12 * clamp((G.stack.length - 4) / 10, 0, 1)) + G.zoomPunch;
  const norm = clamp((G.speed - 6) / 8, 0, 1);
  const drift = Math.sin(G.t * 0.5) * 4 * (0.4 + norm * 0.6);
  cx2.translate(VW / 2 + drift, VH * 0.6);
  cx2.scale(zoom, zoom);
  cx2.translate(-VW / 2, -VH * 0.6);
  drawBG(cam);
  drawRoad(cam);
  drawRival(cam);
  drawBike(cam);
  drawStack(cam);
  drawDebris(cam);
  drawFGClouds(cam);
  drawDrone(cam);       // drawn after foreground clouds: rotors never clipped
  drawParticles();
  drawPopups();
  drawPassFX(cam);
  cx2.restore();
  drawTints();
  drawHUD();

  requestAnimationFrame(frame);
}

/* start in title state (not running) so the player taps in; harness calls __game.start() */
resetRun();
G.running = false;
api.ready = true;
requestAnimationFrame(frame);
