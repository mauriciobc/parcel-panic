/* Parcel Panic. v4
 * Portrait arcade: endless delivery run with the tower strapped to a cargo
 * trailer towed by a motorcycle + rider. WebAudio synth, no network, no
 * external assets.
 * v2: rival tower race (NPC crane + tenants), living city, biome escalation
 * (city -> cloud sea -> aurora/space), camera zoom/drift, procedural music.
 * v3: cross-type synergies — DEFUSE, INSULATED, ice-cream run freeze; lean(v)
 * hook; rival on a floating platform in cloud/space.
 * v4: TRUE 3D PRESENTATION — the world (road, city, biomes, rival tower,
 * drone, and the bike + rider + cargo trailer with strapped parcels) renders
 * in WebGL via Three.js r152 (src/render3d.js, vendored UMD). The simulation,
 * rules, scoring, audio, input and __game hooks are unchanged; the 2D canvas
 * remains as the HUD/pop-up overlay only.
 */
'use strict';

/* ============================== utils ============================== */
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const wrap = (v, m) => ((v % m) + m) % m;
const ease = t => t * t * (3 - 2 * t);
const TAU = Math.PI * 2;
function tr(key, vars) { return window.I18N ? I18N.t(key, vars) : String(key); }
function trn(key, n, vars) { return window.I18N ? I18N.plural(key, n, vars) : String(key); }
function tnum(n, opts) { return window.I18N ? I18N.num(n, opts) : String(n); }
function tmult(n) { return window.I18N ? I18N.mult(n) : ('×' + n); }

/* ============================== canvas ============================= */
const cv = document.getElementById('game');
const cx2 = cv.getContext('2d');
const hudGlass = document.getElementById('hudGlass');
let hudGlassKey = '';
/* keep the frosted glass layer glued to the top console rect (design → CSS px) */
function syncHudGlass(show, x, y, w, h) {
  if (!hudGlass || !hudGlass.style) return;
  const st = hudGlass.style;
  if (!show) { if (st.display !== 'none') st.display = 'none'; return; }
  const l = Math.round(x * S), t = Math.round(y * S), ww = Math.round(w * S), hh = Math.round(h * S);
  const key = l + ',' + t + ',' + ww + ',' + hh + ',' + S;
  if (key === hudGlassKey) return;
  hudGlassKey = key;
  st.display = 'block';
  st.left = l + 'px'; st.top = t + 'px'; st.width = ww + 'px'; st.height = hh + 'px';
  st.borderRadius = Math.max(8, Math.round(16 * S)) + 'px';
}
/* cached text widths: drawHUD/drawBanners call these every frame for the same strings */
const textW = (() => {
  const cache = new Map();
  const width = s => {
    const key = String(cx2.font) + '|' + s;
    let w = cache.get(key);
    if (w === undefined) {
      w = cx2.measureText(s).width;
      if (cache.size > 400) cache.clear();
      cache.set(key, w);
    }
    return w;
  };
  width.clear = () => cache.clear();
  return width;
})();
let DPR = 1, VW = 390, VH = 844, S = 1;   // design height adapts to keep the whole HUD on screen
let SAFE_T = 0, SAFE_B = 0, SAFE_L = 12, SAFE_R = 12, HUD_TOP = 14, HUD_ROW2 = 66;
function readSafeInsets() {
  try {
    if (typeof window.getComputedStyle !== 'function' || !document.body) return { t: 0, r: 0, b: 0, l: 0 };
    const p = document.createElement('div');
    p.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
    document.body.appendChild(p);
    const cs = window.getComputedStyle(p);
    const out = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0,
      b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    if (p.parentNode) p.parentNode.removeChild(p);
    return out;
  } catch (e) { return { t: 0, r: 0, b: 0, l: 0 }; }
}
/* Visible CSS pixels: prefer the visual viewport so mobile browser chrome
 * (dynamic address bars) cannot leave the canvas taller than the screen. */
function viewSize() {
  const vv = window.visualViewport;
  const w = (vv && vv.width > 0) ? vv.width : window.innerWidth;
  const h = (vv && vv.height > 0) ? vv.height : window.innerHeight;
  return { w: Math.max(1, w), h: Math.max(1, h) };
}
function canvasPoint(e) {
  const r = cv.getBoundingClientRect ? cv.getBoundingClientRect() : null;
  const rw = r && r.width > 0 ? r.width : viewSize().w;
  const rh = r && r.height > 0 ? r.height : viewSize().h;
  const left = r ? r.left : 0, top = r ? r.top : 0;
  return { x: ((e.clientX - left) / rw) * VW, y: ((e.clientY - top) / rh) * VH };
}
function resize() {
  DPR = clamp(window.devicePixelRatio || 1, 1, 2.5);
  const { w, h } = viewSize();
  cv.width = Math.round(w * DPR);
  cv.height = Math.round(h * DPR);
  /* scale by height so the 844-unit design floor is always fully visible (no lower
   * clamp that used to crop the bottom HUD on short/landscape screens); VH is the
   * real height the chosen scale gives */
  S = clamp(h / 844, 0.2, 1.6);
  VW = w / S;
  VH = h / S;
  const ins = readSafeInsets();
  SAFE_T = ins.t / S; SAFE_B = ins.b / S;
  SAFE_L = 12 + ins.l / S; SAFE_R = 12 + ins.r / S;
  HUD_TOP = 14 + SAFE_T; HUD_ROW2 = 66 + SAFE_T;
  G.hudTop = HUD_TOP;
  G.view.VW = VW; G.view.VH = VH; G.view.S = S; G.view.DPR = DPR;
  SIGN_Y = 102 + SAFE_T; REQ_Y = SIGN_Y + SIGN_H + 4;
  GAUGE.x = SAFE_L + 2;
  redraw = true;
  invalidateGrads();
  if (window.R3D) R3D.resize();
  if (rotateBlocked()) pauseRide();
}
function rotateBlocked() {
  return window.matchMedia?.('(orientation: landscape) and (pointer: coarse)').matches;
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resize);
  window.visualViewport.addEventListener('scroll', resize);
}

/* cached gradients (rebuilt on resize) — cuts per-frame allocation churn */
let GRADS = {};
function grad(name, build) {
  let g = GRADS[name];
  if (!g) { g = build(cx2); GRADS[name] = g; }
  return g;
}
function invalidateGrads() { GRADS = {}; }

/* ============================ parcel types ========================= */
/* look = draw(ctx, s) at local origin, parcel centered, s=scale */
const TYPES = {
  standard: { value: 10, w: 0.39, from: 1, name: 'STANDARD' },
  fragile:  { value: 20, w: 0.16, from: 2, name: 'FRAGILE' },
  icecream: { value: 15, w: 0.17, from: 2, name: 'ICE CREAM' },
  balloon:  { value: 30, w: 0.14, from: 1, name: 'BALLOON' },
  explosive:{ value: 50, w: 0.14, from: 3, name: 'EXPLOSIVE' },
  safe:     { value: 25, w: 0, from: 99, name: 'SAFE' },   // level crate only
};
const TYPE_KEYS = Object.keys(TYPES);
/* signature levels: every third stop from 4; mix shares are cumulative in key order */
const LEVELS = {
  bridge:    { col: '#ffb03a', ask: { kind: 'maxCrates', n: 12 }, birds: [.6], ramps: [],
    mix: { standard: .42, balloon: .16, icecream: .16, fragile: .14, explosive: .12 } },
  fireworks: { col: '#ff8fc0', ask: { kind: 'tnt', n: 3 }, birds: [.35, .7], ramps: [],
    mix: { standard: .44, balloon: .08, icecream: .22, fragile: .06, explosive: .20 } },
  bank:      { col: '#ffd447', ask: { kind: 'crates' }, birds: [],
    ramps: [[70, 70, 4], [190, 70, -4]], // [start m, length m, degrees]
    mix: { standard: .50, balloon: .10, icecream: .12, fragile: .10, safe: .18 } },
  ice:       { col: '#9fe8ff', ask: { kind: 'icecream', n: 5 }, birds: [.4, .6, .8], ramps: [],
    mix: { standard: .50, balloon: .12, icecream: .38 } },
};
const LEVEL_ORDER = ['bridge', 'fireworks', 'bank', 'ice'];
function levelAt(stop) { return stop >= 4 && (stop - 4) % 3 === 0 ? LEVEL_ORDER[((stop - 4) / 3) % 4] : null; }
/* localStorage keys (the game was called Tower Run before) */
const STORE = { best: 'parcelpanic.best', seen: 'parcelpanic.seen', badges: 'parcelpanic.badges', settings: 'parcelpanic.settings' };
/* user-facing accessibility, audio and motion preferences (persisted) */
const SETTINGS = { shake: 1, flash: true, motion: true, haptics: true, master: 0.85, music: 0.75, sfx: 0.9, muted: false, lang: '' };
function loadSettings() {
  try {
    const o = JSON.parse(localStorage.getItem(STORE.settings) || '{}');
    if (o && typeof o === 'object') {
      if (Number.isFinite(o.shake)) SETTINGS.shake = clamp(Number(o.shake), 0, 1);
      if (typeof o.flash === 'boolean') SETTINGS.flash = o.flash;
      if (typeof o.motion === 'boolean') SETTINGS.motion = o.motion;
      if (typeof o.haptics === 'boolean') SETTINGS.haptics = o.haptics;
      for (const k of ['master', 'music', 'sfx']) if (Number.isFinite(o[k])) SETTINGS[k] = clamp(Number(o[k]), 0, 1);
      if (typeof o.muted === 'boolean') SETTINGS.muted = o.muted;
      if (o.lang === 'en' || o.lang === 'pt-BR') SETTINGS.lang = o.lang;
    }
  } catch (e) { /* private mode / old data */ }
}
function saveSettings() {
  try { localStorage.setItem(STORE.settings, JSON.stringify(SETTINGS)); } catch (e) { /* private mode */ }
}
/* teach each type once, ever: a short line the first time it is on the claw */
const TEACH = {
  /* 25 characters max: the pill must clear the multiplier ring */
  fragile:   { txt: 'FRAGILE: CRACKS EASILY', col: '#e3b7ff' },
  icecream:  { txt: 'ICE CREAM: DROP ON A PAIR', col: '#b5f2ff' },
  balloon:   { txt: 'BALLOON: HOLDS TOWER UP', col: '#a8f0a0' },
  explosive: { txt: 'TNT: COVER THE LIT FUSE', col: '#ff9a7a' },
  safe:      { txt: 'SAFES: KEEP THEM LOW!', col: '#ffd447' },
  tall:      { txt: 'TALLER = WOBBLIER: WAIT', col: '#ffd447' }, // loop 6b: shown once, near 12 crates
};
const TALL_HINT_U = 0.3;  // instability at which the tall-tower lesson shows (12 crates)
const TEACH_READ = 1.8;   // s on screen before a lesson counts as seen
const HINT_GUARD = 2.0;   // s a lesson is protected from other hints
const SEEN = new Set();
function loadSeen() {
  try { for (const t of JSON.parse(localStorage.getItem(STORE.seen) || '[]')) SEEN.add(t); } catch (e) { /* ignore */ }
}
function markSeen(t) {
  SEEN.add(t);
  try { localStorage.setItem(STORE.seen, JSON.stringify([...SEEN])); } catch (e) { /* private mode */ }
}
/* shown when the hint slot is free, so it never hides a synergy hint; it
 * counts as seen only after TEACH_READ s on screen (a lesson cut short by
 * another hint comes back the next time that type is on the claw) */
function teachTypes() {
  const p = G.parcel;
  if (!p || G.incoming > 0 || G.hint || G.lesson.on) return;
  if (G.route?.level && !G.route.card) return; // the level's name card goes first
  // only an impact in the next instant blocks a fresh lesson (it would be cut before it could be read)
  if (G.bird && !G.bird.crossed && G.route && G.bird.tc - G.route.t <= 0.3) return;
  // the tower gets wobblier as it grows (loop 6b): teach waiting for it to settle, once
  if (!SEEN.has('tall') && instability(G.stack.length) >= TALL_HINT_U) {
    showHint(tr('teach.tall'), TEACH.tall.col, 3.2); G.hint.teach = 'tall'; AUDIO.pop(); return;
  }
  if (SEEN.has(p.type) || !TEACH[p.type]) return;
  showHint(tr('teach.' + p.type), TEACH[p.type].col, 3.2);
  G.hint.teach = p.type;
  if (p.type === 'icecream') G.hintFreeze = true; // the lesson already says it
  AUDIO.pop();
}
/* other hints wait while a fresh lesson is on screen */
function hintFree() {
  const h = G.hint;
  if (h && (h.fuse || h.card)) return false; // the lit fuse and the level card keep the slot
  return !G.lesson.on && (!h || !h.teach || h.max - h.t >= HINT_GUARD);
}

/* one-time lean lesson (stop 1): the tower is pinned to one side, then the
 * other, and only leaning toward the tilt brings it back. fixMax caps how much
 * of the lean counts, so a full-strength arrow key is not over in a flash */
const LESSON = { tilt: 0.18, cap: 0.21, input: 0.25, fix: 0.35, fixMax: 0.5, worsen: 0.10, solved: 0.04, timeout: 6, minStack: 3, latest: 8, ease: 0.5, out: 0.6 };
/* the words follow the last input used (G.input) */
function lessonText() {
  const right = G.lesson.state === 'right';
  if (G.input === 'keys') return right ? tr('lesson.holdRight') : tr('lesson.holdLeft');
  return right ? tr('lesson.dragRight') : tr('lesson.dragLeft');
}
function lessonSay() {
  const side = G.lesson.state === 'right' ? 'right' : 'left';
  const act = G.input === 'keys'
    ? tr(side === 'right' ? 'lesson.actHoldRight' : 'lesson.actHoldLeft')
    : tr(side === 'right' ? 'lesson.actDragRight' : 'lesson.actDragLeft');
  return tr('lesson.say', { side: tr(side === 'right' ? 'lesson.sideRight' : 'lesson.sideLeft'), act });
}
function startHalf(state) {
  const L = G.lesson;
  L.state = state; L.on = true; L.t = 0; L.from = L.angle = G.angle;
  if (state === 'left') {
    // a finger still holding the right lean starts over from where it is, so
    // reversing is a short move (kept off the screen edge)
    if (pointer.down && pointer.dragged) {
      pointer.x0 = Math.min(Math.max(pointer.x, 40), pointer.x + GESTURE.dragX);
      dragLean = 0;
    }
    if (keyLean === 0 && G.leanHold === null) { G.leanIn = 0; G.leanKeep = 0; }
  }
  showHint(lessonText(), '#ffd447', LESSON.timeout + 1);
  G.hint.lesson = true;
  AUDIO.pop(); buzz('wobble');
  syncSR(true);
}
function endLesson() {
  G.lesson.on = false;
  G.angle = 0; G.omega = 0;
  // a lean still held when the pendulum comes back would tip the straight tower:
  // the key must be pressed again, and a drag starts over from where it is
  keyLean = 0; dragLean = 0; G.leanIn = 0; G.leanKeep = 0; pointer.x0 = pointer.x;
  G.legLeaned = false; // the lesson's leans do not spoil NO HANDS
  if (G.hint && G.hint.lesson) G.hint = null;
  syncSR(true);
}
/* replaces the pendulum while the tower is pinned (no detach, no tilt crack) */
function stepLesson(h) {
  const L = G.lesson;
  L.t += h; G.omega = 0;
  if (G.detachCd > 0) G.detachCd -= h;
  G.bumpKick = Math.max(0, G.bumpKick - h * 4);
  if (L.state === 'timeout') {
    G.angle = lerp(L.from, 0, Math.min(1, L.t / LESSON.out));
    if (L.t >= LESSON.out) endLesson();
    return;
  }
  const side = L.state === 'right' ? 1 : -1;
  if (L.t < LESSON.ease + h) { G.angle = L.angle = lerp(L.from, side * LESSON.tilt, Math.min(1, L.t / LESSON.ease)); return; }
  const s = G.leanIn * side; // positive = toward the tilt
  let mag = L.angle * side;
  if (s > LESSON.input) mag = Math.max(0, mag - LESSON.fix * Math.min(s, LESSON.fixMax) * h);
  else if (s < -LESSON.input) mag = Math.min(LESSON.cap, mag - LESSON.worsen * s * h);
  G.angle = L.angle = mag * side;
  if (mag <= LESSON.solved) {
    if (L.state === 'right') { startHalf('left'); return; }
    L.state = 'done';
    markSeen('lean');
    endLesson();
    popup(VW / 2, RACK_Y + G.camOff + 24, tr('pop.gotIt'), '#55edb0', 22); // under the stack, clear of the drop
    AUDIO.land(0.7); buzz('success');
  } else if (L.t >= LESSON.timeout) { // not marked: it comes back next run
    L.state = 'timeout'; L.t = 0; L.from = L.angle;
    if (G.hint && G.hint.lesson) G.hint = null;
    syncSR(true);
  }
}
/* once per run: at stop 1, for a player who has not leaned it or built tall
 * before; then keeps the pill's words in step with the input in use */
function updateLesson() {
  const L = G.lesson, r = G.route;
  if (L.state === 'off' && r.stop === 1 && r.phase === 'ride' && !SEEN.has('lean') && !SEEN.has('tall') &&
      (G.stack.length >= LESSON.minStack || r.t >= LESSON.latest)) startHalf('right');
  if (L.on && G.hint && G.hint.lesson && G.hint.txt !== lessonText()) { G.hint.txt = lessonText(); syncSR(true); }
}

/* crates and requests unlock by tier: one step per tower delivered or carried,
 * never past the stop (a failed delivery does not advance it) */
function tierAt(stop) {
  const r = G.route;
  return r ? Math.min(stop, r.delivered + r.carried + 1) : 1;
}
function typeWeight(k) {
  // difficulty per stop: each stop moves a little weight from standard to explosive
  const stop = G.route ? G.route.stop : 1, tier = tierAt(stop);
  if (TYPES[k].from > tier) return 0;
  const extra = TYPES.explosive.from > tier ? 0 : Math.min(ROUTE.bombMax, (stop - 1) * ROUTE.bombPerStop);
  if (k === 'explosive') return TYPES[k].w + extra;
  if (k === 'standard') // takes the locked types' share
    return TYPE_KEYS.reduce((w, t) => w + (TYPES[t].from > tier ? TYPES[t].w : 0), TYPES[k].w - extra);
  return TYPES[k].w;
}
function pickType() {
  const mix = LEVELS[G.route?.level]?.mix; // a level's own mix ignores the tier locks
  let r = Math.random(), acc = 0;
  for (const k of mix ? Object.keys(mix) : TYPE_KEYS) { acc += mix ? mix[k] : typeWeight(k); if (r <= acc) return k; }
  return 'standard';
}

/* rounded-rect path */
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
/* 2D crate (NEXT preview): the same toy crate as the 3D model in render3d.js —
 * body + protruding lid, thick dark outline, beige tape, "+N" label at the
 * bottom-left of the front; only width, depth and colour change by type. */
const CRATE2D = {
  standard: { w: 64, d: 34, front: '#f4a034', top: '#ffc25a', side: '#b86814' },
  fragile:  { w: 58, d: 34, front: '#b07ef0', top: '#d0a8ff', side: '#6e3eb0' },
  icecream: { w: 50, d: 32, front: '#8bd7f7', top: '#b9ecff', side: '#3486b8' },
  balloon:  { w: 70, d: 38, front: '#84d650', top: '#b0ee78', side: '#4a9224' },
  explosive:{ w: 52, d: 34, front: '#f04438', top: '#ff7868', side: '#a01e16' },
  safe:     { w: 60, d: 34, front: '#5d6b82', top: '#93a3bd', side: '#333e57' },
  ink: '#24160c', tape: '#ecdcb8', lidH: 12, lidOver: 2.4, skew: 0.36,
  balloons: ['#45a8f0', '#a65ee8', '#ff8a2a', '#f0384a', '#ffd23a'],
};
/* NEXT tile (62 x 62, title centred at y 10): where the preview crate sits; the
 * balloon crate is smaller and lower so its bunch stays under the title */
