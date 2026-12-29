/* Headless harness: runs src/game.js in a Node vm with a stubbed DOM, no
 * WebGL (R3D stub) and no audio, so rules and scoring can be tested without a
 * browser. The page itself is untouched: internals are exposed only by
 * appending an export line to the source text inside this harness.
 *
 *   const { makeGame } = require('./harness.cjs');
 *   const g = makeGame({ seed: 1 });
 *   g.api.start(); g.step(1.0); g.api.state();
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8');
const TERRAIN_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'terrain.js'), 'utf8');
const HAPTICS_LIB_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'vendor', 'web-haptics.js'), 'utf8');
const HAPTICS_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'haptics.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n.js'), 'utf8');
const EN_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'locales', 'en.js'), 'utf8');
const PT_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'locales', 'pt-BR.js'), 'utf8');
const HTML_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const EXPORTS = [
  'TNT_FUSE', 'blastCount', 'litTNT', 'arrive', 'hitBird', 'G', 'TYPES', 'update', 'drop', 'attach', 'detachTop', 'clawX', 'stackTopX', 'aimX', 'levelX', 'crateX', 'refuse', 'groundBlast', 'SEEN', 'STORE', 'crateWorth', 'CRACK', 'fallAngle', 'syncSynergy', 'ROUTE', 'newLeg', 'newTower', 'failDelivery', 'heightMult', 'legSpeed', 'legSpeedAt', 'legBudget', 'legRideTime', 'rampFrac', 'planHoles', 'hitHole', 'planBirds', 'birdsFor', 'slopeAt', 'slopeSpeed', 'roadH', 'makeProfile', 'slopeMaxDeg', 'nextRamp', 'timeRamps', 'drawSlopeWarn', 'kickCap', 'birdWarnY', 'liveTNT', 'birdTarget', 'holeRate', 'bigHoleP', 'roadWarnY', 'typeWeight', 'hudLayout', 'countStep', 'resetRival', 'SIGN_Y', 'REQ_Y', 'drawHUD', 'makeRequest', 'requestStatus', 'requestLabel', 'requestText', 'reqMult', 'REQUEST', 'carryLabel', 'chooseDelivery', 'carryMult', 'chooseLayout', 'hud', 'canCarry', 'deliverPreview', 'continuePreview', 'showStackChip', 'deliveryWorth', 'VW', 'VH', 'S', 'GAUGE', 'bannerYs', 'deliverSub', 'continueSub', 'INSTAB', 'instability', 'freeToss', 'drawBanners', 'showFeed', 'showHint', 'drawRoute', 'teachTypes', 'reqBonus', 'TEACH', 'TALL_HINT_U', 'springK', 'placementTilt', 'COMBO', 'comboMult', 'comboProg', 'BADGES', 'BADGE', 'award', 'badgesOnDelivery', 'badgeListHTML', 'tierFor', 'gameOver', 'crackCrate', 'drawBadgeToast', 'badgeToastRect', 'badgeToastHidden', 'inBadgeList', 'resetRun', 'RACK_Y', 'PARCEL_H', 'PARCEL_W', 'aimX', 'drawParcelBody', 'CRATE2D', 'NEXT_PV', 'cx2',
  'resetRun', 'startRun', 'gameOver', 'api', 'THFALL', 'THHARD', 'PARCEL_W',
  'PARCEL_H', 'RACK_Y', 'POPS', 'POOL', 'spawnP', 'pointer', 'nextParcel', 'RIDER_MOOD', 'countStepAt', 'skipStop', 'AUDIO', 'MUSIC',
  'LEVELS', 'levelAt', 'planNext', 'nextPreview', 'buildRoad', 'hintFree', 'blastTop', 'burnout', 'pickType', 'PORTRAITS',
  'LESSON', 'tierAt', 'tossRect', 'arrive', 'REQUEST_KINDS', 'SETTINGS', 'popup', 'failPopup', 'drawPopups', 'prepHazards', 'stepBalance', 'PHYS_DT', 'openMenu', 'closeMenu', 'syncSR', 'readSafeInsets', 'hudPx', 'hudFont', 'labelFont', 'DANGER', 'updateDanger', 'tiltRatio', 'topSlip', 'supportTol',
];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VIEW = { w: 390, h: 844 };
function fakeEl(id) {
  const classes = new Set(id === 'overOverlay' ? ['overlay', 'hidden'] : ['overlay']);
  const listeners = {};
  const attrs = {};
  const el = {
    id, textContent: '', innerHTML: '', style: {}, children: [], width: 0, height: 0,
    classList: {
      add: c => classes.add(c), remove: c => classes.delete(c),
      contains: c => classes.has(c), toggle: (c, on) => (on === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : on ? classes.add(c) : classes.delete(c)),
    },
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    dispatch: (t, e) => (listeners[t] || []).forEach(f => f(e)),
    appendChild: c => { el.children.push(c); return c; },
    removeChild: () => {},
    remove: () => {},
    click: () => { el._clicks = (el._clicks || 0) + 1; },
    querySelector: () => fakeEl('q'),
    querySelectorAll: () => [],
    setAttribute: (k, v) => { attrs[k] = String(v); if (k === 'lang') el.lang = String(v); }, getAttribute: k => (k in attrs ? attrs[k] : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: VIEW.w, height: VIEW.h }),
    getContext: () => ctx2d(),
  };
  return el;
}
const TEXTS = [], TEXTPOS = []; let LAST_T = [0, 0];
function ctx2d() {
  const grad = { addColorStop() {} };
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return s => ({ width: String(s).length * 8 });
      if (k === 'fillText') return (s, x, y) => { TEXTS.push(String(s)); TEXTPOS.push({ s: String(s), x, y, ty: LAST_T[1] }); }; // tests read what the HUD drew
      if (k === 'translate') return (x, y) => { LAST_T = [x, y]; };
      if (k === 'save' || k === 'restore') return () => { LAST_T = [0, 0]; };
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => grad;
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function makeGame(opts) {
  const o = opts || {};
  const els = {};
  const winListeners = {}, docListeners = {};
  let clock = 0;
  const store = new Map(Object.entries(o.storage || {}));
  /* the lean lesson counts as seen, so it stays out of other tests (opts.lesson: fresh player) */
  if (!o.lesson) {
    const seen = JSON.parse(store.get('parcelpanic.seen') || '[]');
    store.set('parcelpanic.seen', JSON.stringify(seen.includes('lean') ? seen : seen.concat('lean')));
  }
  const R3D = {
    ok: false, disp: null, init() {}, frame() {}, resize() {}, rivalZ: -560,
    dispW: h => h, project: () => ({ x: 0, y: 0, s: 1 }),
    rivalTopScreen: () => ({ x: 0, y: 0 }), stackTopScreen: () => ({ x: 0, y: 0 }),
    carryScreen: () => ({ x: 0, y: 0 }),
  };
  /* display compression like render3d stackMapY: the tall tower is squeezed
   * into ~SMAX display px with the top 2 crates near full scale, so the tilt
   * moves the visible top by the displayed (not simulated) height */
  if (o.disp !== false) {
    const SMAX = o.dispMax || 380, PH = 50, FULL_TOP = 2;
    R3D.mapY = s => {
      const n = sandbox.__T ? sandbox.__T.G.stack.length : 0;
      const F = n * PH, S = Math.min(F, SMAX), K = Math.min(n, FULL_TOP) * PH;
      if (S >= F - 0.01 || F <= K + 0.5) return s;
      let sTop, sLow;
      if (S < K) { sTop = Math.max(0.45, Math.min(1, 0.82 * S / K)); sLow = Math.max(0.001, (S - sTop * K) / (F - K)); }
      else { sTop = 1; sLow = Math.max(0.001, (S - K) / (F - K)); }
      return s >= F - K ? S - (F - s) * sTop : sLow * s;
    };
  }
  VIEW.w = o.width || 390; VIEW.h = o.height || 844;
  const i18nNodes = [];
  const attrRe = /<([a-z0-9]+)([^>]*\s(?:data-i18n(?:-html|-aria|-alt)?|id)="[^"]*"[^>]*)>/gi;
  let hm;
  while ((hm = attrRe.exec(HTML_SRC))) {
    const raw = hm[2];
    const idm = /\sid="([^"]+)"/.exec(raw);
    const el = idm ? (els[idm[1]] = els[idm[1]] || fakeEl(idm[1])) : fakeEl(hm[1]);
    for (const a of ['data-i18n', 'data-i18n-html', 'data-i18n-aria', 'data-i18n-alt', 'data-lang']) {
      const am = new RegExp('\\s' + a + '="([^"]*)"').exec(raw);
      if (am) el.setAttribute(a, am[1]);
    }
    i18nNodes.push(el);
  }
  const document = {
    getElementById: id => (els[id] = els[id] || fakeEl(id)),
    createElement: t => fakeEl(t),
    addEventListener: (t, f) => { (docListeners[t] = docListeners[t] || []).push(f); },
    querySelectorAll: sel => i18nNodes.filter(el => {
      if (sel === '[data-i18n]') return el.getAttribute('data-i18n');
      if (sel === '[data-i18n-html]') return el.getAttribute('data-i18n-html');
      if (sel === '[data-i18n-aria]') return el.getAttribute('data-i18n-aria');
      if (sel === '[data-i18n-alt]') return el.getAttribute('data-i18n-alt');
      return false;
    }),
    hidden: false,
    title: 'Parcel Panic',
    body: fakeEl('body'),
    documentElement: fakeEl('html'),
    fullscreenEnabled: o.fullscreenEnabled === true,
    fullscreenElement: null,
  };
  if (document.fullscreenEnabled) {
    document.documentElement.requestFullscreen = () => {
      document.fullscreenElement = document.documentElement;
      (docListeners.fullscreenchange || []).forEach(f => f({}));
      return Promise.resolve();
    };
    document.exitFullscreen = () => {
      document.fullscreenElement = null;
      (docListeners.fullscreenchange || []).forEach(f => f({}));
      return Promise.resolve();
    };
  }
  const vibes = [];
  const sandbox = {
    console, document, R3D, Intl,
    innerWidth: VIEW.w, innerHeight: VIEW.h, devicePixelRatio: 1,
    addEventListener: (t, f) => { (winListeners[t] = winListeners[t] || []).push(f); },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    performance: { now: () => clock },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    navigator: Object.assign(o.noVibrate ? {} : { vibrate: p => { vibes.push(p); return true; } }, o.navigator || { language: 'en-US', languages: ['en-US'] }),
    setTimeout: () => 0, clearTimeout: () => {},
  };
  if (o.coarse) sandbox.matchMedia = q => ({ matches: q === '(pointer: coarse)' });
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  /* the page reads its overlay elements through the implicit id globals */
  for (const id of ['titleOverlay', 'overOverlay', 'overReason', 'overScore', 'overBest', 'startCta', 'retryCta', 'gl', 'game']) {
    sandbox[id] = document.getElementById(id);
  }
  const ctx = vm.createContext(sandbox);
  vm.runInContext('Math.random = (' + mulberry32.toString() + ')(' + ((o.seed || 1) >>> 0) + ');', ctx);
  vm.runInContext(TERRAIN_SRC, ctx, { filename: 'terrain.js' });
  vm.runInContext(HAPTICS_LIB_SRC, ctx, { filename: 'web-haptics.js' });
  vm.runInContext(HAPTICS_SRC, ctx, { filename: 'haptics.js' });
  vm.runInContext(I18N_SRC, ctx, { filename: 'i18n.js' });
  vm.runInContext(EN_SRC, ctx, { filename: 'en.js' });
  vm.runInContext(PT_SRC, ctx, { filename: 'pt-BR.js' });
  vm.runInContext(SRC + '\n;globalThis.__T = {' +
    EXPORTS.map(n => `${n}: (typeof ${n} !== 'undefined' ? ${n} : undefined)`).join(',') +
    '};', ctx, { filename: 'game.js' });
  const T = sandbox.__T;
  const lang = o.lang || 'en';
  if (sandbox.I18N) sandbox.I18N.setLang(lang);
  if (T && T.SETTINGS) T.SETTINGS.lang = lang;
  const g = {
    T, G: T.G, api: T.api, els, store, sandbox, vibes, I18N: sandbox.I18N,
    now: () => clock,
    /* advance the simulation by `sec` seconds at 60 Hz (clock moves too) */
    step(sec, onTick) {
      const dt = 1 / 60;
      const n = Math.round(sec / dt);
      for (let i = 0; i < n; i++) {
        clock += dt * 1000;
        T.update(dt);
        // the game waits at the rider's phone for a tap (owner, Dec 29); tests
        // that do not pick DELIVER or CONTINUE get the old 3 s auto-deliver,
        // unless they ask to see the wait with makeGame({ waitAtChoice: true })
        const rq = T.G.route;
        if (!o.waitAtChoice && rq && rq.phase === 'choose' && rq.t >= T.ROUTE.chooseT && !T.G.over) T.chooseDelivery('deliver', true);
        if (onTick && onTick(i) === false) break;
      }
    },
    key(type, code) { (winListeners[type] || []).forEach(f => f({ code, repeat: false, preventDefault() {} })); },
    pointer(type, x, y, props) {
      const cv = els.game;
      cv.dispatch(type, Object.assign({ clientX: x, clientY: y, preventDefault() {} }, props));
    },
    advanceClock(ms) { clock += ms; },
    resize(w, h) { VIEW.w = w; VIEW.h = h; sandbox.innerWidth = w; sandbox.innerHeight = h; (winListeners.resize || []).forEach(f => f({})); },
    win(type, e) { (winListeners[type] || []).forEach(f => f(e)); },
    doc(type, e) { (docListeners[type] || []).forEach(f => f(e)); },
    popups() { return T.POPS.filter(p => p.on).map(p => p.txt); },
    /* run drawHUD once and return every string it drew */
    drawn() { TEXTS.length = 0; T.drawHUD(); return TEXTS.slice(); },
    /* where text lands: run a draw function, return {s, x, y, ty} (ty = last translate y) */
    drawnAt(fn) { TEXTPOS.length = 0; fn(); return TEXTPOS.slice(); },
  };
  return g;
}