const NEXT_PV = { tile: 62, titleY: 10, crate: { x: 29, y: 42, s: 0.62 }, balloon: { x: 28, y: 47, s: 0.48 } };
function quad(c, pts) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); }
function drawParcelBody(c, type, frozen, flags) {
  const K = CRATE2D, t = K[type] || K.standard, fx = flags || {};
  const H = PARCEL_H, W = t.w, D = t.d * K.skew;           // oblique depth
  const x = -W / 2, y = -H / 2, lo = K.lidOver, lh = K.lidH;
  const dx = D, dy = -D * 0.8;
  if (type === 'balloon') drawBunch2D(c, x + W * 0.7 + dx * 0.5, y + dy * 0.5 - 2);
  c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = K.ink;   // after the bunch, which sets its own strokes
  c.textAlign = 'center'; c.textBaseline = 'middle';
  // body: side then front
  c.fillStyle = t.side; quad(c, [x + W, y + lh, x + W + dx, y + lh + dy, x + W + dx, y + H + dy, x + W, y + H]); c.fill(); c.stroke();
  c.fillStyle = t.front; c.beginPath(); c.rect(x, y + lh, W, H - lh); c.fill(); c.stroke();
  // lid: top, side, front (sticks out by lo)
  const lx = x - lo, lw = W + 2 * lo;
  c.fillStyle = t.top; quad(c, [lx, y, lx + dx, y + dy, lx + lw + dx, y + dy, lx + lw, y]); c.fill(); c.stroke();
  c.fillStyle = t.side; quad(c, [lx + lw, y, lx + lw + dx, y + dy, lx + lw + dx, y + lh + dy, lx + lw, y + lh]); c.fill(); c.stroke();
  c.fillStyle = t.front; c.beginPath(); c.rect(lx, y, lw, lh); c.fill(); c.stroke();
  // tape: over the lid top, down the lid front and onto the body
  const tw = 11, tx = -tw / 2;
  c.fillStyle = K.tape;
  quad(c, [tx, y, tx + dx, y + dy, tx + tw + dx, y + dy, tx + tw, y]); c.fill();
  c.fillRect(tx, y, tw, lh + 13);
  c.strokeStyle = 'rgba(36,22,12,0.35)'; c.lineWidth = 1.2; c.strokeRect(tx, y + 0.5, tw, lh + 12.5);
  if (type === 'safe') { // brass corner plates (under the label) and hinges
    c.fillStyle = '#ffc93c';
    for (const px of [x, x + W - 7]) for (const py of [y + lh, y + H - 7]) c.fillRect(px, py, 7, 7);
    c.fillStyle = '#c9880f';
    for (const hy of [y + lh + 6, y + H - 13]) c.fillRect(x - 3, hy, 3, 7);
  }
  // decals: label bottom-left, ice-cream sticker / TNT bottom-right
  label2D(c, x + 3.5, y + H - 16.5, 23, 13, '+' + TYPES[type].value);
  if (type === 'fragile' || type === 'standard') {
    const mx = x + W - 13, my = y + H - 12;
    c.fillStyle = c.strokeStyle = type === 'fragile' ? '#381955' : '#6c320f';
    c.lineWidth = 1.5; rr(c, mx - 8, my - 8, 16, 16, 2); c.stroke();
    if (type === 'fragile') {
      c.beginPath(); c.arc(mx, my - 4, 4.5, 0, Math.PI); c.fill();
      c.fillRect(mx - 1, my, 2, 5); c.fillRect(mx - 4, my + 4, 8, 1.5);
    } else {
      for (const dx of [-3, 3]) {
        const ax = mx + dx;
        quad(c, [ax - 3, my - 1, ax, my - 5, ax + 3, my - 1, ax, my - 1]); c.fill();
        c.fillRect(ax - 1, my - 1, 2, 6);
      }
    }
  }
  if (type === 'icecream') sticker2D(c, x + W - 12, y + lh + (H - lh) / 2 + 1, 8.5);
  if (type === 'safe') dial2D(c, x + W - 14, y + lh + (H - lh) / 2);
  if (type === 'explosive') {
    c.font = '900 12px "Barlow Condensed", system-ui, sans-serif'; c.fillStyle = '#140c0a';
    c.fillText('TNT', x + W - 12, y + H - 11);
  }
  // state layers
  if (fx.insulated && !fx.defused) zebra2D(c, x, y + lh + 1.2, W, 8);
  if (fx.defused) { c.fillStyle = '#2f7fe8'; c.fillRect(x - 1.5, y + lh + 1.2, W + 3, 8); c.fillStyle = '#8cc4ff'; c.fillRect(x - 1.5, y + lh + 1.2, W + 3, 1.6); }
  if (fx.cracked) {
    c.strokeStyle = '#120b07'; c.lineWidth = 2.4; c.beginPath();
    const cx = W * 0.17;
    c.moveTo(cx + 1, y); c.lineTo(cx - 2, y + 6); c.lineTo(cx + 2, y + lh);
    c.lineTo(cx - 3, y + lh + 6); c.lineTo(cx + 2, y + lh + 12); c.lineTo(cx - 2, y + lh + 18); c.lineTo(cx + 3, y + lh + 24); c.lineTo(cx, y + H - 3);
    c.stroke();
  }
  if (frozen) {
    c.fillStyle = 'rgba(205,238,255,0.42)'; rr(c, x - lo - 3, y + dy - 3, lw + dx + 6, H - dy + 6, 6); c.fill();
    c.strokeStyle = '#4fc8ff'; c.lineWidth = 2.5; rr(c, x - lo - 3, y + dy - 3, lw + dx + 6, H - dy + 6, 6); c.stroke();
  }
}
function label2D(c, x, y, w, h, txt) {
  c.fillStyle = '#fbf7ee'; rr(c, x, y, w, h, 3.5); c.fill();
  c.strokeStyle = CRATE2D.ink; c.lineWidth = 2; rr(c, x, y, w, h, 3.5); c.stroke();
  c.fillStyle = '#1d222b'; c.font = '900 11px "Barlow Condensed", system-ui, sans-serif';
  c.fillText(txt, x + w / 2, y + h / 2 + 0.5);
}
function sticker2D(c, cx, cy, r) {
  c.fillStyle = '#fbf7ee'; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
  c.strokeStyle = CRATE2D.ink; c.lineWidth = 1.6; c.stroke();
  c.fillStyle = '#e39a4c'; quad(c, [cx - 3.2, cy - 0.5, cx + 3.2, cy - 0.5, cx, cy + 6.5]); c.fill();
  c.fillStyle = '#ff8fc0'; c.beginPath(); c.arc(cx, cy - 2.5, 3.8, 0, TAU); c.fill();
}
function dial2D(c, cx, cy) {
  const disc = (r, col) => { c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill(); };
  disc(10, '#ffc93c');
  c.strokeStyle = CRATE2D.ink; c.lineWidth = 1.6; c.stroke();
  disc(7, '#333e57');
  c.fillStyle = '#fff3d6'; c.fillRect(cx - 7, cy - 1, 14, 2); c.fillRect(cx - 1, cy - 7, 2, 14);
  disc(2.5, '#fff3d6');
}
function zebra2D(c, x, y, w, h) {
  c.save(); c.beginPath(); c.rect(x - 1, y, w + 2, h); c.clip();
  c.fillStyle = '#ffd23a'; c.fillRect(x - 1, y, w + 2, h);
  c.fillStyle = '#1d1a16';
  for (let i = -h; i < w + h; i += 8) quad(c, [x + i, y + h, x + i + 4, y, x + i + 8, y, x + i + 4, y + h]), c.fill();
  c.restore();
}
/* balloon bunch tied above the crate (drawn first, so the crate covers the strings' ends) */
function drawBunch2D(c, kx, ky) {
  const B = [[-17, -12, 6.5], [17, -13, 6.5], [-7, -18, 7], [8, -19, 7], [0, -23, 7.5]];   // low and wide: clears the NEXT title
  c.strokeStyle = '#d9b878'; c.lineWidth = 1.2;
  for (const [bx, by] of B) { c.beginPath(); c.moveTo(kx, ky); c.lineTo(kx + bx, ky + by + 6); c.stroke(); }
  for (let i = B.length - 1; i >= 0; i--) {
    const [bx, by, r] = B[i];
    c.fillStyle = CRATE2D.balloons[i]; c.beginPath(); c.ellipse(kx + bx, ky + by, r, r * 1.12, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(36,22,12,0.6)'; c.lineWidth = 1.4; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.ellipse(kx + bx - r * 0.35, ky + by - r * 0.4, r * 0.25, r * 0.35, -0.4, 0, TAU); c.fill();
  }
  c.fillStyle = '#d9b878'; c.beginPath(); c.arc(kx, ky, 2.4, 0, TAU); c.fill();
}

/* ============================== audio ============================== */
const CREAK_FROM = 0.7; // share of the way to a fall where the tilt creak starts
const AUDIO = {
  ctx: null, master: null, limiter: null, sfxBus: null, musicBus: null, musicFilter: null, engineBus: null,
  engineGain: null, engineOsc: null, creakOsc: null, creakGain: null, creakFilter: null,
  creakLfo: null, creakLfoG: null, muted: false, noiseBuf: null, voices: 0,
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      /* a larger output buffer than 'interactive': on a busy phone the audio
       * thread otherwise runs dry while WebGL renders, and the sound crackles */
      try { this.ctx = new AC({ latencyHint: 'balanced' }); } catch (e) { this.ctx = new AC(); }
      /* master -> soft limiter -> output; category buses keep peaks in check */
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : SETTINGS.master;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -8; comp.knee.value = 12; comp.ratio.value = 8;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      this.limiter = comp;
      this.master.connect(comp); comp.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = SETTINGS.sfx; this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = SETTINGS.music;
      /* the danger muffle lives on the music path only: a lowpass that shuts
       * down as the tower nears its fall angle and opens fast on recovery */
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 14000;
      this.musicBus.connect(this.musicFilter); this.musicFilter.connect(this.master);
      this.engineBus = this.ctx.createGain(); this.engineBus.gain.value = SETTINGS.sfx; this.engineBus.connect(this.master);
      // engine: saw + lowpass, gain driven per-frame
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = 70;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 2;
      const g = this.ctx.createGain(); g.gain.value = 0;
      const lfo = this.ctx.createOscillator(); lfo.frequency.value = 9;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.35;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      osc.connect(lp); lp.connect(g); g.connect(this.engineBus);
      osc.start(); lfo.start();
      this.engineOsc = osc; this.engineGain = g;
      /* tilt creak (3.1): a stick-slip groan through a resonant bandpass, with
       * a slow tremolo for the wood/cardboard strain. One persistent voice,
       * glided ~12 times a second like the engine, starting at 50% danger. */
      const co = this.ctx.createOscillator(); co.type = 'sawtooth'; co.frequency.value = 108;
      const cf = this.ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 340; cf.Q.value = 6;
      const cg = this.ctx.createGain(); cg.gain.value = 0;
      const cl = this.ctx.createOscillator(); cl.type = 'triangle'; cl.frequency.value = 9;
      const clg = this.ctx.createGain(); clg.gain.value = 0;
      cl.connect(clg); clg.connect(cg.gain);
      co.connect(cf); cf.connect(cg); cg.connect(this.sfxBus);
      co.start(); cl.start();
      this.creakOsc = co; this.creakFilter = cf; this.creakGain = cg;
      this.creakLfo = cl; this.creakLfoG = clg;
      // echo bus for sparkle sounds
      const dl = this.ctx.createDelay(1); dl.delayTime.value = 0.16;
      const fb = this.ctx.createGain(); fb.gain.value = 0.3;
      const wet = this.ctx.createGain(); wet.gain.value = 0.16;
      dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(this.sfxBus);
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
  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : SETTINGS.master, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(SETTINGS.sfx, t, 0.03);
    this.musicBus.gain.setTargetAtTime(SETTINGS.music, t, 0.03);
    this.engineBus.gain.setTargetAtTime(SETTINGS.sfx, t, 0.03);
  },
  setVolume(kind, v) {
    if (kind === 'master' || kind === 'music' || kind === 'sfx') SETTINGS[kind] = clamp(Number(v) || 0, 0, 1);
    this.applyVolumes(); saveSettings();
  },
  setMuted(m) {
    this.muted = SETTINGS.muted = !!m;
    muteBtn.setAttribute('aria-pressed', String(this.muted));
    this.applyVolumes(); saveSettings();
  },
  duckMusic(level, seconds) {
    if (!this.ctx || !this.musicBus) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(SETTINGS.music * level, t, 0.02);
    this.musicBus.gain.setTargetAtTime(SETTINGS.music, t + (seconds || 0.4), 0.18);
  },
  env(g, t0, a, peak, dec) { g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec); },
  tone(type, f0, f1, dur, peak, delay, echo) {
    if (!this.ctx) return;
    if (this.voices >= 28) return; // polyphony cap
    this.voices++;
    const t0 = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
    this.env(g, t0, 0.008, peak, dur);
    o.connect(g); g.connect(this.sfxBus);
    if (echo && this.echoIn) g.connect(this.echoIn);
    o.onended = () => { this.voices = Math.max(0, this.voices - 1); };
    o.start(t0); o.stop(t0 + dur + 0.05);
  },
  noise(dur, peak, filterF, delay) {
    if (!this.ctx || !this.noiseBuf) return;
    if (this.voices >= 28) return;
    this.voices++;
    const t0 = this.ctx.currentTime + (delay || 0);
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.value = filterF * rnd(0.88, 1.12);
    const g = this.ctx.createGain();
    this.env(g, t0, 0.005, peak, dur);
    s.connect(f); f.connect(g); g.connect(this.sfxBus);
    // vary repeated hits: start at a random offset in the noise bed
    const offset = Math.random() * Math.max(0, this.noiseBuf.duration - dur - 0.05);
    s.onended = () => { this.voices = Math.max(0, this.voices - 1); };
    s.start(t0, offset, dur + 0.05);
  },
  engine(norm, running) {
    if (!this.ctx) return;
    const g = this.engineGain.gain, t = this.ctx.currentTime;
    const target = running ? 0.028 + 0.05 * norm : 0, freq = 46 + 80 * norm;
    /* called every frame: send a new glide only ~12 times a second or on a
     * real change, so the audio thread is not fed 120 automation events/s */
    const e = this.engineLast || (this.engineLast = { t: -1, g: -1, f: -1 });
    if (t - e.t < 0.08 && Math.abs(target - e.g) < 0.004 && Math.abs(freq - e.f) < 2) return;
    e.t = t; e.g = target; e.f = freq;
    g.setTargetAtTime(target, t, 0.1);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.1);
  },
  /* danger 0..1+ = |angle| / fallAngle(top); the creak begins at 0.7 and
   * rises in both pitch and volume until the crate slips at 1.0. From 0.5 it
   * played 13-38% of a run in a bot sweep; from 0.7 it plays 3-19%, so it
   * stays a warning instead of a background drone. */
  creak(danger, running) {
    if (!this.ctx || !this.creakGain) return;
    const t = this.ctx.currentTime;
    const from = CREAK_FROM;
    const d = running && danger > from ? clamp((danger - from) / (1 - from), 0, 1) : 0;
    const gain = d > 0 ? 0.018 + 0.115 * d * d : 0;
    const freq = 108 + 210 * d, filt = 340 + 1150 * d;
    const e = this.creakLast || (this.creakLast = { t: -1, g: -1, f: -1 });
    if (t - e.t < 0.08 && Math.abs(gain - e.g) < 0.003 && Math.abs(freq - e.f) < 2) return;
    e.t = t; e.g = gain; e.f = freq;
    /* tau 0.04 s on release: the creak is gone within ~0.2 s of recovery */
    this.creakGain.gain.setTargetAtTime(gain, t, d > 0 ? 0.05 : 0.04);
    this.creakOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.creakFilter.frequency.setTargetAtTime(filt, t, 0.05);
    this.creakLfo.frequency.setTargetAtTime(8 + 10 * d, t, 0.06);
    this.creakLfoG.gain.setTargetAtTime(gain * 0.22, t, 0.05);
  },
  /* muffle the music as danger rises; tau 0.045 s on release clears it well
   * inside the half-second recovery window */
  muffle(danger, running) {
    if (!this.ctx || !this.musicFilter) return;
    const t = this.ctx.currentTime;
    const m = running ? clamp((danger - 0.5) / 0.5, 0, 1) : 0;
    const hz = 14000 - 13100 * m;
    const e = this.muffleLast || (this.muffleLast = { t: -1, hz: -1 });
    if (t - e.t < 0.06 && Math.abs(hz - e.hz) < 60) return;
    e.t = t; e.hz = hz;
    this.musicFilter.frequency.setTargetAtTime(hz, t, m > (e.m || 0) ? 0.06 : 0.045);
    e.m = m;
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
  boom() { this.duckMusic(0.45, 0.55); this.noise(0.5, 0.7, 300); this.tone('sine', 90, 30, 0.6, 0.8); this.tone('square', 200, 40, 0.25, 0.3); },
  freezeSfx() { this.tone('triangle', 1200, 1600, 0.12, 0.15, 0, true); this.tone('triangle', 1600, 2100, 0.14, 0.13, 0.06, true); },
  defuse() { this.tone('triangle', 1500, 700, 0.25, 0.2, 0, true); this.noise(0.15, 0.12, 4200, 0.05); },
  rearm() { this.tone('square', 240, 240, 0.09, 0.22); this.tone('square', 190, 190, 0.12, 0.22, 0.12); },
  insulate() { this.tone('sine', 900, 1500, 0.16, 0.14, 0, true); },
  inertFall() { this.tone('sine', 700, 120, 0.4, 0.16); this.noise(0.2, 0.22, 3000, 0.35); this.tone('triangle', 1600, 700, 0.12, 0.1, 0.38); },
  pop() { this.tone('sine', 500, 900, 0.08, 0.2); },
  /* balloons start pulling the tower back: an airy rising whoosh */
  lift(n) { this.noise(0.22, 0.07 + 0.02 * n, 2600); this.tone('sine', 380, 720 + 60 * n, 0.26, 0.10, 0.02, true); },
  squawk() { this.tone('sawtooth', 1300, 900, 0.09, 0.12); this.tone('sawtooth', 1500, 1000, 0.1, 0.1, 0.11); },
  tally(i, n) { // delivery count: pitch climbs up to two octaves by the last crate
    const f = 520 * Math.pow(1.0595, n > 1 ? (i / (n - 1)) * 24 : 0);
    this.tone('square', f, f, 0.07, 0.16, 0, true);
  },
  crane() { this.tone('triangle', 300, 380, 0.1, 0.08); this.noise(0.08, 0.06, 1200); },
  badge() { // a short seal stamp: low thump, then a bright two-note chime
    this.noise(0.06, 0.18, 900);
    [784, 1175].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.18, 0.05 + i * 0.09, true));
  },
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
/* each signature level plays the same groove in its own key and voice */
const TUNES = {
  day:       { roots: [65.41, 49.0, 55.0, 43.65], penta: [523.25, 587.33, 659.26, 783.99, 880, 1046.5], lead: 'square', from: 0.4, rain: 0 },
  bridge:    { roots: [55.0, 43.65, 65.41, 49.0], penta: [440, 523.25, 587.33, 659.26, 783.99, 880], lead: 'triangle', from: 0.15, rain: 0 },
  fireworks: { roots: [58.27, 51.91, 46.25, 69.3], penta: [466.16, 554.37, 622.25, 698.46, 830.61, 932.33], lead: 'sawtooth', from: 0.1, rain: 0 },
  bank:      { roots: [49.0, 49.0, 38.89, 43.65], penta: [392, 466.16, 523.25, 587.33, 698.46, 783.99], lead: 'square', from: 0.3, rain: 0.05 },
  ice:       { roots: [73.42, 55.0, 61.74, 49.0], penta: [1174.66, 1318.51, 1479.98, 1760, 1975.53, 2349.32], lead: 'sine', from: 0, rain: 0 },
};
const MUSIC = {
  tune: TUNES.day, hiss: null,
  started: false, gain: null, nextT: 0, step: 0, gainT: -1, gainV: -1, stalls: 0, dropped: 0,
  start() {
    if (!AUDIO.ctx || this.started) return;
    this.started = true;
    this.gain = AUDIO.ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(AUDIO.musicBus || AUDIO.master);
    this.nextT = AUDIO.ctx.currentTime + 0.2;
  },
  tick(intensity, running) {
    if (!this.started || !AUDIO.ctx) return;
    const t = AUDIO.ctx.currentTime;
    const muff = clamp((G.danger - 0.5) / 0.5, 0, 1);
    const target = running ? (0.3 + 0.12 * intensity) * (1 - 0.28 * muff) : 0.08;
    if (t - this.gainT > 0.1 || Math.abs(target - this.gainV) > 0.01) {
      /* outside danger keep the slow intensity glide; while muffled, dip and
       * recover fast so the music clears within half a second */
      const tau = (muff > 0 || (this.muff || 0) > 0 || Math.abs(this.gain.gain.value - target) > 0.005) ? 0.06 : 0.5;
      this.gain.gain.setTargetAtTime(target, t, tau);
      this.muff = muff;
      this.gainT = t; this.gainV = target;
    }
    if (AUDIO.ctx.state !== 'running') { this.nextT = t + 0.2; return; }
    const want = TUNES[(G.running && G.route && G.route.level) || 'day'];
    if (want.rain && !this.hiss) {                 // rain: a soft loop of filtered noise
      const s = AUDIO.ctx.createBufferSource(), f = AUDIO.ctx.createBiquadFilter();
      this.hiss = AUDIO.ctx.createGain(); this.hiss.gain.value = 0;
      s.buffer = AUDIO.noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.value = 2400;
      s.connect(f); f.connect(this.hiss); this.hiss.connect(AUDIO.sfxBus || AUDIO.master); s.start();
    }
    if (this.hiss) this.hiss.gain.setTargetAtTime(want.rain, t, 1.5);
    if (this.step % 8 === 0) this.tune = want;     // changes on the bar
    const bpm = 106 + intensity * 34;
    const spb = 30 / bpm; // one eighth note
    /* after a long frame the clock has passed notes not yet scheduled: drop
     * them, keeping the beat, instead of starting them all at once (a burst
     * of late kicks, hats and bass is heard as a crackle) */
    if (this.nextT < t) {
      this.stalls++;
      let skip = 64;
      while (this.nextT < t && skip-- > 0) { this.step = (this.step + 1) % 32; this.nextT += spb; this.dropped++; }
      if (this.nextT < t) this.nextT = t + 0.05;
    }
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
    const { roots, penta, lead, from } = this.tune;
    const root = roots[bar];
    if (s8 === 0) this.bass(t0, root, 0.26, 0.16 + inten * 0.07);
    if (s8 === 3) this.bass(t0, root, 0.15, 0.1 + inten * 0.05);
    if (s8 === 6) this.bass(t0, root * 1.5, 0.18, 0.09 + inten * 0.05);
    // lead arp joins as intensity rises (speed + combo)
    if (inten > from && step % 2 === 0) {
      const pat = [0, 2, 4, 3, 5, 4, 2, 1];
      const note = penta[pat[(step >> 1) % 8]] * (inten > 0.75 && bar % 2 === 1 ? 2 : 1);
      const o = AUDIO.ctx.createOscillator(), g = AUDIO.ctx.createGain();
      o.type = lead; o.frequency.value = note;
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
function buzz(kind) {
  try {
    if (!SETTINGS.haptics) return;
    if (window.HAPTICS) HAPTICS.play(kind);
  } catch (e) { /* no haptics: desktop, Node harness, unsupported browser */ }
}
function syncHapticsSetting() {
  try { if (window.HAPTICS) HAPTICS.setEnabled(!!SETTINGS.haptics); } catch (e) { /* ignore */ }
}

/* ============================== state ============================== */
const PARCEL_W = 64, PARCEL_H = 50;
const RACK_Y = 720;            // design-space rack top = trailer deck top (769 - 720 = 49 world, R3D STACK_BASE)
const PXM = TERRAIN.PPM;       // world pixels per meter (shared terrain mapping)
const THFALL = 0.30;           // tilt (rad) where the top parcel detaches
const THHARD = 0.55;           // instant collapse
/* landing combo (loop 7a, owner Dec 18: "Sim, diminuir o combo"): the
 * delivery is the main score, so a perfect landing pays value × perfMul ×
 * the combo multiplier, which climbs 1 step every COMBO.every good landings up to max */
const COMBO = { perfMul: 1, every: 3, max: 3 };
function comboMult(c) { return Math.min(COMBO.max, 1 + Math.floor(c / COMBO.every)); }
/* how full the HUD ring is: 0 to 1 toward the next step, full once at max */
function comboProg(c) { return comboMult(c) >= COMBO.max ? 1 : (c % COMBO.every) / COMBO.every; }
const PERF_ACC = 0.38;         // perfect window: |off| < 0.38 * half parcel width (~12px)
const GOOD_ACC = 0.80;         // good window keeps the combo alive
// Same timing window at every speed, shared by scoring and the drone sight.
function perfectRadius(speed) {
  const amp = 82 * (0.72 + clamp((speed - 6) / 10, 0, 1) * 0.35);
  const vRef = 82 * 0.72 * (2.2 + 6 * 0.08);
  return PARCEL_W / 2 * PERF_ACC * clamp(amp * (2.2 + speed * 0.08) / vRef, 1, 1.85);
}
/* cracking (spec: all crates can crack, fragile more easily). A cracked
 * crate stays on the tower, shows a crack and is worth half on delivery.
 * Each crate cracks once; an insulated crate never cracks. A cracked
 * explosive is a dud. The explosive is exempt from the tilt crack: the
 * spec also says an explosive that falls from the tower still destroys
 * it, and a 90% tilt crack would turn almost every fall into a dud. */
const CRACK = {
  landFragile: 0.50,  // landing |off| over this share of half width cracks a fragile
  landOther: 0.85,    // ... any other type
  tiltFragile: 0.65,  // top fragile cracks past this share of the fall angle
  tiltOther: 0.90,    // top standard/ice cream/balloon: a warning just before it falls
};
/* what a crate is worth when it is counted at delivery */
function crateWorth(it) { return it.cracked ? it.value / 2 : it.value; }
/* a crate's delivery value: ×1.5 for each stop it was carried past (spec:
 * "per stop the load was carried past"; crates added later are not) */
function deliveryWorth(it) { return crateWorth(it) * carryMult(it.carry || 0); }
function crackCrate(it, x, y) {
  if (!it || it.cracked || it.insulated) return false;
  if (it.type === 'fragile') { // padded: a balloon right above or below takes the knock
    const i = G.stack.indexOf(it);
    if (i >= 0 && (G.stack[i - 1]?.type === 'balloon' || G.stack[i + 1]?.type === 'balloon')) {
      if (!it.padded) { it.padded = true; popup(x, y + 4, tr('pop.padded'), '#e3b7ff', 19); }
      return false;
    }
  }
  it.cracked = true;
  if (G.towerBadge && G.stack.includes(it)) { G.towerBadge.cracked++; if (it.type === 'fragile') G.towerBadge.fragCracked++; }
  if (it.type === 'explosive') it.defused = false; // a dud, not a defused charge
  // the cost shows up at delivery: crateWorth() halves this crate there
  // drawn on the crate itself, below the landing and MULTIPLIER popups
  popup(x, y + 4, tr('pop.cracked'), it.type === 'fragile' ? '#e3b7ff' : '#ffcf9e', 18);
  burst(x, y, 6, () => spawnP(x + rnd(-14, 14), y + rnd(-10, 10), rnd(-60, 60), rnd(-90, -20), 0.5, rnd(1.5, 3), '#3a2a1c', 180, 0, rnd(-6, 6)));
  AUDIO.shatter(); buzz('crack');
  return true;
}
/* Birds push less on a ramp, where the slope already pulls on the stack. */
function kickCap() {
  return ROUTE.birdKickMax * (1 - ROUTE.slopeKickCut * Math.min(1, Math.abs(G.slope) / (ROUTE.slopeKickFull * Math.PI / 180)));
}
/* Only the suspension reacts. The player never has to steer around a pothole. */
function hitHole(h) {
  G.bumpKick = h.big ? 1.5 : 1;
  buzz(h.big ? 'holeBig' : 'hole');
  if (!h.big) return;
  AUDIO.land(0.15);
  const x = VW / 2 - 14 - 41, y = 769 + G.camOff - 6;
  for (let i = 0; i < 6; i++) {
    spawnP(x - i * 4, y, -35 - i * 8, -40 - (i % 3) * 20, 0.4, 4, '#ddd4bf', 200, 2, 0);
  }
}
/* the bird crossing now (loop P4). It is called ROUTE.birdLead s before its
 * planned crossing and flies in from the front at the top crate's height,
 * following the top until ROUTE.birdCommit s before it gets there, then
 * holding that height: so a crate dropped on top in time takes the hit (and
 * covers a TNT), while a tower that shrank below it is missed. The push goes
 * the way it flies (backward, dir -1). A tower under ROUTE.birdMinCrates
 * crates when it is called gets no bird. It is gone 1.2 s after the crossing.
 * A live TNT hit only lights its fuse (see hitBird). */
function updateBird(rr, n, u) {
  if (G.noHoles) { rr.birds.length = 0; G.bird = null; }
  const b = G.bird;
  if (!b && rr.birds.length && rr.t >= rr.birds[0].t - ROUTE.birdLead) {
    const p = rr.birds.shift();
    if (n < ROUTE.birdMinCrates) return;
    G.bird = { tc: p.t, level: n - 0.5, dir: p.perch ? (Math.random() < 0.5 ? -1 : 1) : -1, hit: false, crossed: false,
      perch: !!p.perch, perched: false, landN: 0 };
    AUDIO.squawk();
    return;
  }
  if (!b) return;
  if (!b.crossed && rr.t < b.tc - ROUTE.birdCommit && n > 0) b.level = n - 0.5;
  if (!b.crossed && rr.t >= b.tc) {
    b.crossed = true;
    if (b.perch) { if (n > 0 && b.level <= n + 0.2) perchBird(b, n); }
    else if (n > 0 && b.level <= n + 0.2) hitBird(b, n, u);
  }
  if (b.perched) {
    // it leaves after birdPerchT s, or at once if a crate lands on it or the
    // crate under it falls off
    const gone = rr.t >= b.tc + ROUTE.birdPerchT || n !== b.landN;
    if (gone) { b.perched = false; b.leftAt = rr.t; AUDIO.squawk(); }
  }
  const end = b.perch && b.hit ? (b.leftAt !== undefined ? b.leftAt + 1 : Infinity) : b.tc + 1.2;
  if (rr.t >= end) G.bird = null;
}
/* a perching bird lands on the top crate. Soft landing: it weighs on the side
 * the icon showed (ROUTE.birdPerchTilt on the resting lean, read in update()),
 * for ROUTE.birdPerchT s. On ice cream or a frozen clump it freezes and drops
 * off with no weight; on anything else (a TNT too: it lands, it does not hit)
 * it only weighs. */
function perchBird(b, n) {
  b.hit = true;
  const i = n - 1, it = G.stack[i];
  const x = crateX(i), y = RACK_Y + G.camOff - (i + 1) * PARCEL_H;
  if (it.type === 'icecream' || it.frozen) {
    b.frozen = true; b.leftAt = G.route.t;
    AUDIO.freezeSfx(); buzz('perch');
    popup(x + 20, y - 10, tr('pop.frozenBird'), '#9fe8ff', 17);
    return;
  }
  b.perched = true; b.landN = n; b.level = n;
  AUDIO.land(0.05); buzz('perch');
}
/* the crate the bird is aimed at now, for the icon (a live TNT shows red) */
function birdTarget(b) {
  const n = G.stack.length;
  if (!b || !n || b.perch) return null; // a percher lands softly: no TNT warning needed
  return G.stack[Math.min(n - 1, Math.floor(b.level))];
}
function liveTNT(it) { return !!(it && it.type === 'explosive' && !it.defused && !it.cracked && !it.soaked); }
/* TNT fuse (prototypes/tnt-fuse/BRIEF.md): a live TNT on top that tips past
 * `lightAt` of its fall angle for `dwell` s, or is hit by a bird, burns for
 * `t` s. A crate dropped on it puts it out (ice cream: a dud for good);
 * steadying does not. `blast` is [from stop, crates taken besides the TNT].
 * A lit TNT is always the top crate. */
const TNT_FUSE = { t: 4.0, lightAt: 0.72, dwell: 0.2, blast: [[1, 2], [5, 6], [8, 12], [11, Infinity]] };
function blastCount(stop) {
  let n = TNT_FUSE.blast[0][1];
  for (const [from, k] of TNT_FUSE.blast) if (stop >= from) n = k;
  return n;
}
function litTNT() { const it = G.stack.at(-1); return it && it.fuse > 0 ? it : null; }
function say(txt) { G.srNote = { txt, t: G.t }; syncSR(true); } // held 3 s, so a status update cannot cut it
/* popups sit under the TNT: the space above the top crate is the drop line */
function fusePopup(txt, col, size) {
  const n = G.stack.length;
  popup(crateX(Math.max(0, n - 1)), RACK_Y + G.camOff - n * PARCEL_H + 92, txt, col, size);
}
function lightFuse(it) {
  it.fuse = TNT_FUSE.t; it.tip = 0;
  showHint(tr('pop.fuseLit'), '#ff9a7a', TNT_FUSE.t);
  G.hint.fuse = true;
  fusePopup(tr('pop.fuseLit'), '#ff9a7a', 19);
  AUDIO.whoosh(); buzz('fuse');
  say(tr('sr.fuseLit'));
}
/* a crate landed on a lit TNT */
function coverFuse(it, by) {
  it.fuse = 0;
  if (by.type === 'icecream') {
    it.soaked = true;
    fusePopup(tr('pop.soaked'), '#9fe8ff', 19);
    AUDIO.defuse();
    award('fuse');
  } else {
    fusePopup(tr('pop.fuseOut'), '#55edb0', 20);
    AUDIO.insulate();
  }
  buzz('land');
  say(tr('sr.fuseOut'));
}
/* after the pendulum and the falling crates: light, burn, burn out */
function updateFuse(dt) {
  const n = G.stack.length, it = G.stack[n - 1];
  const riding = G.running && !G.over && G.route && G.route.phase === 'ride';
  if (riding && it && it.fuse > 0) {
    const sec = Math.ceil(it.fuse);
    it.fuse -= dt;
    if (it.fuse <= 1e-6) burnout();
    else if (Math.ceil(it.fuse) < sec) AUDIO.click();
  } else if (riding && liveTNT(it) && !steadyFuse() && G.detachCd <= 0 && Math.abs(tiltRatio()) > TNT_FUSE.lightAt) {
    it.tip = (it.tip || 0) + dt;
    if (it.tip >= TNT_FUSE.dwell - 1e-6) lightFuse(it);
  } else if (it) it.tip = 0;
  if (G.hint && G.hint.fuse && !litTNT()) G.hint = null;
}
/* what the bird hits decides what happens (owner, Dec 19): a live TNT on top
 * lights its fuse, with no push, so it can still be covered (a lit one: nothing
 * more; a defused, soaked or cracked one is a dud); ice cream or a frozen
 * clump freezes the bird, which drops off with no push; a fragile crate cracks
 * and the tower rocks; any other crate only rocks the tower. */
function hitBird(b, n, u) {
  b.hit = true;
  const i = Math.min(n - 1, Math.floor(b.level)), it = G.stack[i];
  const x = crateX(i) + 20, y = RACK_Y + G.camOff - (i + 0.5) * PARCEL_H;
  if (liveTNT(it) && i === n - 1) { // one covered just in time only rocks
    AUDIO.squawk();
    if (!(it.fuse > 0)) lightFuse(it);
    return;
  }
  if (it.type === 'icecream' || it.frozen) {
    b.frozen = true;
    AUDIO.freezeSfx(); buzz('perch');
    popup(x, y - 18, tr('pop.frozenBird'), '#9fe8ff', 17);
    burst(x, y, 8, () => spawnP(x + rnd(-10, 10), y + rnd(-8, 8), rnd(-50, 50), rnd(-80, -10), 0.6, rnd(2, 3.5), '#dff6ff', 160, 1, rnd(-4, 4)));
    return;
  }
  const lever = clamp((i + 0.5) / Math.max(1, n), 0.5, 1);
  const kick = Math.min(kickCap(), ROUTE.birdKick * lever *
    (0.10 + G.speed * 0.008) * (1 + Math.min(n, 20) * 0.02) * (1 + INSTAB.kick * u)) * b.dir;
  const room = clamp((0.24 - Math.abs(G.angle)) / 0.12, 0.25, 1);
  G.omega += kick * room;
  AUDIO.land(0.1); AUDIO.squawk(); buzz('bird');
  burst(x, y, 10, () => spawnP(x + rnd(-10, 10), y + rnd(-10, 10), rnd(-40, 90), rnd(-90, -10), rnd(0.9, 1.5), rnd(3, 5), Math.random() < 0.5 ? '#eef1f4' : '#9aa4b0', 60, 1, rnd(-4, 4)));
  if (it.type === 'fragile') crackCrate(it, crateX(i), y);
}
/* first bird ever: a short lesson while its icon is up, held and remembered
 * like the crate lessons (comes back if cut short) */
function birdHint() {
  const b = G.bird;
  if (!b || b.crossed) return;
  if (G.hint) return; // never cuts a lesson on screen
  if (b.perch && !SEEN.has('birdperch')) {
    showHint(tr('hint.birdPerch'), '#cfe3f5', 2.4);
    G.hint.teach = 'birdperch';
  } else if (liveTNT(birdTarget(b)) && !SEEN.has('birdtnt')) { // the dangerous case teaches its own way out
        showHint(tr('hint.birdTnt'), '#ff8a7a', 2.4);
    G.hint.teach = 'birdtnt';
  } else if (!SEEN.has('bird')) {
    showHint(tr('hint.bird'), '#cfe3f5', 2.4);
    G.hint.teach = 'bird';
  } else return;
  AUDIO.pop();
}
/* the angle at which crate `it` on top falls off the tower */
/* a taller tower is less stable (owner, Dec 17): past INSTAB.from crates the
 * pull toward the lean grows, the self-righting spring weakens, sloppy
 * placement tips it more and road bumps hit harder, reaching full effect
 * at INSTAB.full crates. u = 0 below, 1 at the top. */
const INSTAB = { from: 6, full: 25, torque: 3.2, spring: 0.85, bias: 2.5, kick: 2.2 };
function instability(n) { return clamp((n - INSTAB.from) / (INSTAB.full - INSTAB.from), 0, 1); }
/* where sloppy stacking moves the tower's resting lean (rad), from the mean
 * offset of the top 4 crates; capped at a quarter turn so sin() keeps rising */
function placementTilt(mean, n) {
  const t = clamp(mean / 30, -1, 1) * 0.60 * (0.5 + 0.5 * Math.min(n, 8) / 8) * (1 + INSTAB.bias * instability(n));
  return clamp(t, -Math.PI / 2, Math.PI / 2);
}
/* self-righting spring: strong centre, weak brink plateau (never stiffer
 * than the centre), none past the threshold */
function springK(a, n, lean) {
  const kc = 2.3 * (1 - 0.3 * Math.min(n, 12) / 12) * (1 - INSTAB.spring * instability(n)) * (1 - 0.7 * Math.abs(lean));
  return a < 0.27 ? kc : a < 0.30 ? Math.min(0.45, kc) : 0;
}
function fallAngle(it) {
  return TERRAIN.fallAngle(it && it.type, THFALL);
}

const G = {
  running: false, over: false, overReason: '',
  angle: 0, omega: 0, leanIn: 0,
  speed: 6, speedOverride: null, dist: 0,
  scoreF: 0, bonus: 0, best: 0, combo: 0, stackCount: 0,
  swingPhase: 0, parcel: null, droneX: 0, droneT: 0, incoming: 0, reload: 0,
  hold: null, preview: null,
  leanHold: null,          // lean(v) hook: held lean until lean(0) clears it
  dropBuf: 0,              // s a recent tap waits for the next parcel/phase (input buffer)
  leanKeep: 0,             // s the released lean holds before decaying (lean then tap)
  paused: false,           // settings / help overlay pauses the simulation
  failReason: '',          // last delivery failure cause, shown on game over
  hintDefuse: false, hintFreeze: false, lastPop: '',
  feed: null, hint: null,  // HUD banner slots (race feed / teach hints)
  lesson: { state: 'off', on: false, t: 0, from: 0, angle: 0 }, // lean lesson: off -> right -> left -> done | timeout
  input: window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keys', // last real input: 'touch' | 'mouse' | 'keys'
  stack: [],             // {type,value,offset,frozen,squash,bob}
  debris: [],            // falling parcels
  camOff: 0, shakeT: 0, shakeMag: 0,
  freezeClumps: 0, detachCd: 0,
  bumpKick: 0,
  bird: null,              // the bird crossing now (loop P4): { tc, level, dir, hit, crossed, frozen, perch, perched }
  noHoles: false,          // automation hook: a calm road, no potholes and no birds (tests)
  noSlopes: false,         // automation hook: a flat road (tests)
  slope: 0,                // rad, smoothed slope under the trailer (loop P5): > 0 climbing
  settings: SETTINGS,      // renderer reads motion/shake preferences from here
  hudTop: 14,              // design px where the top HUD starts (updated by resize)
  view: { VW: 390, VH: 844, S: 1, DPR: 1 }, // live design viewport for the renderer
  fallAngle: THFALL,
  danger: 0,               // |angle| / fallAngle(top): presentation only, never feeds physics
  balloonPush: 0,          // 0..1 the balloons' pull back near a fall (presentation, from updateDanger)
  balloonTrio: false,      // three balloon crates in a row: the big lift (stepBalance, render3d)
  dangerArmed: true,       // one warning tick per approach to the brink
  perfectRadius, goodRadius: GOOD_ACC * PARCEL_W / 2, supportRadius: PARCEL_W * 0.55, supportTol: PARCEL_W * 0.55,
  t: 0, fps: 60, milestone: 500,
  // v2: spectacle + escalation
  depth: 0, intensity: 0, zoomPunch: 0, drift: 0,
  flashT: 0, flashCol: '#fff7d0', passFlash: 0, ringPulse: 0, scorePulse: 0,
  rival: null,
  route: null,           // stops: see ROUTE / newLeg()
};

/* ---------- particles (pooled) ---------- */
const POOL = [];
for (let i = 0; i < 380; i++) POOL.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, life: 0, max: 1, size: 3, col: '#fff', grav: 0, shape: 0, z: 26 });
let poolIdx = 0;
function spawnP(x, y, vx, vy, life, size, col, grav, shape, vr, raw, z) {
  const p = POOL[poolIdx]; poolIdx = (poolIdx + 1) % POOL.length;
  p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life;
  p.size = size; p.col = col; p.grav = grav || 0; p.shape = shape || 0; p.r = 0; p.vr = vr || 0;
  /* z: world depth for render3d (26 = the rig's front plane; the rival passes its own) */
  p.raw = !!raw; p.z = z === undefined ? 26 : z;
}
function burst(x, y, n, fn, raw) {
  for (let i = 0; i < n; i++) { POOL[poolIdx].raw = !!raw; fn(i); }
}

/* ---------- popups (pooled) ---------- */
const POPS = [];
for (let i = 0; i < 18; i++) POPS.push({ on: false, x: 0, y: 0, txt: '', col: '#fff', life: 0, max: 1, size: 20, z: 24 });
let popIdx = 0;
let POP_HIDE = false;   // popups made while set keep their text but are not drawn
function popup(x, y, txt, col, size, raw, z, meta) {
  const p = POPS[popIdx]; popIdx = (popIdx + 1) % POPS.length;
  p.hide = POP_HIDE;
  p.on = true; p.x = x; p.y = y; p.txt = txt; p.col = col; p.life = 0.9; p.max = 0.9; p.size = size || 20;
  p.raw = !!raw; p.z = z === undefined ? 24 : z;
  p.tag = meta && meta.tag || '';
  p.n = meta && meta.n;
  p.protect = !!(meta && meta.protect);
  G.lastPop = txt;
}
/* loss cues share one slot above the tower: a missed crate and a lost top
 * crate fire in the same breath, and two stacked labels block the trailer */
function failPopup(x, y, txt, col, size, protect) {
  for (const p of POPS) if (p.on && p.tag === 'fail') p.on = false;
  popup(x, y, txt, col, size, false, undefined, { tag: 'fail', protect: !!protect });
}

/* Race and tutorial messages share the space below the bike. */
function showFeed(txt, col, dur, kind) {
  G.feed = { txt, col, t: dur || 2.4, max: dur || 2.4, kind: kind || '', highlight: !!kind };
  G.lastPop = txt;
}
function showHint(txt, col, dur) {
  G.hint = { txt, col, t: dur || 3.4, max: dur || 3.4 };
  G.lastPop = txt;
}

/* cached HUD strings */
const hud = { score: -1, scoreTxt: '0', speed: -1, speedTxt: '', stack: -1, stackTxt: '', signTxt: '', signKey: -3, signW: -1 };

/* ============================ background =========================== */
const clouds = [];
for (let i = 0; i < 9; i++) clouds.push({ x: Math.random() * 900, y: 60 + Math.random() * 260, s: 0.55 + Math.random() * 0.9, sp: 4 + Math.random() * 7 });
const birds = [];
for (let i = 0; i < 3; i++) birds.push({ t: Math.random() * 10, on: false, x: 0, y: 0, vx: 0 });
let birdTimer = 4;

/* deterministic city scenery */
const FAR_B = [];  // hazy silhouette layer — G8 short backdrop blocks
for (let i = 0; i < 11; i++) FAR_B.push({ x: i * 230 + (i * 67) % 60, w: 58 + (i * 53) % 52, h: 42 + (i * 47) % 58 });
const FAR_SPAN = 2530;
const MID_B = [];  // main colorful skyline — G8 short blocks, not towers
for (let i = 0; i < 10; i++) MID_B.push({
  x: i * 205 + (i * 137) % 70,
  w: 64 + (i * 61) % 56,
  h: 48 + (i * 37) % 52,
  tone: (i * 31) % 4,
  roof: (i * 7) % 3,
  sign: i % 3 === 0,
});
const MID_SPAN = 2050;
const MID_TONES = ['#ff6b4a', '#ffb82e', '#3ec8d4', '#b894ff'];
/* darker sides vs face — G3 block silhouette punch against neutral ground */
const MID_TONES_D = ['#c03820', '#c0780c', '#1a8a94', '#6e48c0'];
const CARS = [];   // elevated highway traffic
for (let i = 0; i < 9; i++) CARS.push({ x: i * 260 + (i * 67) % 120, dir: i % 2 ? 1 : -1, sp: 40 + (i * 37) % 60, col: ['#ff3d3d', '#3a9ef0', '#ffc01e', '#5ed650', '#e8ecf2'][(i * 13) % 5], truck: i % 4 === 0 });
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


/* ============================ merit badges ========================= */
/* Loop 7 (spec "Merit badges"): each one is earned inside one run (no grind)
 * and teaches a rule. Three have bronze/silver/gold tiers. Earned tiers are
 * kept in localStorage like the best score; a seal shows only when a badge
 * (or a higher tier) is new for the player, and the end screen lists all
 * eleven, earned and locked, with the rule as the goal. */
const BADGES = [
  { id: 'steady', name: 'STEADY HAND', rule: n => tr('badge.steady.rule', { n }), tiers: [5, 10, 20] },
  { id: 'flawless', name: 'FLAWLESS', rule: () => tr('badge.flawless.rule') },
  { id: 'happy', name: 'HAPPY CUSTOMER', rule: () => tr('badge.happy.rule') },
  { id: 'bomb', name: 'BOMB SQUAD', rule: () => tr('badge.bomb.rule') },
  { id: 'fuse', name: 'ICE ON THE FUSE', rule: () => tr('badge.fuse.rule') },
  { id: 'glass', name: 'GLASSMAN', rule: () => tr('badge.glass.rule') },
  { id: 'feather', name: 'LIGHT AS A FEATHER', rule: () => tr('badge.feather.rule') },
  { id: 'double', name: 'DOUBLE DOWN', rule: () => tr('badge.double.rule') },
  { id: 'sky', name: 'SKYSCRAPER', rule: n => tr('badge.sky.rule', { n }), tiers: [15, 25, 35] },
  { id: 'route', name: 'LONG ROUTE', rule: n => tr('badge.route.rule', { n }), tiers: [5, 10, 15] },
  { id: 'nohands', name: 'NO HANDS', rule: () => tr('badge.nohands.rule') },
];
function badgeName(b) { return tr('badge.' + b.id + '.name'); }
function tierName(i) { return tr(['tier.bronze', 'tier.silver', 'tier.gold'][i]); }
const BADGE = { flawlessMin: 6, noHandsMin: 10, happyStreak: 3, glass: 5, feather: 3, bomb: 1, fuse: 1, carries: 2, leanDead: 0.05, toastT: 2.2 };
const TIER_NAMES = ['BRONZE', 'SILVER', 'GOLD']; // English fallback; live labels use tierName()
/* earned: id -> tier reached (1..3; 1 for badges without tiers) */
let EARNED = {};
function loadBadges() {
  let o = null;
  try { o = JSON.parse(localStorage.getItem(STORE.badges) || '{}'); } catch (e) { o = null; }
  EARNED = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return;
  // keep only known badges at a whole tier the badge has (junk is dropped)
  for (const b of BADGES) {
    const v = Math.floor(Number(o[b.id]));
    if (v >= 1) EARNED[b.id] = Math.min(v, b.tiers ? b.tiers.length : 1);
  }
}
function saveBadges() {
  try { localStorage.setItem(STORE.badges, JSON.stringify(EARNED)); } catch (e) { /* private mode */ }
}
function badgeDef(id) { return BADGES.find(b => b.id === id); }
/* the tier a value reaches for a tiered badge (0 = none yet) */
function tierFor(b, v) { let t = 0; for (let i = 0; i < b.tiers.length; i++) if (v >= b.tiers[i]) t = i + 1; return t; }
/* award badge `id` at `tier` (1 for untiered) in this run; a seal only if new for the player */
function award(id, tier) {
  tier = tier || 1;
  const run = G.badgeRun;
  if (!run || (run.got[id] || 0) >= tier) return false;
  run.got[id] = tier;
  const b = badgeDef(id);
  if ((EARNED[id] || 0) >= tier) return false; // already had it: no toast, still counts this run
  EARNED[id] = tier; saveBadges();
  const name = badgeName(b);
  const tierTxt = b.tiers ? tierName(tier - 1) : '';
  const label = b.tiers ? name + ' · ' + tierTxt : name;
  run.toasts.push({ txt: label, name, tierTxt, tier: b.tiers ? tier : 0, id: id });
  if (!G.badgeToast) nextBadgeToast();
  return true;
}
function nextBadgeToast() {
  const run = G.badgeRun;
  const n = run && run.toasts.shift();
  G.badgeToast = n ? { txt: n.txt, name: n.name, tierTxt: n.tierTxt, tier: n.tier, id: n.id, t: BADGE.toastT, max: BADGE.toastT } : null;
  if (n) { AUDIO.badge(); buzz('badge'); }
}
/* per-tower facts the badges read; a new tower starts them over */
function resetTowerBadges() { G.towerBadge = { lost: 0, cracked: 0, fragCracked: 0, defused: 0 }; }
/* at delivery: everything judged on the tower as it is handed over */
function badgesOnDelivery(met) {
  const st = G.stack, r = G.route, tb = G.towerBadge || { lost: 0, cracked: 0, fragCracked: 0 };
  const cnt = f => st.reduce((a, it) => a + (f(it) ? 1 : 0), 0);
  if (st.length >= BADGE.flawlessMin && tb.lost === 0 && tb.cracked === 0 && cnt(it => it.cracked) === 0) award('flawless');
  if (met && r.metStreak >= BADGE.happyStreak) award('happy');
  if (cnt(it => it.type === 'explosive' && !it.cracked) >= BADGE.bomb) award('bomb');
  if (cnt(it => it.type === 'fragile') >= BADGE.glass && cnt(it => it.type === 'fragile' && it.cracked) === 0 && !tb.fragCracked) award('glass');
  if (cnt(it => it.type === 'balloon') >= BADGE.feather) award('feather');
  if (r.carry >= BADGE.carries) award('double');
  const sky = badgeDef('sky'), t = tierFor(sky, st.length);
  if (t) award('sky', t);
  if (!G.legLeaned && st.length >= BADGE.noHandsMin) award('nohands');
}
function badgesOnStop(stop) {
  const b = badgeDef('route'), t = tierFor(b, stop);
  if (t) award('route', t);
}
function badgesOnPerfect(run) {
  const b = badgeDef('steady'), t = tierFor(b, run);
  if (t) award('steady', t);
}
/* the end-screen list: earned this run, earned before, then locked goals */
function badgeListHTML() {
  const got = (G.badgeRun && G.badgeRun.got) || {};
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const rows = BADGES.map(b => {
    const have = EARNED[b.id] || 0, now = got[b.id] || 0;
    const nextN = b.tiers ? b.tiers[Math.min(have, b.tiers.length - 1)] : 0;
    const shown = now || have; // this run's tier on a run row, the best one otherwise
    const tierTxt = b.tiers && shown ? ' · ' + tierName(shown - 1) : '';
    const rule = b.tiers ? (have >= b.tiers.length ? b.rule(b.tiers[b.tiers.length - 1]) : tr('badge.next', { rule: b.rule(nextN) })) : b.rule();
    const cls = now ? 'badge run' : have ? 'badge got' : 'badge locked';
    const mark = now ? '★' : have ? '✓' : '○';
    return '<div class="' + cls + '"><span class="seal">' + mark + '</span><span class="bname">' + esc(badgeName(b) + tierTxt) +
      '</span><span class="brule">' + esc(rule) + '</span></div>';
  });
  const n = BADGES.filter(b => EARNED[b.id]).length;
  return '<div class="bhead">' + tr('badge.head', { n, total: BADGES.length }) + '</div>' + rows.join('');
}

/* ============================ run control ========================== */
const RIVAL_NAMES = ['KOSTEY', 'MAYA', 'BRUNO', 'ZAZA', 'OTTO', 'LU'];
function resetRun() {
  G.running = true; G.over = false; G.overReason = ''; G.overText = null; G.failReason = '';
  G.angle = 0; G.omega = 0; G.leanIn = 0; G.dropBuf = 0; G.leanKeep = 0; G.paused = false;
  G.speed = ROUTE.speedBase * ROUTE.rampStart; G.speedOverride = null; G.dist = 0; G.rampP = 0; G.closeOut = 0;
  G.scoreF = 0; G.bonus = 0; G.combo = 0;
  G.swingPhase = rnd(0, TAU); G.parcel = null; G.reload = 0.2; G.incoming = 1;
  G.route = null;
  G.hold = nextParcel(); G.preview = nextParcel();
  G.stack = [{ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }];
  G.debris.length = 0; G.camOff = 0; G.shakeT = 0; G.freezeClumps = 0; G.detachCd = 0;
  G.bumpKick = 0; G.bird = null; G.slope = 0;
  G.danger = 0; G.dangerArmed = true;
  AUDIO.creak(0, false); AUDIO.muffle(0, false);
  G.milestone = 500; G.refuseLeft = REFUSE_MAX; physAcc = 0;
  G.route = { stop: 0, rep: ROUTE.rep, legLen: 0, legLeft: 0, customer: '', phase: 'ride', t: 0,
    countI: 0, sum: 0, total: 0, failed: false, delivered: 0, carry: 0, carried: 0,
    request: null, requestsMet: 0, metStreak: 0, lastMet: false, reqPulse: 0, lastTower: 0, holes: [], passed: [], birds: [], prof: [],
    level: null, nextLevel: null, bridge: null, card: false };
  G.badgeRun = { got: {}, toasts: [] }; G.badgeToast = null; G.perfRun = 0; G.safeHigh = false;
  resetTowerBadges();
  newLeg();
  G.leanHold = null; G.hintDefuse = false; G.hintFreeze = false; G.lastPop = '';
  G.feed = null; G.hint = null; G.mood = null;
  G.lesson = { state: 'off', on: false, t: 0, from: 0, angle: 0 }; G.srNote = null;
  G.depth = 0; G.intensity = 0.35; G.zoomPunch = 0; G.drift = 0;
  G.flashT = 0; G.passFlash = 0; G.ringPulse = 0; G.scorePulse = 0;
  resetRival();
  for (const p of POOL) p.on = false;
  for (const p of POPS) p.on = false;
  hud.score = hud.speed = hud.stack = -1; hud.signKey = -3;
}
/* the rival race is per stop: a new rival tower starts with each new tower */
function resetRival() {
  G.rival = {
    name: RIVAL_NAMES[(Math.random() * RIVAL_NAMES.length) | 0],
    count: 3, timer: 2.4, bias: 0, biasTarget: rnd(-1.5, 0.6), biasT: 6,
    adding: false, addAnim: 0, passed: false, cashed: false, ph: rnd(0, TAU),
    tenants: [{ ph: 0, col: '#f2b98c' }, { ph: 2.1, col: '#8fd07c' }, { ph: 4.2, col: '#7fc4ff' }],
  };
}
function startRun() {
  if (menuOpen) closeMenu();
  keyLean = 0;
  cancelPointer();
  resetRun();
  hide(overOverlay);
  hide(titleOverlay);
  hide(menuOverlay);
  menuOpen = false;
  G.paused = false;
  document.body.classList.add('playing');
  syncSR(true);
}
function paintOverReason(reason) {
  const parts = String(reason || '').split(' · ');
  const rm = document.getElementById('overReasonMeta');
  if (parts.length >= 4) {
    overReason.textContent = parts[2];
    if (rm) rm.textContent = [parts[0], parts[1], parts[3]].join(' · ');
  } else {
    overReason.textContent = reason;
    if (rm) rm.textContent = '';
  }
}
function gameOver(reason) {
  if (G.over) return;
  G.over = true; G.running = false; G.overReason = reason; G.rampP = 0; G.paused = false;
  document.body.classList.remove('playing');
  if (menuOverlay) hide(menuOverlay);
  menuOpen = false;
  G.overAt = performance.now(); // taps right after the loss must not skip the score screen
  const score = Math.floor(G.scoreF + G.bonus);
  const prevBest = G.best;
  G.best = Math.max(prevBest, score);
  try { localStorage.setItem(STORE.best, String(G.best)); } catch (e) { /* private mode */ }
  AUDIO.creak(0, false); AUDIO.muffle(0, false);
  G.danger = 0; G.dangerArmed = true;
  AUDIO.gameover(); buzz('gameover');
  /* one cause line, one meta line — the four-clause run-on wrapped to two
   * centered lines exactly when the player needs to read what killed the run */
  paintOverReason(reason);
  const nb = document.getElementById('overNewBest');
  if (nb) {
    nb.hidden = !(score > 0 && score >= prevBest); // a tie with BEST counts as a best
    nb.textContent = tr('over.newBest');
  }
  overScore.textContent = String(score);
  overBest.textContent = tr('over.best', { best: G.best, stop: G.route ? G.route.stop : 1, dist: Math.floor(G.dist) });
  const ob = document.getElementById('overBadges');
  if (ob) ob.innerHTML = badgeListHTML();
  overOverlay.classList.remove('hidden');
}
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }

/* ============================ parcels ============================== */
/* the crate queue (owner, Dec 29): each stop plans its crates instead of
 * rolling every one. The goal's crates (exactly what it needs: two spares made
 * the asks too easy for the balance gate) come in the first QUEUE.goalBy of the stop (the plan's length comes from your pace on the last stop). One or two combo runs (three balloons, ice cream
 * on ice cream, ice cream next to a TNT or a fragile crate) come at random
 * moments, back to back or split by one other crate that you can refuse, so
 * the next-crate preview lets you set the bonus up. The rest come from a
 * shuffled bag of the stop's mix, never two TNT in a row. One crate short of
 * the goal, you get that crate as the last one before the stop. */
const QUEUE = { spare: 0, goalBy: 0.6, bag: 10, runFrom: 0.12, runTo: 0.92, splitP: 0.4, runs2P: 0.5, gap0: 2.6, lastBy: 1.9, slow: 1.25, nbFrom: 0.15, nbTo: 0.7 };
// w: how often a run of this kind is picked (balloons the likeliest); nb: a neighbour run (loop M5): one per stop on top of the others, never split
const ORDER_Q = { iceLate: 2, lateFrom: 0.45, lateTo: 0.75, pairP: 0.5 };
const COMBOS = {
  balloons: { w: 2, seq: ['balloon', 'balloon', 'balloon'], ok: q => typeOn('balloon') && q !== 'noBalloon' && q !== 'balloonPair' },
  fuse:     { w: 1, seq: ['icecream', 'icecream'], ok: () => typeOn('icecream') },
  defuse:   { w: 1, seq: ['explosive', 'icecream'], ok: q => typeOn('explosive') && typeOn('icecream') && q !== 'noTNT' },
  insulate: { w: 1, seq: ['fragile', 'icecream'], ok: () => typeOn('fragile') && typeOn('icecream') },
  cradle:   { w: 1, nb: true, seq: ['balloon', 'fragile', 'balloon'], ok: q => typeOn('balloon') && typeOn('fragile') && q !== 'noBalloon' },
  steady:   { w: 1, nb: true, seq: ['balloon', 'explosive'], ok: q => typeOn('balloon') && typeOn('explosive') && q !== 'noBalloon' && q !== 'noTNT' },
  fragile3: { w: 1, nb: true, seq: ['fragile', 'fragile', 'fragile'], ok: () => typeOn('fragile') },
  tnt3:     { w: 1, nb: true, seq: ['explosive', 'explosive', 'explosive'], ok: q => typeOn('explosive') && q !== 'noTNT' },
};
function pickCombo(pool) {
  const sum = pool.reduce((a, k) => a + (COMBOS[k].w || 1), 0);
  let x = Math.random() * sum;
  for (const k of pool) { x -= COMBOS[k].w || 1; if (x < 0) return k; }
  return pool[pool.length - 1];
}
function stopMix() {
  const mix = LEVELS[G.route?.level]?.mix;
  const out = {};
  for (const k of mix ? Object.keys(mix) : TYPE_KEYS) out[k] = mix ? mix[k] : typeWeight(k);
  return out;
}
function typeOn(k) { return (stopMix()[k] || 0) > 0; }
/* the type the stop's goal counts, and how many more it needs */
function goalType(req) {
  return !req ? null : req.kind === 'icecream' ? 'icecream' : req.kind === 'fragile' ? 'fragile' : req.kind === 'tnt' ? 'explosive' : null;
}
function goalMissing() {
  const r = G.route, t = goalType(r && r.request);
  if (!t) return 0;
  const st = requestStatus(r.request);
  const coming = ['parcel', 'hold', 'preview'].reduce((a, k) => a + (G[k] && G[k].type === t ? 1 : 0), 0);
  return Math.max(0, st.need - st.have - coming);
}
/* a shuffled bag that holds the stop's mix, refilled when empty */
function bagDraw(r, not) {
  for (let tries = 0; tries < 3; tries++) {
    if (!r.bag || !r.bag.length) {
      const mix = stopMix(), keys = Object.keys(mix).filter(k => mix[k] > 0);
      const sum = keys.reduce((a, k) => a + mix[k], 0) || 1;
      const want = keys.map(k => ({ k, n: QUEUE.bag * mix[k] / sum }));
      const bag = [];
      for (const w of want) for (let i = 0; i < Math.floor(w.n); i++) bag.push(w.k);
      want.sort((a, b) => (b.n % 1) - (a.n % 1));
      for (let i = 0; bag.length < QUEUE.bag && i < want.length; i++) bag.push(want[i].k);
      for (let i = bag.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [bag[i], bag[j]] = [bag[j], bag[i]]; }
      r.bag = bag;
    }
    const i = r.bag.findIndex(k => !not || !not.includes(k));
    if (i >= 0) return r.bag.splice(i, 1)[0];
    r.bag = null; // only forbidden types left: start a fresh bag
  }
  return 'standard';
}
/* the stop's plan: slot i is the i-th crate handed out on this stop (null:
 * from the bag when its turn comes). Built when the stop's goal is known. */
function planQueue(r) {
  // the player's pace: crates handed out per second of riding on the last stop
  if (r.rideT > 10 && r.handed > 2) G.qGap = lerp(G.qGap || QUEUE.gap0, r.rideT / r.handed, G.qGap ? 0.5 : 1);
  r.rideT = 0; r.handed = 0;
  // towers grow, so crates come slower late in a stop: plan for a slower pace
  const gap = (G.qGap || QUEUE.gap0) * QUEUE.slow;
  const L = Math.max(8, Math.ceil(legRideTime(r.legLen, 0) / gap));
  const plan = new Array(L).fill(null), run = new Array(L).fill(false);
  r.bag = null;
  const q = r.request && r.request.kind;
  const kinds = Object.keys(COMBOS).filter(k => COMBOS[k].ok(q) && !COMBOS[k].nb);
  // a neighbour run never brings the goal's own type: it would meet the ask for free
  const nbKinds = Object.keys(COMBOS).filter(k => COMBOS[k].ok(q) && COMBOS[k].nb && !COMBOS[k].seq.includes(goalType(r.request)));
  // a run of `seq` somewhere in [from, to) of the stop, on empty slots, never touching another run
  const place = (seq, from, to) => {
    const lo = Math.floor(L * from), hi = Math.floor(L * to) - seq.length;
    for (let tries = 0; tries < 30 && hi >= lo; tries++) {
      const s0 = lo + ((Math.random() * (hi - lo + 1)) | 0);
      let free = true;
      for (let i = s0 - 1; i <= s0 + seq.length; i++) if (i >= 0 && i < L && run[i]) free = false;
      for (let i = s0; i < s0 + seq.length; i++) if (plan[i] !== null) free = false;
      if (!free) continue;
      seq.forEach((t, i) => { plan[s0 + i] = t; run[s0 + i] = true; });
      return true;
    }
    return false;
  };
  // an order ask (loop M6) is the stop's goal, so its crates are planned first:
  // it gets the crates it reads, never already in order:
  // ice cream late in the stop (stopping on one is yours to time), two balloons
  // split by one crate (toss or hold it), a fragile with a TNT right after it
  if (q === 'iceTop' && typeOn('icecream')) {
    const free = [];
    for (let i = Math.floor(L * ORDER_Q.lateFrom); i < Math.min(L, Math.ceil(L * ORDER_Q.lateTo)); i++) if (plan[i] === null && !run[i]) free.push(i);
    for (let k = 0; k < ORDER_Q.iceLate && free.length; k++) plan[free.splice((Math.random() * free.length) | 0, 1)[0]] = 'icecream';
  } else if (q === 'balloonPair' && typeOn('balloon') && Math.random() < ORDER_Q.pairP) { // not every stop: pairing them is the skill
    const seq = ['balloon', bagDraw(r, ['balloon']), 'balloon'];
    place(seq, QUEUE.nbFrom, QUEUE.nbTo) || place(seq, QUEUE.runFrom, QUEUE.runTo);
  } else if (q === 'fragileUnderTnt' && typeOn('fragile') && typeOn('explosive')) {
    place(['fragile', 'explosive'], QUEUE.nbFrom, QUEUE.nbTo) || place(['fragile', 'explosive'], QUEUE.runFrom, QUEUE.runTo);
  }
  const nRuns = kinds.length ? 1 + (Math.random() < QUEUE.runs2P ? 1 : 0) : 0;
  let last = null;
  for (let n = 0; n < nRuns; n++) {
    let pool = kinds.filter(k => k !== last);
    if (!pool.length) pool = kinds;
    const kind = pickCombo(pool); last = kind;
    const seq = COMBOS[kind].seq.slice();
    if (Math.random() < QUEUE.splitP) { // split by one crate you refuse (or stack, and lose the combo)
      const at = 1 + ((Math.random() * (seq.length - 1)) | 0);
      seq.splice(at, 0, bagDraw(r, [...new Set(seq), q === 'noBalloon' ? 'balloon' : null, q === 'noTNT' ? 'explosive' : null].filter(Boolean)));
    }
    place(seq, QUEUE.runFrom, QUEUE.runTo);
  }
  const gt = goalType(r.request);
  if (gt && typeOn(gt)) {
    const by = Math.max(1, Math.floor(L * QUEUE.goalBy));
    const st = requestStatus(r.request);
    let want = Math.max(0, st.need - st.have) + QUEUE.spare;
    for (let i = 0; i < by; i++) if (plan[i] === gt) want--;
    const open = [], later = [];
    for (let i = 0; i < L; i++) if (plan[i] === null) (i < by ? open : later).push(i);
    for (let i = open.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [open[i], open[j]] = [open[j], open[i]]; }
    open.push(...later); // a short stop full of combos: the rest as early as it fits
    for (let i = 0; i < want && i < open.length; i++) plan[open[i]] = gt;
  }
  // then one neighbour run (loop M5), whole, on the slots left, where a stop's
  // crates are still coming (a run late in the plan often never comes)
  const nbN = nbKinds.length ? 1 : 0;
  for (let n = 0, prev = null; n < nbN; n++) {
    let pool = nbKinds.filter(k => k !== prev);
    if (!pool.length) pool = nbKinds;
    const kind = pickCombo(pool); prev = kind;
    place(COMBOS[kind].seq.slice(), QUEUE.nbFrom, QUEUE.nbTo);
  }
  r.plan = plan; r.planRun = run; r.qi = 0; r.qLast = null;
}
function rideLeft() {
  const r = G.route;
  return r && r.phase === 'ride' ? r.legLeft / Math.max(4, G.speed || 0) : 0;
}
function queueType() {
  const r = G.route;
  if (!r || !r.plan) return pickType();
  const i = r.qi++;
  let t = i < r.plan.length ? r.plan[i] : null;
  const inRun = i < r.plan.length && r.planRun[i];
  // one crate short of the goal: the last crate before the stop is that one
  // (owner, Dec 29). Only one: filling a bigger gap made ice cream asks free.
  const gt = goalType(r.request);
  if (gt && typeOn(gt) && goalMissing() === 1 && rideLeft() < QUEUE.lastBy * (G.qGap || QUEUE.gap0)) t = gt;
  // the goal's crates come from the plan, so the bag skips them on a goal stop
  const not = [gt && typeOn(gt) ? gt : null, r.qLast === 'explosive' ? 'explosive' : null].filter(Boolean);
  if (!t) t = bagDraw(r, not.length ? not : null);
  else if (t === 'explosive' && r.qLast === 'explosive' && !inRun) t = bagDraw(r, ['explosive', ...not]);
  r.qLast = t;
  return t;
}
function nextParcel() {
  const type = queueType();
  return { type, value: TYPES[type].value };
}
function defuseReady() {
  return !!(G.stack.at(-1)?.frozen && G.parcel?.type === 'explosive' && G.incoming <= 0);
}
const GAUGE = { x: 14, y: 252, w: 20, h: 300 }; // route gauge (PASS! chip sits 24 px above it)
function droneBaseY() {
  const top = RACK_Y - G.stack.length * PARCEL_H + G.camOff;
  return clamp(top - 300, 178, 620);
}
function clawX() {
  const amp = 82 * (0.72 + clamp((G.speed - 6) / 10, 0, 1) * 0.35);
  return VW / 2 + Math.sin(G.swingPhase) * amp;
}
function clawVX() {
  const amp = 82 * (0.72 + clamp((G.speed - 6) / 10, 0, 1) * 0.35);
  return Math.cos(G.swingPhase) * amp * (2.2 + G.speed * 0.08);
}

function canDropNow() {
  return !!(G.running && !G.over && G.route && G.route.phase === 'ride' &&
    (G.closeOut || 0) <= 0.25 && G.parcel && G.incoming <= 0);
}
function fireDrop() {
  const x = clawX(), y = droneBaseY() + 96;
  G.debris.push({
    // falls straight down: it lands under the point of release (spin is cosmetic)
    x, y, releaseY: y, vx: 0, vy: 40, rot: -Math.sin(G.swingPhase) * 0.12, vr: clawVX() * 0.001,
    type: G.parcel.type, value: G.parcel.value, kind: 'falling', frozen: false,
  });
  G.parcel = null;
  G.reload = 0.45;
  AUDIO.click(); AUDIO.whoosh();
  buzz('drop');
  return true;
}
function drop() {
  if (!G.running || G.over) return false;
  if (canDropNow()) return fireDrop();
  // a press during the handout/reload/close-out is remembered briefly instead of eaten
  if (G.route && G.route.phase === 'ride') {
    const wait = Math.max(0.16, (G.closeOut || 0) > 0.25 ? (G.closeOut || 0) - 0.25 + 0.02 : 0);
    G.dropBuf = Math.max(G.dropBuf, wait);
  }
  return false;
}

/* refuse: a swipe down throws the claw's crate away, 3 per leg (base fix 3) */
const REFUSE_MAX = 3;
function refuse() {
  if (G.route && G.route.phase !== 'ride') return false; // tosses are for the ride
  if (!G.running || G.over) return false;
  if (!G.parcel || G.incoming > 0) return false;
  const free = freeToss(G.parcel.type);
  if (G.refuseLeft <= 0 && !free) {
    popup(clawX(), droneBaseY() + 40, tr('pop.noToss'), '#ffb3ac', 17);
    AUDIO.click(); buzz('miss');
    return false;
  }
  if (!free) G.refuseLeft--;
  const x = clawX(), side = x < VW / 2 ? -1 : 1;
  G.debris.push({
    x, y: droneBaseY() + 96, vx: side * 620, vy: -260, rot: 0, vr: side * 7,
    type: G.parcel.type, value: G.parcel.value, kind: 'lost', tossed: true, frozen: false,
  });
  popup(x, droneBaseY() + 40, free ? tr('pop.tossFree') : G.refuseLeft > 0 ? tr('pop.tossLeft', { n: G.refuseLeft }) : tr('pop.tossLast'), '#cfe3ff', 18);
  G.parcel = null;
  G.reload = 0.45;
  AUDIO.whoosh();
  return true;
}

/* ============================ route (stops) ========================
 * The run is a route of stops (spec: destination loop). Each leg the player
 * stacks as before; on arrival the bike brakes, the crates are counted
 * bottom to top and the delivery is scored. A failed delivery costs one of
 * 3 reputation points; with none left the run ends. */
const ROUTE = {
  firstLeg: 300, legStep: 50,   // metres: first leg, then +50 per stop ...
  legMaxT: 60,                   // ... capped at about 60 s of riding (owner's call, Dec 17) ...
  legMaxFrom: 5, legMaxStep: 3, legMaxCap: 75, // ... then +3 s per stop after stop 5, up to 75 s (owner's call, Dec 19)
  rampStart: 0.55,               // each leg pulls away at 55% of the stop's top speed ...
  rampEnd: 0.8,                  // ... and reaches 100% at 80% of the leg (smooth), then holds to the brake
  rep: 3,                        // failed deliveries the run survives - 1
  minCrates: 3,                  // fewer on arrival = failed delivery
  brakeT: 1.3,                   // s to stop at the customer
  countStep: 0.3,                // s per crate counted ...
  countMax: 4.0,                 // ... speeding up so the whole count never takes longer than this
  closeT: 2.2,                   // s of the close-up on the smiling rider after a delivery (the total stays on screen)
  closeOut: 0.6,                 // s the camera takes to ease back out; no drop until it is mostly back
  skipAfter: 0.35,               // s into the count or close-up before a tap may skip it
  chooseT: 3.0,                  // s to pick deliver or continue; no tap = deliver
  chooseGrace: 0.25,             // s a fresh choice ignores taps (a late drop tap is not a pick)
  carryStep: 1.5,                // carry multiplier per stop the tower was carried past ...
  carryMax: 2,                   // ... up to 2 stops (×2.25): towers stop getting harder
                                 // past ~12 crates, so an uncapped carry was free points
  speedBase: 6, speedPerStop: 0.7, speedMax: 14,
  bombPerStop: 0.012, bombMax: 0.12,
  holePerStop: 0.05, holeMax: 0.6, // potholes come more often each stop ...
  holeRateMax: 1.2,              // ... but never more than about one every 2 s on average
  holeGap: 1.2,                  // s: minimum spacing between suspension bumps
  holeFirst: 2.0, holeClear: 60, // none in a leg's first 2 s or its last 60 m
  holeBigFrom: 5, holeBigP: 0.2, holeBigStep: 0.04, holeBigMax: 0.4, // big ones from stop 5
  // birds (loop P4): from stop 4 a big grey bird crosses at the tower's top,
  // planned with the holes; one per leg at stops 4-5, two at 6-7, three from 8
  birdFrom: 4, birdLead: 1.5,    // s: shriek + edge icon before it reaches the tower
  birdHoleGap: 0.8,              // s: keep birds clear of suspension bumps
  birdGap: 3.5, birdFirst: 3.5,  // s: one on screen at a time; none in a leg's first seconds
  birdKick: 0.8, birdKickMax: 1.05,
  birdCommit: 0.12,              // s: follows the top almost to the crate, leaving time to cover a TNT
  birdMinCrates: 4,              // a lower tower is not worth a dive: the bird does not come
  // perching birds (owner, Dec 19: "Incluir o que pousa"): from stop 6 some
  // birds land on the top crate for birdPerchT s and weigh on one side
  birdPerchFrom: 6, birdPerchP: 0.35, birdPerchT: 2.0,
  birdPerchTilt: 0.05,           // rad: where its weight moves the tower's resting lean
  // road slopes (loop P5): each leg gets a relief profile when it starts
  slopeFrom: 3,                  // stops 1-2 are flat
  slopeFlat0: 30, slopeClear: 100, // m: flat at the start and over the last stretch
  slopeMinDeg: 2,                // ramps from 2 deg up to slopeMaxDeg(stop)
  slopeMinLen: 25,               // m: shorter ramps (cut at the leg's end) are dropped
  slopePerchMax: 4,              // deg: no bird perches while the bike is on a steeper ramp
  slopeTilt: 0.431,              // x sin(slope): the balance point moves 0.06 rad on 8 deg
  slopeUp: 0.15, slopeDown: 0.10, // speed: -15% up an 8 deg ramp, +10% down it
  slopeLead: 2.0,                // s: the slope icon warns this long before a ramp
  slopeKickCut: 0.75,            // a jolt's cap shrinks by this share on any ramp ...
  slopeKickFull: 1,              // ... of this many degrees or more: every ramp (2 deg and up)
  heightFrom: 5, heightStep: 0.10, heightMax: 1.0, // +10% per crate above 5, up to +100%
};
/* customer requests (spec): each stop asks one simple thing; meeting it is
 * ×1.5 on that delivery. Kinds unlock and numbers grow with the stop. */