/* Deterministic bot. skill 0..1 = how tightly it lines up and how firmly it
 * leans. opts.noise = aim error in px (fresh per crate, seeded), opts.lag =
 * seconds of lean smoothing: together they make it human-ish so balance
 * probes can show misses, blasts and collapses. */
function bot(g, skill, opts) {
  const s = skill === undefined ? 0.7 : skill;
  const o = opts || {};
  const rnd = mulberry32(o.seed || 7);
  const G = g.G, T = g.T;
  let lean = 0, aimErr = 0, lastParcel = null;
  return function tick() {
    if (!G.running || G.over) return;
    // deliver or continue: carry o.carry stops, then deliver (default: g.step
    // delivers after ROUTE.chooseT, the pause the old timer gave)
    const r = G.route;
    if (r && r.phase === 'choose' && o.carry !== undefined && r.t >= 0.3) {
      T.chooseDelivery(r.carry < o.carry && T.canCarry() ? 'continue' : 'deliver');
    }
    // positive lean pushes the angle down (game.js: omega -= leanT), so lean WITH the tilt
    const want = Math.max(-1, Math.min(1, G.angle * 4 * s + G.omega * 0.8 * s));
    lean += (want - lean) * (o.lag ? Math.min(1, (1 / 60) / o.lag) : 1);
    g.api.lean(Math.abs(lean) < 0.02 ? 0 : lean);
    // opts.aware: reads the request and tosses what the customer forbids (free tosses),
    // as a player would: only while the ask can still be met (once broken, keep the crate)
    if (o.aware && G.parcel && G.incoming <= 0 && T.freeToss && T.freeToss(G.parcel.type) &&
        G.route.request.kind !== 'maxCrates' && T.requestStatus(G.route.request).met) { T.refuse(); return; }
    if (G.parcel && G.incoming <= 0) {
      if (G.parcel !== lastParcel) { lastParcel = G.parcel; aimErr = (rnd() * 2 - 1) * (o.noise || 0); }
      const target = (T.aimX ? T.aimX() : T.stackTopX(G.stack.length - 1)) + aimErr;
      const err = Math.abs(T.clawX() - target);
      // opts.calm: a careful player waits for the tower to settle before dropping
      const settled = o.calm === undefined || (Math.abs(G.angle) < o.calm && Math.abs(G.omega) < o.calm * 3);
      if (err < 4 + (1 - s) * 28 && settled) T.drop();
    }
  };
}

module.exports = { makeGame, bot, mulberry32 };