const REQUEST = { bonus: 1.5, bonusNo: 2, carryGrow: 0.6, carryMin: 10, iceShare: 0.25, fragileShare: 0.13, iceMin: 4, iceExtra: 1, firstTower: 7, beatBy: 2, cratesGrow: 0.15, cratesMin: 10, cratesMax: 40, intactFirst: 2, intactMax: 6, iceMax: 9, maxCracked: 2 };
/* a "no X" customer pays ×2 (giving up balloons or TNT costs points and
 * balance, so ×1.5 did not pay; ×2.5 until loop 7a shrank the landing combo)
 * and lets you toss every X for free */
const PAYS_DOUBLE = ['noBalloon', 'noTNT', 'maxCrates', 'tnt'];
function reqBonus(req) { return req && PAYS_DOUBLE.includes(req.kind) ? REQUEST.bonusNo : REQUEST.bonus; }
function freeToss(type) {
  const q = G.route && G.route.request;
  return !!q && (q.kind === 'maxCrates' || (q.kind === 'noBalloon' && type === 'balloon') || (q.kind === 'noTNT' && type === 'explosive'));
}
const REQUEST_KINDS = [
  { kind: 'crates', from: 1 }, { kind: 'fragile', from: 2 }, { kind: 'noBalloon', from: 2 },
  { kind: 'icecream', from: 2 }, { kind: 'noTNT', from: 3 }, { kind: 'fewCracks', from: 4 },
  // order asks (loop M6, pattern building): they read the order of the tower, not counts
  { kind: 'iceTop', from: 2 }, { kind: 'balloonPair', from: 2 }, { kind: 'fragileUnderTnt', from: 3 },
];
const ORDER_KINDS = ['iceTop', 'balloonPair', 'fragileUnderTnt'];
/* the asks follow the player (towers depend on skill): base = your last delivered
 * uncarried tower, or the tower you are carrying now if that is taller.
 * A carried tower is a head start, not the target: on a carried leg the ask is the
 * carried crates plus part of a normal tower, so carrying still has to build (loop 7a) */
function askBase() {
  const prevTower = G.route && G.route.lastTower ? G.route.lastTower : REQUEST.firstTower;
  return G.route && G.route.carry > 0 ? G.stack.length + Math.round(REQUEST.carryGrow * prevTower) : prevTower;
}
function cratesAsk() {
  // a carried tower may already be near the cap: then the ask may pass it, so carrying still asks for growth
  const crMax = G.route && G.route.carry > 0 ? Math.max(REQUEST.cratesMax, G.stack.length + REQUEST.carryMin) : REQUEST.cratesMax;
  return clamp(Math.round(askBase() * (1 + REQUEST.cratesGrow)) + REQUEST.beatBy, REQUEST.cratesMin, crMax);
}
function makeRequest(stop, last) {
  // a carried tower may already break a "no X" ask: never draw one that is lost before it starts
  const broken = k => (k === 'noBalloon' || k === 'noTNT' || k === 'fewCracks' || k === 'fragileUnderTnt') && !requestStatus({ kind: k, n: k === 'fewCracks' ? REQUEST.maxCracked : 0 }).met;
  const tier = tierAt(stop);
  let pool = REQUEST_KINDS.filter(k => k.from <= tier && !broken(k.kind));
  if (pool.some(k => k.kind !== last)) pool = pool.filter(k => k.kind !== last); // no repeat, if there is a choice
  const kind = pool[(Math.random() * pool.length) | 0].kind;
  const base = askBase();
  const n = kind === 'crates' ? cratesAsk()
    : kind === 'fragile' ? clamp(Math.round(base * REQUEST.fragileShare), REQUEST.intactFirst, REQUEST.intactMax)
    : kind === 'icecream' ? clamp(Math.round(base * REQUEST.iceShare) + REQUEST.iceExtra, REQUEST.iceMin, REQUEST.iceMax) // ice cream rarely cracks; one more since the queue hands them all (owner, Dec 30)
    : kind === 'fewCracks' ? REQUEST.maxCracked
    : kind === 'iceTop' ? 1 : kind === 'balloonPair' ? 2 : 0;
  return { kind, n };
}
function requestStatus(req) {
  const st = G.stack;
  const cnt = f => st.reduce((a, it) => a + (f(it) ? 1 : 0), 0);
  let have;
  switch (req.kind) {
    case 'crates': have = st.length; break;
    case 'fragile': have = cnt(it => it.type === 'fragile' && !it.cracked); break;
    case 'icecream': have = cnt(it => it.type === 'icecream' && !it.cracked); break;
    case 'noBalloon': have = cnt(it => it.type === 'balloon'); break;
    case 'noTNT': have = cnt(it => it.type === 'explosive'); break;
    case 'maxCrates': have = st.length; break;
    case 'tnt': have = cnt(it => it.type === 'explosive' && !it.cracked); break;
    case 'fewCracks': have = cnt(it => it.cracked); break;
    case 'iceTop': have = st.length && st.at(-1).type === 'icecream' && !st.at(-1).cracked ? 1 : 0; break;
    case 'balloonPair': { // the longest run of balloons side by side, counted up to 2
      let run = 0, best = 0;
      for (const it of st) { run = it.type === 'balloon' ? run + 1 : 0; best = Math.max(best, run); }
      have = Math.min(2, best); break;
    }
    case 'fragileUnderTnt': { // fragile crates with any TNT above them
      let tntAbove = false; have = 0;
      for (let i = st.length - 1; i >= 0; i--) { if (st[i].type === 'explosive') tntAbove = true; else if (st[i].type === 'fragile' && tntAbove) have++; }
      break;
    }
    default: have = 0;
  }
  // "none" kinds are limits: at most n (0 for NO BALLOONS / NO TNT)
  const none = req.kind === 'noBalloon' || req.kind === 'noTNT' || req.kind === 'fewCracks' || req.kind === 'maxCrates' || req.kind === 'fragileUnderTnt';
  return { have, need: req.n, met: none ? have <= req.n : have >= req.n, none };
}
function requestLabel(req) {
  switch (req.kind) {
    case 'crates': return tr('req.crates', { n: req.n });
    case 'fragile': return tr('req.fragile', { n: req.n });
    case 'icecream': return tr('req.icecream', { n: req.n });
    case 'noBalloon': return tr('req.noBalloon');
    case 'noTNT': return tr('req.noTNT');
    case 'fewCracks': return tr('req.fewCracks', { n: req.n });
    case 'maxCrates': return tr('req.maxCrates', { n: req.n });
    case 'tnt': return tr('req.tnt', { n: req.n });
    case 'iceTop': return tr('req.iceTop');
    case 'balloonPair': return tr('req.balloonPair');
    case 'fragileUnderTnt': return tr('req.fragileUnderTnt');
  }
  return '';
}
/* the chip under the sign: what this customer wants and where you stand */
function requestText() {
  const r = G.route;
  if (!r || !r.request) return '';
  const q = requestStatus(r.request), kind = r.request.kind, n = r.request.n;
  if (r.level && kind !== 'crates') { // level asks: shorter words on a narrow phone
    const thin = VW < 360;
    if (kind === 'maxCrates') return (thin ? tr('req.maxShort', { n }) : requestLabel(r.request)) + (q.met ? ' · ✓ ' : ' · ✗ ') + q.have;
    const what = kind === 'tnt' ? (thin ? 'TNT' : requestLabel(r.request)) : (thin ? tr('req.iceShort') : tr('req.ice', { n }));
    return what + ' · ' + (q.met ? '✓' : q.have + '/' + q.need);
  }
  // limits: a broken one shows the count; NO BALLOONS / NO TNT remind you the toss is free;
  // MAX n CRACKED shows the cracks so far after a check (x/y would read as unfinished)
  const prog = ORDER_KINDS.includes(kind) ? (q.met ? '✓' : '✗') // an order ask: right now, yes or no
    : q.none ? (!q.met ? '✗ ' + q.have : q.need > 0 ? '✓ ' + q.have : tr('req.freeToss')) : (q.met ? '✓' : q.have + '/' + q.need);
  return requestLabel(r.request) + ' · ' + prog;
}
function reqMult() { return G.route && G.route.request && requestStatus(G.route.request).met ? reqBonus(G.route.request) : 1; }
/* customer -> [render3d pedestrian id, portrait background] */
const PORTRAITS = {
  'ANA': ['postwoman', '#80c4ff'], 'RUI': ['baker', '#80c4ff'], 'DONA LIA': ['granny', '#80c4ff'], 'SR. JOÃO': ['hipster', '#ffd447'],
  'BIA': ['kid-balloon', '#ff9c68'], 'THEO': ['student', '#8fd17e'], 'NINA': ['gardener', '#8fd17e'], 'CAIO': ['office-worker', '#ffd447'],
  'LOLA': ['cat-lady', '#ff9c68'], 'DUDA': ['jogger', '#ffd447'], 'TIO BETO': ['tourist', '#ff9c68'], 'MEL': ['sundress-girl', '#8fd17e'],
};
const CUSTOMERS = Object.keys(PORTRAITS);
/* seconds to count crate i of n: 0.3 s each while the count (with the last
 * crate's beat before the total) fits in countMax; a taller tower starts at
 * the same pace and speeds up (0.3/(1+a·i)) so the whole count still fits */
const COUNT_ACCEL = {};   // n -> a, solved once per tower height
function countAccelFor(n) {
  if (COUNT_ACCEL[n] !== undefined) return COUNT_ACCEL[n];
  // every crate's beat plus the last crate's beat again before the total
  const total = a => { let s = ROUTE.countStep / (1 + a * (n - 1)); for (let k = 0; k < n; k++) s += ROUTE.countStep / (1 + a * k); return s; };
  let lo = 0, hi = 50;
  for (let it = 0; it < 60; it++) { const mid = (lo + hi) / 2; if (total(mid) > ROUTE.countMax) lo = mid; else hi = mid; }
  return (COUNT_ACCEL[n] = hi);
}
function countStepAt(i, n) {
  n = Math.max(1, n);
  if ((n + 1) * ROUTE.countStep <= ROUTE.countMax) return ROUTE.countStep;
  return ROUTE.countStep / (1 + countAccelFor(n) * i); // first crate 0.3 s, then quicker, all in countMax
}
function countStep(n) { return countStepAt(0, n); }
/* a tap during the count jumps to the total; during the close-up it moves on */
function skipStop() {
  const r = G.route;
  if (!r || G.over) return false;
  if (r.phase === 'count' && r.since >= ROUTE.skipAfter) { r.skip = true; return true; }
  if (r.phase === 'done' && r.since >= ROUTE.skipAfter) { r.t = 99; return true; }
  return false;
}
/* the stop's top speed; inside a leg the bike ramps up to it (legSpeedAt) */
function legSpeed() {
  return Math.min(ROUTE.speedMax, ROUTE.speedBase + (G.route.stop - 1) * ROUTE.speedPerStop);
}
/* share of the top speed at a share p of the leg; from = where the ramp
 * starts (55% after a stop; higher when a leg restarts mid-ride) */
function rampFrac(p, from) {
  const f = from === undefined ? ROUTE.rampStart : from;
  const x = clamp(p / ROUTE.rampEnd, 0, 1);
  return f + (1 - f) * x * x * (3 - 2 * x);
}
/* target speed at a share p (0..1) of the leg already ridden */
function legSpeedAt(p) { return legSpeed() * rampFrac(p, G.route ? G.route.rampFrom : undefined); }
/* riding-time budget for a stop: 60 s, then +3 s per stop after stop 5, up to 75 s */
function legBudget(stop) {
  return Math.min(ROUTE.legMaxCap, ROUTE.legMaxT + Math.max(0, stop - ROUTE.legMaxFrom) * ROUTE.legMaxStep);
}
/* road relief (loop P5). A leg's profile is a list of ramps { a, b, g }: from
 * a to b metres the road climbs (g > 0) or drops (g < 0) at g rad; between
 * them it is flat. slopeAt cuts it to flat over the first slopeFlat0 m and
 * the last slopeClear m of a leg of length len. */
function slopeMaxDeg(stop) { return stop < ROUTE.slopeFrom ? 0 : Math.min(8, stop); }
function slopeAt(m, len, prof) {
  prof = prof === undefined ? (G.route && G.route.prof) : prof;
  if (!prof || !prof.length || m < ROUTE.slopeFlat0 || m > len - ROUTE.slopeClear) return 0;
  for (const q of prof) if (m >= q.a && m < q.b) return q.g;
  return 0;
}
/* road height (m) at m metres into the leg: shared with render3d's terrain */
function roadH(m, len, prof) {
  prof = prof === undefined ? (G.route && G.route.prof) : prof;
  return TERRAIN.roadH(m, len, prof, ROUTE.slopeFlat0, ROUTE.slopeClear);
}
/* speed on a slope: up to -15% climbing an 8 deg ramp, +10% going down one */
function slopeSpeed(g) {
  const f = Math.min(1, Math.abs(g) / (8 * Math.PI / 180));
  return g > 0 ? 1 - ROUTE.slopeUp * f : 1 + ROUTE.slopeDown * f;
}
function makeProfile(cap, stop, rand) {
  rand = rand || Math.random;
  const max = slopeMaxDeg(stop), out = [];
  if (!max) return out;
  let m = ROUTE.slopeFlat0 + 10 + rand() * 40, sign = rand() < 0.5 ? -1 : 1;
  while (m < cap - ROUTE.slopeClear) {
    const len = 40 + rand() * 50;
    const deg = ROUTE.slopeMinDeg + rand() * (max - ROUTE.slopeMinDeg);
    out.push({ a: m, b: Math.min(m + len, cap - ROUTE.slopeClear), g: sign * deg * Math.PI / 180 });
    m += len + 40 + rand() * 60;  // a flat stretch between ramps
    if (rand() < 0.75) sign = -sign; // mostly up then down, so the road does not climb away
  }
  return out;
}
/* seconds to ride a leg of len metres from speed v0, with the same pull-away,
 * speed ramp and relief the ride uses (update(): lerp toward legSpeedAt x
 * slopeSpeed at rate 1.5) */
function legRideTime(len, v0) {
  const top = legSpeed(), dt = 1 / 30, k = 1 - Math.exp(-1.5 * dt);
  let t = 0, d = 0, v = v0 || 0;
  while (d < len && t < 300) {
    v = lerp(v, top * rampFrac(d / len, ROUTE.rampStart) * slopeSpeed(slopeAt(d, len)), k); // timed from a stop: the ramp starts at 55%
    d += v * dt; t += dt;
  }
  return t;
}
/* potholes for a leg (loop P3), as distances from the leg start (m). The leg
 * is ridden ahead in time with the same pull-away and speed ramp, so the
 * spacing follows the old bump pace (more often at speed and with each stop,
 * capped at ROUTE.holeRateMax) while keeping ROUTE.holeGap seconds between two holes, none in the first
 * ROUTE.holeFirst seconds and none in the last ROUTE.holeClear metres. Holes sit
 * at distances, so a debug speedOverride faster than the plan shortens the gaps. */
function holeRate(v, stop) {
  const norm = clamp((v - 6) / 8, 0, 1);
  return Math.min(ROUTE.holeRateMax, (0.6 + norm * 0.8) * (1 + Math.min(ROUTE.holeMax, (stop - 1) * ROUTE.holePerStop)));
}
function bigHoleP(stop) {
  if (stop < ROUTE.holeBigFrom) return 0;
  return Math.min(ROUTE.holeBigMax, ROUTE.holeBigP + (stop - ROUTE.holeBigFrom) * ROUTE.holeBigStep);
}
function planHoles(len, v0, from, stop, rand) {
  rand = rand || Math.random;
  const top = legSpeed(), dt = 1 / 30, k = 1 - Math.exp(-1.5 * dt), out = [];
  let t = 0, d = 0, v = v0 || 0, next = ROUTE.holeFirst;
  while (d < len && t < 300) {
    v = lerp(v, top * rampFrac(d / len, from) * slopeSpeed(slopeAt(d, len)), k);
    d += v * dt; t += dt;
    if (t >= next) {
      if (d > len - ROUTE.holeClear) break;
      out.push({ at: d, t, big: rand() < bigHoleP(stop) });
      next = t + Math.max(ROUTE.holeGap, (1.6 + rand() * 1.6) / holeRate(v, stop));
    }
  }
  return out;
}
/* birds for a leg (loop P4): crossing times (s from the leg start) placed at
 * random between ROUTE.birdFirst and the time the bike is ROUTE.holeClear m
 * from the stop, never within ROUTE.birdHoleGap s of a suspension bump
 * (a perching bird removes the holes planned while it sits) and far enough
 * from another bird that at most one is on screen. */
function birdsFor(stop) {
  return stop < ROUTE.birdFrom ? 0 : stop < 6 ? 1 : stop < 8 ? 2 : 3;
}
function planBirds(holes, len, v0, from, stop, rand) {
  rand = rand || Math.random;
  const want = birdsFor(stop), out = [];
  if (!want) return out;
  const top = legSpeed(), dt = 1 / 30, k = 1 - Math.exp(-1.5 * dt);
  let t = 0, d = 0, v = v0 || 0;
  while (d < len - ROUTE.holeClear && t < 300) {
    v = lerp(v, top * rampFrac(d / len, from) * slopeSpeed(slopeAt(d, len)), k);
    d += v * dt; t += dt;
  }
  // a bird is on screen from birdLead s before its crossing until it leaves:
  // 1.2 s after a hit, or birdPerchT + 1 s after it lands
  const stay = perch => perch ? ROUTE.birdPerchT + 1 : 1.2;
  // each bird's kind is drawn first, then a place is sought for it (a percher
  // needs a longer quiet stretch; if none is found it comes as a plain bird)
  const kinds = [];
  for (let i = 0; i < want; i++) kinds.push(stop >= ROUTE.birdPerchFrom && rand() < ROUTE.birdPerchP);
  let slotTries = 0;
  for (let tries = 0; out.length < want && tries < 240; tries++) {
    let perch = kinds[out.length];
    if (perch && slotTries >= 24) { kinds[out.length] = false; perch = false; slotTries = 0; } // no quiet stretch: plain bird
    const c = ROUTE.birdFirst + rand() * (t - stay(perch) - ROUTE.birdFirst); // gone before the last 60 m
    if (c < ROUTE.birdFirst || c + stay(perch) > t) { slotTries++; continue; }
    // a perching bird's weight on top of a steep ramp's pull is too much: it sits on gentle road only
    if (perch && G.route && (G.route.prof || []).some(q => Math.abs(q.g) >= ROUTE.slopePerchMax * Math.PI / 180 &&
        q.t !== undefined && c - 0.5 < (q.tb === undefined ? Infinity : q.tb) && c + ROUTE.birdPerchT + 0.5 > q.t)) { slotTries++; continue; }
    // a plain bird looks for a gap between holes;
    // a percher needs a longer one, so it clears the holes in its stretch
    const quietTo = c + (perch ? ROUTE.birdPerchT : 0);
    const near = h => h.t > c - ROUTE.birdHoleGap && h.t < quietTo + ROUTE.birdHoleGap;
    if (!perch && holes.some(near)) { slotTries++; continue; }
    // one on screen at a time: the next is called only after this one left
    if (out.some(b => (b.t < c ? c - b.t < Math.max(ROUTE.birdGap, stay(b.perch) + ROUTE.birdLead + 0.3)
                               : b.t - c < Math.max(ROUTE.birdGap, stay(perch) + ROUTE.birdLead + 0.3)))) { slotTries++; continue; }
    if (perch) for (let i = holes.length - 1; i >= 0; i--) if (near(holes[i])) holes.splice(i, 1);
    out.push({ t: c, perch });
    slotTries = 0;
  }
  return out.sort((a, b) => a.t - b.t);
}
function carryMult(k) { return Math.pow(ROUTE.carryStep, k); }
function heightMult(n) {
  return 1 + Math.min(ROUTE.heightMax, Math.max(0, n - ROUTE.heightFrom) * ROUTE.heightStep);
}
function newLeg() {
  const r = G.route;
  const was = r.level;
  r.stop++;
  r.level = levelAt(r.stop); r.nextLevel = levelAt(r.stop + 1); r.bridge = null; r.card = false;
  const level = LEVELS[r.level];
  // +50 m per stop, but no longer than this stop's time budget allows,
  // counting the pull-away and the speed ramp (whole 10 m)
  // timed from a standstill: a leg's length depends on the stop alone, so a
  // leg started mid-ride (a failed delivery on the road) or at the run start
  // is never longer than one that pulls away from a stop
  const cap = ROUTE.firstLeg + (r.stop - 1) * ROUTE.legStep, budget = legBudget(r.stop);
  // the relief comes first: the leg's length is timed with its ramps
  r.prof = G.noSlopes ? [] : !level ? makeProfile(cap, r.stop) :
    level.ramps.map(([a, len, deg]) => ({ a, b: a + len, g: deg * Math.PI / 180 }));
  let lo = 0, hi = Math.floor(cap / 10);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (legRideTime(mid * 10, 0) <= budget) lo = mid; else hi = mid - 1;
  }
  r.legLen = Math.max(10, lo * 10);
  // a leg that restarts mid-ride (failed delivery on the road) keeps its pace:
  // the ramp starts at the current share of the top speed, never below 55%
  r.rampFrom = clamp(G.speed / legSpeed(), ROUTE.rampStart, 1);
  r.legLeft = r.legLen;
  r.aheadWarn = false;
  // keep only the ramps inside the leg's sloped stretch, and time when the bike reaches each
  r.prof = r.prof.filter(q => q.a < r.legLen - ROUTE.slopeClear).map(q => ({ a: q.a, b: Math.min(q.b, r.legLen - ROUTE.slopeClear), g: q.g }))
    .filter(q => q.b - q.a >= ROUTE.slopeMinLen); // a ramp cut to a sliver is dropped (the length was timed with it: slightly under budget)
  timeRamps(r);
  r.holes = G.noHoles ? [] : planHoles(r.legLen, G.speed, r.rampFrom, r.stop);
  // no pothole on the steepest ramp of the leg
  if (r.prof.length) {
    const st = r.prof.reduce((x, q) => (Math.abs(q.g) > Math.abs(x.g) ? q : x));
    r.holes = r.holes.filter(h => h.at < st.a - 3 || h.at > st.b + 3);
  }
  r.passed = [];
  if (!level) r.birds = G.noHoles ? [] : planBirds(r.holes, r.legLen, G.speed, r.rampFrom, r.stop);
  else { // a level's birds come at set shares of the ride
    const ride = legRideTime(r.legLen, 0);
    r.birds = G.noHoles ? [] : level.birds.map(f => ({ t: f * ride, perch: false }));
    r.holes = r.holes.filter(h => !r.birds.some(b => Math.abs(h.t - b.t) < ROUTE.birdHoleGap));
  }
  G.bird = null;
  let c; do { c = CUSTOMERS[(Math.random() * CUSTOMERS.length) | 0]; } while (c === r.customer && CUSTOMERS.length > 1);
  r.customer = c;
  r.request = !level ? makeRequest(r.stop, r.request && r.request.kind) :
    level.ask.kind === 'crates' ? { kind: 'crates', n: cratesAsk() } : { ...level.ask };
  planQueue(r);
  // crates already handed out came from the old mix
  if (level || was) for (const k of ['parcel', 'hold', 'preview']) if (G[k]) G[k] = nextParcel();
  G.legLeaned = false; // NO HANDS judges each leg on its own
  if (G.badgeRun) badgesOnStop(r.stop);
  r.reqPulse = 1; // the chip pops so the new ask is noticed
  r.phase = 'ride'; r.t = 0; r.countI = 0; r.sum = 0; r.total = 0;
  G.refuseLeft = REFUSE_MAX; // tosses are per leg
}
/* when the bike reaches each ramp's start (s from the leg start), ridden ahead
 * with the same pull-away, speed ramp and relief for the slope countdown */
function timeRamps(r) {
  const len = r.legLen, top = legSpeed(), dt = 1 / 30, k = 1 - Math.exp(-1.5 * dt);
  let t = 0, d = 0, v = G.speed || 0, i = 0, j = 0;
  while (j < r.prof.length && d < len && t < 300) {
    v = lerp(v, top * rampFrac(d / len, r.rampFrom) * slopeSpeed(slopeAt(d, len, r.prof)), k);
    d += v * dt; t += dt;
    while (i < r.prof.length && d >= r.prof[i].a) r.prof[i++].t = t;    // reaches its start
    while (j < r.prof.length && d >= r.prof[j].b) r.prof[j++].tb = t;   // leaves it
  }
}
/* a fresh tower: one base crate on the trailer */
function newTower() {
  G.stack = [{ type: 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }];
  G.angle = 0; G.omega = 0; G.detachCd = 0.6; G.freezeClumps = 0; G.combo = 0;
  if (G.route) G.route.carry = 0; // the carry multiplier belongs to the tower
  resetTowerBadges();
  // crates still in the air belonged to the old tower: they fall past it
  // inert, so a dropped or missed explosive cannot blast the fresh tower
  for (const d of G.debris) {
    if (d.bomb) d.bomb = false;
    if (d.kind === 'falling') { d.kind = 'lost'; d.vx = 0; }
  }
  resetRival();
}
function arrive() {
  const r = G.route;
  r.phase = 'brake'; r.t = 0;
  if (G.lesson.on) { G.lesson.state = 'timeout'; endLesson(); } // the stop cuts the lesson short: not marked
  showFeed(tr('feed.arrive', { name: r.customer }), '#ffd447', 1.6, 'arrive');
  const lit = litTNT();
  if (lit) { // the bike stops: the fuse goes out, unused
    lit.fuse = 0;
    fusePopup(tr('pop.safeDoor'), '#55edb0', 20);
    say(tr('sr.fuseOut'));
  }
}
/* how long the rider's reaction lasts (s): thumbs up on a delivery, dejected on a failure */
const RIDER_MOOD = { happy: ROUTE.closeT, sad: 2.2 };   // the reaction holds through the whole close-up, then clears as the leg starts
function failDelivery(reason) {
  const r = G.route;
  if (!r || r.failed || G.over) return;
  r.failed = true; // one failure per frame at most
  r.rep--; r.metStreak = 0;
  G.failReason = reason || '';
  G.mood = { k: 'sad', t: RIDER_MOOD.sad };
  if (r.rep <= 0) {
    const key = ['few', 'collapse'].find(k => tr('fail.' + k) === reason);
    G.overText = () => tr('over.failed', { n: r.delivered, reason: key ? tr('fail.' + key) : reason || tr('fail.generic'), stop: r.stop });
    gameOver(G.overText());
    return;
  }
  showFeed(tr('feed.fail', { n: r.rep }), '#ff8f7a', 2.4, 'fail');
  G.flashT = 0.2; G.flashCol = '#ffb3a0';
  AUDIO.rearm(); buzz('error');
  newTower();
  newLeg();
}
function canCarry() { return G.route.carry < ROUTE.carryMax; }
function fmtMult(m) { return tnum(Math.round(m * 100) / 100, { maximumFractionDigits: 2 }); }
/* deliver: count and bank the tower. continue: carry the whole tower to the
 * next stop for ×1.5 more at its delivery (stacks per stop carried past). */
function chooseDelivery(kind, auto) {
  const r = G.route;
  if (!r || r.phase !== 'choose' || G.over) return false;
  if (!auto && r.t < ROUTE.chooseGrace) return false;
  if (kind === 'continue') {
    if (!canCarry()) return false;
    r.carry++; r.carried++;
    for (const it of G.stack) it.carry = (it.carry || 0) + 1; // only the load carried past
    newLeg();
    showFeed(tr('feed.carry', { n: G.stack.length, m: tmult(carryMult(r.carry)) }), '#ffb347', 2.2, 'carry');
    AUDIO.rearm(); if (!auto) buzz('checkpoint');
  } else {
    r.phase = 'count'; r.t = 0; r.since = 0; r.countI = 0; r.sum = 0; r.plainSum = 0; r.skip = false; r.closeUp = false;
    if (!auto) { AUDIO.click(); buzz('checkpoint'); }
  }
  return true;
}
/* what each button is worth right now: the stake of the choice */
function deliverPreview() {
  let s = 0; for (const it of G.stack) s += Math.round(deliveryWorth(it));
  return Math.round(s * heightMult(G.stack.length) * reqMult());
}
function continuePreview() { // the same crates one stop later, before that stop's request (not known yet)
  let s = 0; for (const it of G.stack) s += Math.round(crateWorth(it) * carryMult((it.carry || 0) + 1));
  return Math.round(s * heightMult(G.stack.length));
}
/* the two choice buttons (design px), in the bottom band under the bike; the
 * STACK chip hides while they show (DELIVER says the count). The timer runs
 * along the bottom of DELIVER: no tap = deliver. */
function chooseLayout(vw, vh) {
  const gap = 12, w = Math.min(170, (vw - SAFE_L - SAFE_R - gap) / 2), h = 64, y = vh - SAFE_B - 92;
  const x0 = vw / 2 - w - gap / 2;
  const deliver = { x: x0, y, w, h };
  return { deliver, cont: { x: x0 + w + gap, y, w, h }, bar: { x: x0 + 8, y: y + h - 11, w: w - 16, h: 6 } };
}
/* while a carried tower rides on: how many crates carry a multiplier (only
 * those; crates stacked on this leg are worth face value) */
function carryLabel() {
  const r = G.route;
  if (!r || !r.carry || G.over || r.phase === 'choose') return null;
  let n = 0, top = 0;
  for (const it of G.stack) if (it.carry) { n++; top = Math.max(top, it.carry); }
  return n ? tr('hud.carried', { n, m: tmult(carryMult(top)) }) : null;
}
function showStackChip() { return !(G.route && G.route.phase === 'choose' && !G.over); }
function tossRect() {
  if (G.route.phase !== 'ride') return null;
  return { x: VW - SAFE_R - 108, y: VH - SAFE_B - 58, w: 108, h: 44 };
}
const inRect = (q, x, y) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h;

/* the stop bridge (Low Bridge): in the brake it knocks off the crates over the
 * limit, one by one from the top. Not a loss: no badge, combo or blast. */
const BRIDGE = { hitT: 0.25, step: 0.07, spread: 0.7 };
function strikeBridge(r, dt) {
  if (r.t < BRIDGE.hitT) return;
  const max = r.request.n, y = i => RACK_Y + G.camOff - (i + 0.5) * PARCEL_H;
  if (!r.bridge) {
    const over = G.stack.length - max;
    r.bridge = { t: G.t, n: 0 };
    r.knockT = 0; r.knockStep = Math.min(BRIDGE.step, BRIDGE.spread / Math.max(1, over));
    if (over <= 0) popup(crateX(G.stack.length - 1), y(G.stack.length - 1), tr('pop.fits'), '#55edb0', 20);
  }
  if (G.stack.length <= max) return;
  for (r.knockT -= dt; r.knockT <= 0 && G.stack.length > max; r.knockT += r.knockStep) {
    const i = G.stack.length - 1, x = crateX(i), cy = y(i);
    if (!r.bridge.n) {
      popup(x, cy, tr('pop.bonk', { n: G.stack.length - max }), '#ff8a6a', 22);
      G.shakeT = 0.35; G.shakeMag = 9;
      burst(x, cy, 12, () => spawnP(x + rnd(-24, 24), cy + rnd(-18, 18), rnd(-190, 40), rnd(-120, 30), rnd(0.4, 0.8), rnd(2.5, 5), '#d9a080', 260, 0, rnd(-6, 6)));
      AUDIO.land(0.1); buzz('collapse');
    }
    const it = G.stack.pop();
    G.debris.push({
      x, y: cy, vx: -260, vy: 120, rot: G.angle, vr: -rnd(2, 4),
      type: it.type, value: it.value, kind: 'lost', tossed: true, bridged: true, frozen: it.frozen,
      defused: it.defused, insulated: it.insulated, cracked: it.cracked, soaked: it.soaked,
    });
    r.bridge.n++;
    syncSynergy();
  }
}

function updateRoute(dt) {
  const r = G.route;
  r.t += dt; r.since = (r.since || 0) + dt;   // since: time in this phase (r.t is reused by the count)
  if (r.phase === 'ride') r.rideT = (r.rideT || 0) + dt; // the crate queue's pace
  r.reqPulse = Math.max(0, (r.reqPulse || 0) - dt / 1.2);
  if (r.phase === 'ride') {
    r.legLeft -= G.speed * dt;
    if (!r.aheadWarn && r.legLeft <= Math.min(60, r.legLen * 0.25)) {
      r.aheadWarn = true;
      showFeed(tr('feed.checkpoint', { n: Math.ceil(r.legLeft) }), '#ffd447', 2.6, 'checkpoint');
      AUDIO.pop();
    }
    if (r.level && !r.card && r.t >= 0.6 && !G.feed && !G.hint?.fuse) { // the level's name card, once the road is clear
      const L = LEVELS[r.level];
      r.card = true;
      const name = tr('level.' + r.level + '.name'), hint = tr('level.' + r.level + '.hint');
      showFeed('★ ' + name, L.col, 3.2, 'level');
      showHint(hint, L.col, 3.2); G.hint.card = true;
      say(name + '. ' + hint + '.');
    }
    if (r.legLeft <= 0) { r.legLeft = 0; arrive(); }
  } else if (r.phase === 'brake') {
    const bridge = r.level === 'bridge';
    if (bridge) strikeBridge(r, dt);
    // wait for crates still in the air, and for a missed bomb to go off first
    if (r.t >= ROUTE.brakeT && !G.debris.some(d => d.kind === 'falling' || d.bomb) && !(bridge && G.stack.length > r.request.n)) {
      if (G.stack.length < ROUTE.minCrates) { failDelivery(tr('fail.few')); return; }
      r.phase = 'choose'; r.t = 0; r.tick = 0;
      AUDIO.click();
    }
  } else if (r.phase === 'choose') {
    // spec: one tap delivers or carries the whole tower on; no tap = deliver
    const sec = Math.floor(r.t);
    if (sec > r.tick && r.t < ROUTE.chooseT) { r.tick = sec; AUDIO.click(); }
    if (r.t >= ROUTE.chooseT) chooseDelivery('deliver', true);
  } else if (r.phase === 'count') {
    // crates light up one by one, bottom to top, each with its value; the
    // pace quickens on tall towers and a tap (skip) counts the rest at once
    const n = G.stack.length;
    let step = r.skip ? 0 : countStepAt(r.countI, n);
    while (r.t >= step && r.countI < n) {
      r.t -= step;
      const i = r.countI++, it = G.stack[i];
      const base = crateWorth(it), v = Math.round(deliveryWorth(it));
      r.sum += v; r.plainSum += Math.round(base); it.counted = true; it.countAt = G.t;
      step = r.skip ? 0 : countStepAt(r.countI, n);
      if (r.skip) continue; // skipping: no pop or tally per crate, one tally with the total
      const y = RACK_Y + G.camOff - (i + 0.5) * PARCEL_H;
      popup(crateX(i) + 46, y, '+' + v, it.cracked ? '#ffcf9e' : it.carry ? '#ffc07a' : '#ffffff', 17);
      AUDIO.tally(i, G.stack.length);
    }
    if (r.countI >= n && (r.skip || r.t >= countStepAt(n - 1, n))) { // the last crate's beat, then the total
      const hm = heightMult(G.stack.length), met = requestStatus(r.request).met, rm = met ? reqBonus(r.request) : 1;
      r.total = Math.round(r.sum * hm * rm);
      r.lastMet = met;
      if (!r.carry) r.lastTower = G.stack.length; // a carried tower spans legs: asks follow one leg's tower
      if (met) { r.requestsMet++; r.metStreak++; } else r.metStreak = 0;
      badgesOnDelivery(met);
      G.bonus += r.total; G.scorePulse = 1;
      r.delivered++;
      const top = RACK_Y + G.camOff - G.stack.length * PARCEL_H - 50;
      // the result lines go on a fixed panel for the close-up (drawClosePanel);
      // the popups keep the record but are not drawn over the moving camera
      POP_HIDE = true;
      r.panel = [{ t: tr('pop.delivered', { n: r.total }), c: '#4ee3a5', s: 26 }];
      popup(VW / 2, top, tr('pop.delivered', { n: r.total }), '#4ee3a5', 26);
      G.mood = { k: 'happy', t: RIDER_MOOD.happy };
      r.closeUp = true; // render3d: camera moves in on the rider, who turns to it and smiles
      let line = top + 28;
      const sub = (txt, col) => { popup(VW / 2, line, txt, col, 16); r.panel.push({ t: txt, c: col, s: 16 }); line += 26; };
      if (hm > 1) sub(tr('pop.height', { sum: r.sum, m: tnum(hm, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }), '#bfe0ff');
      // what carrying really added, after the height and request multipliers
      const extra = r.total - Math.round(r.plainSum * hm * rm);
      if (extra > 0) sub(tr('pop.carryBonus', { n: extra }), '#ffc07a');
      sub(met ? tr('pop.reqMet', { m: tnum(rm, { maximumFractionDigits: 2 }) }) : tr('pop.reqMiss'), met ? '#7dffb6' : '#c4cbd8');
      POP_HIDE = false;
      if (r.skip) AUDIO.tally(n - 1, n);
      checkMilestone(top - 34);
      AUDIO.fanfare(); buzz('success');
      r.phase = 'done'; r.t = 0; r.since = 0;
    }
  } else if (r.phase === 'done') {
    if (r.t >= ROUTE.closeT) { r.closeUp = false; r.panel = null; G.closeOut = ROUTE.closeOut; newTower(); newLeg(); }
  }
}

function stackTopX(i) { // screen x of parcel i center (chain offsets)
  let x = VW / 2 - 14;
  for (let k = 0; k <= i && k < G.stack.length; k++) x += G.stack[k].offset;
  return x;
}
/* height of level i's center as the player SEES it: the 3D view compresses
 * tall towers, so the tilt moves the drawn top by the displayed height */
function levelDispH(i) {
  const h = (i + 0.5) * PARCEL_H;
  return (window.R3D && typeof R3D.mapY === 'function') ? R3D.mapY(h) : h;
}
/* screen x of the tower AXIS at level i as drawn, i.e. where a crate with
 * zero offset would sit: the bed-pivot tilt plus the shared progressive bend
 * (terrain.js:bend), identical to render3d syncStack/tiltX. Aim, landing,
 * attach and the marker all use this, so drops stay honest. */
function levelX(i) {
  let acc = 0;
  for (let k = 0; k < i && k < G.stack.length; k++) acc += G.stack[k].offset;
  const top = G.stack[G.stack.length - 1];
  const h = levelDispH(i);
  const b = TERRAIN.bend(G.angle, G.omega, G.swingPhase, h, SETTINGS.motion,
    TERRAIN.fallAngle(top && top.type, THFALL), levelDispH(G.stack.length));
  return VW / 2 - 14 + (acc + b.x) * Math.cos(G.angle) + h * Math.sin(G.angle);
}
function aimX() { return levelX(G.stack.length); } // where the next crate must land
/* horizontal slip of the top crate's hinge at the current danger (0 below
 * 0.55 danger, linear to ~20 px at 0.88): it narrows the support tolerance so
 * the telegraphed hinge is a real drop decision, not only a picture */
function topSlip() {
  const n = G.stack.length;
  if (!n) return 0;
  const top = G.stack[n - 1];
  const th = levelDispH(n);
  const b = TERRAIN.bend(G.angle, G.omega, G.swingPhase, th, SETTINGS.motion,
    TERRAIN.fallAngle(top && top.type, THFALL), th);
  return b.slipX || 0;
}
function supportTol() {
  return Math.max(8, G.supportRadius - Math.abs(topSlip()));
}
/* screen x of crate i itself as drawn (axis + its own offset) */
function crateX(i) { return levelX(i) + (G.stack[i] ? G.stack[i].offset : 0) * Math.cos(G.angle); }

/* what the new crate made with its neighbours, said once as it forms */
function neighbourPops(item, ax, ay) {
  const s = G.stack, n = s.length;
  // the crate just placed closes a cradle around the fragile below it
  if (item.type === 'balloon' && n >= 3 && cradled(n - 2) && !s[n - 2].cradled) {
    s[n - 2].cradled = true;
    popup(ax, ay - 40, tr('pop.cradle'), '#e3b7ff', 20);
    AUDIO.lift(2);
    G.cradles = (G.cradles || 0) + 1;
  }
  if (liveTNT(item) && steadyFuse()) {
    popup(ax, ay - 40, tr('pop.steadyFuse'), '#c8f5a0', 19);
    G.steadies = (G.steadies || 0) + 1;
  }
  const k = kindTrio();
  if (k) {
    const b = NEIGHBOUR.kind[k];
    G.bonus += b;
    popup(ax, ay - 66, tr('pop.kindTrio', { n: b }), '#ffd447', 22);
    AUDIO.perfect(3); buzz('perfect');
    G.kindTrios = (G.kindTrios || 0) + 1;
  }
}
function attach(d) {
  const n = G.stack.length;
  // aim at the new level as drawn: the tilt shifts the visible top
  const ax = levelX(n), ay = RACK_Y + G.camOff - (n + 0.5) * PARCEL_H;
  let off = clamp((d.x - ax) / Math.max(0.5, Math.cos(G.angle)), -PARCEL_W * 0.55, PARCEL_W * 0.55);
  const item = { type: d.type, value: d.value, offset: off, frozen: false, squash: 1, bob: 0 };
  G.stack.push(item);
  const below = G.stack[n - 1];
  if (below) below.squash = Math.max(below.squash, 0.7); // impact travels down the stack
  if (below && below.fuse > 0) coverFuse(below, item);
  const di = G.debris.indexOf(d);
  if (di >= 0) G.debris.splice(di, 1);

  // three balloons in a row: the big lift, announced once as it forms
  const trio = balloonTrio();
  if (trio && !G.balloonTrio && item.type === 'balloon') {
    popup(ax, ay - 66, tr('pop.trio', { n: BALLOON.trioBonus }), '#c8f5a0', 22);
    G.bonus += BALLOON.trioBonus;
    AUDIO.lift(4); buzz('fuse');
  }
  G.balloonTrio = trio;
  neighbourPops(item, ax, ay);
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
      burst(ax, ay, 18, i => {
        const side = i % 2 ? 1 : -1;
        spawnP(ax + side * rnd(30, 42), ay + rnd(-22, run.length * PARCEL_H),
          side * rnd(22, 82), rnd(-95, -12), 0.62, rnd(1.8, 3.6),
          i % 3 ? '#eaffff' : '#42dbff', 90, SETTINGS.motion && SETTINGS.flash ? 1 : 0, rnd(-4, 4));
      });
      popup(ax, ay - 66, allIce ? tr('pop.fused') : tr('pop.frozen'), '#b5f2ff', 21);
      G.bonus += 30;
      AUDIO.freezeSfx(); buzz('fuse');
    }
  }
  // scoring: chained multiplier, combo kept alive by decent landings
  // The claw swings faster at high speed; widen the pixel window with the claw
  // so the perfect timing window stays constant in time (~160 ms) for every stop.
  const acc = Math.abs(off) / (PARCEL_W * 0.5);
  const prevMult = comboMult(G.combo);
  let pts, quality;
  if (Math.abs(off) < perfectRadius(G.speed)) {
    quality = 1; G.combo++;
    G.perfRun = (G.perfRun || 0) + 1; badgesOnPerfect(G.perfRun);
    item.offset *= 0.5; // auto-center assist
    pts = Math.round(item.value * COMBO.perfMul * prevMult);
    popup(ax, ay - 34, tr('pop.perfect', { n: pts }), '#ffd447', 26, false, undefined, { tag: 'perfect', n: pts });
    burst(ax, ay - 6, 12, () => spawnP(ax + rnd(-20, 20), ay + rnd(-14, 6), rnd(-130, 130), rnd(-190, -60), 0.6, rnd(2, 4), '#ffe98a', 120, 1, rnd(-8, 8)));
    spawnP(ax, ay, 0, 0, 0.45, 22, '#ffe98a', 0, 3, 0); // shock ring
    G.flashT = 0.14; G.flashCol = '#fff7d0';
    G.zoomPunch = 0.04;
    AUDIO.perfect(G.combo); buzz('perfect');
  } else if (acc < GOOD_ACC) {
    // spec: points come from delivery; only perfect drops score on landing.
    // The cue shows what the crate will be worth at the stop.
    quality = 0.7;
    G.combo++; G.perfRun = 0;
    pts = 0;
    popup(ax, ay - 30, tr('pop.good', { n: item.value }), '#ffffff', 18);
    AUDIO.land(0.7); buzz('land');
  } else {
    quality = 0.3;
    G.combo = 0; G.perfRun = 0;
    pts = 0;
    popup(ax, ay - 30, tr('pop.ok', { n: item.value }), '#d8e6ff', 16);
    AUDIO.land(0.2); buzz('wobble');
  }
  if (item.type === 'safe' && n >= SAFE.high && !G.safeHigh) {
    G.safeHigh = true;
    popup(ax, ay + 24, tr('pop.safeHigh'), '#ff8a6a', 18);
  }
  G.bonus += pts;
  if (pts > 0) G.scorePulse = 1;
  G.shakeT = 0.16; G.shakeMag = 2 + acc * 6;
  item.squash = 1; // squash anim from 1 down
  const newMult = comboMult(G.combo);
  if (newMult > prevMult) {
    G.ringPulse = 1;
    /* a milestone crossing fires on this same frame: the ring pulse carries the
     * step so the payoff beat shows one loud label (PERFECT · MILESTONE), not
     * two banners stacked over the tower */
    if (Math.floor(G.scoreF + G.bonus) < G.milestone) popup(ax, ay - 58, tr('pop.mult', { n: newMult }), '#4ee3a5', 21);
    AUDIO.comboUp(newMult);
  }
  // physics reaction
  G.omega += Math.sign(off || rnd(-1, 1)) * Math.min(0.5, acc * 0.38 * (1 + G.speed * 0.012)) + rnd(-0.03, 0.03);
  syncSynergy();
  if (acc > (item.type === 'fragile' ? CRACK.landFragile : CRACK.landOther)) crackCrate(item, ax, ay);
  checkMilestone(undefined, quality === 1);
}
/* milestone confetti: once per score change that crosses one or more 500s,
 * wherever the points came from (perfect drop, delivery, rival pass) */
function checkMilestone(y, combinePerfect) {
  const total = Math.floor(G.scoreF + G.bonus);
  if (total < G.milestone) return;
  while (G.milestone <= total) G.milestone += 500;
  const my = y !== undefined ? y : RACK_Y + G.camOff - G.stack.length * PARCEL_H - 40;
  /* A perfect landing can cross a milestone on the same frame. Combine the
   * two labels so they do not collide above the tower; keep the confetti and
   * milestone sound as their own reward. */
  const perfect = combinePerfect && POPS
    .filter(p => p.on && p.tag === 'perfect' && p.life > 0.72)
    .sort((a, b) => b.life - a.life)[0];
  if (perfect) {
    const points = perfect.n;
    perfect.txt = tr('pop.perfectMile', { n: points });
    perfect.x = Math.min(VW - 64, perfect.x + 40);
    perfect.col = '#4ee3a5'; perfect.size = 18;
    G.lastPop = perfect.txt;
  } else popup(VW / 2, my, tr('pop.milestone'), '#4ee3a5', 26);
  burst(VW / 2, my, 26, () => spawnP(rnd(60, VW - 60), my + rnd(-130, 100), rnd(-70, 70), rnd(-40, 90), 1.1, rnd(3, 5), ['#ffd447', '#ff6a5e', '#4ee3a5', '#7fc4ff'][(Math.random() * 4) | 0], 40, 1, rnd(-9, 9)));
  AUDIO.milestone();
}

/* ----- cross-type synergy sync: DEFUSE + INSULATED -----
 * An explosive directly adjacent to a frozen clump is defused (keeps its 50,
 * falls inert if it detaches). A fragile adjacent to a frozen clump keeps the
 * protection from cracking (insulated). Losing the protecting clump
 * re-arms the explosive / exposes the fragile. Runs after any stack change. */
function syncSynergy() {
  const s = G.stack;
  let clumps = 0, prevF = false;
  for (const it of s) {
    if (it.frozen && !prevF) clumps++;
    prevF = it.frozen;
  }
  G.freezeClumps = clumps;
  // A fusion can protect several crates at once. Announce each effect once,
  // above the new ice rather than across the frozen labels.
  let defused = false, insulated = false;
  const topY = RACK_Y + G.camOff - s.length * PARCEL_H - 20;
  for (let i = 0; i < s.length; i++) {
    const it = s[i];
    if (it.type !== 'explosive' && it.type !== 'fragile') continue;
    const near = (i > 0 && s[i - 1].frozen) || (i < s.length - 1 && s[i + 1].frozen);
    const px = crateX(i), py = RACK_Y + G.camOff - (i + 0.5) * PARCEL_H;
    if (it.type === 'explosive') {
      if (it.cracked || it.soaked) continue; // a dud: nothing to defuse or re-arm
      if (near && !it.defused) {
        it.defused = true;
        if (!defused) {
          popup(px, topY, tr('pop.defused'), '#9fe8ff', 22);
          AUDIO.defuse(); buzz('land');
          defused = true;
        }
        if (G.towerBadge && ++G.towerBadge.defused >= BADGE.fuse) award('fuse');
        burst(px, py, 10, () => spawnP(px + rnd(-18, 18), py + rnd(-14, 14), rnd(-50, 50), rnd(-120, -20), 0.6, rnd(2, 4), '#d5f4ff', 50, 0, rnd(-3, 3)));
      } else if (!near && it.defused) {
        it.defused = false;
        popup(px, py - 34, tr('pop.rearmed'), '#ff8f7a', 21);
        G.flashT = 0.16; G.flashCol = '#ffb3a0';
        AUDIO.rearm(); buzz('miss');
      }
    } else { // fragile
      if (near && !it.insulated) {
        it.insulated = true;
        if (!insulated) {
          popup(px, topY, tr('pop.insulated'), '#bfeaff', 19);
          AUDIO.insulate();
          insulated = true;
        }
      } else if (!near && it.insulated) {
        it.insulated = false;
        popup(px, py - 34, tr('pop.exposed'), '#e3b7ff', 16);
      }
    }
  }
}

function detachTop(reason) {
  const n = G.stack.length;
  if (n === 0) return;
  const x = crateX(n - 1);
  const top = G.stack.pop();
  if (G.towerBadge) G.towerBadge.lost++;
  G.perfRun = 0;
  const y = RACK_Y + G.camOff - (n - 0.5) * PARCEL_H;
  const sway = Math.sign(G.omega || G.angle || 1);
  const d = {
    x, y, vx: sway * (60 + Math.abs(G.omega) * 90), vy: -120, rot: G.angle, vr: sway * rnd(2, 4),
    type: top.type, value: top.value, kind: 'lost', frozen: top.frozen,
    defused: top.defused, insulated: top.insulated, cracked: top.cracked, soaked: top.soaked,
  };
  G.debris.push(d);
  G.combo = 0;
  G.omega = -Math.sign(G.angle || sway) * 0.4; // losing the top mass lets the stack swing back upright
  G.shakeT = 0.3; G.shakeMag = 6;
  AUDIO.fall(); buzz('collapse');

  if (liveTNT(top)) {
    // tipped off (lit or not): it goes off on the street; one thrown by a blast does not
    if (reason !== 'blast') {
      d.bomb = true;
      failPopup(x, y - 26, tr('pop.lookOut'), '#ff8a6a', 18, true);
    }
  } else if (top.type === 'balloon') {
    d.kind = 'float'; d.vy = -170; d.vx = sway * 30;
    popup(x, y - 26, tr('pop.floated'), '#7fe3ff', 18);
    AUDIO.pop();
  } else if (top.type === 'explosive') {
    // defused, soaked or cracked: tumbles down inert, no detonation
    popup(x, y - 26, top.cracked && !top.defused ? tr('pop.dud') : tr('pop.inert'), '#9fe8ff', 20);
    d.vr *= 0.35; // slow icy tumble
    AUDIO.inertFall();
  } else if (top.type === 'fragile') {
    popup(x, y - 26, tr('pop.smashed'), '#e3b7ff', 18);
  } else {
    failPopup(x, y - 26, tr('pop.lost'), '#ffb3ac', 18);
  }
  syncSynergy();
  if (G.stack.length === 0) failDelivery(tr('fail.collapse'));
}

/* an explosive that missed or tipped off goes off on the street: big shake,
 * the top N crates fly off, the run continues (spec: base fix 2) */
function blastFx(x, y) {
  AUDIO.boom(); buzz('blast');
  G.shakeT = 0.5; G.shakeMag = 13;
  burst(0, 0, 34, () => spawnP(x + rnd(-24, 24), y + rnd(-18, 6), rnd(-240, 240), rnd(-300, -20), rnd(0.5, 1.0), rnd(3, 6), ['#ff6a3e', '#ffd447', '#7a7a85', '#f04a3e'][(Math.random() * 4) | 0], 240, rnd(0, 1) | 0, rnd(-10, 10)));
  burst(0, 0, 10, () => spawnP(x, y, rnd(-70, 70), rnd(-50, 10), 1.1, rnd(8, 13), '#5a5a64', -40, 2, rnd(-3, 3)));
}
/* takes the top N crates of the current stop; a TNT among them does not go off again */
function blastTop() {
  let lost = 0;
  const stop0 = G.route.stop, n = blastCount(stop0);
  for (let k = 0; k < n && G.running && !G.over && G.stack.length > 0; k++) {
    if (G.stack.at(-1).type === 'safe') { // bunker: the blast stops here
      const i = G.stack.length - 1;
      popup(crateX(i), RACK_Y + G.camOff - (i + 0.5) * PARCEL_H, tr('pop.bunker'), '#c5d4f0', 21);
      break;
    }
    detachTop('blast'); lost++;
    if (G.route.stop !== stop0) break; // the tower is gone: a new one is not blasted
  }
  return lost;
}
function boomPopup(x, y, lost) {
  popup(x, y, trn('pop.boomN', lost, { n: lost }), '#ff8a6a', 22);
}
function groundBlast(x, y) {
  if (!G.running || G.over) return; // the run already ended: no late blast
  blastFx(x, y);
  const stop0 = G.route.stop, lost = blastTop();
  if (G.over || G.route.stop !== stop0) return; // nothing is left
  if (lost) boomPopup(x, y - 60, lost);
  G.omega += (Math.sign(aimX() - x) || 1) * 0.12; // the shock rocks the tower away from the blast
}
/* the fuse ran out: the TNT is destroyed, then the crates below it */
function burnout() {
  const n = G.stack.length, x = crateX(n - 1), y = RACK_Y + G.camOff - (n - 0.5) * PARCEL_H;
  blastFx(x, y);
  G.stack.pop();
  if (G.towerBadge) G.towerBadge.lost++;
  G.perfRun = 0; G.combo = 0;
  if (!G.stack.length) { failDelivery(tr('fail.collapse')); return; }
  const stop0 = G.route.stop, lost = blastTop() + 1;
  if (G.over || G.route.stop !== stop0) return;
  syncSynergy();
  boomPopup(x, y + 60, lost);
}

/* ============================ rival tower =========================== */
const RIV_FH = 42;              // rival floor height
const RIV_Z = window.R3D ? R3D.rivalZ : -560;
function rivalCX() { return 228 + (VW / 2 - 14); }   // matches R3D rival world x
/* The rival tower top rides just above the player's DISPLAYED top so the
 * race marker stays in frame at every stack height (render3d syncs the same
 * geometry); floors compact once the full-scale tower would overflow it. */
function rivalCapH() {
  return (window.R3D && R3D.disp ? (769 - RACK_Y) + (R3D.disp.S || 0) : RACK_Y) + 90;
}
function rivalFloorH() {
  const eff = rivalEff();
  const grounded = eff * RIV_FH + 8;
  const cap = rivalCapH();
  return grounded <= cap ? RIV_FH : clamp((cap - 8) / Math.max(1, eff), 8, RIV_FH);
}
function rivalTopH() { return Math.min(rivalEff() * RIV_FH + 8, rivalCapH()); }
function rivalTopY(cam) { return 769 + (cam === undefined ? G.camOff : cam) - rivalTopH(); }

function rivalEff() { return G.rival.count + (G.rival.adding ? 1 : 0); }

function updateRival(dt, pn) {
  const r = G.rival;
  if (!G.running || G.over || !r) return;
  // the race waits while the player is locked into a stop (brake / choice / count / close-up)
  if (G.route && G.route.phase !== 'ride') return;
  r.ph += dt * (2.0 + G.speed * 0.06);
  if (r.adding) {
    r.addAnim -= dt / 0.85;
    if (r.addAnim <= 0) {
      r.adding = false; r.count++;
      const bx = rivalCX(), by = rivalTopY(G.camOff);
      if (by > -40 && by < VH + 40) {
        burst(bx, by, 8, () => spawnP(bx + rnd(-30, 30), by + rnd(-6, 8), rnd(-60, 60), rnd(-90, -20), 0.5, rnd(2, 3.5), '#d8e6f2', 200, 0, rnd(-5, 5), true, RIV_Z), true);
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
    if (!r.cashed) {
      r.cashed = true; // the +200 is once per tower, never farmed by dropping and restacking
      G.bonus += 200;
      checkMilestone();
      G.passFlash = 1;
      if (SETTINGS.flash) { G.flashT = 0.18; G.flashCol = '#ffe9a0'; }
      G.zoomPunch = Math.max(G.zoomPunch, 0.05);
      showFeed(tr('feed.passed', { name: r.name }), '#ffd447', 2.4, 'pass');
      const ty = rivalTopY(G.camOff);
      burst(rivalCX(), ty, 18, () => spawnP(rivalCX() + rnd(-40, 40), ty + rnd(-14, 10), rnd(-110, 110), rnd(-170, -40), 0.8, rnd(2.5, 4.5), ['#ffd447', '#4ee3a5', '#7fc4ff', '#ff9d6a'][(Math.random() * 4) | 0], 90, 1, rnd(-8, 8), true, RIV_Z), true);
      AUDIO.fanfare(); buzz('badge');
    } else showFeed(tr('feed.ahead', { name: r.name }), '#ffd447', 1.6);
  } else if (pn + 1 < eff && r.passed) {
    r.passed = false;
    popup(rivalCX(), rivalTopY(G.camOff) - 36, tr('pop.ahead', { name: r.name }), '#ff9d94', 17, true, RIV_Z);
  }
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

const PHYS_DT = 1 / 120;
let physAcc = 0;
/* hazard triggers and their edge indicators run once per rendered frame, while
 * the balance integration below always runs in fixed 120 Hz substeps */
function prepHazards() {
  const rr = G.route;
  if (!rr) return;
  if (rr.phase !== 'ride') {
    G.bird = null;
    return;
  }
  const n = G.stack.length, u = instability(n);
  if (G.noHoles) rr.holes.length = 0;
  const pos = rr.legLen - rr.legLeft;
  while (rr.holes.length && rr.holes[0].at <= pos) {
    const h0 = rr.holes.shift();
    hitHole(h0);
    rr.passed.push(h0); // still drawn as it scrolls off behind the trailer
  }
  while (rr.passed.length && (rr.passed.length > 3 || pos - rr.passed[0].at > 40)) rr.passed.shift();
  updateBird(rr, n, u);
}
/* balloon crates hold the tower up (owner, Dec 28: "Both"): each one takes
 * BALLOON.lift off the tipping pull all the time, and near a fall (from
 * pushFrom of the top crate's fall angle, full at pushFull) every balloon in
 * the tower, up to `max`, cancels `push` of what is left of the tipping
 * pull. Three cancel under half of it, so the push never replaces the lean:
 * it buys time at the brink. */
const BALLOON = { lift: 0.10, liftMax: 0.5, push: 0.15, pushFrom: 0.6, pushFull: 0.9, max: 3, trioLift: 0.40, trioBonus: 60 };
/* three balloon crates in a row (owner, Dec 29: the bonus the crate queue
 * sets up): together they take trioLift off the tipping pull, instead of
 * lift each, so the tower clearly sways slower while they hold */
function balloonTrio(stack) {
  const st = stack || G.stack;
  for (let i = 0; i + 2 < st.length; i++) if (st[i].type === 'balloon' && st[i + 1].type === 'balloon' && st[i + 2].type === 'balloon') return true;
  return false;
}
function balloonLift(balloons, trio) {
  return Math.min(BALLOON.liftMax, Math.max(trio ? BALLOON.trioLift : 0, BALLOON.lift * balloons));
}
/* 0..max: how hard the balloons pull back now, in balloons' worth */
function balloonPush(balloons, absAngle) {
  if (!balloons || !G.stack.length) return 0;
  const d = absAngle / fallAngle(G.stack[G.stack.length - 1]);
  return Math.min(balloons, BALLOON.max) * clamp((d - BALLOON.pushFrom) / (BALLOON.pushFull - BALLOON.pushFrom), 0, 1);
}
/* neighbours (loop M5, Game Mechanic Mixer cards 077 Inventory positioning +
 * 078 Symbol interactions + 081 Heat without stacking): a crate changes with
 * the crates it touches, and an effect counts once however many neighbours
 * give it.
 *   CRADLE: a fragile with a balloon right below and right above floats: it
 *     pulls like one more balloon (once, not once per balloon) and, as before,
 *     can't crack.
 *   STEADY FUSE: a live TNT on top of the tower, sitting right on a balloon,
 *     doesn't light when the tower tips (a bird still lights it).
 *   THREE OF A KIND: three fragile or three TNT in a row pay a bonus as they
 *     form, cracked or not (balloons keep BIG LIFT, ice cream keeps FUSED). */
const NEIGHBOUR = { kind: { fragile: 45, explosive: 75 } };
function cradled(i, st) {
  const s = st || G.stack, it = s[i];
  return !!(it && it.type === 'fragile' && s[i - 1]?.type === 'balloon' && s[i + 1]?.type === 'balloon');
}
/* balloons' worth for lift and pull: balloons plus cradled fragile crates */
function balloonCount(st) {
  const s = st || G.stack;
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i].type === 'balloon' || cradled(i, s)) n++;
  return n;
}
function steadyFuse(st) {
  const s = st || G.stack, n = s.length;
  return n >= 2 && liveTNT(s[n - 1]) && s[n - 2].type === 'balloon';
}
/* the type of a three-of-a-kind that the top crate just completed, or null */
function kindTrio(st) {
  const s = st || G.stack, n = s.length;
  if (n < 3) return null;
  const t = s[n - 1].type;
  if (!NEIGHBOUR.kind[t] || s[n - 2].type !== t || s[n - 3].type !== t) return null;
  if (n >= 4 && s[n - 4].type === t) return null; // a fourth in a row is not a new trio
  return t;
}
function stepBalance(h) {
  if (G.lesson.on) { stepLesson(h); return; }
  const n = G.stack.length, u = instability(n);
  // gravity torque, shifted by placement imbalance (bias): sloppy stacking tips the equilibrium
  let gTorq = 1.5 + Math.min(n, 10) * 0.07 + INSTAB.torque * u;
  const balloons = balloonCount();
  gTorq *= 1 - balloonLift(balloons, G.balloonTrio);
  let mean = 0;
  const L = Math.min(4, n);
  for (let i = n - L; i < n; i++) mean += G.stack[i].offset;
  mean /= L;
  // a perching bird's weight tips the tower toward its side (b.dir, the side
  // the icon's arrow shows). The tower falls away from `bias` (it is the
  // inverted pendulum's balance point), so the bird moves it the other way.
  const perchW = G.bird && G.bird.perched ? -G.bird.dir * ROUTE.birdPerchTilt : 0;
  // the road's slope under the trailer (loop P5): climbing pulls the tower
  // back, going down tips it forward; the fall angle stays measured from the
  // trailer bed. Same sign trick as the bird: the tower falls away from bias.
  {
    const rq = G.route, sl = rq && rq.phase === 'ride' ? slopeAt(rq.legLen - rq.legLeft, rq.legLen) : 0;
    G.slope = lerp(G.slope, sl, 1 - Math.exp(-3 * h));
  }
  const slopeW = ROUTE.slopeTilt * Math.sin(G.slope);
  const bias = placementTilt(mean, n) + perchW + slopeW;
  const leanT = G.leanIn * (0.9 + 1.4 * Math.abs(G.leanIn));
  // self-righting spring (springK): strong centre, weak brink plateau, none past the threshold
  const a = Math.abs(G.angle);
  let k = springK(a, n, G.leanIn);
  let damp = 2.0 + Math.min(1, G.freezeClumps * 0.25); // ice cream fusion stiffens the stack
  if (a > 0.19 && a < 0.30) damp = 2.6;               // brink brake: teeter at the edge
  // automation only: while the lean(v) hook holds, firm the pendulum so the
  // angle settles fast and stays put for deterministic captures. Real
  // pointer/keyboard lean never sets leanHold and is untouched.
  if (G.leanHold !== null && keyLean === 0 && !(pointer.down && pointer.dragged)) {
    k *= 1.8; damp *= 2.0;
  }
  G.omega += (gTorq * (Math.sin(G.angle) - Math.sin(bias)) - leanT - damp * G.omega) * h;
  G.omega += -G.angle * k * h;
  // near a fall each balloon cancels BALLOON.push of the tipping pull: a slower fall, never a hold
  G.omega -= Math.sign(G.angle) * balloonPush(balloons, a) * BALLOON.push * gTorq * Math.abs(Math.sin(G.angle)) * h;
  const rr = G.route;
  if (rr.phase !== 'ride') {
    G.omega *= Math.exp(-6 * h); G.angle *= Math.exp(-3 * h);
  }
  G.bumpKick = Math.max(0, G.bumpKick - h * 4);
  G.omega = clamp(G.omega, -3, 3);
  // taller stack = more inertia: heavier to start, heavier to stop
  G.angle += G.omega * h / (1 + Math.min(n, 12) * 0.05);
  G.angle = clamp(G.angle, -1.1, 1.1);

  // detach checks
  if (G.detachCd > 0) G.detachCd -= h;
  if (n > 0 && G.detachCd <= 0) {
    const top = G.stack[n - 1];
    const th = fallAngle(top);
    const crackAt = th * (top.type === 'fragile' ? CRACK.tiltFragile : CRACK.tiltOther);
    if (top.type !== 'explosive' && Math.abs(G.angle) > crackAt && Math.abs(G.angle) <= th) {
      crackCrate(top, crateX(n - 1), RACK_Y + G.camOff - (n - 0.5) * PARCEL_H);
    }
    if (Math.abs(G.angle) > THHARD) {
      // full collapse: everything goes
      let c = G.stack.length;
      const stop0 = G.route.stop;
      while (c > 0 && G.stack.length) { detachTop('collapse'); c--; if (G.over || G.route.stop !== stop0) break; }
    } else if (Math.abs(G.angle) > th) {
      detachTop('tilt');
      G.detachCd = 0.35;
    }
  }
  if (G.route.phase === 'ride') safeBalance(h);
}
/* a safe steadies the tower low down and drags it up high, unless a balloon
 * beside it takes the weight */
const SAFE = { high: 8, low: -0.2, drag: 0.35, cap: 0.6 };
function safeBalance(h) {
  const s = G.stack, n = s.length;
  let f = 0;
  for (let i = 0; i < n; i++) {
    const it = s[i];
    if (it.type !== 'safe') continue;
    const high = i >= SAFE.high, lifted = high && (s[i - 1].type === 'balloon' || s[i + 1]?.type === 'balloon');
    if (lifted && !it.airlift) popup(crateX(i), RACK_Y + G.camOff - (i + 0.5) * PARCEL_H, tr('pop.airlift'), '#7fe3ff', 21);
    it.airlift = lifted;
    if (!lifted) f += high ? SAFE.drag : SAFE.low;
  }
  if (!f) return;
  const gTorq = 1.5 + Math.min(n, 10) * 0.07 + INSTAB.torque * instability(n); // balloons do not lighten this
  G.omega += gTorq * clamp(f, -SAFE.cap, SAFE.cap) * Math.sin(G.angle) * h;
}

/* danger you can feel without the meter (3.1-3.3): one ratio against the top
 * crate's fall angle drives the creak, the single warning tick and the music
 * muffle. Purely presentational — it never touches angle, omega or the stack. */
const DANGER = { tick: 0.72, rearm: 0.6 };
function updateDanger() {
  const active = G.running && !G.over && !G.paused && G.stack.length > 0;
  const d = active ? Math.abs(tiltRatio()) : 0;
  G.danger = d;
  G.supportTol = supportTol(); // one shared support boundary for sim + telegraph
  if (d >= DANGER.tick && G.dangerArmed) {
    G.dangerArmed = false;
    buzz('danger');
  } else if (d < DANGER.rearm) G.dangerArmed = true;
  AUDIO.creak(d, active);
  AUDIO.muffle(d, active);
  /* the balloons' pull, 0..1, for the 3D bunch (strings go tight, the bunch
   * leans away from the fall) and a soft whoosh once per approach */
  G.balloonTrio = balloonTrio();
  const nb = active ? Math.min(BALLOON.max, balloonCount()) : 0;
  const pull = nb ? balloonPush(nb, Math.abs(G.angle)) / BALLOON.max : 0;
  G.balloonPush = pull;
  if (pull > 0 && G.balloonArmed !== false) { G.balloonArmed = false; AUDIO.lift(nb); }
  else if (pull <= 0 && d < BALLOON.pushFrom - 0.1) G.balloonArmed = true;
}

function update(dt) {
  if (G.paused) { if (AUDIO.ctx) AUDIO.engine(0, false); return; }
  G.t += dt;
  if (G.mood) G.mood.t -= dt;   // rider reaction timer (3D view reads G.mood)
  if (G.route) G.route.failed = false;
  // lean input: keyboard wins, then active drag, then held hook lean, else decay
  if (keyLean !== 0) G.leanIn = keyLean;
  else if (pointer.down && pointer.dragged) G.leanIn = dragLean;
  else if (G.leanHold !== null) G.leanIn = G.leanHold;
  else if (G.leanKeep > 0) G.leanKeep = Math.max(0, G.leanKeep - dt); // released lean stays briefly for a follow-up tap
  else G.leanIn *= Math.exp(-7 * dt);
  // NO HANDS: any drag or key lean counts, however small (a gentle lean
  // still steadies the tower); only a near-zero held lean is ignored
  if (G.route && (keyLean !== 0 || (pointer.down && pointer.dragged) ||
      (G.leanHold !== null && Math.abs(G.leanIn) > BADGE.leanDead))) G.legLeaned = true;
  // speed
  if (G.running) {
    const ph = G.route.phase;
    if (ph !== 'ride') G.speed = ph === 'brake' ? Math.max(0, G.speed - G.speed * dt * 4 - dt * 2) : 0; // brake at the stop
    else {
      const r0 = G.route, p = r0.legLen > 0 ? 1 - r0.legLeft / r0.legLen : 0;
      G.rampP = clamp(p, 0, 1);          // render3d widens the view over the last stretch
      if (G.speedOverride !== null) G.speed = lerp(G.speed, G.speedOverride, 1 - Math.exp(-3 * dt));
      else G.speed = lerp(G.speed, legSpeedAt(p) * slopeSpeed(slopeAt(r0.legLen - r0.legLeft, r0.legLen)), 1 - Math.exp(-1.5 * dt)); // pulls away, ramps up, slows uphill
    }
    if (ph !== 'ride') G.rampP = 0;
    G.closeOut = Math.max(0, (G.closeOut || 0) - dt);
    G.dist += G.speed * dt;
    G.scoreF += G.speed * dt * 0.5;
    if (!G.over) updateRoute(dt);
  }
  const norm = clamp((G.speed - 6) / 8, 0, 1);

  // swing
  if (G.running) {
    G.swingPhase += (2.1 + G.speed * 0.09) * dt;
    if (G.parcel) {
      // carrying
    } else if (G.incoming > 0) {
      G.incoming -= dt / 0.35;
      if (G.incoming <= 0) {
        G.incoming = 0; G.parcel = G.hold; G.hold = null; AUDIO.pop();
        // the player's pace between crates, for the queue's plan and its last crate
        if (G.route && G.route.phase === 'ride') G.route.handed = (G.route.handed || 0) + 1;
      }
    } else {
      G.reload -= dt;
      if (G.reload <= 0) {
        G.incoming = 1;
        G.hold = G.preview;
        G.preview = nextParcel();
      }
    }
  }

  // buffered tap: a press made during the handout/reload/close-out fires as
  // soon as the parcel is ready instead of being eaten
  if (G.dropBuf > 0) {
    if (!G.running || G.over || !G.route || G.route.phase !== 'ride') G.dropBuf = 0;
    else {
      G.dropBuf -= dt;
      if (canDropNow()) { G.dropBuf = 0; fireDrop(); }
      else if (G.dropBuf <= 0) G.dropBuf = 0;
    }
  }

  // pendulum physics (fixed 120 Hz substeps so balance feel does not depend on frame rate)
  if (G.running && !G.over) {
    prepHazards();
    physAcc += dt;
    let steps = 0;
    const stop0 = G.route.stop, phase0 = G.route.phase;
    while (physAcc >= PHYS_DT - 1e-9 && steps < 32) {
      physAcc -= PHYS_DT; steps++;
      stepBalance(PHYS_DT);
      if (G.over || !G.running || G.route.stop !== stop0 || G.route.phase !== phase0) { physAcc = 0; break; }
    }
    if (steps >= 32) physAcc = 0;
    updateLesson();
    teachTypes();
    birdHint();
    // synergy teach hints (once per run, in the player's terms)
    const nxt = G.parcel || G.hold || G.preview;
    if (nxt) {
      if (defuseReady() && !G.hintDefuse && hintFree()) {
        G.hintDefuse = true;
        showHint(tr('hint.defuser'), '#9fe8ff', 3.4);
        AUDIO.pop();
      }
      const nn = G.stack.length;
      if (nxt.type === 'icecream' && !G.hintFreeze && hintFree() && nn >= 2 && !G.stack[nn - 1].frozen &&
          G.stack[nn - 1].type === G.stack[nn - 2].type) {
        G.hintFreeze = true;
        showHint(tr('hint.pairIce'), '#9fe8ff', 3.2);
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
  const target = Math.max(0, (RACK_Y - 370) - topUn);   // same scroll point as when the rack sat at 690
  G.camOff = lerp(G.camOff, target, 1 - Math.exp(-6 * dt));

  // biome escalation tracks the tower height: visible within a normal run
  // G7: full city holds through mid stacks (~12 crates) so default/beauty
  // framing stays a dense street diorama — cloud sea only after that
  if (G.running && !G.over) {
    const targetDepth = Math.pow(clamp((G.stack.length - 12) / 20, 0, 1), 1.25);
    G.depth = lerp(G.depth, targetDepth, 1 - Math.exp(-1.5 * dt));
    if (window.__beauty) G.depth = Math.min(G.depth, 0.04);
  }
  G.intensity = clamp(0.35 + norm * 0.45 + Math.min(G.combo, 6) * 0.07, 0, 1);
  updateRival(dt, G.stack.length);
  updateSkyLife(dt, G.depth);
  if (!MUSIC.started && AUDIO.ctx) MUSIC.start();
  updateDanger();
  MUSIC.tick(G.intensity, G.running && !G.over);

  // debris
  const groundY = 769 + G.camOff; // world ground line (wheel contact) in design space
  for (let i = G.debris.length - 1; i >= 0; i--) {
    const d = G.debris[i];
    if (d.kind === 'float') {
      d.y += d.vy * dt; d.x += d.vx * dt + Math.sin(G.t * 4) * 20 * dt; d.rot += dt;
      if (d.y < -60) G.debris.splice(i, 1);
      continue;
    }
    d.vy += 1500 * dt;
    d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.vr * dt;
    if (d.bomb) d.x = clamp(d.x, 24, VW - 24); // a missed live explosive always reaches the street
    else if (d.x < -90 || d.x > VW + 90) { G.debris.splice(i, 1); continue; }
    if (d.kind === 'falling') {
      const ty = RACK_Y + G.camOff - (G.stack.length + 0.5) * PARCEL_H;
      if (d.y >= ty) {
        /* support rule: a parcel whose center is past the edge of the one
         * below topples off instead of snapping onto the pile */
        const ax = aimX();
        if (G.stack.length > 0 && Math.abs(d.x - ax) > supportTol()) {
          const dir = Math.sign(d.x - ax) || 1;
          G.combo = 0; G.perfRun = 0;
          if (G.towerBadge) G.towerBadge.lost++;
          G.omega += dir * 0.16;
          G.shakeT = 0.22; G.shakeMag = 3;
          AUDIO.fall(); buzz('miss');
          /* a missed explosive keeps falling and goes off on the street:
           * the blast knocks the top 2 crates off, the run goes on */
          const live = d.type === 'explosive' && !d.defused;
          failPopup(d.x, ty - 26, live ? tr('pop.lookOut') : tr('pop.missed'), live ? '#ff8a6a' : '#ffb3ac', 18, live);
          d.kind = 'lost'; d.vx = dir * 130; d.vy = -90; d.vr = dir * rnd(2, 4);
          if (live) d.bomb = true;
        } else { attach(d); continue; }
      }
    }
    if (d.y > groundY - 10) {
      if (d.tossed) { G.debris.splice(i, 1); continue; }
      if (d.bomb) {
        groundBlast(d.x, groundY - 10);
        G.debris.splice(i, 1);
        continue;
      }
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
  if (G.feed) { G.feed.t -= dt; if (G.feed.t <= 0) G.feed = null; }
  if (G.badgeToast && !badgeToastHidden()) { G.badgeToast.t -= dt; if (G.badgeToast.t <= 0) nextBadgeToast(); }
  if (G.hint) {
    G.hint.t -= dt;
    if (G.hint.teach && G.running && !G.over && !SEEN.has(G.hint.teach) && G.hint.max - G.hint.t >= TEACH_READ) markSeen(G.hint.teach);
    if (G.hint.t <= 0) G.hint = null;
  }
  G.passFlash = Math.max(0, G.passFlash - dt * 1.1);
  if (G.flashT > 0) G.flashT -= dt;

  // birds (more frequent while the mid-sky band needs life at 6-14 crates)
  birdTimer -= dt;
  if (birdTimer <= 0) {
    birdTimer = (G.stack.length >= 6 && G.stack.length <= 14 && !G.over) ? rnd(1.6, 3.6) : rnd(4, 9);
    const b = birds.find(b => !b.on);
    if (b) { b.on = true; b.x = -40; b.y = rnd(90, 260); b.vx = rnd(40, 80); b.t = 0; }
  }
  for (const b of birds) {
    if (!b.on) continue;
    b.t += dt; b.x += (b.vx + G.speed * 2) * dt;
    if (b.x > VW + 60) b.on = false;
  }

  // after the falling crates, so one landing on the last frame still counts
  updateFuse(dt);
  // engine sound
  AUDIO.engine(norm, G.running && !G.over);

  // HUD string cache
  const sc = Math.floor(G.scoreF + G.bonus);
  if (sc !== hud.score) { hud.score = sc; hud.scoreTxt = String(sc); }
  const kmh = Math.round(G.speed * 3.6);
  if (kmh !== hud.speed) { hud.speed = kmh; hud.speedTxt = kmh + ' km/h'; }
  if (G.route) {
    // rebuilt only when the stop, phase or whole metres change
    const r = G.route, lm = Math.ceil(r.legLeft);
    const key = r.stop * 1e6 + (r.phase === 'ride' ? lm : r.phase === 'brake' ? -1 : r.phase === 'choose' ? -3 : -2);
    if (key !== hud.signKey) {
      hud.signKey = key;
      const where = r.phase === 'ride' ? lm + ' m' : r.phase === 'brake' ? tr('hud.arriving') : r.phase === 'choose' ? tr('hud.deliverQ') : tr('hud.delivery');
      hud.signTxt = tr('hud.sign', { stop: r.stop, name: r.customer, where });
      hud.signW = -1; // measured again at draw time
    }
  }
  if (G.stack.length !== hud.stack) { hud.stack = G.stack.length; hud.stackTxt = '×' + G.stack.length; }
  syncSR(false);
}

/* ============================== drawing ============================ */
/* R4: the world lives in WebGL (render3d.js); this overlay canvas keeps the
 * HUD language, and draws text popups + beat rings at projected world points. */

function drawPopups() {
  /* the DELIVERED close-up owns the payoff frame: a MILESTONE peeking from
   * behind the results panel reads as a glitch, not a reward */
  if (G.route && G.route.phase === 'done' && G.route.panel) return;
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  // Resolve overlaps after projection: a tall tower compresses world space, not text.
  let floor = bannerYs(!!G.hint).feed - 18;
  const ceiling = REQ_Y + REQ_H + 5;
  /* at the brink the miss/fail label would sit right over the bending stack:
   * keep the tower clear while danger is above 0.6 */
  const brink = G.running && !G.over && !G.paused && G.danger > 0.6;
  for (let i = 0; i < POPS.length; i++) {
    const p = POPS[(popIdx + POPS.length - 1 - i) % POPS.length];
    if (!p.on || p.hide) continue;
    if (brink && p.tag === 'fail' && !p.protect) continue;
    const a = clamp(p.life / p.max, 0, 1);
    const age = p.max - p.life;
    const sc = age < 0.16 ? 0.5 + (age / 0.16) * 0.65 : 1.15 - Math.min(1, (age - 0.16) / 0.14) * 0.15;
    // anchor stored in design-with-cam space; project through the split-scale
    // display mapping so popups ride the compressed tower, not the sim top
    const hRaw = 769 + G.camOff - p.y;   // design -> world height (ground at 769)
    const hy = p.raw ? hRaw : (R3D.dispW ? R3D.dispW(hRaw) : hRaw);
    const wp = R3D.project(p.x - (VW / 2 - 14), hy + (1 - a) * 34, p.z === undefined ? 24 : p.z);
    if (!wp.vis) continue;
    cx2.globalAlpha = Math.min(1, a * 2);
    cx2.save();
    const size = Math.max(p.size, hudPx(0, 13) / 1.15);
    cx2.font = 'italic 900 ' + size * 1.15 + 'px "Barlow Condensed", system-ui, sans-serif';
    const tw = textW(p.txt);
    const scale = Math.min(sc, (VW - SAFE_L - SAFE_R) / (tw + 18));
    const half = (tw / 2 + 9) * scale;
    const dy = size * 0.78 * scale;
    const y = clamp(wp.y, ceiling + dy, floor - dy);
    if (floor - 2 * dy < ceiling) { cx2.restore(); break; }
    floor = y - dy - 4;
    cx2.translate(clamp(wp.x, SAFE_L + half, VW - SAFE_R - half), y);
    cx2.scale(scale, scale);
    roundChip(-tw / 2 - 9, -size * 0.78, tw + 18, size * 1.5, Math.min(9, size * 0.5), '#142742', p.col, 2, 2);
    cx2.lineJoin = 'round';
    cx2.lineWidth = 4; cx2.strokeStyle = 'rgba(8,14,26,0.6)';
    cx2.strokeText(p.txt, 0, 0);
    cx2.fillStyle = p.col;
    cx2.fillText(p.txt, 0, 0);
    cx2.restore();
  }
  cx2.globalAlpha = 1;
}

/* overtaking beat: twin expanding rings on both towers (projected) */
function drawPassFX() {
  if (G.passFlash <= 0 || !SETTINGS.flash || !SETTINGS.motion) return;
  const a = clamp(G.passFlash, 0, 1);
  const rad = 24 + (1 - a) * 110;
  cx2.globalAlpha = a * 0.85;
  const rp = R3D.rivalTopScreen();
  if (rp.vis) {
    cx2.strokeStyle = '#ffd447'; cx2.lineWidth = 5;
    cx2.beginPath(); cx2.arc(rp.x, rp.y, rad, 0, TAU); cx2.stroke();
  }
  const sp = R3D.stackTopScreen();
  if (sp.vis) {
    cx2.strokeStyle = '#4ee3a5';
    cx2.beginPath(); cx2.arc(sp.x, sp.y, rad * 0.8, 0, TAU); cx2.stroke();
  }
  cx2.globalAlpha = 1;
}

/* ------------------------------- HUD ------------------------------- */
/* HUD rects that must never overlap (tests/loop4 checks them per width).
 * The sign sits in its own row under the tilt meter (pointer ends ~y98),
 * clear of the NEXT preview and of the multiplier ring (pulses to R 31). */
let SIGN_Y = 102;
/* HUD type. The canvas scales with the screen height, so small text also has a
 * minimum in real CSS px (growth stops at S 0.65, where the boxes would burst).
 * hudFont = slanted 900 for values, actions and events; labelFont = upright 800
 * for the quiet labels that name them. */
const FF = 'px "Barlow Condensed", system-ui, sans-serif';
const hudPx = (size, min) => Math.max(size, Math.round(10 * min / Math.max(S, 0.65)) / 10);
const hudFont = (size, min) => 'italic 900 ' + hudPx(size, min) + FF;
const labelFont = (size, min) => '800 ' + hudPx(size, min) + FF;
const LIVES_W = 58; // the three hearts, before the customer's name
const SIGN_H = 28, SIGN_PAD = 52, signFont = () => hudFont(16, 13);
let REQ_Y = 134;
const REQ_H = 26, reqFont = () => hudFont(15, 13);
function hudLayout(vw, textW, reqTextW, withPortrait) {
  const next = { x: vw - SAFE_R - 62, y: HUD_TOP, w: 62, h: 62 };
  const ring = { x: vw - SAFE_R - 62, y: HUD_TOP + 61, w: 62, h: 62 };
  const w = Math.min(textW + SIGN_PAD + 12, ring.x - 6 - SAFE_R);
  const x = Math.max(SAFE_L, Math.min(vw / 2 - w / 2, ring.x - 6 - w));
  // request chip under the sign, same column rules (clear of the ring)
  const rw = Math.min((reqTextW || 0) + 24, ring.x - 6 - SAFE_R);
  const rx = Math.max(SAFE_L, Math.min(vw / 2 - rw / 2, ring.x - 6 - rw));
  const out = { sign: { x, y: SIGN_Y, w, h: SIGN_H }, req: { x: rx, y: REQ_Y, w: rw, h: REQ_H }, next, ring,
    textMax: w - SIGN_PAD - 12, reqMax: rw - 24 };
  if (!withPortrait) return out;
  // portrait on the left, sign and chip left-aligned beside it
  const small = vw < 360, P = small ? 46 : 54, max = ring.x - 6 - SAFE_L - P - 2;
  const sw = Math.min(textW + SIGN_PAD + 12, max), qw = Math.min((reqTextW || 0) + 24, max);
  const group = P + 2 + Math.max(sw, qw), gx = Math.max(SAFE_L, Math.min(vw / 2 - group / 2, ring.x - 6 - group));
  out.portrait = { x: gx, y: small ? SIGN_Y + 4 : SIGN_Y, w: P, h: P };
  Object.assign(out.sign, { x: gx + P + 2, w: sw });
  Object.assign(out.req, { x: gx + P + 2, w: qw });
  out.textMax = max - SIGN_PAD - 12; out.reqMax = max - 24; // the room there is, however short the text
  return out;
}
function drawPortrait(q, img, bg) {
  cx2.save();
  rr(cx2, q.x, q.y, q.w, q.h, 10); // our own path: roundChip leaves its gloss strip as the last one
  cx2.fillStyle = bg; cx2.fill();
  cx2.clip();
  cx2.drawImage(img, q.x, q.y, q.w, q.h);
  cx2.restore();
  cx2.strokeStyle = '#142742'; cx2.lineWidth = 2.5; rr(cx2, q.x, q.y, q.w, q.h, 10); cx2.stroke();
  cx2.strokeStyle = '#ffd447'; cx2.lineWidth = 1.5; rr(cx2, q.x - 2, q.y - 2, q.w + 4, q.h + 4, 12); cx2.stroke();
}
function heart(x, y, r) {
  cx2.beginPath();
  cx2.moveTo(x, y + r);
  cx2.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.5, x, y - r * 0.5);
  cx2.bezierCurveTo(x + r * 0.7, y - r * 1.5, x + r * 1.6, y - r * 0.2, x, y + r);
  cx2.closePath();
}
/* a life on the console: dark keyline first, so it holds over any scenery; a
 * lost one keeps only its outline (shape, not just colour, tells them apart) */
function drawLife(x, y, r, on) {
  heart(x, y, r);
  cx2.lineJoin = 'round';
  cx2.strokeStyle = 'rgba(8,19,38,0.9)'; cx2.lineWidth = 3.5; cx2.stroke();
  if (on) { cx2.fillStyle = '#ff6a5e'; cx2.fill(); }
  else { cx2.strokeStyle = 'rgba(255,255,255,0.6)'; cx2.lineWidth = 1.4; cx2.stroke(); }
}
/* the icon's screen y: just above the road under the rig (the 3D camera pins
 * it near y 690 at any tower height), kept above the badge toast */
function roadWarnY() {
  const gy = R3D.ok && R3D.project ? R3D.project(40, 0, 0).y : 769 + G.camOff;
  return clamp(gy - 50, VH * 0.45 + SAFE_T, badgeToastRect(VW, 0).y - 30);
}
/* edge icon for the incoming bird (loop P4): on the right edge at the height
 * it flies, from its call until just before it reaches the tower, with the
 * arrow of the side it pushes (always backward: it flies from the front) */
function birdWarnY(level) {
  const h = (769 - RACK_Y) + level * PARCEL_H;
  const sy = R3D.ok && R3D.project ? R3D.project(160, R3D.dispW ? R3D.dispW(h) : h, 0).y : RACK_Y + G.camOff - level * PARCEL_H;
  return clamp(sy, 150 + SAFE_T, roadWarnY() - 54);
}
function drawBirdWarn() {
  const b = G.bird, r = G.route;
  if (!b || !r || r.phase !== 'ride' || G.over) return;
  if (b.crossed && !b.perched) return;
  const tt = b.tc - r.t;
  // a percher's icon stays up while it sits, so its side stays on screen
  const a = b.perched ? 1 : clamp(tt / 0.3, 0, 1) * clamp((ROUTE.birdLead - tt) / 0.15, 0, 1);
  if (a <= 0) return;
  const tnt = liveTNT(birdTarget(b));   // aimed at a live TNT: red, with a TNT tag, so the player covers it
  const x = VW - SAFE_R - 22, y = birdWarnY(b.level), col = tnt ? '#ff5a4a' : b.perch ? '#ffe08a' : '#cfe3f5';
  const pulse = SETTINGS.motion ? 1 + 0.08 * Math.sin(G.t * (10 + (ROUTE.birdLead - tt) * 14)) : 1;
  cx2.save();
  cx2.globalAlpha = a; cx2.translate(x, y); cx2.scale(pulse, pulse);
  roundChip(-28, -23, 56, 46, 12, 'rgba(16,28,48,0.78)', col);
  // push arrow (right = forward)
  cx2.fillStyle = '#ffffff';
  cx2.beginPath();
  cx2.moveTo(b.dir * 17, -9);
  cx2.lineTo(b.dir * 6, -17); cx2.lineTo(b.dir * 6, -12.5);
  cx2.lineTo(-b.dir * 15, -12.5); cx2.lineTo(-b.dir * 15, -5.5);
  cx2.lineTo(b.dir * 6, -5.5); cx2.lineTo(b.dir * 6, -1);
  cx2.closePath(); cx2.fill();
  // grey bird with an orange beak, flying left
  cx2.fillStyle = '#8f99a6';
  cx2.beginPath(); cx2.ellipse(2, 11, 10, 5, 0, 0, Math.PI * 2); cx2.fill();
  cx2.beginPath(); cx2.arc(-8, 8, 4.2, 0, Math.PI * 2); cx2.fill();
  cx2.fillStyle = '#ff9a2a';
  cx2.beginPath(); cx2.moveTo(-12, 7); cx2.lineTo(-18, 9); cx2.lineTo(-12, 10.5); cx2.closePath(); cx2.fill();
  cx2.strokeStyle = '#c3ccd6'; cx2.lineWidth = 3; cx2.lineCap = 'round';
  const fl = Math.sin(G.t * 18) * 4;
  cx2.beginPath(); cx2.moveTo(0, 9); cx2.lineTo(7, 1 - fl); cx2.lineTo(14, 4 - fl); cx2.stroke();
  if (b.perch) { // it lands: legs down onto a small crate
    cx2.strokeStyle = '#ff9a2a'; cx2.lineWidth = 2;
    cx2.beginPath(); cx2.moveTo(-1, 15); cx2.lineTo(-2, 19); cx2.moveTo(4, 15); cx2.lineTo(5, 19); cx2.stroke();
    cx2.fillStyle = '#c99a5e'; cx2.fillRect(-9, 19, 20, 3);
  }
  if (tnt) {
    roundChip(-27, -34, 30, 15, 5, '#e8382c', '#ffffff', 2, 1);
    cx2.fillStyle = '#ffffff'; cx2.font = hudFont(11.5, 11);
    cx2.textAlign = 'center'; cx2.textBaseline = 'middle'; cx2.fillText('TNT', -12, -26.5);
  }
  cx2.restore();
}
/* the next ramp (loop P5): its start in s (planned, as for holes), or 0 */
function nextRamp() {
  const r = G.route;
  if (!r || r.phase !== 'ride' || !r.prof || !r.prof.length) return null;
  const pos = r.legLen - r.legLeft;
  for (const q of r.prof) {
    if (pos >= q.b) continue;
    const on = pos >= q.a;
    const eta = on ? 0 : (G.speedOverride !== null || q.t === undefined ? (q.a - pos) / Math.max(0.5, G.speed) : Math.max(0.001, q.t - r.t));
    return { q, on, eta };
  }
  return null;
}
/* edge icon for a ramp (loop P5): at road height,
 * from ROUTE.slopeLead s before the ramp until 1.2 s onto it (dimmer there): a
 * road wedge going up or down and the arrow of the side the tower is pulled
 * (back when climbing, forward going down). Steeper ramps get a thicker wedge. */
function drawSlopeWarn() {
  const nr = nextRamp();
  if (!nr || G.over || (!nr.on && nr.eta > ROUTE.slopeLead)) return;
  const r = G.route, onFor = nr.on ? (nr.q.t === undefined ? 99 : r.t - nr.q.t) : 0;
  if (nr.on && onFor > 1.2) return; // on the ramp the tower and the road show it; the icon goes
  const up = nr.q.g > 0, dir = up ? -1 : 1, steep = Math.abs(nr.q.g) / (8 * Math.PI / 180);
  const a = nr.on ? 0.6 * clamp((1.2 - onFor) / 0.3, 0, 1) : clamp((ROUTE.slopeLead - nr.eta) / 0.15, 0, 1);
  const x = VW - SAFE_R - 30, y = roadWarnY(), col = '#9fe8b0';
  cx2.save();
  cx2.globalAlpha = a; cx2.translate(x, y);
  roundChip(-28, -23, 56, 46, 12, 'rgba(16,28,48,0.78)', col);
  cx2.fillStyle = '#ffffff';
  cx2.beginPath();
  cx2.moveTo(dir * 17, -9);
  cx2.lineTo(dir * 6, -17); cx2.lineTo(dir * 6, -12.5);
  cx2.lineTo(-dir * 15, -12.5); cx2.lineTo(-dir * 15, -5.5);
  cx2.lineTo(dir * 6, -5.5); cx2.lineTo(dir * 6, -1);
  cx2.closePath(); cx2.fill();
  // the road: flat, then up or down
  const rise = 6 + 8 * steep;
  cx2.fillStyle = '#3b4250';
  cx2.beginPath();
  cx2.moveTo(-22, 16); cx2.lineTo(-6, 16);
  cx2.lineTo(22, up ? 16 - rise : 16 + Math.min(4, rise * 0.3));
  cx2.lineTo(22, 20); cx2.lineTo(-22, 20); cx2.closePath(); cx2.fill();
  cx2.strokeStyle = col; cx2.lineWidth = 2;
  cx2.beginPath(); cx2.moveTo(-22, 16); cx2.lineTo(-6, 16); cx2.lineTo(22, up ? 16 - rise : 16 + Math.min(4, rise * 0.3)); cx2.stroke();
  cx2.restore();
}
function drawClosePanel() {
  const r = G.route;
  if (!r || r.phase !== 'done' || !r.panel) return;
  const a = clamp(r.since / 0.25, 0, 1), sc = 0.85 + 0.15 * a;
  const h = 20 + r.panel.reduce((sum, l) => sum + l.s + 10, 0), w = Math.min(270, VW - 2 * SAFE_L);
  const x = VW / 2 - w / 2, y = Math.round(VH * 0.3 + SAFE_T);
  cx2.save();
  cx2.globalAlpha = a;
  cx2.translate(VW / 2, y + h / 2); cx2.scale(sc, sc); cx2.translate(-VW / 2, -(y + h / 2));
  roundChip(x, y, w, h, 18, '#0f3a2b', '#ffd447', 3, 6);
  rr(cx2, x + 6, y + 6, w - 12, h - 12, 13);
  cx2.strokeStyle = 'rgba(255,255,255,0.10)'; cx2.lineWidth = 1.5; cx2.stroke();
  cx2.fillStyle = 'rgba(255,212,71,0.85)';
  for (const [bx, by] of [[x + 15, y + 15], [x + w - 15, y + 15], [x + 15, y + h - 15], [x + w - 15, y + h - 15]]) {
    cx2.beginPath(); cx2.arc(bx, by, 2.2, 0, TAU); cx2.fill();
  }
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  let ly = y + 10;
  for (const l of r.panel) {
    cx2.font = 'italic 900 ' + l.s * 1.15 + 'px "Barlow Condensed", system-ui, sans-serif';
    cx2.shadowColor = 'rgba(4,14,10,0.6)'; cx2.shadowOffsetY = 2;
    cx2.fillStyle = l.c;
    cx2.fillText(l.t, VW / 2, ly + l.s / 2 + 2, w - 24);
    ly += l.s + 10;
  }
  cx2.restore();
}
/* shade a colour toward white (f>0) or black (f<0); cached, called per chip */
const SHADE_CACHE = new Map();
function shadeCol(col, f) {
  const key = col + '|' + f;
  const hit = SHADE_CACHE.get(key);
  if (hit) return hit;
  let r = 255, g = 255, b = 255, a = 1;
  const hx = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(col);
  if (hx) {
    let h = hx[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
  } else {
    const q = /^rgba?\(([^)]+)\)$/i.exec(col);
    if (q) { const p = q[1].split(',').map(Number); r = p[0]; g = p[1]; b = p[2]; a = p.length > 3 ? p[3] : 1; }
  }
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  else { const k = 1 + f; r *= k; g *= k; b *= k; }
  const out = 'rgba(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ',' + a + ')';
  SHADE_CACHE.set(key, out);
  return out;
}
/* arcade plaque chip: dark keyline, bevelled fill, rim light, hard base lip.
 * Every HUD element (plate, chips, buttons, banners, popups) goes through this
 * so the whole overlay speaks one cabinet language. */
function roundChip(x, y, w, h, r, fill, stroke, lw, lip) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  const lipH = lip === undefined ? 2 : lip;
  const baseLw = lw || 2.5;
  if (lipH > 0) {
    rr(cx2, x, y + lipH, w, h, rad);
    cx2.fillStyle = 'rgba(5,12,24,0.5)';
    cx2.fill();
  }
  rr(cx2, x, y, w, h, rad);
  cx2.strokeStyle = '#081326';
  cx2.lineWidth = baseLw + 2.5;
  cx2.stroke();
  const gr = cx2.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, shadeCol(fill, 0.2));
  gr.addColorStop(0.5, fill);
  gr.addColorStop(1, shadeCol(fill, -0.24));
  cx2.fillStyle = gr;
  cx2.fill();
  if (h >= 18 && rad >= 4) {
    cx2.strokeStyle = 'rgba(255,255,255,0.22)';
    cx2.lineWidth = Math.max(1.2, Math.min(2.4, h * 0.055));
    cx2.lineCap = 'round';
    cx2.beginPath();
    cx2.moveTo(x + rad + 1, y + 3.2);
    cx2.lineTo(x + w - rad - 1, y + 3.2);
    cx2.stroke();
    cx2.lineCap = 'butt';
  }
  if (stroke) {
    rr(cx2, x, y, w, h, rad);
    cx2.strokeStyle = stroke;
    cx2.lineWidth = baseLw;
    cx2.stroke();
  }
}

/* the lit fuse on the TNT crate's own face (never above it: that is the drop
 * line): spark, seconds left, and one ring arc per second */
function drawFuse() {
  const it = litTNT();
  if (!it || !G.route || G.route.phase !== 'ride' || G.over) return;
  const i = G.stack.length - 1;
  let c = R3D.ok && R3D.crateScreen ? R3D.crateScreen(i) : null;
  if (!c || !c.vis) c = { x: crateX(i), y: RACK_Y + G.camOff - (i + 0.5) * PARCEL_H, hw: 26, hh: PARCEL_H / 2 };
  const r = clamp(c.hh - 7, 14, 18), x = c.x + c.hw - r - 1, y = c.y - c.hh + r + 1;
  const sec = Math.ceil(it.fuse);
  cx2.save();
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  cx2.fillStyle = '#142742';
  cx2.beginPath(); cx2.arc(x, y, r, 0, TAU); cx2.fill();
  cx2.strokeStyle = '#ffd447'; cx2.lineWidth = 3;
  const seg = TAU / TNT_FUSE.t;
  for (let k = 0; k < sec; k++) {
    cx2.beginPath(); cx2.arc(x, y, r - 1.5, -TAU / 4 + k * seg + 0.1, -TAU / 4 + (k + 1) * seg - 0.1); cx2.stroke();
  }
  cx2.font = '900 ' + Math.round(r * 1.4) + 'px "Barlow Condensed", system-ui, sans-serif';
  cx2.fillStyle = '#ffffff';
  cx2.fillText(String(sec), x, y + 1);
  // spark on a short stub, blinking at 2 Hz (solid without flash, still without motion)
  const sx = x - r - 1, sy = y - r + 6;
  cx2.strokeStyle = '#142742'; cx2.lineWidth = 3;
  cx2.beginPath(); cx2.moveTo(x - r * 0.7, y - r * 0.7); cx2.lineTo(sx, sy); cx2.stroke();
  const on = !SETTINGS.flash || !SETTINGS.motion || Math.sin(G.t * TAU * 2) > 0;
  cx2.fillStyle = on ? '#fff1b0' : '#ff6a3e';
  cx2.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = k * TAU / 8, q = k % 2 ? 3 : 7;
    cx2.lineTo(sx + Math.cos(a) * q, sy + Math.sin(a) * q);
  }
  cx2.fill();
  cx2.restore();
}
function drawHUD() {
  /* beauty capture: skip secondary chrome so critic compares world vs world */
  const beauty = !!window.__beauty;
  const mTop = HUD_TOP;
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  // Keep speed and distance inside the score plate, clear of NEXT and combo.
  const plate = Math.min(154, VW / 2 - SAFE_R - 72);
  const stats = !beauty && plate >= 96;
  const statW = plate >= 140 ? 66 : 48; // wide consoles (short screens) leave room for bigger labels
  const scoreW = stats ? 2 * plate - 2 * statW - 20 : 2 * plate - 16;
  const sp = 1 + Math.max(0, G.scorePulse) * 0.07;
  const mw = 148, mh = 15, mx = VW / 2 - mw / 2, my = HUD_ROW2 + 2;
  // measure the customer + request rows first: one plaque wraps every top row
  let signR = null, reqR = null, faceR = null, faceImg = null, faceBg = '', rq = '', rMet = false, rPz = 0;
  if (G.route && !beauty) {
    const who = PORTRAITS[G.route.customer];
    const face = who && R3D.ok && R3D.portrait ? R3D.portrait(who[0]) : null;
    cx2.font = signFont();
    if (hud.signW < 0 || hud.signFace !== !!face || hud.signS !== S) {
      hud.signFace = !!face; hud.signS = S;
      hud.signW = textW(hud.signTxt);
      const room = hudLayout(VW, 1e4, 0, !!face);
      let max = room.textMax; // narrow phones: shorten the name, keep the metres
      // the console starts right of the pause button: what is really left beside the photo
      if (face && VW >= 360) max = Math.min(max, room.ring.x - 2 - (SAFE_L + 50 + room.portrait.w) - LIVES_W - 10);
      if (face && (VW < 430 || hud.signW > max)) { // the stop number goes first: the plate above has it
        hud.signTxt = hud.signTxt.replace(/^#\d+ /, '');
        hud.signW = textW(hud.signTxt);
      }
      while (hud.signW > max * 1.08 && hud.signTxt.length > 8) {
        const cut = hud.signTxt.indexOf(' · ');
        if (cut < 5) break;
        hud.signTxt = hud.signTxt.slice(0, cut - 2) + '…' + hud.signTxt.slice(cut);
        hud.signW = textW(hud.signTxt);
      }
    }
    rq = requestText();
    cx2.font = reqFont();
    const H = hudLayout(VW, hud.signW, rq ? textW(rq) + 46 : 0, !!face);
    signR = H.sign;
    if (face) { faceR = H.portrait; faceImg = face; faceBg = who[1]; }
    if (rq) {
      reqR = H.req;
      rMet = requestStatus(G.route.request).met;
      rPz = G.route.reqPulse || 0;
    }
  }
  /* ONE top console: score, tilt, customer and request share a single cabinet
   * plaque, segmented by hairlines — not a stack of four floating chips */
  let x0 = VW / 2 - plate, x1 = VW / 2 + plate, y1 = mTop + 44;
  x0 = Math.min(x0, mx - 4); x1 = Math.max(x1, mx + mw + 4);
  if (G.lesson && G.lesson.on && G.lesson.state !== 'timeout') {
    x0 = Math.min(x0, mx - 22); x1 = Math.max(x1, mx + mw + 22); // room for the lean arrow
  }
  if (signR) { x0 = Math.min(x0, signR.x); x1 = Math.max(x1, signR.x + signR.w); y1 = Math.max(y1, signR.y + signR.h); }
  if (reqR) { x0 = Math.min(x0, reqR.x); x1 = Math.max(x1, reqR.x + reqR.w); y1 = Math.max(y1, reqR.y + reqR.h); }
  /* minimal glass console: one soft blurred container — no rim, frame or rules.
   * The background itself is #hudGlass (CSS backdrop blur under this canvas). */
  if (faceR) { x0 = Math.min(x0, faceR.x); y1 = Math.max(y1, faceR.y + faceR.h); }
  const panelX = Math.max(faceR && VW >= 360 ? SAFE_L + 46 : 2, x0 - 4); // clear of the pause button
  const panelW = Math.min(VW - 2, x1 + 4) - panelX;
  const panelY = mTop - 3;
  const panelH = y1 + 4 - panelY;
  syncHudGlass(!beauty, panelX, panelY, panelW, panelH);
  cx2.save();
  cx2.translate(VW / 2, mTop + 22);
  if (stats) {
    cx2.font = labelFont(12.5, 11);
    cx2.fillStyle = '#c7e4ff';
    cx2.fillText(hud.speedTxt, 6 + statW / 2 - plate, 1, statW);
    /* the sign row already carries metres-to-stop: a second bare `m` number
     * meant something different, so the plate names the stop instead */
    cx2.fillStyle = '#ffd447';
    cx2.fillText(tr('hud.stop', { n: G.route ? G.route.stop : 1 }), plate - 6 - statW / 2, 1, statW);
  }
  cx2.scale(sp, sp);
  cx2.font = 'italic 900 34.5px "Barlow Condensed", system-ui, sans-serif';
  const over = textW(hud.scoreTxt) / scoreW; // a very long score gets smaller, not squashed
  if (over > 1) cx2.scale(1 / over, 1 / over);
  cx2.shadowColor = 'rgba(4,10,22,0.75)'; cx2.shadowOffsetY = 3;
  cx2.fillStyle = '#ffffff';
  cx2.fillText(hud.scoreTxt, 0, 1);
  cx2.restore();
  /* the customer's photo is a column on the left; both rows start beside it */
  let col = panelX;
  if (faceR) {
    faceR.x = panelX + 8;
    drawPortrait(faceR, faceImg, faceBg);
    col = faceR.x + faceR.w - 4;
  }
  const colW = panelX + panelW - col;
  // customer row: hearts + name & metres + leg progress, straight on the container
  if (signR) {
    const L = signR, hy = L.y + 10;
    for (let i = 0; i < ROUTE.rep; i++) {
      drawLife(col + 15 + i * 16, hy, 6.2, i < G.route.rep);
    }
    cx2.textAlign = 'left';
    cx2.font = signFont();
    cx2.fillStyle = G.route.phase === 'ride' ? '#ffffff' : '#ffd447';
    cx2.shadowColor = 'rgba(4,10,22,0.7)'; cx2.shadowOffsetY = 1.5;
    cx2.fillText(hud.signTxt, col + LIVES_W, hy, Math.max(40, colW - LIVES_W - 10));
    cx2.shadowColor = 'transparent'; cx2.shadowOffsetY = 0;
    const routeProgress = clamp(1 - G.route.legLeft / Math.max(1, G.route.legLen), 0, 1);
    const routeX = col + 12, routeW = colW - 24, routeY = L.y + L.h - 5, routeH = 3;
    cx2.fillStyle = 'rgba(5,10,22,0.55)';
    rr(cx2, routeX, routeY, routeW, routeH, 1.5); cx2.fill();
    cx2.fillStyle = G.route.legLeft <= 60 ? (SETTINGS.motion && Math.sin(G.t * 2) > 0 ? '#fff1b0' : '#ffd447') : '#63efb1';
    rr(cx2, routeX, routeY, routeW * routeProgress, routeH, 1.5); cx2.fill();
    const markerX = routeX + routeW * routeProgress;
    cx2.fillStyle = '#fff7d0';
    cx2.fillRect(markerX - 1, routeY - 1, 2, 5);
    cx2.textAlign = 'center';
  }
  // request row: gold bonus + what the customer wants, plain text on the container
  if (reqR) {
    const R = reqR;
    const sc = 1 + 0.05 * rPz * rPz;
    cx2.save();
    cx2.translate(col + colW / 2, R.y + R.h / 2); cx2.scale(sc, sc); cx2.translate(-(col + colW / 2), -(R.y + R.h / 2));
    cx2.shadowColor = 'rgba(4,10,22,0.7)'; cx2.shadowOffsetY = 1.5;
    cx2.font = reqFont();
    cx2.fillStyle = rMet ? '#a9f5cf' : '#ffd447';
    cx2.fillText(tmult(reqBonus(G.route.request)), col + 32, R.y + R.h / 2, 44);
    const tx0 = col + 57, tx1 = col + colW - 8;
    cx2.fillStyle = rMet ? '#a9f5cf' : '#ffe9a8';
    cx2.fillText(rq, (tx0 + tx1) / 2, R.y + R.h / 2, Math.max(30, tx1 - tx0));
    cx2.restore();
    cx2.textAlign = 'center';
  }
  // tilt meter — slim LED line with a small gold needle, no frame
  const half = mw / 2;
  rr(cx2, mx, my, mw, mh, 7);
  cx2.fillStyle = 'rgba(6,14,28,0.55)'; cx2.fill();
  const SEG = 12, gap = 2, sw = (mw - gap * (SEG - 1)) / SEG;
  for (let i = 0; i < SEG; i++) {
    const au = Math.abs((i + 0.5) / SEG - 0.5) * 2; // 0 centre .. 1 edge
    const col = au > 0.66 ? '#e8564a' : au > 0.34 ? '#ffb03a' : '#54d977';
    const sx = mx + i * (sw + gap);
    rr(cx2, sx, my + 1.5, sw, mh - 3, 3);
    cx2.fillStyle = col; cx2.fill();
  }
  const tilt = tiltRatio();
  const nx = mx + half + clamp(tilt, -1, 1) * (half - 2);
  const danger = Math.abs(tilt) > 0.72;
  cx2.fillStyle = 'rgba(8,18,34,0.8)';
  cx2.fillRect(mx + half - 1, my - 1, 2, mh + 2);
  rr(cx2, nx - 2.5, my - 3, 5, mh + 6, 2.5);
  cx2.fillStyle = '#ffd447'; cx2.fill();
  cx2.strokeStyle = 'rgba(8,19,38,0.85)'; cx2.lineWidth = 1.5; cx2.stroke();
  if (G.lesson.on && G.lesson.state !== 'timeout') {
    // lean lesson: pulsing gold arrow at the side of the slim meter
    const right = G.lesson.state === 'right', ax = right ? mx + mw + 14 : mx - 14;
    const k = SETTINGS.motion ? 1 + 0.12 * Math.sin(G.t * 4) : 1;
    cx2.save();
    cx2.translate(ax, my + 7); cx2.scale(k, k);
    cx2.font = 'italic 900 23px "Barlow Condensed", system-ui, sans-serif';
    cx2.lineJoin = 'round';
    cx2.strokeStyle = 'rgba(8,18,34,0.8)'; cx2.lineWidth = 4;
    cx2.strokeText(right ? '▶' : '◀', 0, 0);
    cx2.fillStyle = '#ffd447';
    cx2.fillText(right ? '▶' : '◀', 0, 0);
    cx2.restore();
    cx2.textAlign = 'center';
  } else if (danger) {
    const ax = tilt > 0 ? Math.min(panelX + panelW - 10, mx + mw + 12) : Math.max(panelX + 10, mx - 12);
    cx2.font = 'italic 900 17px "Barlow Condensed", system-ui, sans-serif'; cx2.fillStyle = '#ff8f7a';
    cx2.fillText(tilt > 0 ? '→' : '←', ax, my + 7);
    cx2.textAlign = 'center';
  }
  if (beauty) return;
  // NEXT preview tile
  const nxr = VW - SAFE_R - 62, nyr = mTop;
  roundChip(nxr, nyr, 62, 62, 14, '#142742', '#ffbf39', 3);
  rr(cx2, nxr + 4, nyr + 4, 54, 54, 11);
  cx2.strokeStyle = 'rgba(255,255,255,0.10)'; cx2.lineWidth = 1.5; cx2.stroke();
  cx2.font = labelFont(11.5, 11);
  cx2.fillStyle = '#ffd447'; cx2.fillText(tr('hud.next'), nxr + 31, nyr + 12, 54);
  const pv = G.preview || G.hold || G.parcel;
  if (pv) {
    cx2.save();
    const P = pv.type === 'balloon' ? NEXT_PV.balloon : NEXT_PV.crate;
    cx2.translate(nxr + P.x, nyr + P.y);
    cx2.scale(P.s, P.s);
    drawParcelBody(cx2, pv.type, false);
    cx2.restore();
  } else {
    cx2.font = 'italic 900 17px "Barlow Condensed", system-ui, sans-serif';
    cx2.fillStyle = '#9fb6d8';
    cx2.fillText('…', nxr + 31, nyr + 40);
  }
  drawMultRing(VW - SAFE_R - 31, nyr + 92, 25);
  drawRoute();
  // DEFUSE telegraph — only while critical
  if (defuseReady() && R3D.ok && R3D.carryScreen) {
    const cs = R3D.carryScreen();
    if (cs.vis) {
      const pu = 0.7 + 0.3 * Math.sin(G.t * 7);
      cx2.globalAlpha = pu;
      roundChip(cs.x - 46, cs.y - 11, 92, 24, 11, '#12507a', '#9fe8ff', 2.5);
      cx2.font = hudFont(14, 11);
      cx2.fillStyle = '#e2f7ff';
      cx2.fillText(tr('hud.defuse'), cs.x, cs.y + 1, 84);
      cx2.globalAlpha = 1;
    }
  }
  const cl = carryLabel();
  const bot = VH - SAFE_B;
  if (showStackChip()) {
    roundChip(SAFE_L, bot - 58, 108, 44, 12, '#142742', '#ffbf39', 3, 3);
    const baseY = bot - (cl ? 44 : 36);
    cx2.font = labelFont(14, 11);
    cx2.fillStyle = '#c7e4ff'; cx2.textAlign = 'left';
    cx2.fillText(tr('hud.stack'), SAFE_L + 10, baseY, 52);
    cx2.font = 'italic 900 20.5px "Barlow Condensed", system-ui, sans-serif';
    cx2.textAlign = 'right'; cx2.fillStyle = '#ffd447';
    const short = G.stack.length < ROUTE.minCrates;
    cx2.fillText(short ? G.stack.length + '/' + ROUTE.minCrates : hud.stackTxt, SAFE_L + 98, baseY);
    cx2.textAlign = 'center';
    if (cl) {
      cx2.font = labelFont(12.5, 11);
      cx2.fillStyle = '#ffd447';
      cx2.fillText(cl, SAFE_L + 54, bot - 26, 98);
    }
    const toss = tossRect();
    if (toss) {
      const free = freeToss(G.parcel?.type);
      const active = free || G.refuseLeft > 0;
      roundChip(toss.x, toss.y, toss.w, toss.h, 12,
        free ? '#2fbf83' : active ? '#ffcb52' : '#2a4a76',
        free ? '#c9ffe4' : active ? '#ffe9b0' : '#4f74a5', 2.5, 4);
      cx2.font = 'italic 900 18.5px "Barlow Condensed", system-ui, sans-serif';
      cx2.fillStyle = active ? '#142742' : '#c7e4ff';
      cx2.fillText(free ? tr('hud.tossFree') : tr('hud.toss', { n: G.refuseLeft }), toss.x + toss.w / 2, bot - 36, 96);
    }
  }
  if (G.speed > 9 && G.running) {
    cx2.strokeStyle = 'rgba(255,255,255,0.18)'; cx2.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const sy = (i * 173 + (G.t * 900) % 173) % VH;
      const sx = (i * 97 + G.t * 60) % VW;
      cx2.beginPath(); cx2.moveTo(sx, sy); cx2.lineTo(sx + 22 + G.speed, sy); cx2.stroke();
    }
  }
  drawChoice();
  drawBanners();
  drawBadgeToast();
  drawFuse();
}

/* the buttons' second lines: what each number includes */
function deliverSub() { return tr(reqMult() > 1 ? 'choice.deliverSubReq' : 'choice.deliverSub', { n: G.stack.length }); }
function continueSub() {
  const m = tmult(carryMult(G.route.carry + 1));
  // no preview before the bridge: it would count crates the bridge takes
  if (levelAt(G.route.stop + 1) === 'bridge') return tr('choice.bridgeSub', { m, n: LEVELS.bridge.ask.n });
  return tr('choice.continueSub', { m, n: continuePreview() });
}
function drawChoice() {
  const r = G.route;
  if (!r || r.phase !== 'choose' || G.over) return;
  const L = chooseLayout(VW, VH);
  const left = clamp(1 - r.t / ROUTE.chooseT, 0, 1);
  const urgent = left <= 0.34; // last second: the bar tints so no tap = DELIVER is visible
  const btn = (q, fill, edge, l1, l2) => {
    roundChip(q.x, q.y, q.w, q.h, 16, fill, edge, 3, 5);
    cx2.textAlign = 'center';
    cx2.save();
    cx2.lineJoin = 'round';
    cx2.font = 'italic 900 20.5px "Barlow Condensed", system-ui, sans-serif';
    cx2.strokeStyle = 'rgba(6,16,28,0.55)'; cx2.lineWidth = 4;
    cx2.strokeText(l1, q.x + q.w / 2, q.y + 22, q.w - 12);
    cx2.fillStyle = '#ffffff'; cx2.fillText(l1, q.x + q.w / 2, q.y + 22, q.w - 12);
    cx2.font = labelFont(14, 12);
    cx2.strokeText(l2, q.x + q.w / 2, q.y + 41, q.w - 12);
    cx2.fillStyle = 'rgba(255,255,255,0.95)'; cx2.fillText(l2, q.x + q.w / 2, q.y + 41, q.w - 12);
    cx2.restore();
  };
  btn(L.deliver, '#1a7a52', urgent ? '#ffd447' : '#a9f5cf', tr('choice.deliver', { n: deliverPreview() }), deliverSub());
  if (canCarry()) btn(L.cont, '#a3570f', '#ffe2b8', tr('choice.continue'), continueSub());
  else btn(L.cont, '#4b5568', 'rgba(255,255,255,0.35)', tr('choice.maxCarry'), tr('choice.reached', { m: tmult(carryMult(r.carry)) }));
  cx2.fillStyle = 'rgba(4,12,24,0.55)'; rr(cx2, L.bar.x, L.bar.y, L.bar.w, L.bar.h, 3); cx2.fill();
  cx2.fillStyle = urgent ? '#ffd447' : '#a9f5cf'; rr(cx2, L.bar.x, L.bar.y, L.bar.w * left, L.bar.h, 3); cx2.fill();
  /* name the countdown: no tap in 3 s delivers, and the rule now says so too */
  const secs = Math.max(1, Math.ceil(ROUTE.chooseT - r.t));
  const label = tr('choice.auto', { n: secs });
  cx2.font = hudFont(11.5, 13);
  const lw = textW(label), lh = hudPx(11.5, 13) + 5;
  const lx = L.deliver.x + L.deliver.w / 2, ly = L.deliver.y + L.deliver.h + 2 + lh / 2;
  roundChip(lx - lw / 2 - 8, ly - lh / 2, lw + 16, lh, 8, '#142742', urgent ? '#ffd447' : 'rgba(233,255,241,0.45)', 1.5, 1);
  cx2.fillStyle = urgent ? '#ffd447' : '#e9fff1';
  cx2.fillText(label, lx, ly, lw);
}

function drawMultRing(x, y, R) {
  const mult = comboMult(G.combo);
  const prog = comboProg(G.combo);
  cx2.save();
  cx2.translate(x, y);
  const ps = 1 + 0.24 * G.ringPulse;
  cx2.scale(ps, ps);
  // cabinet dial: dark keyline, bevelled navy face, gold rim
  cx2.beginPath(); cx2.arc(0, 0, R + 1.5, 0, TAU);
  cx2.fillStyle = '#081326'; cx2.fill();
  cx2.beginPath(); cx2.arc(0, 0, R, 0, TAU);
  const dg = cx2.createLinearGradient(0, -R, 0, R);
  dg.addColorStop(0, '#2b4a74'); dg.addColorStop(1, '#0f1f36');
  cx2.fillStyle = dg; cx2.fill();
  cx2.strokeStyle = '#ffbf39'; cx2.lineWidth = 2.5;
  cx2.beginPath(); cx2.arc(0, 0, R - 1, 0, TAU); cx2.stroke();
  if (prog > 0) {
    cx2.strokeStyle = '#4ee3a5'; cx2.lineWidth = 4.5; cx2.lineCap = 'round';
    cx2.beginPath(); cx2.arc(0, 0, R - 6, -Math.PI / 2, -Math.PI / 2 + prog * TAU); cx2.stroke();
    cx2.lineCap = 'butt';
  }
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  cx2.font = 'italic 900 18.5px "Barlow Condensed", system-ui, sans-serif';
  cx2.fillStyle = '#ffd447';
  cx2.fillText('×' + mult, 0, G.combo >= 2 ? -6 : 1);
  if (G.combo >= 2) {
    /* the count rides inside the ring — one element, not a second chip */
    cx2.font = hudFont(11, 11);
    cx2.fillStyle = 'rgba(255,255,255,0.9)';
    cx2.fillText(String(G.combo), 0, 9, R - 6);
  }
  cx2.restore();
}

/* ROUTE altitude gauge: height read while the tower renders compressed.
 * Tier bands follow the real biome ramp (city / cloud / space), height ticks
 * every 10 crates give the absolute read, gold crate = you, red = rival. */
function drawRoute() {
  const { x: gx, y: gy, w: gw, h: gh } = GAUGE;
  const eff = G.rival ? rivalEff() : 0;
  const maxF = Math.max(24, G.stack.length + 3, eff + 3);
  const yF = n => gy + gh - clamp(n / maxF, 0, 1) * gh;
  /* altitude rail — markers stay, chrome stays quiet so the street reads */
  roundChip(gx, gy, gw, gh, 8, 'rgba(13,27,49,0.66)', 'rgba(255,212,71,0.55)', 2, 0);
  /* inverse of the depth curve in update(): depth = ((stack - 12) / 20) ^ 1.25 */
  const tierN = d => 12 + 20 * Math.pow(d, 1 / 1.25);
  const nCloud = tierN(0.2), nSpace = tierN(0.62);
  const band = (n0, n1, col) => {
    const y1 = Math.max(gy, yF(n0)), y0 = Math.min(gy + gh, yF(n1));
    if (y0 < y1 - 0.5) { cx2.fillStyle = col; cx2.fillRect(gx + 2, y0, gw - 4, y1 - y0); }
  };
  band(0, nCloud, 'rgba(84,217,119,0.16)');
  band(nCloud, nSpace, 'rgba(126,196,255,0.16)');
  band(nSpace, 1e6, 'rgba(140,110,230,0.16)');
  if ([G.parcel, G.hold, G.preview].some(p => p?.type === 'safe')) { // where a safe steadies and where it drags
    band(0, SAFE.high, 'rgba(85,237,176,0.25)');
    band(SAFE.high, maxF, 'rgba(255,106,94,0.25)');
    cx2.fillStyle = '#55edb0'; cx2.fillRect(gx + 2, yF(SAFE.high) - 1, gw - 4, 2);
  }
  cx2.font = labelFont(11.5, 11);
  const tickH = Math.max(16, hudPx(11.5, 11) + 3);
  cx2.textAlign = 'center';
  for (let t = 10; t <= maxF; t += 10) {
    const ty = yF(t);
    roundChip(gx - 4, ty - tickH / 2, gw + 8, tickH, 4, '#142742', 'rgba(255,212,71,0.6)', 1.2, 0);
    cx2.fillStyle = '#fff';
    cx2.fillText(String(t), gx + gw / 2, ty, gw);
  }
  cx2.textAlign = 'center';
  const fh = clamp(G.stack.length / maxF, 0, 1) * gh;
  if (fh > 2) {
    cx2.fillStyle = grad('altfill', c => {
      const ag = c.createLinearGradient(0, gy + gh, 0, gy);
      ag.addColorStop(0, 'rgba(84,217,119,0.75)');
      ag.addColorStop(0.6, 'rgba(255,212,71,0.75)');
      ag.addColorStop(1, 'rgba(181,140,255,0.75)');
      return ag;
    });
    rr(cx2, gx + 6, gy + gh - fh, 8, fh, 4); cx2.fill();
  }
  const ey = yF(eff);
  cx2.globalAlpha = 0.7;
  cx2.fillStyle = '#ff6a5e';
  cx2.fillRect(gx + 12, ey - 1, 7, 4);
  cx2.fillRect(gx + 13, ey - 5, 5, 3);
  cx2.globalAlpha = 1;
  const py = yF(G.stack.length);
  cx2.fillStyle = '#ffd447';
  cx2.fillRect(gx - 1, py - 3, 8, 7);
  cx2.fillStyle = 'rgba(255,255,255,0.7)';
  cx2.fillRect(gx + 1.5, py - 3, 2.5, 7);
  cx2.font = labelFont(11.5, 11);
  roundChip(gx - 2, gy + gh + 6, 46, 18, 7, '#142742', 'rgba(255,212,71,0.65)', 1.5, 1);
  cx2.fillStyle = '#ffd447';
  cx2.fillText(tr('hud.route'), gx + 20, gy + gh + 15, 40);
  if (G.passFlash > 0) {
    cx2.font = hudFont(12.5, 11);
    roundChip(gx - 3, gy - 24, 46, 20, 9, '#142742', '#ffd447', 2, 1);
    cx2.fillStyle = '#ffd447';
    cx2.fillText(tr('hud.pass'), gx + 20, gy - 14, 40);
  }
}

/* Reserve the road below the wheels for messages, away from the swing. */
function bannerYs(hasHint) {
  const lift = G.badgeToast && G.route && G.route.phase === 'ride' ? 48 : 0; // clear of the toast above TOSS
  const hint = VH - SAFE_B - (showStackChip() ? 80 : 114) - lift;
  return { feed: hint - (hasHint ? 34 : 0), hint };
}
/* a new badge: a small seal slides in at the bottom right, on the road under
 * the bike, clear of the claw's swing, the route gauge, the banners and the
 * STACK chip (bottom left); it waits while the deliver/continue buttons are up */
const SEAL_COL = ['#ffd447', '#d98a4a', '#cfd8e6', '#ffd447'];
const badgeFont = () => hudFont(14, 11);
function badgeToastRect(vw, textW) {
  // on the ride it sits above the TOSS button, never on it
  const h = 40, y = VH - SAFE_B - (G.route && G.route.phase === 'ride' ? 58 + 8 + h : 56), minX = SAFE_L + 114 + 10; // right of the STACK chip
  const w = Math.min(textW + 46, vw - SAFE_R - minX);
  return { x: vw - SAFE_R - w, y, w, h, textMax: w - 46 };
}
function badgeToastHidden() { return !!(G.route && G.route.phase === 'choose' && !G.over); }
function drawBadgeToast() {
  const b = G.badgeToast;
  if (!b || badgeToastHidden()) return;
  const age = b.max - b.t;
  const slide = age < 0.2 ? 1 - age / 0.2 : 0;
  const a = clamp(b.t / 0.3, 0, 1);
  const top = b.tierTxt ? tr('badge.newTier', { tier: b.tierTxt }) : tr('badge.new');
  cx2.font = badgeFont();
  const nameWidth = textW(b.name || b.txt);
  cx2.font = labelFont(11.5, 11);
  const L = badgeToastRect(VW, Math.max(nameWidth, textW(top)));
  cx2.font = badgeFont();
  let txt = b.name || b.txt;
  while (textW(txt) > L.textMax && txt.length > 4) txt = txt.slice(0, -2) + '…';
  cx2.save();
  cx2.globalAlpha = a;
  cx2.translate(L.x + slide * (L.w + 16), L.y);
  roundChip(0, 0, L.w, L.h, 12, '#142742', SEAL_COL[b.tier], 2.5);
  cx2.fillStyle = SEAL_COL[b.tier];
  cx2.beginPath(); cx2.arc(20, L.h / 2, 13, 0, TAU); cx2.fill();
  cx2.strokeStyle = '#081326'; cx2.lineWidth = 2; cx2.stroke();
  cx2.fillStyle = '#1a2233'; cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  cx2.font = '900 16px "Barlow Condensed", system-ui, sans-serif';
  cx2.fillText('★', 20, L.h / 2 + 1);
  cx2.textAlign = 'left';
  cx2.font = labelFont(11.5, 11); cx2.fillStyle = '#9fd4ff';
  cx2.fillText(top, 40, 12, L.textMax);
  cx2.font = badgeFont(); cx2.fillStyle = '#ffffff';
  cx2.fillText(txt, 40, 27);
  cx2.restore();
}
function drawBanners() {
  cx2.textAlign = 'center'; cx2.textBaseline = 'middle';
  /* a parcel in flight owns the drop line: quiet the road banners to half
   * so the corridor between the claw and the trailer stays readable */
  const air = G.incoming > 0 || G.debris.some(d => d.kind === 'falling');
  const dim = air ? 0.5 : 1;
  const banner = (b, y, base, loud) => {
    if (!b) return;
    const size = Math.max(base, hudPx(0, 13) / 1.15);
    const a = clamp(b.t / 0.35, 0, 1) * (loud ? 1 : 0.88) * dim;
    const age = b.max - b.t;
    const sc = age < 0.15 ? 0.75 + (age / 0.15) * 0.25 : 1;
    cx2.globalAlpha = a;
    cx2.save();
    cx2.translate(VW / 2, y);
    cx2.scale(sc, sc);
    cx2.font = 'italic 900 ' + size * 1.15 + 'px "Barlow Condensed", system-ui, sans-serif';
    const w = Math.min(textW(b.txt), VW - SAFE_L - SAFE_R - 24);
    roundChip(-w / 2 - 11, -size * 0.85, w + 22, size * 1.65, 9, '#142742',
      loud ? b.col : 'rgba(255,255,255,0.22)', loud ? 2.5 : 1.5);
    cx2.fillStyle = b.col;
    cx2.fillText(b.txt, 0, 1, w);
    cx2.restore();
    cx2.globalAlpha = 1;
  };
  /* the choice buttons and the DELIVERED panel own their frames: the ARRIVING
   * feed would land on the buttons, a stale feed on the results panel */
  const ph = G.route && G.route.phase;
  /* at the brink (danger > 0.6) low-priority banners get out of the tower's
   * way: no rival/checkpoint/level feeds or type hints over the stack. The TNT
   * fuse pill and the lean lesson stay — they are the play, not chatter. */
  const brink = G.running && !G.over && !G.paused && G.danger > 0.6;
  const feed = (ph === 'choose' || ph === 'done' || brink) ? null : G.feed;
  const urgent = G.hint && (G.hint.fuse || G.hint.lesson || G.hint.teach === 'birdtnt' || G.hint.teach === 'bird' || G.hint.teach === 'birdperch');
  const hint = (brink && G.hint && !urgent) ? null : G.hint;
  const B = bannerYs(!!hint);
  /* race / fail feeds stay a bit louder; teach hints quiet unless brand-new */
  const feedLoud = !!(feed && feed.highlight);
  const hintLoud = !!(hint && hint.t > (hint.max || 3) - 0.8);
  banner(feed, B.feed, 16, feedLoud);
  banner(hint, B.hint, 14, hintLoud);
}

/* atmosphere tint + flash + vignette, above the world, under the HUD */
function drawTints() {
  const st = clamp((G.depth - 0.62) / 0.38, 0, 1);
  if (st > 0) {
    cx2.fillStyle = 'rgba(22,14,60,' + st * 0.16 + ')';
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
  }
  if (G.flashT > 0 && SETTINGS.flash) {
    cx2.globalAlpha = clamp(G.flashT / 0.15, 0, 1) * 0.4;
    cx2.fillStyle = G.flashCol;
    cx2.fillRect(-80, -80, VW + 160, VH + 160);
    cx2.globalAlpha = 1;
  }
  cx2.fillStyle = grad('vignette', c => {
    const g = c.createRadialGradient(VW / 2, VH * 0.45, VH * 0.3, VW / 2, VH * 0.5, VH * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(8,12,30,0.16)');
    return g;
  });
  cx2.fillRect(-80, -80, VW + 160, VH + 160);
}

/* ============================== input ============================== */
let pointer = { down: false, id: null, x0: 0, y0: 0, x: 0, y: 0, t0: 0, dragged: false };
/* gesture tuning (design px / ms): a tap drops, a sideways drag leans, a
 * quick downward swipe tosses the crate; anything in between does nothing */
/* tap: a press shorter than tapMs that stays within dragX sideways and
 * tapSlop down drops (a slow or slightly wobbly tap used to become a lean
 * and lose the drop). Lean grows from 0 once past dragX, with no jump. */
const GESTURE = { tapMs: 600, tapSlop: 18, dragX: 16, tapJitterMs: 240, tapJitterX: 24, swipeDy: 60, swipeMs: 600, swipeRatio: 1.3 };
let dragLean = 0, keyLean = 0;
/* when the finger moved, not when a slow frame got round to it: a stutter must
 * not turn a tap into a long press */
const eventMs = e => e && e.timeStamp > 0 ? e.timeStamp : performance.now();
function firstGesture() {
  AUDIO.init(); AUDIO.resume();
  try { if (window.HAPTICS) HAPTICS.unlock(); } catch (e) { /* ignore */ }
}
function uiTap() {
  firstGesture();
  buzz('ui');
}
function releasePointer() {
  const id = pointer.id;
  pointer.down = false; pointer.id = null; pointer.dragged = false;
  if (id !== null && cv.releasePointerCapture) { try { cv.releasePointerCapture(id); } catch (e) { /* not captured */ } }
}
function cancelPointer() {
  releasePointer();
  dragLean = 0; G.leanKeep = 0;
  if (keyLean === 0 && G.leanHold === null) G.leanIn = 0;
}
function noteInput(e) { if (e.pointerType) G.input = e.pointerType === 'mouse' ? 'mouse' : 'touch'; }
document.addEventListener('pointerdown', noteInput, true); // the overlay buttons count too
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  noteInput(e);
  if (pointer.down || menuOpen || G.paused) return; // only the primary finger drives the game
  firstGesture();
  const p = canvasPoint(e), x = p.x, y = p.y;
  pointer.down = true; pointer.id = e.pointerId === undefined ? 0 : e.pointerId;
  pointer.x0 = pointer.x = x; pointer.y0 = pointer.y = y; pointer.t0 = eventMs(e); pointer.dragged = false;
  if (e.pointerId !== undefined && cv.setPointerCapture) { try { cv.setPointerCapture(e.pointerId); } catch (err) { /* optional */ } }
  if (!G.running) { tryStartFromTap(); releasePointer(); return; }
  if (G.route && (G.route.phase === 'count' || G.route.phase === 'done')) {
    skipStop(); releasePointer(); return; // a tap at the stop hurries the count / close-up along
  }
  if (G.route && G.route.phase === 'choose') {
    const L = chooseLayout(VW, VH);
    const k = inRect(L.deliver, x, y) ? 'deliver' : inRect(L.cont, x, y) ? 'continue' : null;
    if (k) chooseDelivery(k);
    releasePointer(); // no drop, toss or lean while the bike is stopped
  }
}, { passive: false });
cv.addEventListener('pointermove', e => {
  if (!pointer.down) return;
  if (e.pointerId !== undefined && pointer.id !== null && e.pointerId !== pointer.id) return;
  const p = canvasPoint(e), x = p.x, y = p.y;
  const dx = x - pointer.x0, dy = y - pointer.y0;
  pointer.x = x; pointer.y = y;
  if (!pointer.dragged && dy > GESTURE.tapSlop && dy > Math.abs(dx) * GESTURE.swipeRatio) { dragLean = 0; return; } // a downward swipe never leans
  if (Math.abs(dx) > GESTURE.dragX) pointer.dragged = true;
  if (pointer.dragged) {
    dragLean = clamp(Math.sign(dx) * Math.max(0, Math.abs(dx) - GESTURE.dragX) / 75, -1, 1);
  }
}, { passive: false });
function pointerEnd(e) {
  if (!pointer.down) return;
  if (e && e.pointerId !== undefined && pointer.id !== null && e.pointerId !== pointer.id) return;
  const dt = eventMs(e) - pointer.t0;
  if (e && e.clientY !== undefined) { const p = canvasPoint(e); pointer.x = p.x; pointer.y = p.y; }
  const dx = pointer.x - pointer.x0, dy = pointer.y - pointer.y0;
  const wasDragged = pointer.dragged;
  releasePointer();
  /* a quick small sideways wobble is finger jitter, not a lean: keep it a tap.
   * A deliberate drag (slower or wider) still leans and never drops/tosses. */
  const jitterTap = wasDragged && dt <= GESTURE.tapJitterMs && Math.abs(dx) <= GESTURE.tapJitterX && Math.abs(dy) <= GESTURE.tapSlop;
  if (wasDragged && !jitterTap) {
    dragLean = 0; G.leanKeep = 0.2; // hold the correction briefly so a follow-up tap can use it
    return; // a lean gesture never drops or tosses; lean decays after the hold
  }
  if (jitterTap) {
    dragLean = 0; G.leanKeep = 0;
    if (keyLean === 0 && G.leanHold === null) G.leanIn = 0;
  }
  if (dy > GESTURE.swipeDy && dy > Math.abs(dx) * GESTURE.swipeRatio && dt < GESTURE.swipeMs) { G.leanIn = 0; dragLean = 0; refuse(); return; }
  if (Math.abs(dy) > GESTURE.tapSlop) return; // a short flick is not a tap: never drop by accident
  const toss = tossRect();
  if (toss && inRect(toss, pointer.x0, pointer.y0)) refuse(); // a button: a slow press counts too
  else if (dt < GESTURE.tapMs) drop();
}
cv.addEventListener('pointerup', e => { e.preventDefault(); pointerEnd(e); }, { passive: false });
cv.addEventListener('pointercancel', cancelPointer);
function pauseRide() {
  if (G.running) openMenu();
}
window.addEventListener('blur', pauseRide);

window.addEventListener('keydown', e => {
  firstGesture();
  if (e.repeat || rotateBlocked()) return;
  if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'KeyH') {
    e.preventDefault();
    if (menuOpen) closeMenu();
    else openMenu();
    return;
  }
  if (menuOpen || (e.target?.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter'))) return;
  if (/^(Space|Enter|Arrow(Left|Right|Up|Down))$/.test(e.code)) G.input = 'keys';
  if (G.running && G.route && G.route.phase === 'choose' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp')) {
    e.preventDefault(); chooseDelivery(e.code === 'ArrowUp' ? 'continue' : 'deliver'); return;
  }
  if (G.running && G.route && (G.route.phase === 'count' || G.route.phase === 'done') && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault(); skipStop(); return;
  }
  if (e.code === 'Space') { e.preventDefault(); if (!G.running) tryStartFromTap(); else drop(); }
  else if (e.code === 'ArrowLeft') keyLean = -1;
  else if (e.code === 'ArrowRight') keyLean = 1;
  else if (e.code === 'ArrowDown') { e.preventDefault(); if (G.running) refuse(); }
  else if (e.code === 'KeyM') AUDIO.setMuted(!AUDIO.muted);
  else if (e.code === 'KeyR' && G.over && !restartLocked()) startRun();
});
window.addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' && keyLean < 0) keyLean = 0;
  if (e.code === 'ArrowRight' && keyLean > 0) keyLean = 0;
});

/* a drop tap that lands just after the run ends must not restart instantly */
const RESTART_LOCK_MS = 900;
function restartLocked() { return G.over && performance.now() - (G.overAt || 0) < RESTART_LOCK_MS; }
function tryStartFromTap() {
  if (restartLocked()) return;
  if (G.over) { buzz('ui'); startRun(); return; }
  if (!G.running) { buzz('ui'); startRun(); }
}
for (const id of ['startCta', 'retryCta']) {
  document.getElementById(id).addEventListener('click', () => { uiTap(); tryStartFromTap(); });
}
document.addEventListener('touchmove', e => {
  if (!inBadgeList(e.target) && !e.target.closest?.('.panel')) e.preventDefault();
}, { passive: false });
function inBadgeList(t) { return !!(t && t.closest && t.closest('.badges')); }
/* the end-screen badge list scrolls; touching it must not start a new run */
document.getElementById('overBadges').addEventListener('pointerdown', e => e.stopPropagation());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRide();
  if (!AUDIO.ctx) return;
  if (document.hidden) {
    AUDIO.creak(0, false); AUDIO.muffle(0, false);
    AUDIO.ctx.suspend().catch(() => {});
  } else AUDIO.resume();
});

/* ------------------------- pause / help / settings ------------------------- */
const menuOverlay = document.getElementById('menuOverlay');
const pauseBtn = document.getElementById('pauseBtn');
const muteBtn = document.getElementById('muteBtn');
const fullBtn = document.getElementById('fullBtn');
const fullMenuBtn = document.getElementById('fullMenuBtn');
const titleMenuBtn = document.getElementById('titleMenuBtn');
const overMenuBtn = document.getElementById('overMenuBtn');
const resumeBtn = document.getElementById('resumeBtn');
const srStatus = document.getElementById('srStatus');
let menuOpen = false;
let srKey = '';
function applySettingsUI() {
  try {
    if (document.body && document.body.classList) document.body.classList.toggle('motion-off', !SETTINGS.motion);
    const set = (id, prop, val) => { const el = document.getElementById(id); if (el) el[prop] = val; };
    set('setShake', 'value', Math.round(SETTINGS.shake * 100));
    set('setFlash', 'checked', !!SETTINGS.flash);
    set('setMotion', 'checked', !!SETTINGS.motion);
    set('setHaptics', 'checked', !!SETTINGS.haptics);
    set('setMaster', 'value', Math.round(SETTINGS.master * 100));
    set('setMusic', 'value', Math.round(SETTINGS.music * 100));
    set('setSfx', 'value', Math.round(SETTINGS.sfx * 100));
    set('setMute', 'checked', !!AUDIO.muted);
  } catch (e) { /* harness / old DOM */ }
}
function openMenu() {
  if (menuOpen) return;
  keyLean = 0;
  cancelPointer();
  G.dropBuf = 0;
  menuOpen = true;
  if (G.running && !G.over) G.paused = true;
  if (AUDIO.ctx) { AUDIO.engine(0, false); AUDIO.creak(0, false); AUDIO.muffle(0, false); }
  const t = document.getElementById('menuTitle');
  if (t) t.textContent = G.paused ? tr('menu.paused') : tr('menu.help');
  resumeBtn.textContent = G.paused ? tr('menu.resume') : tr('menu.back');
  titleOverlay.inert = overOverlay.inert = pauseBtn.inert = muteBtn.inert = true;
  if (fullBtn) fullBtn.inert = true;
  applySettingsUI();
  if (menuOverlay) show(menuOverlay);
  resumeBtn.focus?.({ preventScroll: true });
}
function closeMenu() {
  if (rotateBlocked()) return;
  menuOpen = false;
  G.paused = false;
  titleOverlay.inert = overOverlay.inert = pauseBtn.inert = muteBtn.inert = false;
  if (fullBtn) fullBtn.inert = false;
  if (menuOverlay) hide(menuOverlay);
  if (!G.running) (G.over ? overMenuBtn : titleMenuBtn).focus?.();
}
function tiltRatio() {
  return G.stack.length ? G.angle / fallAngle(G.stack.at(-1)) : 0;
}
function syncSR(force) {
  if (!G.route) return;
  const danger = Math.abs(tiltRatio()) > 0.72;
  const phase = G.route.phase;
  // the lesson and the fuse speak alone: with the score and metres in it, the
  // same instruction would be read again at every change
  const note = G.srNote && G.t - G.srNote.t < 3 ? G.srNote.txt : G.lesson.on && G.lesson.state !== 'timeout' ? lessonSay() : '';
  const phaseTxt = phase === 'ride' ? tr('sr.ride', { m: Math.ceil(G.route.legLeft), stop: G.route.stop }) :
     phase === 'choose' ? tr('sr.choose', { stop: G.route.stop }) :
     phase === 'count' || phase === 'done' ? tr('sr.delivering', { stop: G.route.stop }) : tr('sr.arriving', { stop: G.route.stop });
  const txt = note || tr('sr.score', { score: Math.floor(G.scoreF + G.bonus), n: G.stack.length, phase: phaseTxt, danger: danger ? tr('sr.danger') : '' });
  if (force || txt !== srKey) { srKey = txt; if (srStatus) srStatus.textContent = txt; }
}
function bindSetting(id, type, apply) {
  const el = document.getElementById(id);
  if (!el || !el.addEventListener) return;
  el.addEventListener(type, ev => {
    const t = ev && ev.target ? ev.target : el;
    apply(type === 'input' ? t.value : t.checked);
    applySettingsUI();
    saveSettings();
  });
}
bindSetting('setShake', 'input', v => { SETTINGS.shake = clamp(Number(v) / 100, 0, 1); });
bindSetting('setFlash', 'change', v => { SETTINGS.flash = !!v; });
bindSetting('setMotion', 'change', v => { SETTINGS.motion = !!v; });
bindSetting('setHaptics', 'change', v => {
  SETTINGS.haptics = !!v;
  syncHapticsSetting();
  if (SETTINGS.haptics) { firstGesture(); buzz('test'); } // a clear buzz: does this phone vibrate?
  showHapticsHint(SETTINGS.haptics && window.HAPTICS ? HAPTICS.lastResult : '');
});
/* Say what the test buzz found: the browser can accept it and the phone still
 * stay still (Chrome on Android drops every vibration while on silent). */
function showHapticsHint(result) {
  const el = document.getElementById('setHapticsHint');
  if (!el) return;
  const key = result === 'sent' ? 'set.hapticsSent'
    : (result === 'blocked' || result === 'locked') ? 'set.hapticsLocked'
    : result === 'unsupported' ? 'set.hapticsNone' : '';
  el.textContent = key ? tr(key) : '';
  el.hidden = !key;
}
bindSetting('setMaster', 'input', v => AUDIO.setVolume('master', Number(v) / 100));
bindSetting('setMusic', 'input', v => AUDIO.setVolume('music', Number(v) / 100));
bindSetting('setSfx', 'input', v => AUDIO.setVolume('sfx', Number(v) / 100));
bindSetting('setMute', 'change', v => AUDIO.setMuted(!!v));
/* RULES | SETTINGS tabs: one decision point per view instead of the old
 * 9-control wall (8 settings + RESUME beside 7 rule paragraphs) */
function menuTab(which) {
  const rules = which === 'rules';
  const set = (id, on) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('on', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
  };
  set('tabRules', rules); set('tabSettings', !rules);
  const rs = document.getElementById('rulesSec'), ss = document.getElementById('settingsSec');
  if (rs) rs.hidden = !rules;
  if (ss) ss.hidden = rules;
}
for (const [id, which] of [['tabRules', 'rules'], ['tabSettings', 'settings']]) {
  const el = document.getElementById(id);
  if (el && el.addEventListener) el.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation(); uiTap(); menuTab(which); });
}
muteBtn.addEventListener('click', () => { uiTap(); AUDIO.setMuted(!AUDIO.muted); });
if (pauseBtn) pauseBtn.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation(); uiTap(); openMenu(); });

/* Fullscreen API with vendor prefixes. iOS Safari cannot fullscreen a page,
 * so the button stays hidden instead of throwing. */
function fsRoot() { return document.documentElement || document.body; }
function fsElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement || null;
}
function fsSupported() {
  try {
    const el = fsRoot();
    if (!el) return false;
    const req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen || el.msRequestFullscreen;
    if (typeof req !== 'function') return false;
    if (document.fullscreenEnabled === false || document.webkitFullscreenEnabled === false) return false;
    return true;
  } catch (e) { return false; }
}
function syncFullscreenBtn() {
  const on = !!fsElement();
  if (document.body && document.body.classList) document.body.classList.toggle('fs-on', fsSupported());
  if (fullBtn) {
    fullBtn.setAttribute('aria-pressed', String(on));
    fullBtn.setAttribute('aria-label', on ? tr('aria.fullExit') : tr('aria.fullEnter'));
  }
  if (fullMenuBtn) {
    fullMenuBtn.setAttribute('aria-pressed', String(on));
    fullMenuBtn.textContent = on ? tr('menu.exitFullscreen') : tr('menu.fullscreen');
  }
}
function toggleFullscreen() {
  if (!fsSupported()) return;
  try {
    if (fsElement()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
      if (typeof exit === 'function') {
        const p = exit.call(document);
        if (p && typeof p.then === 'function') p.then(() => syncFullscreenBtn()).catch(() => {});
        else syncFullscreenBtn();
      }
    } else {
      const el = fsRoot();
      const req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen || el.msRequestFullscreen;
      const p = req.call(el);
      if (p && typeof p.then === 'function') p.then(() => syncFullscreenBtn()).catch(() => {});
      else syncFullscreenBtn();
    }
  } catch (e) { /* unsupported or gesture blocked */ }
}
function onFullscreenChange() {
  syncFullscreenBtn();
  resize();
}
for (const btn of [fullBtn, fullMenuBtn]) {
  if (!btn) continue;
  btn.addEventListener('pointerdown', e => { if (e && e.stopPropagation) e.stopPropagation(); });
  btn.addEventListener('click', e => {
    if (e && e.stopPropagation) e.stopPropagation();
    uiTap();
    toggleFullscreen();
  });
}
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);
document.addEventListener('MSFullscreenChange', onFullscreenChange);
syncFullscreenBtn();
if (resumeBtn) resumeBtn.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation(); uiTap(); closeMenu(); });
for (const btn of [titleMenuBtn, overMenuBtn]) {
  if (!btn) continue;
  btn.addEventListener('pointerdown', e => { if (e && e.stopPropagation) e.stopPropagation(); });
  btn.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation(); uiTap(); openMenu(); });
}
if (menuOverlay) menuOverlay.addEventListener('pointerdown', e => { if (e && e.stopPropagation) e.stopPropagation(); });
document.addEventListener('keydown', e => {
  if (menuOpen && e.code === 'KeyM') { e.stopPropagation(); }
}, true);

/* ============================ __game API =========================== */
const api = {
  ready: false,
  start() { firstGesture(); startRun(); },
  reset() { firstGesture(); startRun(); },
  drop() { drop(); },
  refuse() { return refuse(); },
  choose(kind) { return chooseDelivery(kind === 'continue' ? 'continue' : 'deliver'); },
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
    if (G.parcel && G.incoming <= 0) G.parcel = v;
    else if (G.hold) G.hold = v;
    else G.preview = v;
  },
  setSpeed(v) { const n = Number(v); if (isFinite(n)) G.speedOverride = clamp(n, 3, 22); },
  state() {
    return {
      running: G.running && !G.over,
      score: Math.floor(G.scoreF + G.bonus),
      combo: G.combo,
      speed: +G.speed.toFixed(2),
      angle: +G.angle.toFixed(4),
      danger: +G.danger.toFixed(3),
      stack: G.stack.map(s => ({ type: s.type, value: s.value, offset: +s.offset.toFixed(2), frozen: !!s.frozen, defused: !!s.defused, insulated: !!s.insulated, cracked: !!s.cracked, soaked: !!s.soaked, fuse: s.fuse > 0 ? +s.fuse.toFixed(2) : 0, airlift: !!s.airlift })),
      fuse: litTNT() ? +litTNT().fuse.toFixed(2) : null,
      soaked: G.stack.filter(s => s.soaked).length,
      parcel: G.parcel ? { type: G.parcel.type, value: G.parcel.value } : null,
      clawX: Math.round(clawX()),
      incoming: +G.incoming.toFixed(2),
      refuseLeft: G.refuseLeft,
      route: G.route ? { stop: G.route.stop, rep: G.route.rep, customer: G.route.customer, legLen: G.route.legLen,
        left: Math.ceil(G.route.legLeft), phase: G.route.phase, delivered: G.route.delivered, lastTotal: G.route.total,
        carry: G.route.carry, carryMult: carryMult(G.route.carry), carried: G.route.carried,
        request: G.route.request ? Object.assign({ label: requestLabel(G.route.request) }, G.route.request, requestStatus(G.route.request)) : null,
        level: G.route.level, bridge: G.route.bridge ? { ...G.route.bridge } : null, portraitId: PORTRAITS[G.route.customer]?.[0] || null,
        requestsMet: G.route.requestsMet, metStreak: G.route.metStreak, lastMet: G.route.lastMet,
        canCarry: canCarry(), deliverValue: G.route.phase === 'choose' ? deliverPreview() : null,
        continueValue: G.route.phase === 'choose' && canCarry() ? continuePreview() : null,
        chooseLeft: G.route.phase === 'choose' ? +Math.max(0, ROUTE.chooseT - G.route.t).toFixed(2) : null } : null,
      aimX: +aimX().toFixed(1),
      stackX: Math.round(stackTopX(G.stack.length - 1)),
      fps: Math.round(G.fps),
      gameOver: G.over,
      best: G.best,
      distance: Math.floor(G.dist),
      next: G.preview ? G.preview.type : null,
      mult: comboMult(G.combo),
      badges: { earned: Object.assign({}, EARNED), run: G.badgeRun ? Object.assign({}, G.badgeRun.got) : {}, toast: G.badgeToast ? G.badgeToast.txt : null },
      rival: G.rival ? { name: G.rival.name, floors: rivalEff(), passed: !!G.rival.passed } : null,
      depth: +G.depth.toFixed(3),
      muted: AUDIO.muted,
      paused: !!G.paused,
      settings: { shake: SETTINGS.shake, flash: SETTINGS.flash, motion: SETTINGS.motion, haptics: SETTINGS.haptics,
        master: SETTINGS.master, music: SETTINGS.music, sfx: SETTINGS.sfx },
      view: { S: +S.toFixed(4), VW: +VW.toFixed(1), VH: +VH.toFixed(1), safeTop: +SAFE_T.toFixed(1), safeBottom: +SAFE_B.toFixed(1) },
      webgl: !!(window.R3D && R3D.ok),
      lastPopup: G.lastPop || null,
      holeWarn: 0, holeSoon: 0, holeDir: 0, // legacy automation fields
      bumpKick: +G.bumpKick.toFixed(2),
      holes: G.route ? G.route.holes.length : 0, slope: +G.slope.toFixed(3),
      bird: G.bird ? { in: +(G.bird.tc - G.route.t).toFixed(2), hit: G.bird.hit, tnt: liveTNT(birdTarget(G.bird)) } : null,
      clumps: G.freezeClumps,
      lesson: G.lesson.state,
      tier: tierAt(G.route ? G.route.stop : 1),
      input: G.input,
      defuseReady: defuseReady(),
    };
  },
};
window.__game = api;

/* ============================== main loop ========================== */
let last = performance.now(), fpsEma = 60, redraw = true;
try {
  // keep the best score saved under the old name (Tower Run)
  G.best = parseInt(localStorage.getItem(STORE.best) || localStorage.getItem('towerrun.best') || '0', 10) || 0;
} catch (e) { /* ignore */ }
loadSeen();
loadBadges();
G.pool = POOL;
G.world = { CARS, PEDS, MID_B, FAR_B, PLANE, BLIMP, SHOOTS, ASTS, UFO, STATION, SATS, clouds, birds };
loadSettings();
syncHapticsSetting();
AUDIO.muted = SETTINGS.muted;
muteBtn.setAttribute('aria-pressed', String(AUDIO.muted));
applySettingsUI();
window.__invalidateHudLang = function () {
  hud.signKey = -3; hud.signW = -1; hud.signTxt = '';
  hud.score = hud.speed = hud.dist = hud.stack = -1;
};
window.__onLangChange = function (lang) {
  SETTINGS.lang = lang;
  saveSettings();
  applySettingsUI();
  syncLangButtons();
  syncFullscreenBtn();
  if (menuOpen) {
    const title = document.getElementById('menuTitle');
    if (title) title.textContent = G.paused ? tr('menu.paused') : tr('menu.help');
    if (resumeBtn) resumeBtn.textContent = G.paused ? tr('menu.resume') : tr('menu.back');
  }
  if (G.over) {
    if (G.overText) G.overReason = G.overText(); // say it again in the new language
    paintOverReason(G.overReason);
    overBest.textContent = tr('over.best', { best: G.best, stop: G.route ? G.route.stop : 1, dist: Math.floor(G.dist) });
    const nb = document.getElementById('overNewBest');
    if (nb && !nb.hidden) nb.textContent = tr('over.newBest');
    const ob = document.getElementById('overBadges');
    if (ob) ob.innerHTML = badgeListHTML();
  }
  if (G.badgeToast && G.badgeToast.id) {
    const b = badgeDef(G.badgeToast.id);
    if (b) {
      G.badgeToast.name = badgeName(b);
      G.badgeToast.tierTxt = G.badgeToast.tier ? tierName(G.badgeToast.tier - 1) : '';
      G.badgeToast.txt = G.badgeToast.tierTxt ? G.badgeToast.name + ' · ' + G.badgeToast.tierTxt : G.badgeToast.name;
    }
  }
  srKey = '';
  syncSR(true);
  redraw = true;
};
function syncLangButtons() {
  const en = document.getElementById('setLangEn');
  const pt = document.getElementById('setLangPt');
  const lang = (window.I18N && I18N.lang) || SETTINGS.lang || 'en';
  if (en) en.setAttribute('aria-pressed', String(lang === 'en'));
  if (pt) pt.setAttribute('aria-pressed', String(lang === 'pt-BR'));
}
function bindLangBtn(id) {
  const el = document.getElementById(id);
  if (!el || !el.addEventListener) return;
  el.addEventListener('click', e => {
    if (e && e.stopPropagation) e.stopPropagation();
    uiTap();
    const lang = el.getAttribute('data-lang');
    SETTINGS.lang = lang;
    if (window.I18N) I18N.setLang(lang);
    else saveSettings();
  });
}
bindLangBtn('setLangEn');
bindLangBtn('setLangPt');
syncLangButtons();
if (window.I18N) {
  if (!SETTINGS.lang) SETTINGS.lang = I18N.detect();
  I18N.setLang(SETTINGS.lang);
}

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (G.paused && !redraw) { requestAnimationFrame(frame); return; }
  redraw = false;
  const rawDt = dt;
  if (dt > 1 / 20) dt = 1 / 20;
  fpsEma = fpsEma * 0.95 + (1 / Math.max(rawDt, 1e-4)) * 0.05;
  G.fps = fpsEma;

  update(dt);

  // render: WebGL 3D world + 2D HUD overlay
  R3D.frame(dt);
  cx2.setTransform(DPR * S, 0, 0, DPR * S, 0, 0);
  cx2.clearRect(-4, -4, VW + 8, VH + 8); // overlay no longer paints an opaque sky — must clear
  if (R3D.ok) {
    drawPopups();
    drawPassFX();
  }
  drawTints();
  if (G.running) { drawHUD(); drawBirdWarn(); drawSlopeWarn(); drawClosePanel(); }
  else syncHudGlass(false);

  requestAnimationFrame(frame);
}

/* start in title state (not running) so the player taps in; harness calls __game.start() */
resetRun();
G.running = false;
// A loaded trailer on the title screen. startRun rebuilds the one-crate base.
for (const type of ['fragile', 'icecream']) {
  G.stack.push({ type, value: TYPES[type].value, offset: type === 'fragile' ? 4 : -7, frozen: false, squash: 0, bob: 0 });
}
R3D.init();
resize();
if (!R3D.ok) {
  const note = document.createElement('div');
  note.className = 'tag';
  note.style.color = '#ffb3ac';
  note.textContent = tr('webgl.missing');
  const panel = titleOverlay.querySelector('.titleArt');
  if (panel) panel.appendChild(note);
}
/* text drawn before the game font arrived used the device's own: measure and paint it again */
if (document.fonts && document.fonts.load) {
  Promise.all(['italic 900', '800', '600'].map(w => document.fonts.load(w + ' 16px "Barlow Condensed"'))).then(() => {
    textW.clear();
    window.__invalidateHudLang();
    if (R3D.refreshCheckpointSign) R3D.refreshCheckpointSign();
  }).catch(() => { /* offline: the device font stays */ });
}
api.ready = true;
requestAnimationFrame(frame);
