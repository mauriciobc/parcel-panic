/* Parcel Panic R4 — WebGL 3D presentation layer (Three.js r152, vendored, local only).
 * Renders the v3 simulation (game.js G state) as a low-poly cartoon 3D scene:
 * bike + visible rider + two-wheel cargo trailer with strapped parcels, 3D city,
 * biome escalation (city -> cloud sea -> aurora/space), rival tower with crane,
 * drone delivery, soft shadows, fog. HUD/popups stay on the 2D overlay canvas.
 * World units = design pixels. Ground (wheel contact) is world y=0.
 *   worldX(designX) = designX - PX          (PX = VW/2 - 14, the 2D rig pivot)
 *   worldY(designY) = 769 + SIM.camOff - designY   (769 = wheel-contact design y)
 */
'use strict';
window.R3D = (function () {
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;

  const GROUND = 769;          // design y of ground at camOff 0
  const STACK_BASE = 79;       // world y of parcel level 0 bottom (RACK_Y mapping)
  const PH = 50;               // PARCEL_H
  /* ------------- split-scale display mapping (R7) -------------
   * The camera holds a close 1:1 framing (street, bike and rider at full
   * scale, road life visible) once the stack passes ~5 crates; the tower
   * itself is drawn vertically compressed above a visible threshold so
   * 25/41/60 crates fit without ever shrinking the bike. The top T4 levels
   * and the carried parcel stay at full parcel scale; height is read from
   * the compression plus the ROUTE gauge instead of a full-tower fit. */
  const T4 = 4;                // top levels kept at full parcel scale
  const DCAP = 715;            // locked camera distance (rider reads ~90px+)
  const TOP_TGT = 125;         // screen y the carried-cluster top must clear
  const BASE_TGT = 690;        // screen y anchor for the ground under the rig
  const RIV_FH = 42;           // rival floor height at full scale
  const DISP = { n: -1, F: 0, S: 0, STarget: null, K: 0, sTop: 1, sLow: 1, hCut: 0,
    spine: false, locked: false, gap: 110, head: 165, fallK: 0.6, carryX: 195 };
  let inited = false, ok = false, degraded = 0;
  let renderer = null, scene = null, camera = null;
  let dirLight = null, hemi = null, rim = null;
  let W = 390, H = 844, DPR3 = 1, DS = 1, PX = 176;
  let SIM = null;                // bound sim state (set in init)
  let lowMode = false;         // auto quality: shadows off when fps collapses


  let V1, V2, V3, M4, Q4, COL, WHITEC, COL2;

  /* ---------------- shared materials / geometry caches ---------------- */
  const MATS = new Map();
  function mat(hex, opt) {
    const o = opt || '';
    const key = hex + '|' + o;
    let m = MATS.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: hex });
      if (o.includes('b')) { m.transparent = true; }
      if (o.includes('e')) m = new THREE.MeshBasicMaterial({ color: hex, fog: false });
      if (o.includes('t')) { m.transparent = true; m.opacity = parseFloat(o.slice(1)) || 0.5; }
      MATS.set(key, m);
    }
    return m;
  }
  let cylGeo = null, boxGeo = null, sphGeo = null, torusGeo = null;
  function tube(ax, ay, az, bx, by, bz, r, material) {
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 0.001;
    const m = new THREE.Mesh(cylGeo, material);
    m.scale.set(r, len, r);
    m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    m.rotation.z = Math.atan2(-dx, dy);
    m.castShadow = true;
    return m;
  }
  function box(w, h, d, material) {
    const m = new THREE.Mesh(boxGeo, material);
    m.scale.set(w, h, d);
    return m;
  }
  function ball(r, material, wSeg, hSeg) {
    const m = new THREE.Mesh(sphGeo, material);
    m.scale.set(r, r, r);
    return m;
  }
  function at(obj, x, y, z) { obj.position.set(x, y, z); return obj; }

  /* ---------------------------- scene root ----------------------------- */
  let worldG, cityG, roadG, skyG, cloudG, seaG, spaceG, rivalG, rigRoot;
  let rider = null;
  let bikeG, bikeBody, riderG, wheels = [], trailerG, trailerDeck, trailerWheels = [];
  let riderMixer = null, customHero = false;
  let customBikeRoot = null, customRiderRoot = null;
  let stackRoot, teleGood, telePerf, tickA, tickB, strapA, strapB, strapF;
  let spineG = null, spineBody = null, spineTex = null;
  let droneG, droneBody, droneRotors = [], droneClaw, droneRope, droneBeam, droneCarry;
  let droneSlingL, droneSlingR, droneRim = null, droneTint = null, droneTag = null;
  let bumpG = null;
  let rivalFloors = [], rivalTenants = [], rivalCrane = {}, rivalPlatform, rivalShadow, rivalBlock, rivalCable;
  let sunMesh, moonMesh, planetMesh, planetRing, auroraPlanes = [], nebulaSprites = [], stationG;
  let starsPts, shootPool = [], asteroidMeshes = [], ufoG, satMeshes = [];
  let cloudPuffs = null;       // InstancedMesh for all cloud blobs
  let dashesInst = null, crossInst = null, farInst = null, far2Inst = null;
  let parkBodyInst = null, parkCabInst = null, trafBodyInst = null, trafCabInst = null;
  let poleInst = null, armInst = null, blobInst = null, wires = null, wheelsInst = null;
  let debrisPool = [];         // pooled parcel meshes for falling cargo
  let particles = null;        // THREE.Points for POOL particles

  /* ---------------- display mapping helpers ---------------- */
  function stackMapY(s) {           // stack-space height -> displayed stack-space
    if (DISP.S >= DISP.F - 0.01) return s;
    if (s >= DISP.hCut && DISP.hCut < DISP.F) return DISP.S - (DISP.F - s) * DISP.sTop;
    return DISP.sLow * s;
  }
  function localF(si) {             // vertical display scale at stack height si
    if (DISP.S >= DISP.F - 0.01) return 1;
    if (si >= DISP.hCut && DISP.hCut < DISP.F) return DISP.sTop;
    return DISP.sLow;
  }
  function updateDisp(dt) {
    const n = SIM.stack.length;
    const F = n * PH;
    /* on shrink keep the displayed height (clamped): resetting S to F
     * exploded the split-scale mapping for a second and broke the camera */
    if (n !== DISP.n) {
      if (n < DISP.n) { DISP.S = Math.min(DISP.S, F); DISP.STarget = Math.min(DISP.STarget ?? F, F); }
      DISP.n = n;
    }
    DISP.F = F;
    if (DISP.STarget === null || DISP.STarget > F) DISP.STarget = F;
    const tgt = Math.min(DISP.STarget, F);
    DISP.S += (tgt - DISP.S) * (1 - Math.exp(-dt * (tgt < DISP.S ? 7 : 3.2)));
    if (Math.abs(tgt - DISP.S) < 0.4) DISP.S = tgt;
    DISP.S = clamp(DISP.S, 0, Math.max(0, F));
    const K = Math.min(n, T4) * PH;
    DISP.K = K;
    if (F <= K + 0.5 || DISP.S >= F - 0.01) {
      DISP.sTop = 1; DISP.sLow = 1; DISP.hCut = F; DISP.spine = false;
    } else if (DISP.S < K) {
      /* tight frame: the top window keeps ~82% of the display budget, the
       * spine takes the rest (continuity: sLow*(F-K) = S - sTop*K) */
      DISP.sTop = clamp(0.82 * DISP.S / K, 0.45, 1);
      DISP.sLow = Math.max(0.001, (DISP.S - DISP.sTop * K) / (F - K));
      DISP.hCut = F - K;
      DISP.spine = DISP.sLow < 0.12 && F > K + 1;
    } else {
      DISP.sTop = 1;
      DISP.sLow = Math.max(0.001, (DISP.S - K) / (F - K));
      DISP.hCut = F - K;
      DISP.spine = DISP.sLow < 0.12 && F > K + 1;
    }
    /* hover gap: wide dramatic hover while the tower fits the frame, tight
     * clear gap once compressed (keeps the top window at full scale) */
    const gapT = DISP.S >= F - 1 ? clamp(210 - DISP.S * 0.45, 80, 200) : 74;
    DISP.gap += (gapT - DISP.gap) * (1 - Math.exp(-dt * 5));
    DISP.head = DISP.gap + 55;
    DISP.fallK = (DISP.gap + 8) / 179;
  }
  /* sim height above ground -> displayed world height (stack compression;
   * slope-1 above the carried-fall band so the claw, debris and popups
   * anchor to the visible drone and tower top, never the sim top) */
  function dispW(h) {
    const s = h - STACK_BASE;
    if (s <= 0) return h;
    if (s >= DISP.F + 104) return STACK_BASE + DISP.S + 25 + (h - DISP.F - 104) * DISP.fallK;
    if (s >= DISP.F) return STACK_BASE + lerp(DISP.S, DISP.S + 25, (s - DISP.F) / 104);
    return STACK_BASE + stackMapY(s);
  }

  /* --------------------- street surface textures ----------------------- */
  let roadMat = null, walkMat = null;
  function srgb(t) {
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
    return t;
  }
  function roadMaterial() {
    if (roadMat) return roadMat;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#43484f'; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
      g.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 3, 1 + Math.random() * 2);
    }
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 44); g.lineTo(128, 44); g.stroke();
    const t = srgb(new THREE.CanvasTexture(cv));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(160, 2);
    roadMat = new THREE.MeshLambertMaterial({ map: t });
    return roadMat;
  }
  const EDGE_LINE = '#f2c230', WALK_BASE = '#d2cbbd';
  function walkMaterial() {
    if (walkMat) return walkMat;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = WALK_BASE; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(90,84,72,0.55)'; g.lineWidth = 2;
    for (let k = 0; k <= 64; k += 32) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 64); g.moveTo(0, k); g.lineTo(64, k); g.stroke(); }
    for (let i = 0; i < 60; i++) {
      g.fillStyle = 'rgba(0,0,0,0.05)';
      g.fillRect(Math.random() * 64, Math.random() * 64, 2, 1);
    }
    const t = srgb(new THREE.CanvasTexture(cv));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(160, 2);
    walkMat = new THREE.MeshLambertMaterial({ map: t });
    return walkMat;
  }
  function shadowTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(24,32,44,0.42)'); gr.addColorStop(0.7, 'rgba(24,32,44,0.25)'); gr.addColorStop(1, 'rgba(24,32,44,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }

  /* ------------------------ parcel construction ------------------------ */
  /* one toy-crate model for every type (art direction, loop 8): body + a lid
   * that sticks out, thick dark outline, beige tape over the lid and down the
   * front, "+N" label bottom-left of the front. Only width, depth and colour
   * change by type; ice cream wears a cone sticker, the explosive "TNT". */
  const PDIM = {
    standard: { value: 10, w: 64, d: 34, front: '#f29a2e', top: '#ffb54a', side: '#c9761c' },
    fragile:  { value: 20, w: 58, d: 34, front: '#a874ea', top: '#c39bff', side: '#8152c4' },
    icecream: { value: 15, w: 50, d: 32, front: '#6cc2f0', top: '#9ad9ff', side: '#4596c9' },
    balloon:  { value: 30, w: 70, d: 38, front: '#7ccd48', top: '#a3e66e', side: '#58a32e' },
    explosive:{ value: 50, w: 52, d: 34, front: '#ec3d32', top: '#ff6a5a', side: '#b8261d' },
  };
  /* every boxed type is a flush-height crate (PH=50 level pitch, 0.2 working
   * seam) so a stacked tower reads as one bonded object from any angle */
  const BOX_H = 49.8;
  const CRATE = {
    lidH: 12, lidOver: 2.4, line: 2.1, ink: '#24160c', tape: '#ecdcb8', tapeW: 11,
    tapeDown: 13,                         // tape runs this far down the body front
    label: { w: 23, h: 13, inset: 3.5 },  // bottom-left of the front
    band: { h: 8, gap: 1.2 },             // insulated / defused band under the lid
    sticker: 8.5,                         // ice-cream sticker radius
    tnt: { w: 22, h: 12 },
    balloonR: [10, 9.5, 9, 9, 8.5, 8.5, 8],
    selfLight: 0.28,                      // emissive share so faces stay bright in shade
  };
  const BALLOON_COLS = ['#45a8f0', '#a65ee8', '#ff8a2a', '#f0384a', '#ffd23a', '#ff6fae', '#5fd0ff'];
  /* balloon bunch, top pose (crate is the tower top) and spread pose (a crate
   * sits on it: balloons swing out beside the tower) — offsets from the knot */
  const BUNCH_TOP = [[-2, 46, -3], [13, 39, 2], [-14, 37, 3], [3, 33, 6], [-11, 25, -4], [14, 25, -3], [0, 21, 2]];
  const BUNCH_SPREAD = [[-52, 34, -6], [50, 30, 4], [-62, 18, 4], [58, 16, -4], [-50, 6, 6], [50, 6, -6], [-58, -2, 0]];   // x from the crate centre

  function texSRGB(t) {
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
    return t;
  }
  const crateTexCache = new Map();
  function cachedTex(key, w, h, draw) {
    let t = crateTexCache.get(key);
    if (t) return t;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    t = texSRGB(new THREE.CanvasTexture(cv));
    t.anisotropy = 2;
    crateTexCache.set(key, t);
    return t;
  }
  /* "+N" label: white card, dark outline, dark digits (all types alike) */
  function labelTexture(val) {
    return cachedTex('label' + val, 128, 64, (g) => {
      g.fillStyle = '#fbf7ee'; rr(g, 5, 5, 118, 54, 12); g.fill();
      g.strokeStyle = CRATE.ink; g.lineWidth = 7; rr(g, 5, 5, 118, 54, 12); g.stroke();
      g.fillStyle = 'rgba(36,22,12,0.12)'; g.fillRect(9, 44, 110, 10);
      g.fillStyle = '#1d222b'; g.font = '900 40px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('+' + val, 64, 34);
    });
  }
  /* ice-cream sticker: round white sticker with a pink scoop on a cone */
  function stickerTexture() {
    return cachedTex('sticker', 64, 64, (g) => {
      g.fillStyle = '#fbf7ee'; g.beginPath(); g.arc(32, 32, 29, 0, TAU); g.fill();
      g.strokeStyle = CRATE.ink; g.lineWidth = 4; g.stroke();
      g.fillStyle = '#e39a4c'; g.beginPath(); g.moveTo(22, 30); g.lineTo(42, 30); g.lineTo(32, 55); g.closePath(); g.fill();
      g.strokeStyle = '#7c4a16'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.stroke();
      g.lineWidth = 1.4; g.beginPath(); g.moveTo(26, 35); g.lineTo(36, 46); g.moveTo(38, 35); g.lineTo(28, 46); g.stroke();
      g.fillStyle = '#ff8fc0'; g.beginPath(); g.arc(32, 24, 12, 0, TAU); g.fill();
      g.strokeStyle = '#c2508a'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(27, 20, 3.5, 0, TAU); g.fill();
      g.fillStyle = '#e0244a'; g.beginPath(); g.arc(36, 13, 3.5, 0, TAU); g.fill();
    });
  }
  /* "TNT": white glyphs, tinted by material colour (black, gently pulsing while live) */
  function tntTexture() {
    return cachedTex('tnt', 128, 64, (g) => {
      g.fillStyle = '#ffffff'; g.font = '900 58px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('TNT', 64, 34);
    });
  }
  function zebraTexture() {
    const t = cachedTex('zebra', 64, 16, (g) => {
      g.fillStyle = '#ffd23a'; g.fillRect(0, 0, 64, 16);
      g.fillStyle = '#1d1a16';
      for (let x = -16; x < 64; x += 16) { g.beginPath(); g.moveTo(x, 16); g.lineTo(x + 8, 0); g.lineTo(x + 16, 0); g.lineTo(x + 8, 16); g.closePath(); g.fill(); }
    });
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }
  const decalMats = new Map();
  function decalMat(key, tex) {
    let m = decalMats.get(key);
    if (!m) { m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.08 }); decalMats.set(key, m); }
    return m;
  }
  /* live TNT shares one material so every live crate blinks in step */
  let tntLiveMat = null, tntDeadMat = null;
  function tntMats() {
    if (!tntLiveMat) {
      tntLiveMat = new THREE.MeshBasicMaterial({ map: tntTexture(), transparent: true, alphaTest: 0.08, color: '#140c0a' });
      tntDeadMat = new THREE.MeshBasicMaterial({ map: tntTexture(), transparent: true, alphaTest: 0.08, color: '#140c0a' });
    }
    return tntLiveMat;
  }
  const TNT_BLINK = { hz: 0.8, glow: '#ffb02e', k: 0.6, sharp: 4 };
  function blinkTNT(t) {
    if (!tntLiveMat) return;
    const k = TNT_BLINK.k * Math.pow(0.5 + 0.5 * Math.sin(t * TAU * TNT_BLINK.hz), TNT_BLINK.sharp);
    tntLiveMat.color.set('#140c0a').lerp(COL2.set(TNT_BLINK.glow), k);
  }
  const crateMats = new Map();
  function crateMat(hex) {
    let m = crateMats.get(hex);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: hex });
      m.emissive = new THREE.Color(hex).multiplyScalar(CRATE.selfLight);
      crateMats.set(hex, m);
    }
    return m;
  }
  let outlineMat = null, seamMat = null;
  function seamMatOf() {
    if (!seamMat) seamMat = new THREE.MeshBasicMaterial({ color: CRATE.ink });
    return seamMat;
  }
  function inkHull(w, h, d, x, y, z) {
    if (!outlineMat) outlineMat = new THREE.MeshBasicMaterial({ color: CRATE.ink, side: THREE.BackSide });
    const L = CRATE.line;
    const m = new THREE.Mesh(boxGeo, outlineMat);
    m.scale.set(w + 2 * L, h + 2 * L, d + 2 * L);
    m.position.set(x, y, z);
    return m;
  }
  function plane(w, h, material) {
    if (!planeGeo) planeGeo = new THREE.PlaneGeometry(1, 1);
    const m = new THREE.Mesh(planeGeo, material);
    m.scale.set(w, h, 1);
    return m;
  }
  let planeGeo = null;
  /* crate geometry in parcel-local space (origin = crate centre) */
  function crateGeom(type) {
    const d = PDIM[type], C = CRATE;
    const bodyH = BOX_H - C.lidH;
    return {
      w: d.w, d: d.d, bodyH, bodyY: -BOX_H / 2 + bodyH / 2,
      lidW: d.w + 2 * C.lidOver, lidD: d.d + 2 * C.lidOver, lidY: BOX_H / 2 - C.lidH / 2,
      top: BOX_H / 2, front: d.d / 2, lidFront: d.d / 2 + C.lidOver,
      labelX: -d.w / 2 + C.label.inset + C.label.w / 2,
      labelY: -BOX_H / 2 + C.label.inset + C.label.h / 2,
      bandY: BOX_H / 2 - C.lidH - C.band.gap - C.band.h / 2,
    };
  }
  /* frost treatment: desaturate + push a color toward ice white instead of a
   * flat material swap, so the original parcel art stays readable inside a
   * frozen clump */
  function frostHex(hex, k) {
    COL.set(hex).lerp(COL2.set('#eaf7ff'), k == null ? 0.45 : k);
    const g = (COL.r + COL.g + COL.b) / 3;
    COL.r = lerp(COL.r, g, 0.15); COL.g = lerp(COL.g, g, 0.15); COL.b = lerp(COL.b, g, 0.15);
    return '#' + COL.getHexString();
  }
  let frostTex = null;
  function frostTexture() {
    if (frostTex) return frostTex;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgba(228,243,255,0.24)'; g.fillRect(0, 0, 128, 128);   // ice haze
    for (let i = 0; i < 34; i++) {           // packed-snow blotches
      const x = Math.random() * 128, y = Math.random() * 128, r = 9 + Math.random() * 20;
      const gr = g.createRadialGradient(x, y, 1, x, y, r);
      gr.addColorStop(0, 'rgba(240,250,255,' + (0.55 + Math.random() * 0.2) + ')');
      gr.addColorStop(1, 'rgba(240,250,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 3;   // frost ridges
    for (let i = 0; i < 5; i++) {
      let x = Math.random() * 128, y = Math.random() * 128;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 3; s++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2;  // frost cracks
    for (let i = 0; i < 10; i++) {
      let x = Math.random() * 128, y = Math.random() * 128;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 4; s++) { x += (Math.random() - 0.5) * 46; y += (Math.random() - 0.5) * 46; g.lineTo(x, y); }
      g.stroke();
    }
    frostTex = new THREE.CanvasTexture(cv);
    if ('colorSpace' in frostTex) frostTex.colorSpace = THREE.SRGBColorSpace; else frostTex.encoding = THREE.sRGBEncoding;
    return frostTex;
  }
  /* compressed-spine column texture: cardboard bands with tape + route label */
  function spineTexture() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#e09a44'; g.fillRect(0, 0, 64, 64);
    const lg = g.createLinearGradient(0, 0, 64, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0.30)'); lg.addColorStop(0.3, 'rgba(255,255,255,0)');
    lg.addColorStop(1, 'rgba(60,30,10,0.38)');
    g.fillStyle = lg; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(255,244,220,0.85)'; g.fillRect(0, 0, 64, 5);
    g.fillStyle = 'rgba(70,40,15,0.55)'; g.fillRect(24, 12, 15, 8);
    g.strokeStyle = 'rgba(70,40,15,0.7)'; g.lineWidth = 3; g.strokeRect(1, 1, 62, 62);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
    return t;
  }
  /* NEXT tag sprite: rides above the carried parcel during a delivery */
  let nextTagTex = null;
  function nextTagTexture() {
    if (nextTagTex) return nextTagTex;
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 56;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgba(14,24,42,0.92)'; rr(g, 4, 4, 88, 34, 10); g.fill();
    g.strokeStyle = '#ffd447'; g.lineWidth = 4; rr(g, 4, 4, 88, 34, 10); g.stroke();
    g.fillStyle = '#ffd447'; g.font = '900 24px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('NEXT', 48, 21);
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(40, 44); g.lineTo(56, 44); g.lineTo(48, 54); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(cv);
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
    nextTagTex = t;
    return t;
  }
  /* near-side storefront row (street life on the camera side of the road) */
  const STORES = [];
  for (let i = 0; i < 7; i++) STORES.push({
    x: i * 158 + (i * 73) % 40, w: 74 + (i * 41) % 30, h: 48 + (i * 43) % 26,
    tone: (i * 31) % 5, roof: i % 3,
  });
  const STORE_TONES = ['#e8836c', '#e8b04f', '#7fc4c9', '#c9b8e8', '#8fd07c'];
  const STORE_TONES_D = ['#c96450', '#c98a3a', '#63a7ac', '#a896cf', '#6fae5a'];
  const STORE_AWN = ['#e05548', '#4ea3e0', '#f0b23e', '#54b86a', '#c9a0f5'];
  /* Build one parcel mesh group: the shared toy crate + type dress + state layers. */
  function buildParcel(type) {
    const g = new THREE.Group();
    const d = PDIM[type], C = CRATE, k = crateGeom(type);
    /* body + protruding lid, each wrapped in an inverted-hull ink outline */
    const sideM = crateMat(d.side), frontM = crateMat(d.front), topM = crateMat(d.top);
    const body = new THREE.Mesh(boxGeo, [sideM, sideM, topM, sideM, frontM, sideM]);
    body.scale.set(k.w, k.bodyH, k.d); body.position.y = k.bodyY;
    body.castShadow = true; body.receiveShadow = true;
    const lid = new THREE.Mesh(boxGeo, [sideM, sideM, topM, sideM, frontM, sideM]);
    lid.scale.set(k.lidW, C.lidH, k.lidD); lid.position.y = k.lidY;
    lid.castShadow = true; lid.receiveShadow = true;
    g.add(body, lid,
      inkHull(k.w, k.bodyH, k.d, 0, k.bodyY, 0),
      inkHull(k.lidW, C.lidH, k.lidD, 0, k.lidY, 0));
    g.userData.body = body; g.userData.lid = lid;
    /* solid ink seam under the lid front, so the lid reads at a near-level camera */
    const seam = at(box(k.lidW + 2 * C.line, C.line * 1.2, 0.6, seamMatOf()), 0, k.lidY - C.lidH / 2 + C.line * 0.4, k.lidFront + 0.3);
    g.add(seam); g.userData.seam = seam;
    /* beige tape: over the lid, down the lid front and onto the body front */
    const tapeM = mat(C.tape);
    g.add(at(box(C.tapeW, 0.8, k.lidD + 0.6, tapeM), 0, k.top + 0.35, 0));
    g.add(at(box(C.tapeW, C.lidH + 0.6, 0.8, tapeM), 0, k.lidY, k.lidFront + 0.35));
    g.add(at(box(C.tapeW, C.tapeDown, 0.8, tapeM), 0, k.lidY - C.lidH / 2 - C.tapeDown / 2, k.front + 0.35));
    /* "+N" label, bottom-left of the front */
    const label = at(plane(C.label.w, C.label.h, decalMat('label' + d.value, labelTexture(d.value))),
      k.labelX, k.labelY, k.front + 0.5);
    g.add(label); g.userData.label = label;
    if (type === 'icecream') {
      const st = at(plane(C.sticker * 2, C.sticker * 2, decalMat('sticker', stickerTexture())),
        k.w / 2 - C.label.inset - C.sticker, k.bodyY - 1, k.front + 0.5);
      g.add(st); g.userData.sticker = st;
    }
    if (type === 'explosive') {
      const tnt = at(plane(C.tnt.w, C.tnt.h, tntMats()),
        k.w / 2 - C.label.inset - C.tnt.w / 2 + 1, k.labelY + 3, k.front + 0.5);
      g.add(tnt); g.userData.tnt = tnt;
    }
    if (type === 'balloon') buildBunch(g, k);
    /* crack (cracked state): one continuous black zig-zag down the front,
     * through the lid front and across the lid top, over the decals */
    const crack = new THREE.Group();
    const dk = mat('#120b07');
    const cx0 = k.w * 0.17;
    const front = crackLine([[2, 0], [-3, -6], [2, -12], [-2, -18], [3, -24], [0, -k.bodyH + 3]], 2.3, dk);
    front.position.set(cx0, k.bodyY + k.bodyH / 2, k.front + 0.9);
    const lidF = crackLine([[1, C.lidH / 2], [-2, 1], [2, -C.lidH / 2]], 2.1, dk);
    lidF.position.set(cx0, k.lidY, k.lidFront + 0.9);
    const lidT = crackLine([[2, k.lidD / 2 - 1], [-3, k.lidD / 4], [2, 0], [-2, -k.lidD / 4], [1, -k.lidD / 2 + 4]], 2.1, dk);
    lidT.rotation.x = -Math.PI / 2;                 // lie flat on the lid (local y -> -z)
    lidT.position.set(cx0, k.top + 0.9, 0);
    crack.add(front, lidF, lidT);
    crack.visible = false; g.add(crack);
    g.userData.crack = crack;
    /* insulated: yellow-black zebra band just under the lid; defused: blue band */
    const zt = zebraTexture();
    const band = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({ map: zt }));
    band.material.map = zt.clone(); band.material.map.needsUpdate = true;
    band.material.map.repeat.set(Math.round(k.w / 9), 1);
    band.scale.set(k.w + 1.6, C.band.h, k.d + 1.6); band.position.y = k.bandY;
    band.visible = false; g.add(band);
    g.userData.band = band;
    const blue = at(box(k.w + 3.2, C.band.h, k.d + 3.2, mat('#2f7fe8')), 0, k.bandY, 0);
    const blueHi = at(box(k.w + 3.4, 1.6, k.d + 3.4, mat('#8cc4ff')), 0, k.bandY + C.band.h / 2 - 0.6, 0);
    const defuse = new THREE.Group(); defuse.add(blue, blueHi);
    defuse.visible = false; g.add(defuse);
    g.userData.defuse = defuse;
    /* frozen: translucent ice block with glowing blue edges */
    const frost = new THREE.Group();
    const ice = new THREE.Mesh(boxGeo, mat('#cdeeff', 't0.30'));
    ice.scale.set(k.lidW + 5, BOX_H + 5, k.lidD + 5);
    ice.renderOrder = 4;
    const glow = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({
      color: '#4fc8ff', side: THREE.BackSide, transparent: true, opacity: 0.9, depthWrite: false,
      blending: THREE.AdditiveBlending }));
    glow.scale.set(k.lidW + 9, BOX_H + 9, k.lidD + 9);
    glow.renderOrder = 3;
    frost.add(glow, ice);
    frost.visible = false; g.add(frost);
    g.userData.frost = frost;
    g.userData.type = type;
    return g;
  }
  /* a continuous crack polyline in the local xy plane (joints capped) */
  function crackLine(pts, th, m) {
    const grp = new THREE.Group();
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const seg = new THREE.Mesh(boxGeo, m);
      seg.scale.set(th, Math.hypot(bx - ax, by - ay) + th * 0.6, 1);
      seg.position.set((ax + bx) / 2, (ay + by) / 2, 0);
      seg.rotation.z = Math.atan2(-(bx - ax), by - ay);
      grp.add(seg);
    }
    return grp;
  }
  /* balloon crate: beige rope crossing the lid, knot on top, a bunch of
   * coloured balloons on strings (drawing only, no physics) */
  function buildBunch(g, k) {
    const C = CRATE, rope = mat('#d9b878');
    const rx = k.w * 0.2;
    // rope A: front-to-back loop at x = rx (over the lid, down front and back)
    g.add(at(box(2.2, 1.4, k.lidD + 1.4, rope), rx, k.top + 0.7, 0));
    g.add(at(box(2.2, C.lidH + 0.8, 1.4, rope), rx, k.lidY, k.lidFront + 0.7));
    g.add(at(box(2.2, k.bodyH + 0.8, 1.4, rope), rx, k.bodyY, k.front + 0.7));
    // rope B: side-to-side loop over the lid, down both ends
    g.add(at(box(k.lidW + 1.4, 1.4, 2.2, rope), 0, k.top + 0.7, 0));
    g.add(at(box(1.4, C.lidH + 0.8, 2.2, rope), -k.lidW / 2 - 0.7, k.lidY, 0));
    g.add(at(box(1.4, C.lidH + 0.8, 2.2, rope), k.lidW / 2 + 0.7, k.lidY, 0));
    const knotY = k.top + 3.4;
    const knot = at(ball(3.4, rope), rx, knotY, 0); g.add(knot);
    const bunch = new THREE.Group();
    bunch.position.set(rx, knotY, 0);
    const balls = [], strings = [];
    for (let i = 0; i < BUNCH_TOP.length; i++) {
      const b = ball(C.balloonR[i], mat(BALLOON_COLS[i]));
      b.scale.y *= 1.12;
      b.castShadow = true;
      const s = new THREE.Mesh(cylGeo, rope);
      bunch.add(b, s);
      balls.push(b); strings.push(s);
    }
    g.add(bunch);
    g.userData.bunch = { group: bunch, balls, strings, spread: 0 };
    poseBunch(g, 0, 0);
  }
  /* per frame: ease toward spread (a crate sits on it) or top pose, and keep
   * the balloons round when the stack compression squashes the level */
  function animBunch(g, covered, dt, bob) {
    const B = g.userData.bunch, tgt = covered ? 1 : 0;
    poseBunch(g, B.spread + (tgt - B.spread) * Math.min(1, dt * 7), bob);
    B.group.scale.y = 1 / Math.max(0.2, g.scale.y);
  }
  /* 0 = top pose, 1 = spread beside the tower; bob lifts the whole bunch */
  function poseBunch(g, spread, bob) {
    const B = g.userData.bunch;
    if (!B) return;
    B.spread = spread;
    for (let i = 0; i < B.balls.length; i++) {
      const a = BUNCH_TOP[i], c = BUNCH_SPREAD[i];
      const x = lerp(a[0], c[0] - B.group.position.x, spread), y = lerp(a[1], c[1], spread) + bob, z = lerp(a[2], c[2], spread);
      const r = CRATE.balloonR[i];
      B.balls[i].position.set(x, y, z);
      // string from the knot to the balloon's tied neck (just under it)
      const nx = x, ny = y - r * 1.05, len = Math.hypot(nx, ny) || 0.01;
      const st = B.strings[i];
      st.scale.set(0.55, len, 0.55);
      st.position.set(nx / 2, ny / 2, z / 2);
      st.rotation.set(0, 0, Math.atan2(-nx, ny));
    }
  }

  /* Pooled parcel slots for the carried stack (rebuilt on type change). */
  const stackSlots = [];
  function slotMesh(i) {
    if (!stackSlots[i]) { stackSlots[i] = { type: null, frozen: false, g: null }; }
    return stackSlots[i];
  }
  function freeSlot(slot) {
    if (slot.g) { slot.g.parent && slot.g.parent.remove(slot.g); slot.g = null; slot.type = null; }
  }
  /* state key + dressing shared by stack slots and falling debris */
  function stateKey(it) {
    return it.type + '|' + (it.frozen ? 1 : 0) + '|' + (it.defused ? 'd' : '') + (it.insulated ? 'i' : '') + (it.cracked ? 'c' : '');
  }
  function dress(g, it) {
    const u = g.userData;
    if (u.frost) u.frost.visible = !!it.frozen;
    if (u.band) u.band.visible = !!it.insulated && !it.defused;
    if (u.defuse) u.defuse.visible = !!it.defused;
    if (u.crack) u.crack.visible = !!it.cracked;
    /* TNT blinks only while live (not defused, not a cracked dud) */
    if (u.tnt) { tntMats(); u.tnt.material = (it.defused || it.cracked) ? tntDeadMat : tntLiveMat; }
  }
  function setSlot(slot, item) {
    const key = stateKey(item);
    if (slot.key === key && slot.g) return;
    freeSlot(slot);
    slot.g = buildParcel(item.type);
    slot.type = item.type; slot.key = key;
    stackRoot.add(slot.g);
    dress(slot.g, item);
  }

  /* shared frost clump shells: one translucent white ice block wrapping each
   * contiguous frozen run, so a fused clump reads as a single bonded mass */
  const clumpShells = [];
  function clumpShell(i) {
    if (!clumpShells[i]) {
      const g = new THREE.Group();
      const blk = new THREE.Mesh(boxGeo, new THREE.MeshLambertMaterial({
        map: frostTexture(), transparent: true, opacity: 0.45, depthWrite: false, color: '#e4f5ff',
      }));
      blk.renderOrder = 6;
      const fill = new THREE.Mesh(boxGeo, mat('#e6f1fb', 't0.25'));
      fill.scale.set(0.94, 0.97, 0.94);
      fill.renderOrder = 5;
      const rim = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo),
        new THREE.LineBasicMaterial({ color: 0x8fe2ff, transparent: true, opacity: 0.95 }));
      rim.renderOrder = 7;
      g.add(blk); g.add(fill); g.add(rim);
      g.visible = false;
      g.userData = { blk, rim, run: '', born: -9 };
      stackRoot.add(g);
      clumpShells[i] = g;
    }
    return clumpShells[i];
  }

  /* debris pool: falling / floating parcels */
  function debrisMesh(i) {
    if (!debrisPool[i]) debrisPool[i] = { type: null, key: '', g: null };
    const s = debrisPool[i];
    if (!s.g) { s.g = buildParcel('standard'); s.g.visible = false; scene.add(s.g); }
    return s;
  }

  /* =========================== construction =========================== */
  function init() {
    if (inited) return true;
    inited = true;
    if (typeof THREE === 'undefined') { console.warn('R3D: THREE missing'); return false; }
    SIM = G;
    const glc = document.getElementById('gl');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: true, powerPreference: 'high-performance' });
    } catch (e) { console.warn('R3D: WebGL unavailable', e); return false; }
    ok = true;
    DPR3 = clamp(window.devicePixelRatio || 1, 1, 2);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#8ec2e8');
    scene.fog = new THREE.Fog(0xbfe0f2, 700, 3600);
    camera = new THREE.PerspectiveCamera(50, 390 / 844, 4, 12000);
    camera.position.set(-60, 420, 700);
    camera.lookAt(70, 150, 0);

    V1 = new THREE.Vector3(); V2 = new THREE.Vector3(); V3 = new THREE.Vector3();
    WHITEC = new THREE.Color(1, 1, 1); COL2 = new THREE.Color();
    M4 = new THREE.Matrix4(); Q4 = new THREE.Quaternion(); COL = new THREE.Color();
    sphGeo = new THREE.SphereGeometry(1, 10, 8);
    cylGeo = new THREE.CylinderGeometry(1, 1, 1, 9);
    boxGeo = new THREE.BoxGeometry(1, 1, 1);
    torusGeo = new THREE.TorusGeometry(1, 0.24, 9, 22);

    /* lights: warm sun + sky fill + cool rim from behind */
    hemi = new THREE.HemisphereLight(0xbfe0ff, 0x7da06a, 0.7);
    scene.add(hemi);
    dirLight = new THREE.DirectionalLight(0xfff2d8, 1.15);
    dirLight.position.set(260, 640, 320);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    const sc = dirLight.shadow.camera;
    sc.left = -340; sc.right = 340; sc.top = 430; sc.bottom = -140; sc.near = 100; sc.far = 2400;
    dirLight.shadow.bias = -0.0015;
    scene.add(dirLight); scene.add(dirLight.target);
    rim = new THREE.DirectionalLight(0x88b4ff, 0.3);
    rim.position.set(-180, 260, -420);
    scene.add(rim);

    buildWorld();
    buildRig();
    buildDrone();
    buildRival();
    buildParticles();
    resize();
    return true;
  }

  /* ---------------------------- environment --------------------------- */
  function buildWorld() {
    worldG = new THREE.Group(); scene.add(worldG);
    cityG = new THREE.Group(); worldG.add(cityG);
    roadG = new THREE.Group(); worldG.add(roadG);
    skyG = new THREE.Group(); scene.add(skyG);
    cloudG = new THREE.Group(); scene.add(cloudG);
    seaG = new THREE.Group(); scene.add(seaG);
    spaceG = new THREE.Group(); scene.add(spaceG);

    /* grounded street: grass lots beyond, pavement corridor, asphalt road.
     * everything street-level shares one ground plane so nothing floats */
    const lawnF = new THREE.Mesh(new THREE.PlaneGeometry(7000, 2000), mat('#5d8f4c'));
    lawnF.rotation.x = -Math.PI / 2; lawnF.position.set(0, -0.4, -1410);
    lawnF.receiveShadow = true; cityG.add(lawnF);
    const lawnN = new THREE.Mesh(new THREE.PlaneGeometry(7000, 1500), mat('#5d8f4c'));
    lawnN.rotation.x = -Math.PI / 2; lawnN.position.set(0, -0.4, 1220);
    lawnN.receiveShadow = true; cityG.add(lawnN);
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(7000, 880), mat('#a49b8c'));
    slab.rotation.x = -Math.PI / 2; slab.position.set(0, 0, 30);
    slab.receiveShadow = true; cityG.add(slab);

    const road = new THREE.Mesh(new THREE.PlaneGeometry(5200, 236), roadMaterial());
    road.rotation.x = -Math.PI / 2; road.position.y = 0.1;
    road.receiveShadow = true; roadG.add(road);
    roadG.userData.road = road;
    /* curbs + paved sidewalks both sides */
    for (const sz of [-122, 122]) {
      const curb = new THREE.Mesh(boxGeo, mat('#cfd3da'));
      curb.scale.set(5200, 5, 7); curb.position.set(0, 2.5, sz);
      roadG.add(curb);
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(5200, 78), walkMaterial());
      walk.rotation.x = -Math.PI / 2; walk.position.set(0, 0.2, sz + (sz > 0 ? 43 : -43));
      walk.receiveShadow = true; roadG.add(walk);
    }
    /* continuous edge lines + tyre-wear strips (uniform => no scroll needed) */
    for (const sz of [-107, 107]) {
      const edge = new THREE.Mesh(boxGeo, mat(EDGE_LINE, 't0.85')); edge.userData.edgeLine = true;
      edge.scale.set(5200, 1.4, 4); edge.position.set(0, 0.45, sz); roadG.add(edge);
    }
    for (const sz of [-56, 56]) {
      const wear = new THREE.Mesh(boxGeo, mat('#363b44', 't0.28'));
      wear.scale.set(5200, 1, 15); wear.position.set(0, 0.32, sz); roadG.add(wear);
    }
    /* telegraphed road bump: slides in with the road during the warn window */
    bumpG = new THREE.Group();
    const bumpBody = new THREE.Mesh(cylGeo, mat('#ffd447'));
    bumpBody.scale.set(13, 30, 13); bumpBody.rotation.x = Math.PI / 2; bumpBody.position.y = -3;
    bumpG.add(bumpBody);
    const bumpChev = new THREE.Mesh(boxGeo, mat('#26201a'));
    bumpChev.scale.set(20, 3.2, 30); bumpChev.position.y = 6.4;
    bumpG.add(bumpChev);
    bumpG.visible = false; roadG.add(bumpG);
    /* centre dashes + zebra crossings (instanced, scroll with the road) */
    dashesInst = new THREE.InstancedMesh(boxGeo, mat('#f4f6fa'), 30);
    dashesInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    roadG.add(dashesInst);
    crossInst = new THREE.InstancedMesh(boxGeo, mat('#eef1f6'), 24);
    crossInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    roadG.add(crossInst);

    /* streetlights near sidewalk */
    worldG.userData.lamps = [];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      g.add(tube(0, 0, 0, 0, 86, 0, 2.4, mat('#3f4650')));
      g.add(tube(0, 86, 0, -24, 94, 0, 2.0, mat('#3f4650')));
      const head = new THREE.Mesh(boxGeo, mat('#39404c')); head.scale.set(14, 4, 7); at(head, -30, 91, 0); g.add(head);
      const bulb = new THREE.Mesh(boxGeo, mat('#ffe9a3', 'e')); bulb.scale.set(11, 2.2, 5); at(bulb, -30, 88.5, 0); g.add(bulb);
      const base = new THREE.Mesh(boxGeo, mat('#565e6a')); base.scale.set(9, 6, 9); at(base, 0, 3, 0); g.add(base);
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      g.position.z = 140; cityG.add(g);
      worldG.userData.lamps.push(g);
    }
    /* street props near sidewalk: bushes, hydrant, trees, bench, bin */
    worldG.userData.props = [];
    const propKinds = [0, 1, 2, 3, 0, 4, 2, 1, 3];
    for (let i = 0; i < propKinds.length; i++) {
      const g = new THREE.Group(); const k = propKinds[i];
      if (k === 0) { g.add(at(ball(11, mat('#3f8f3a')), 0, 8, 0)); g.add(at(ball(8, mat('#3f8f3a')), 10, 5, 3)); }
      else if (k === 1) { const h = new THREE.Mesh(boxGeo, mat('#e05548')); h.scale.set(9, 16, 9); at(h, 0, 8, 0); g.add(h); const c = new THREE.Mesh(boxGeo, mat('#e05548')); c.scale.set(14, 5, 11); at(c, 0, 17, 0); g.add(c); }
      else if (k === 2) { const t = new THREE.Mesh(cylGeo, mat('#8a5a2e')); t.scale.set(3.2, 26, 3.2); at(t, 0, 13, 0); g.add(t); g.add(at(ball(13, mat('#4e9e46')), 0, 32, 0)); g.add(at(ball(8, mat('#5cb356')), 7, 24, 3)); }
      else if (k === 3) { for (const lx of [-10, 10]) { const leg = new THREE.Mesh(boxGeo, mat('#54371b')); leg.scale.set(3, 9, 8); at(leg, lx, 4.5, 0); g.add(leg); } const seat = new THREE.Mesh(boxGeo, mat('#a8763e')); seat.scale.set(28, 3, 10); at(seat, 0, 10, 0); g.add(seat); const back = new THREE.Mesh(boxGeo, mat('#a8763e')); back.scale.set(28, 8, 2.5); at(back, 0, 15, -4.5); g.add(back); }
      else { const bin = new THREE.Mesh(cylGeo, mat('#4e8f6b')); bin.scale.set(7, 16, 7); at(bin, 0, 8, 0); g.add(bin); const lid = new THREE.Mesh(cylGeo, mat('#3a6e50')); lid.scale.set(7.6, 2.4, 7.6); at(lid, 0, 17, 0); g.add(lid); }
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      g.position.z = 158; cityG.add(g);
      worldG.userData.props.push(g);
    }
    /* pedestrians: near sidewalk + far sidewalk, one waving */
    worldG.userData.peds = [];
    const pedCols = ['#e05548', '#4a6fd0', '#f0a63c', '#54b86a', '#c9a0f5', '#e05548', '#7fc4ff', '#f0b23e', '#8fd07c', '#e05548', '#4a6fd0', '#c9a0f5'];
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      const col = pedCols[i];
      const legL = new THREE.Mesh(boxGeo, mat('#3a4356')); legL.scale.set(2.6, 9, 3); legL.position.set(-2, 4.5, 0); g.add(legL);
      const legR = legL.clone(); legR.position.x = 2; g.add(legR);
      const body = new THREE.Mesh(boxGeo, mat(col)); body.scale.set(8, 12, 6); body.position.y = 15; body.castShadow = true; g.add(body);
      g.add(at(ball(3.8, mat('#f2b98c')), 0, 24, 0));
      const armL = new THREE.Mesh(boxGeo, mat(col)); armL.scale.set(2.2, 9, 2.2); armL.position.set(-5.4, 15, 0); g.add(armL);
      const armR = armL.clone(); armR.position.x = 5.4; g.add(armR);
      g.userData.waveArm = i === 2 ? armR : null;
      g.userData.legs = [legL, legR];
      g.position.z = i < 6 ? 150 : -152;
      cityG.add(g);
      worldG.userData.peds.push(g);
    }

    /* mid skyline: colorful buildings with baked window textures */
    worldG.userData.mids = [];
    for (const b of MID_B) {
      const g = new THREE.Group();
      const h = b.h;
      const tex = buildingTexture(b);
      const bodyMats = [mat(MID_TONES_D[b.tone]), mat(MID_TONES_D[b.tone]), mat(MID_TONES[b.tone]), mat(MID_TONES_D[b.tone]),
        new THREE.MeshLambertMaterial({ map: tex }), mat(MID_TONES_D[b.tone])];
      const body = new THREE.Mesh(boxGeo, bodyMats);
      body.scale.set(b.w, h, 46); body.position.y = h / 2;
      g.add(body);
      if (b.roof === 0) { const t = new THREE.Mesh(cylGeo, mat('#6a7280')); t.scale.set(6, 12, 6); at(t, b.w * 0.2, h + 6, 0); g.add(t); }
      else if (b.roof === 1) { const a = tube(b.w * 0.2, h, 0, b.w * 0.2, h + 22, 0, 1.4, mat('#6a7280')); g.add(a); g.add(at(ball(2.6, mat('#ff5a68', 'e')), b.w * 0.2, h + 23, 0)); }
      else { const bb = new THREE.Mesh(boxGeo, mat('#3455c9')); bb.scale.set(26, 9, 8); at(bb, b.w * 0.2, h + 4, 0); g.add(bb); }
      if (b.sign) { const s = new THREE.Mesh(boxGeo, mat(['#ff6a5e', '#4ee3a5', '#ffd447'][b.tone % 3], 'e')); s.scale.set(7, Math.min(64, h - 30), 5); at(s, b.w / 2 - 3, h - Math.min(64, h - 30) / 2 - 12, 24); g.add(s); }
      g.position.z = -265;
      cityG.add(g);
      worldG.userData.mids.push({ g, b });
    }
    /* far hazy skyline, two receding layers (desaturated with distance) */
    farInst = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), FAR_B.length);
    for (let i = 0; i < FAR_B.length; i++) {
      const b = FAR_B[i];
      M4.makeScale(b.w, b.h * 1.5, 26);
      M4.setPosition(0, b.h * 0.75, 0);
      farInst.setMatrixAt(i, M4);
    }
    farInst.position.z = -560;
    const FARC = ['#9fb2cc', '#a9b6ce', '#93a8c4', '#b0bad0', '#9fb2cc', '#a3aecb', '#98aac6', '#adb4cc', '#a9b6ce', '#96a8c2', '#a3aecb'];
    for (let i = 0; i < FAR_B.length; i++) farInst.setColorAt(i, COL.set(FARC[i % FARC.length]));
    farInst.instanceColor.needsUpdate = true;
    farInst.instanceMatrix.needsUpdate = true;
    cityG.add(farInst);
    far2Inst = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), 8);
    far2Inst.frustumCulled = false;
    far2Inst.position.z = -880;
    for (let i = 0; i < 8; i++) far2Inst.setColorAt(i, COL.set(['#b9c6dc', '#c2cde2', '#b0bed8', '#c6cfe4', '#b9c6dc', '#bcc9df', '#b3c0d9', '#c0cbe1'][i]));
    far2Inst.instanceColor.needsUpdate = true;
    cityG.add(far2Inst);

    /* street traffic on the road itself (far lane oncoming, near lane same-way) */
    trafBodyInst = new THREE.InstancedMesh(boxGeo, mat('#ffffff'), CARS.length);
    trafBodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    trafCabInst = new THREE.InstancedMesh(boxGeo, mat('#9fd4ea', 't0.9'), CARS.length);
    trafCabInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < CARS.length; i++) {
      COL.set(CARS[i].col); trafBodyInst.setColorAt(i, COL);
    }
    trafBodyInst.instanceColor.needsUpdate = true;
    trafBodyInst.castShadow = true;
    cityG.add(trafBodyInst); cityG.add(trafCabInst);

    /* parked cars along the near curb */
    parkBodyInst = new THREE.InstancedMesh(boxGeo, mat('#ffffff'), 7);
    parkBodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parkCabInst = new THREE.InstancedMesh(boxGeo, mat('#9fd4ea', 't0.9'), 7);
    parkCabInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const PARK_COLS = ['#e05548', '#4ea3e0', '#f0b23e', '#8fd07c', '#d8dce4', '#c9a0f5', '#e8836c'];
    for (let i = 0; i < 7; i++) { COL.set(PARK_COLS[i]); parkBodyInst.setColorAt(i, COL); }
    parkBodyInst.instanceColor.needsUpdate = true;
    parkBodyInst.castShadow = true;
    cityG.add(parkBodyInst); cityG.add(parkCabInst);
    /* dark wheels under every car (traffic + parked) */
    wheelsInst = new THREE.InstancedMesh(boxGeo, mat('#26201a'), 64);
    wheelsInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cityG.add(wheelsInst);

    /* power line along the far side (recedes with perspective) */
    poleInst = new THREE.InstancedMesh(cylGeo, mat('#5a6068'), 8);
    poleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    armInst = new THREE.InstancedMesh(boxGeo, mat('#4d525a'), 8);
    armInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cityG.add(poleInst); cityG.add(armInst);
    const wirePos = new Float32Array(7 * 2 * 12); // 7 spans x 2 wires x 4 sag points
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.BufferAttribute(wirePos, 3));
    wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x3c4350, transparent: true, opacity: 0.75 }));
    wires.frustumCulled = false;
    cityG.add(wires);

    /* near-side storefront row (shops face the road) */
    worldG.userData.stores = [];
    for (const s of STORES) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(boxGeo, mat(STORE_TONES_D[s.tone]));
      body.scale.set(s.w, s.h, 44); body.position.y = s.h / 2;
      body.castShadow = true; body.receiveShadow = true; g.add(body);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(s.w - 10, s.h - 12), storeMaterial(s));
      face.position.set(0, s.h / 2 + 1, 22.6); g.add(face);
      const awn = new THREE.Mesh(boxGeo, mat(STORE_TONES[s.tone]));
      awn.scale.set(s.w * 0.78, 3, 15); at(awn, 0, s.h * 0.58 + 2, 27); awn.rotation.x = 0.32; g.add(awn);
      if (s.roof === 0) { const ac = new THREE.Mesh(boxGeo, mat('#8a92a2')); ac.scale.set(12, 7, 10); at(ac, s.w * 0.2, s.h + 3.5, 0); g.add(ac); }
      else if (s.roof === 1) { const tk = new THREE.Mesh(cylGeo, mat('#6a7280')); tk.scale.set(6, 11, 6); at(tk, -s.w * 0.22, s.h + 5.5, 0); g.add(tk); }
      else { const par = new THREE.Mesh(boxGeo, mat(STORE_TONES[s.tone])); par.scale.set(s.w, 5, 46); at(par, 0, s.h + 2.5, 0); g.add(par); }
      /* smaller and pulled back from the camera: street life, not foreground
       * clutter crowding the frame; staggered depth so the row reads as 3D
       * props instead of one flat cutout wall */
      g.scale.set(0.72, 0.72, 0.72);
      s.z = 252 + (s.tone % 3) * 17 + (s.roof === 1 ? 9 : 0);
      g.position.z = s.z; cityG.add(g);
      worldG.userData.stores.push({ g, s });
    }

    /* contact shadows under every grounded object (instanced soft blobs) */
    blobInst = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }), 84);
    blobInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    blobInst.renderOrder = 2;
    blobInst.frustumCulled = false;
    cityG.add(blobInst);

    /* sky life: sun/moon, plane, blimp, birds */
    sunMesh = new THREE.Mesh(new THREE.SphereGeometry(28, 12, 10), mat('#ffec96', 'e'));
    sunMesh.position.set(148, 673, -900); scene.add(sunMesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,236,150,'), transparent: true, opacity: 0.8, depthWrite: false }));
    glow.scale.set(190, 190, 1); glow.position.copy(sunMesh.position); scene.add(glow);
    sunMesh.userData.glow = glow;
    moonMesh = new THREE.Mesh(new THREE.SphereGeometry(40, 12, 10), new THREE.MeshBasicMaterial({ map: moonTexture(), fog: false }));
    moonMesh.position.set(148, 673, -880); moonMesh.visible = false; scene.add(moonMesh);

    worldG.userData.plane = buildPlane();
    worldG.userData.blimp = buildBlimp();
    worldG.userData.birds = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const wl = new THREE.Mesh(boxGeo, mat('#33465e')); wl.scale.set(9, 1.4, 1.4); wl.position.x = -4; g.add(wl);
      const wr = wl.clone(); wr.position.x = 4; g.add(wr);
      g.userData.wl = wl; g.userData.wr = wr;
      g.position.z = -330; scene.add(g);
      worldG.userData.birds.push(g);
    }
    /* foreground cloud puffs drift between camera and rig */

    /* cloud puffs: one instanced mesh for every soft blob in the scene */
    cloudPuffs = new THREE.InstancedMesh(sphGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), 110);
    cloudPuffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cloudPuffs.frustumCulled = false;
    scene.add(cloudPuffs);
    for (let i = 0; i < 110; i++) cloudPuffs.setColorAt(i, COL.set('#ffffff'));
    cloudPuffs.instanceColor.needsUpdate = true;

    /* cloud sea */
    const seaPlane = new THREE.Mesh(new THREE.PlaneGeometry(7000, 3600), new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0 }));
    seaPlane.rotation.x = -Math.PI / 2; seaPlane.position.set(0, -190, -700);
    seaG.add(seaPlane); seaG.userData.plane = seaPlane;
    seaG.userData.blobs = [];
    for (let i = 0; i < 16; i++) {
      seaG.userData.blobs.push({ x: rnd(-1400, 1600), y: -140 - rnd(0, 130), z: rnd(-700, 120), s: rnd(60, 130), bank: i % 2 });
    }

    /* space: stars, planet, moon light, nebulae, aurora, comets, asteroids, UFO, station, satellites */
    {
      const n = 420, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = rnd(-3200, 3200);
        pos[i * 3 + 1] = rnd(-1500, 2600);
        pos[i * 3 + 2] = rnd(-2600, -400);
      }
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      starsPts = new THREE.Points(gg, new THREE.PointsMaterial({ color: 0xdfeaff, size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
      starsPts.frustumCulled = false;
      spaceG.add(starsPts);
    }
    planetMesh = new THREE.Mesh(new THREE.SphereGeometry(230, 18, 14), new THREE.MeshBasicMaterial({ map: planetTexture(), fog: false }));
    planetMesh.position.set(980, 480, -1750); planetMesh.visible = false; spaceG.add(planetMesh);
    planetRing = new THREE.Mesh(new THREE.TorusGeometry(330, 16, 8, 40), new THREE.MeshBasicMaterial({ color: 0xf0d2a0, transparent: true, opacity: 0.75, fog: false }));
    planetRing.rotation.set(1.35, 0, 0.4); planetRing.position.copy(planetMesh.position); planetRing.visible = false; spaceG.add(planetRing);
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(['rgba(90,60,200,', 'rgba(30,160,200,', 'rgba(200,60,180,'][i]), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.set(760, 760, 1);
      sp.position.set([-620, 900, -80][i], [560, 340, -260][i], -1400 - i * 180);
      nebulaSprites.push(sp); spaceG.add(sp);
    }
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(5200, 260), new THREE.MeshBasicMaterial({ map: auroraTexture(i), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
      p.position.set(0, 700 + i * 190, -1650 - i * 160);
      auroraPlanes.push(p); spaceG.add(p);
    }
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const head = at(ball(3, mat('#ffffff', 'e')), 0, 0, 0); g.add(head);
      const lineG = new THREE.BufferGeometry();
      lineG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const ln = new THREE.Line(lineG, new THREE.LineBasicMaterial({ color: 0xeaf2ff, transparent: true, opacity: 0.9, fog: false }));
      g.add(ln); g.userData.line = ln; g.userData.head = head;
      g.visible = false; spaceG.add(g); shootPool.push(g);
    }
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), mat('#8b8398'));
      m.scale.setScalar(7 + (i * 31) % 10);
      m.visible = false; spaceG.add(m); asteroidMeshes.push(m);
    }
    ufoG = new THREE.Group();
    const disc = new THREE.Mesh(sphGeo, mat('#9aa4b8')); disc.scale.set(26, 8, 26); ufoG.add(disc);
    const dome = at(new THREE.Mesh(sphGeo, mat('#aacffa', 't0.9')), -2, 6, 0); dome.scale.set(9, 8, 9); ufoG.add(dome);
    for (let k = 0; k < 3; k++) ufoG.add(at(ball(2.2, mat('#ffd447', 'e')), -14 + k * 14, -4, 8));
    ufoG.visible = false; spaceG.add(ufoG);
    satMeshes = [];
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(boxGeo, mat('#cfd8ea')); core.scale.set(6, 6, 6); g.add(core);
      const pa = new THREE.Mesh(boxGeo, mat('#4a6fd0')); pa.scale.set(8, 3, 1); pa.position.x = -8; g.add(pa);
      const pb = pa.clone(); pb.position.x = 8; g.add(pb);
      g.visible = false; spaceG.add(g); satMeshes.push(g);
    }
    stationG = new THREE.Group();
    const stBase = new THREE.Mesh(boxGeo, mat('#8a5a2e')); stBase.scale.set(68, 9, 30); stationG.add(stBase);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(30, 20, 4), mat('#e8544a')); canopy.position.y = 16; canopy.rotation.y = Math.PI / 4; stationG.add(canopy);
    const pole = tube(22, 4, 0, 22, 22, 0, 1.6, mat('#54371b')); stationG.add(pole);
    stationG.add(at(ball(3, mat('#ff5a68', 'e')), 22, 24, 0));
    const tp = new THREE.Group(); // tiny person at the station
    const tb = new THREE.Mesh(boxGeo, mat('#f2b98c')); tb.scale.set(6, 9, 5); tb.position.y = 10; tp.add(tb);
    tp.add(at(ball(3, mat('#f2b98c')), 0, 17, 0));
    at(tp, 12, 5, 0); stationG.add(tp);
    stationG.visible = false; skyG.add(stationG);
  }

  /* shop facade: lit windows + door + sign band, drawn once per store.
   * MeshBasicMaterial => the shop windows read as emissive light */
  const storeMatCache = new Map();
  function storeMaterial(s) {
    let m = storeMatCache.get(s.tone);
    if (m) return m;
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 96;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,0.02)'; g.fillRect(0, 0, 128, 96);
    // sign band on top
    g.fillStyle = STORE_AWN[s.tone]; g.fillRect(6, 4, 116, 16);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let k = 0; k < 5; k++) g.fillRect(14 + k * 22, 9, 10, 6);
    // glowing shop windows
    g.fillStyle = '#ffd98c';
    g.fillRect(10, 30, 46, 42); g.fillRect(72, 30, 46, 42);
    g.fillStyle = 'rgba(120,70,20,0.35)';
    g.fillRect(30, 30, 4, 42); g.fillRect(92, 30, 4, 42);
    g.fillRect(10, 50, 46, 3); g.fillRect(72, 50, 46, 3);
    // door
    g.fillStyle = '#3a4350'; g.fillRect(56, 44, 18, 48);
    g.fillStyle = '#ffd98c'; g.fillRect(66, 66, 4, 4);
    const t = srgb(new THREE.CanvasTexture(cv));
    m = new THREE.MeshBasicMaterial({ map: t });
    storeMatCache.set(s.tone, m);
    return m;
  }
  function buildingTexture(b) {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = MID_TONES[b.tone]; g.fillRect(0, 0, 64, 128);
    const lg = g.createLinearGradient(0, 0, 64, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0.30)'); lg.addColorStop(0.25, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(20,16,40,0.30)');
    g.fillStyle = lg; g.fillRect(0, 0, 64, 128);
    const cols = 3, rows = Math.max(3, Math.round(b.h / 34));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const lit = ((r * 7 + c * 13 + b.x) % 9) < 4;
      g.fillStyle = lit ? '#ffd76e' : 'rgba(38,52,80,0.85)';
      g.fillRect(6 + c * 20, 8 + r * (112 / rows), 10, Math.max(6, 90 / rows - 4));
      if (lit) { g.fillStyle = 'rgba(255,215,110,0.3)'; g.fillRect(4 + c * 20, 6 + r * (112 / rows), 14, Math.max(8, 90 / rows)); }
    }
    g.strokeStyle = 'rgba(40,30,60,0.6)'; g.lineWidth = 3; g.strokeRect(1, 1, 62, 126);
    const t = new THREE.CanvasTexture(cv);
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
    return t;
  }
  function glowTexture(prefix) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, prefix + '0.55)'); gr.addColorStop(1, prefix + '0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  }
  function moonTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#dfe6f2'; g.beginPath(); g.arc(32, 32, 31, 0, TAU); g.fill();
    g.fillStyle = '#c2ccdf';
    for (const [x, y, r] of [[20, 22, 6], [42, 40, 5], [34, 14, 4]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    return new THREE.CanvasTexture(cv);
  }
  function planetTexture() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#c96f3a'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#f0a05a'; g.fillRect(0, 0, 64, 12);
    g.fillStyle = 'rgba(120,60,30,0.5)'; g.fillRect(0, 28, 64, 10); g.fillRect(0, 44, 64, 7);
    g.fillStyle = '#7e3d22'; g.fillRect(0, 56, 64, 8);
    return new THREE.CanvasTexture(cv);
  }
  function auroraTexture(i) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d');
    const cols = [['58,255,195', 0.16], ['127,108,255', 0.14], ['57,196,255', 0.13]][i];
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(' + cols[0] + ',0)');
    gr.addColorStop(0.5, 'rgba(' + cols[0] + ',' + (cols[1] * 3) + ')');
    gr.addColorStop(1, 'rgba(' + cols[0] + ',0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 64);
    // faint streaks (vertical bars read as rain if too strong)
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let k = 0; k < 10; k++) g.fillRect(k * 26 + (i * 9) % 13, 0, 2, 64);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3;
    return t;
  }
  function buildPlane() {
    const g = new THREE.Group();
    const fus = new THREE.Mesh(sphGeo, mat('#e8edf4')); fus.scale.set(22, 6, 6); g.add(fus);
    const w1 = new THREE.Mesh(boxGeo, mat('#c2ccd9')); w1.scale.set(14, 2, 22); w1.position.y = -1; g.add(w1);
    const tl = new THREE.Mesh(boxGeo, mat('#ff6a5e')); tl.scale.set(4, 4, 3); tl.position.x = 18; g.add(tl);
    g.position.z = -520;
    scene.add(g);
    return g;
  }
  function buildBlimp() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(sphGeo, mat('#e05548')); body.scale.set(36, 14, 14); g.add(body);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(9, 16, 4), mat('#a83428')); fin.rotation.z = -Math.PI / 2; fin.position.x = 30; g.add(fin);
    const gon = new THREE.Mesh(boxGeo, mat('#54371b')); gon.scale.set(16, 6, 8); gon.position.y = -14; g.add(gon);
    const ban = new THREE.Mesh(boxGeo, mat('#fff3d6')); ban.scale.set(24, 10, 2); ban.position.y = -4; ban.position.z = 13; g.add(ban);
    g.position.z = -480;
    scene.add(g);
    return g;
  }

  /* --------------------------- bike + rider --------------------------- */
  /* Rider colours and proportions (spec "Rider & motorcycle"): cream helmet
   * with stripes, dark t-shirt, jeans, black gloves, chunky toy shapes. The
   * camera sees the +z side; the face looks along +x. Local origin = hips. */
  const RIDER = {
    skin: '#f2b98c', beard: '#3a2418', shirt: '#26315a', jeans: '#3a5fae', glove: '#1f1d1c', shoe: '#1f1d1c', sole: '#c9ccd2',
    helmet: '#f1e6c8', stripeA: '#c8402e', stripeB: '#7a4a2a', ear: '#6a4430', eye: '#1a1210', eyeWhite: '#fbf7ee', mouth: '#5a1f1a',
    neck: [21, 27], head: [4, 8, 0], headR: 10.5, helmetR: 12,
    shoulder: [15, 21], grip: [53, 6], peg: [34, -26],
  };
  function capGeo(r, phi0, dphi, th) { return new THREE.SphereGeometry(r, 18, 10, phi0, dphi, 0, th); }
  function buildRider(root) {
    const R = RIDER, M = k => mat(R[k]);
    const torso = new THREE.Group(); root.add(torso);          // pivots at the hips: slump / lean back
    torso.add(at(ball(7, M('jeans')), 0, 0, 0));
    torso.add(tube(-1, 2, 0, 15, 21, 0, 8.4, M('shirt')));       // chunky t-shirt torso
    torso.add(at(ball(8.2, M('shirt')), 15, 21, 0));
    /* head group pivots at the neck */
    const head = new THREE.Group(); head.position.set(R.neck[0], R.neck[1], 0); torso.add(head);
    const [hx, hy] = R.head;
    head.add(at(ball(R.headR, M('skin')), hx, hy, 0));
    const beard = at(ball(R.headR * 0.78, M('beard')), hx + 3.6, hy - 3.4, 0); beard.scale.set(7.2, 6.4, 8.6); head.add(beard);
    /* eyes sit on the head's surface: a white with a dark pupil in front, so
     * the eye reads at game size (and can widen when scared) */
    const eyeAt = (ez, r) => { const v = [7.2, 0.1, 5.2 * ez], l = Math.hypot(v[0], v[1], v[2]); return [hx + v[0] / l * r, hy + v[1] / l * r, v[2] / l * r]; };
    const eyeW = at(ball(1, M('eyeWhite')), ...eyeAt(1, R.headR - 0.6)); eyeW.scale.setScalar(2.4); head.add(eyeW);
    const eyeW2 = at(ball(1, M('eyeWhite')), ...eyeAt(-1, R.headR - 0.6)); eyeW2.scale.setScalar(2.4); head.add(eyeW2);
    const eye = at(ball(1, M('eye')), ...eyeAt(1, R.headR + 1.2)); eye.scale.setScalar(1.5); head.add(eye);
    const eye2 = at(ball(1, M('eye')), ...eyeAt(-1, R.headR + 1.2)); eye2.scale.setScalar(1.5); head.add(eye2);
    const brow = new THREE.Mesh(boxGeo, M('beard')); brow.scale.set(4.6, 1.4, 2.4); at(brow, hx + 7.8, hy + 3.3, 5.6); head.add(brow);
    /* open mouth (scared): a dark "O" in front of the beard */
    const mouth = at(ball(1, M('mouth')), hx + R.headR + 2.2, hy - 3.4, 3); mouth.scale.set(1.8, 3.2, 2.8); mouth.visible = false; head.add(mouth);
    /* open-face cream helmet: a dome with two stripes running front to back, ear guards */
    const dome = new THREE.Group(); dome.position.set(hx - 1, hy + 2.6, 0); dome.rotation.z = 0.22; head.add(dome);
    const shell = new THREE.Mesh(capGeo(R.helmetR, 0, TAU, Math.PI * 0.5), M('helmet'));
    shell.castShadow = true; dome.add(shell);
    const stripes = [];
    for (const [dz, col, wz] of [[0, 'stripeB', 1.6], [5.6, 'stripeA', 2.2], [-5.6, 'stripeA', 2.2]]) {
      const rr2 = Math.sqrt(R.helmetR * R.helmetR - dz * dz) + 0.3;
      const st = new THREE.Mesh(new THREE.TorusGeometry(rr2, 0.7, 5, 20, Math.PI), M(col));
      st.scale.z = wz / 0.7; st.position.z = dz; dome.add(st); stripes.push(st);
    }
    const rimG = new THREE.Mesh(new THREE.TorusGeometry(R.helmetR, 1.1, 6, 24), M('helmet'));
    rimG.rotation.x = Math.PI / 2; dome.add(rimG);
    /* ear guards: flat flaps hanging from the back of the rim, so they read
     * as part of the helmet and never as a dark eye in the middle of the face */
    for (const ez of [-1, 1]) {
      const flap = at(ball(1, M('ear')), hx - 6.5, hy + 1.6, ez * (R.headR - 0.2));
      flap.scale.set(2.6, 3.8, 1.1); flap.rotation.z = 0.3; head.add(flap);
    }
    /* sweat drops (scared): outside the head's outline, behind the helmet */
    const sweat = new THREE.Group(); sweat.visible = false; head.add(sweat);
    for (const [dx, dy, r] of [[-17, 10, 2.6], [-20.5, 4, 1.9]]) {
      const d = at(ball(1, mat('#7cc8ff')), hx + dx, hy + dy, 4); d.scale.set(r, r * 1.5, r); sweat.add(d);
    }
    /* arms: short t-shirt sleeve, bare forearm, black glove; one group per side, pivot at the shoulder */
    const arms = [];
    for (const az of [-7.5, 7.5]) {
      const arm = new THREE.Group(); arm.position.set(R.shoulder[0], R.shoulder[1], az); torso.add(arm);
      const ride = new THREE.Group(); arm.add(ride);           // hands on the bars
      const ex = 21, ey = -8;                                   // elbow, relative to the shoulder
      ride.add(tube(0, 0, 0, ex * 0.45, ey * 0.45, az * 0.12, 4.4, M('shirt')));
      ride.add(tube(ex * 0.42, ey * 0.42, az * 0.11, ex, ey, az * 0.3, 3.8, M('skin')));
      ride.add(tube(ex, ey, az * 0.3, R.grip[0] - R.shoulder[0], R.grip[1] - R.shoulder[1], az * 0.9, 3.5, M('skin')));
      ride.add(at(ball(3.8, M('glove')), R.grip[0] - R.shoulder[0], R.grip[1] - R.shoulder[1], az * 0.9));
      const thumb = new THREE.Group(); thumb.visible = false; arm.add(thumb);   // thumbs up
      thumb.add(tube(0, 0, 0, 9, -4, az * 0.4, 4.4, M('shirt')));
      thumb.add(tube(8, -3.6, az * 0.4, 24, -3, az * 0.8, 3.6, M('skin')));
      thumb.add(tube(24, -3, az * 0.8, 31, 8, az * 1.1, 3.4, M('skin')));   // forearm raised in front of the chest
      const fist = at(ball(1, M('glove')), 32, 11, az * 1.1); fist.scale.set(5, 4.6, 4.6); thumb.add(fist);
      thumb.add(tube(31, 13, az * 1.1, 31, 22, az * 1.1, 2.4, M('glove')));      // big thumb pointing up
      thumb.add(at(ball(2.6, M('glove')), 31, 22.4, az * 1.1));
      ride.userData.d = [R.grip[0] - R.shoulder[0], R.grip[1] - R.shoulder[1]];
      arms.push({ arm, ride, thumb, az });
    }
    /* legs: jeans, chunky black shoes with a light sole on the pegs */
    for (const lz of [-8, 8]) {
      root.add(tube(1, -3, lz, 22, -12, lz * 1.1, 4.6, M('jeans')));
      root.add(at(ball(4.6, M('jeans')), 22, -12, lz * 1.1));
      root.add(tube(22, -12, lz * 1.1, 33, -23, lz * 1.3, 3.8, M('jeans')));
      const shoe = new THREE.Mesh(boxGeo, M('shoe')); shoe.scale.set(12, 5, 6.5); at(shoe, 36, -25, lz * 1.3); root.add(shoe);
      const sole = new THREE.Mesh(boxGeo, M('sole')); sole.scale.set(12.4, 1.6, 6.8); at(sole, 36, -28, lz * 1.3); root.add(sole);
    }
    root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return { torso, head, eye, eye2, eyeW, eyeW2, brow, mouth, sweat, arms, stripes, shell, mood: 'ride', blend: 0, eyeS: 1, root, base: [root.position.x, root.position.y] };
  }
  /* rider reactions (spec): thumbs up on a delivery, scared past the tilt
   * warning, dejected on a failed delivery; otherwise riding */
  /* rider reaction from the game state. Happy/sad (timed) win over scared.
   * Scared starts past the HUD danger line and ends a bit inside it (prev
   * pose), so a tilt hovering on the line does not flicker the pose. */
  const RIDER_SCARED = { on: 0.72, off: 0.6 };
  function riderMood(G, prev) {
    const m = G.mood;
    if (m && m.t > 0 && (m.k === 'happy' || m.k === 'sad')) return m.k;
    const lim = typeof THFALL === 'number' ? THFALL : 0.30;
    const k = prev === 'scared' ? RIDER_SCARED.off : RIDER_SCARED.on;
    if (G.running && Math.abs(G.angle || 0) > lim * k) return 'scared';
    return 'ride';
  }
  const RIDER_POSE = {   // torso lean, head tilt (rad), eye scale per mood
    ride: [0, 0, 1], happy: [0.05, 0.14, 1.1], scared: [0.1, 0.24, 1.6], sad: [-0.14, -0.46, 0.9],
  };
  function poseRider(r, mood, dt, t) {
    r.mood = mood;
    const P = RIDER_POSE[mood] || RIDER_POSE.ride;
    const k = 1 - Math.exp(-dt * 10);                          // eases from the current pose, no snaps
    const near = r.arms[1];                                    // the camera-side arm gives the thumbs up
    const happy = mood === 'happy', scared = mood === 'scared', sad = mood === 'sad';
    near.ride.visible = !happy; near.thumb.visible = happy;
    r.arms[0].ride.visible = true; r.arms[0].thumb.visible = false;
    r.lean = (r.lean || 0) + (P[0] - (r.lean || 0)) * k;
    r.torso.rotation.z = r.lean + (scared ? Math.sin(t * 38) * 0.03 : 0);
    r.head.rotation.z += (P[1] - r.head.rotation.z) * k;
    r.eyeS += (P[2] - r.eyeS) * k;
    r.eye.scale.setScalar(1.5 * r.eyeS); r.eye2.scale.setScalar(1.5 * r.eyeS);
    r.eyeW.scale.setScalar(2.4 * r.eyeS); r.eyeW2.scale.setScalar(2.4 * r.eyeS);
    r.brow.position.y = RIDER.head[1] + (scared ? 5.1 : sad ? 2.1 : 3.3);
    r.brow.rotation.z = sad ? -0.35 : scared ? 0.25 : 0;
    r.mouth.visible = scared;
    r.sweat.visible = scared;
    if (scared) r.sweat.position.y = -((t * 10) % 5);
    near.thumb.rotation.z = happy ? Math.sin(t * 9) * 0.06 : 0;
    /* hands stay on the grips while the torso leans: turn and scale each
     * riding arm (pivot at the shoulder) so the glove lands on the grip */
    /* the grip is fixed on the bike: undo the rider's counterbalance (root
     * turn and slide) to get it in the rider's own space */
    const ro = r.root.rotation.z, rc = Math.cos(ro), rs = Math.sin(ro);
    const gx0 = RIDER.grip[0] + r.base[0] - r.root.position.x, gy0 = RIDER.grip[1] + r.base[1] - r.root.position.y;
    const gx = gx0 * rc + gy0 * rs, gy = -gx0 * rs + gy0 * rc;
    const th = r.torso.rotation.z, c = Math.cos(th), s = Math.sin(th);
    const sx = RIDER.shoulder[0] * c - RIDER.shoulder[1] * s, sy = RIDER.shoulder[0] * s + RIDER.shoulder[1] * c;
    const tx = gx - sx, ty = gy - sy;
    const lx = tx * c + ty * s, ly = -tx * s + ty * c;          // target in torso space
    for (const a of r.arms) {
      const d = a.ride.userData.d;
      a.ride.rotation.z = Math.atan2(ly, lx) - Math.atan2(d[1], d[0]);
      a.ride.scale.setScalar(Math.hypot(lx, ly) / Math.hypot(d[0], d[1]));
    }
  }
  /* -------- custom GLB hero (prototype: low-poly bike + rigged rider) -------- */
  const HERO = {
    bikeUrl: 'assets/bike_tex.glb', // textured (gltfpack ~31k tris + 1k maps)
    /* Drive (~3s) is authored on this Meshy skeleton — low-poly clip0 is bind-only */
    riderUrl: 'assets/rider_hi_anim.glb',
    bikeScale: 100,         // target world length (auto-fit from bbox; gltfpack bakes tiny node scale)
    bikeX: 78,
    /* Mesh local −X = handlebars. yaw=π → nose screen-right (+X), behind the trailer hitch. */
    bikeYaw: Math.PI,
    hitchX: 40,
    /* Armature is Blender-exported at 0.01 → scene height ~1.7; target ~64–70 */
    riderScale: 36,
    riderPos: [72, 28, 0],  // overwritten by seatRiderOnBike after mount
    /* Meshy/Mixamo forward is −Z here: +π/2 faces world +X (bike nose) */
    riderYaw: Math.PI / 2,
    seatAlong: 0.40,        // 0 = rear axle, 1 = nose
    seatUp: 0.42,           // saddle height on the bike bbox
    hipLift: 22,            // extra world-y after hip→saddle match (fine-tuned vs screenshot)
  };
  function bikeEnds(bike) {
    bike.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(bike);
    /* yaw=π: nose (local −X) → world +X = max.x; rear = min.x (on the hitch) */
    if (Math.abs(HERO.bikeYaw) > 1) return { box: b, rear: b.min.x, nose: b.max.x };
    return { box: b, rear: b.max.x, nose: b.min.x };
  }
  function alignBikeRearToHitch(bike) {
    const { rear } = bikeEnds(bike);
    bike.position.x += HERO.hitchX - rear;
  }
  function seatFromBike(bike) {
    const { box: b, rear, nose } = bikeEnds(bike);
    const x = rear + (nose - rear) * HERO.seatAlong;
    const y = b.min.y + (b.max.y - b.min.y) * HERO.seatUp;
    HERO.riderPos[0] = x;
    HERO.riderPos[1] = y;
    HERO.riderPos[2] = 0;
    return HERO.riderPos;
  }
  /* Place hips on the saddle (not feet) — grounding alone left him standing on the seat */
  function seatRiderOnBike(bike, rroot) {
    const seat = seatFromBike(bike);
    riderG.position.set(seat[0], seat[1], seat[2]);
    rroot.position.set(0, 0, 0);
    riderG.updateMatrixWorld(true);
    rroot.updateMatrixWorld(true);
    const hips = rroot.getObjectByName('mixamorigHips') || rroot.getObjectByName('Hips');
    if (hips) {
      const hp = new THREE.Vector3();
      hips.getWorldPosition(hp);
      const sp = new THREE.Vector3(seat[0], seat[1], seat[2]);
      bikeBody.localToWorld(sp);
      rroot.position.y += sp.y - hp.y + (HERO.hipLift || 0);
    } else {
      const rb = new THREE.Box3().setFromObject(rroot);
      rroot.position.y -= (rb.max.y - rb.min.y) * 0.28;
    }
    return seat;
  }
  /* Keep GLB maps (low-poly has normal only — no albedo yet). Do NOT flat-paint red. */
  function prepareBikeMaterials(root) {
    root.traverse(o => {
      if (!o.isMesh) return;
      const prev = o.material;
      if (!prev) return;
      const m = new THREE.MeshLambertMaterial({
        color: prev.color ? prev.color.clone() : new THREE.Color(0xffffff),
        map: prev.map || null,
        normalMap: prev.normalMap || null,
      });
      if (prev.normalMap) m.normalScale = new THREE.Vector2(0.85, 0.85);
      o.material = m;
      o.castShadow = true;
      o.receiveShadow = true;
    });
  }
  function clearHeroMeshes() {
    for (const w of wheels) bikeG.remove(w);
    wheels.length = 0;
    while (bikeBody.children.length) bikeBody.remove(bikeBody.children[0]);
    if (riderMixer) { riderMixer.stopAllAction(); riderMixer = null; }
    customBikeRoot = null; customRiderRoot = null;
    rider = null;
    customHero = false;
    riderG = new THREE.Group();
    bikeBody.add(riderG);
  }
  function buildProceduralHero() {
    clearHeroMeshes();
    const frameM = mat('#e8544a'), chrome = mat('#aab2be'), engM = mat('#3a4048'), darkM = mat('#26201a');
    bikeBody.add(tube(44, 26, 0, 96, 58, 0, 4.2, frameM));
    bikeBody.add(tube(96, 58, 0, 110, 26, 0, 3.8, frameM));
    bikeBody.add(tube(44, 26, 0, 64, 58, 0, 3.4, frameM));
    const eng = new THREE.Mesh(boxGeo, engM); eng.scale.set(26, 17, 19); at(eng, 80, 36, 0); eng.castShadow = true; bikeBody.add(eng);
    const crank = new THREE.Mesh(boxGeo, mat('#565e6a')); crank.scale.set(30, 6, 21); at(crank, 80, 28, 0); bikeBody.add(crank);
    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(boxGeo, mat('#565e6a')); fin.scale.set(20, 2.2, 21); at(fin, 88, 42 + f * 4, 0); bikeBody.add(fin);
    }
    const tank = at(ball(1, mat('#e8544a')), 97, 65, 0); tank.scale.set(18, 11, 13); tank.castShadow = true; bikeBody.add(tank);
    const tankTop = new THREE.Mesh(boxGeo, mat('#f26d5e')); tankTop.scale.set(20, 2.6, 7); at(tankTop, 97, 74, 0); bikeBody.add(tankTop);
    const seat = new THREE.Mesh(boxGeo, darkM); seat.scale.set(30, 6, 14); at(seat, 62, 63, 0); seat.castShadow = true; bikeBody.add(seat);
    const pillion = new THREE.Mesh(boxGeo, mat('#39404c')); pillion.scale.set(12, 4.5, 13); at(pillion, 52, 66, 0); bikeBody.add(pillion);
    bikeBody.add(tube(80, 30, 8, 58, 23, 8, 2.2, chrome));
    const muffler = new THREE.Mesh(cylGeo, chrome); muffler.scale.set(3.6, 22, 3.6); muffler.rotation.z = Math.PI / 2; at(muffler, 46, 23, 8); bikeBody.add(muffler);
    const muffleTip = new THREE.Mesh(cylGeo, mat('#20242c')); muffleTip.scale.set(2.2, 2.5, 2.2); muffleTip.rotation.z = Math.PI / 2; at(muffleTip, 35, 23, 8); bikeBody.add(muffleTip);
    bikeBody.add(tube(104, 66, 0, 112, 72, 0, 3.2, frameM));
    bikeBody.add(tube(112, 75, -15, 112, 75, 15, 2.4, darkM));
    bikeBody.add(at(ball(3.4, darkM), 112, 75, -15));
    bikeBody.add(at(ball(3.4, darkM), 112, 75, 15));
    for (const fz of [-7, 7]) {
      bikeBody.add(tube(110, 68, fz, 115, 30, fz * 0.8, 2.2, chrome));
      bikeBody.add(tube(115, 34, fz * 0.8, 116, 21, fz * 0.8, 2.8, mat('#565e6a')));
    }
    const hlBucket = at(ball(1, chrome), 121, 62, 1); hlBucket.scale.set(6, 7.5, 7.5); hlBucket.castShadow = true;
    hlBucket.userData.part = 'headlight'; bikeBody.add(hlBucket);
    const hlRim = new THREE.Mesh(new THREE.TorusGeometry(7, 1.7, 8, 18), mat('#e4e8ef'));
    hlRim.rotation.y = Math.PI / 2 - 0.7; at(hlRim, 125, 62, 3); hlRim.userData.part = 'headlightRim'; bikeBody.add(hlRim);
    const hlLens = at(ball(1, mat('#fff7d0', 'e')), 125.6, 62, 3.4); hlLens.scale.set(2, 5.6, 5.6); hlLens.rotation.y = -0.7; bikeBody.add(hlLens);
    for (const mz of [-1, 1]) {
      bikeBody.add(tube(111, 76, mz * 12, 108, 86, mz * 14, 1.1, chrome));
      const mir = new THREE.Mesh(cylGeo, chrome); mir.scale.set(4.4, 1.4, 4.4);
      mir.rotation.order = 'YXZ'; mir.rotation.y = -0.9; mir.rotation.z = Math.PI / 2;
      at(mir, 108, 89, mz * 14.5); mir.userData.part = 'mirror'; bikeBody.add(mir);
    }
    const fendF = new THREE.Mesh(new THREE.TorusGeometry(27, 2.8, 8, 12, Math.PI * 0.8), frameM);
    at(fendF, 116, 22, 0); fendF.rotation.z = Math.PI * 0.1; bikeBody.add(fendF);
    const fendR = new THREE.Mesh(new THREE.TorusGeometry(26, 2.8, 8, 12, Math.PI * 0.7), frameM);
    at(fendR, 40, 22, 0); fendR.rotation.z = Math.PI * 0.2; bikeBody.add(fendR);
    for (const pz of [-9, 9]) bikeBody.add(tube(90, 41, pz - 2, 96, 41, pz + 2, 1.8, darkM));
    for (const wx of [40, 116]) {
      const w = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(14.5, 6.5, 10, 20), mat('#2b2f38'));
      tire.castShadow = true; w.add(tire);
      const rimR = new THREE.Mesh(new THREE.TorusGeometry(7.5, 2.6, 7, 16), mat('#c7ccd6')); w.add(rimR);
      for (let s = 0; s < 5; s++) {
        const sp = tube(0, 0, 0, 0, 6.5, 0, 1.5, mat('#8a92a2'));
        sp.rotation.z = s * TAU / 5; w.add(sp);
      }
      const hub = new THREE.Mesh(cylGeo, mat('#39404c')); hub.scale.set(5, 9, 5); hub.rotation.x = Math.PI / 2; w.add(hub);
      const disc = new THREE.Mesh(cylGeo, chrome); disc.scale.set(5.5, 1.4, 5.5); disc.rotation.x = Math.PI / 2; disc.position.z = 5; w.add(disc);
      w.position.set(wx, 21, 0);
      bikeG.add(w); wheels.push(w);
    }
    riderG.position.set(58, 66, 0);
    rider = buildRider(riderG);
  }
  function groundToLocalY0(obj) {
    obj.updateMatrixWorld(true);
    obj.traverse(o => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.update(); });
    const b = new THREE.Box3().setFromObject(obj);
    obj.position.y -= b.min.y;
    return b;
  }
  function loadCustomHero() {
    if (typeof THREE.GLTFLoader !== 'function') {
      console.warn('R3D: GLTFLoader missing — keeping procedural hero');
      return;
    }
    const loader = new THREE.GLTFLoader();
    const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));
    Promise.all([load(HERO.bikeUrl), load(HERO.riderUrl)]).then(([bikeGltf, riderGltf]) => {
      clearHeroMeshes();
      const bike = bikeGltf.scene;
      bike.rotation.y = HERO.bikeYaw;
      bike.position.set(HERO.bikeX, 0, 0);
      prepareBikeMaterials(bike);
      bikeBody.add(bike);
      /* gltfpack may bake a tiny node.scale — fit length to HERO.bikeScale */
      bike.updateMatrixWorld(true);
      {
        const b0 = new THREE.Box3().setFromObject(bike);
        const sz = b0.getSize(new THREE.Vector3());
        const len = Math.max(sz.x, sz.z, 1e-6);
        bike.scale.multiplyScalar(HERO.bikeScale / len);
      }
      const bb = groundToLocalY0(bike);
      alignBikeRearToHitch(bike);
      customBikeRoot = bike;

      const rroot = riderGltf.scene;
      rroot.scale.setScalar(HERO.riderScale);
      rroot.rotation.y = HERO.riderYaw;
      rroot.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      riderG.add(rroot);

      const drive = (riderGltf.animations || []).find(a => /drive/i.test(a.name)) || (riderGltf.animations || [])[0];
      if (drive) {
        riderMixer = new THREE.AnimationMixer(rroot);
        const act = riderMixer.clipAction(drive);
        act.reset().play();
        riderMixer.update(0.1);
      } else {
        console.warn('R3D: Drive clip missing — rider bind pose only');
      }
      groundToLocalY0(rroot);
      const seat = seatRiderOnBike(bike, rroot);
      customRiderRoot = rroot;
      customHero = true;
      rider = { mood: 'ride', custom: true };
      /* debug handle for live inspection */
      window.__hero = { bike, rider: rroot, mixer: riderMixer, drive };
      console.info('R3D: custom GLB hero mounted', {
        bikeH: +(bb.max.y - bb.min.y).toFixed(1),
        bikeYaw: HERO.bikeYaw,
        riderYaw: HERO.riderYaw,
        drive: drive ? drive.name : null,
        driveSec: drive ? +drive.duration.toFixed(2) : 0,
        seat: seat.map(v => +v.toFixed(1)),
      });
    }).catch((err) => {
      console.warn('R3D: custom hero load failed — falling back to procedural', err);
      buildProceduralHero();
    });
  }
  /* live prototype tuner: R3D.heroTune({ seatAlong: 0.5, seatUp: 0.45, bikeYaw: Math.PI }) */
  function heroTune(opts) {
    if (!opts || !customHero) return HERO;
    Object.assign(HERO, opts);
    if (opts.riderPos) HERO.riderPos = opts.riderPos;
    if (customBikeRoot) {
      if (opts.bikeYaw != null) customBikeRoot.rotation.y = HERO.bikeYaw;
      if (opts.bikeScale != null) {
        customBikeRoot.scale.set(1, 1, 1);
        customBikeRoot.updateMatrixWorld(true);
        const b0 = new THREE.Box3().setFromObject(customBikeRoot);
        const sz = b0.getSize(new THREE.Vector3());
        const len = Math.max(sz.x, sz.z, 1e-6);
        customBikeRoot.scale.setScalar(HERO.bikeScale / len);
      }
      if (opts.bikeX != null) customBikeRoot.position.x = HERO.bikeX;
      if (opts.bikeScale != null || opts.bikeYaw != null || opts.bikeX != null || opts.seatAlong != null || opts.seatUp != null || opts.hipLift != null) {
        customBikeRoot.position.y = 0;
        groundToLocalY0(customBikeRoot);
        alignBikeRearToHitch(customBikeRoot);
        if (customRiderRoot) {
          customRiderRoot.position.y = 0;
          groundToLocalY0(customRiderRoot);
          seatRiderOnBike(customBikeRoot, customRiderRoot);
        }
      }
    }
    if (customRiderRoot) {
      if (opts.riderScale != null) customRiderRoot.scale.setScalar(HERO.riderScale);
      if (opts.riderYaw != null) customRiderRoot.rotation.y = HERO.riderYaw;
      if (opts.riderScale != null || opts.riderYaw != null) {
        customRiderRoot.position.y = 0;
        groundToLocalY0(customRiderRoot);
        if (customBikeRoot) seatRiderOnBike(customBikeRoot, customRiderRoot);
      }
    }
    if (opts.riderX != null) HERO.riderPos[0] = opts.riderX;
    if (opts.riderY != null) HERO.riderPos[1] = opts.riderY;
    if (opts.riderZ != null) HERO.riderPos[2] = opts.riderZ;
    if (opts.riderX != null || opts.riderY != null || opts.riderZ != null) {
      riderG.position.set(HERO.riderPos[0], HERO.riderPos[1], HERO.riderPos[2]);
    }
    return HERO;
  }
  function buildRig() {
    rigRoot = new THREE.Group(); scene.add(rigRoot);
    /* rig built with the 2D pivot (px) shifted +76 so the cargo bed centers on
     * the world origin (stack anchor) and the bike sits ahead of the trailer */
    const OX = 76;
    bikeG = new THREE.Group(); rigRoot.add(bikeG);

    /* trailer (two-wheel cargo trailer with hitch) */
    trailerG = new THREE.Group(); bikeG.add(trailerG);
    trailerDeck = new THREE.Mesh(boxGeo, mat('#8a5a2e'));
    trailerDeck.scale.set(108, 16, 50); trailerDeck.position.set(-14, 72.5, 0);
    trailerDeck.castShadow = true; trailerDeck.receiveShadow = true;
    trailerG.add(trailerDeck);
    for (const sz of [-22, 22]) {
      const rail = new THREE.Mesh(boxGeo, mat('#54371b')); rail.scale.set(104, 15, 3); rail.position.set(-14, 86, sz); trailerG.add(rail);
    }
    const railF = new THREE.Mesh(boxGeo, mat('#54371b')); railF.scale.set(3, 15, 47); railF.position.set(38, 86, 0); trailerG.add(railF);
    const railB = new THREE.Mesh(boxGeo, mat('#54371b')); railB.scale.set(3, 15, 47); railB.position.set(-66, 86, 0); trailerG.add(railB);
    /* mudguards over the trailer wheels */
    for (const wx of [-24, -58]) {
      const guard = new THREE.Mesh(new THREE.TorusGeometry(18, 2.6, 8, 12, Math.PI), mat('#39404c'));
      at(guard, wx, 17, 0); guard.rotation.z = 0;
      trailerG.add(guard);
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(12, 4, 9, 18), mat('#2b2f38')); wg.add(tire);
      const rim2 = new THREE.Mesh(new THREE.TorusGeometry(7.5, 1.8, 6, 14), mat('#c7ccd6')); wg.add(rim2);
      const hub = new THREE.Mesh(cylGeo, mat('#39404c')); hub.scale.set(3, 7, 3); hub.rotation.x = Math.PI / 2; wg.add(hub);
      wg.position.set(wx, 16, 0);
      trailerWheels.push(wg); bikeG.add(wg);
    }
    /* hitch: tongue from bike rear axle up to the deck front */
    bikeG.add(tube(40, 21, 0, 40, 60, 0, 2.6, mat('#54371b')));
    bikeG.add(at(ball(3.4, mat('#39404c')), 40, 62, 0));

    /* motorcycle body (bobs on its suspension) */
    bikeBody = new THREE.Group(); bikeG.add(bikeBody);
    riderG = new THREE.Group(); riderG.position.set(58, 66, 0); bikeBody.add(riderG);
    /* prototype: load GLB hero only — never stack it on top of the procedural bike */
    if (typeof THREE.GLTFLoader === 'function') {
      loadCustomHero();
    } else {
      buildProceduralHero();
    }

    /* cargo straps: rings that wrap the whole stack, updated per frame */
    const strapMat = new THREE.MeshLambertMaterial({ color: '#b3404a' });
    strapA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.14, 8, 24), strapMat);
    strapA.rotation.x = Math.PI / 2; strapA.visible = false; scene.add(strapA);
    strapB = strapA.clone(); strapB.visible = false; scene.add(strapB);
    strapF = new THREE.Mesh(boxGeo, strapMat); strapF.visible = false; scene.add(strapF);

    /* stack root at the trailer bed center */
    stackRoot = new THREE.Group(); stackRoot.position.set(0, STACK_BASE, 0); scene.add(stackRoot);
    /* compressed-spine column: one textured box for the squeezed tower body */
    spineTex = spineTexture();
    spineG = new THREE.Group(); stackRoot.add(spineG);
    spineBody = new THREE.Mesh(boxGeo, [
      mat('#c9801f'), mat('#c9801f'), mat('#ffc568'), mat('#c9801f'),
      new THREE.MeshLambertMaterial({ map: spineTex }), mat('#c9801f'),
    ]);
    spineBody.castShadow = true; spineBody.receiveShadow = true;
    spineG.add(spineBody);
    spineG.visible = false;
    /* landing telegraph */
    teleGood = new THREE.Mesh(boxGeo, mat('#ffb03a', 't0.55')); teleGood.visible = false; scene.add(teleGood);
    telePerf = new THREE.Mesh(boxGeo, mat('#54d977', 't0.85')); telePerf.visible = false; scene.add(telePerf);
    tickA = new THREE.Mesh(boxGeo, mat('#eafff0', 't0.9')); tickA.visible = false; scene.add(tickA);
    tickB = new THREE.Mesh(boxGeo, mat('#eafff0', 't0.9')); tickB.visible = false; scene.add(tickB);
  }

  /* ------------------------------ drone ------------------------------- */
  function buildDrone() {
    droneG = new THREE.Group(); scene.add(droneG);
    droneBody = new THREE.Group(); droneG.add(droneBody);
    const body = new THREE.Mesh(boxGeo, mat('#4ee3a5')); body.scale.set(52, 26, 26); body.position.y = 6; body.castShadow = true; droneBody.add(body);
    const face = new THREE.Mesh(sphGeo, mat('#dffbf0')); face.scale.set(8, 8, 4); face.position.set(10, 4, 13); droneBody.add(face);
    droneBody.add(at(ball(2.6, mat('#26201a')), 12, 4, 15));
    droneBody.add(at(ball(2.6, mat('#ff5a68', 'e')), -16, 10, 14));
    for (const sx of [-22, 22]) for (const sz of [-9, 9]) {
      const mast = tube(sx, 14, sz, sx, 21, sz, 1.4, mat('#146b4c')); droneBody.add(mast);
      const rotor = new THREE.Mesh(boxGeo, mat('#ffffff', 't0.75'));
      rotor.scale.set(28, 1.2, 2.4); rotor.position.set(sx, 22, sz);
      droneBody.add(rotor); droneRotors.push(rotor);
    }
    droneRope = tube(0, 0, 0, 0, -60, 0, 1.2, mat('#39404c')); droneG.add(droneRope);
    /* sling ropes: the carried parcel hangs from the claw as a crate */
    droneSlingL = tube(-18, -106, 0, -9, -98, 0, 1.5, mat('#6b4318')); droneG.add(droneSlingL);
    droneSlingR = tube(18, -106, 0, 9, -98, 0, 1.5, mat('#6b4318')); droneG.add(droneSlingR);
    droneClaw = new THREE.Group(); droneG.add(droneClaw);
    const c1 = tube(-6, 0, 0, -10, -12, 0, 2.2, mat('#8a5a2e')); droneClaw.add(c1);
    const c2 = tube(6, 0, 0, 10, -12, 0, 2.2, mat('#8a5a2e')); droneClaw.add(c2);
    droneCarry = buildParcel('standard'); droneCarry.visible = false; droneG.add(droneCarry);
    /* carried-parcel identity: pulsing rim + tint shell + NEXT tag, so the
     * carried crate never reads as a duplicate of the landed stack crates */
    droneRim = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo),
      new THREE.LineBasicMaterial({ color: 0xbff1ff, transparent: true, opacity: 0.8 }));
    droneRim.visible = false; droneG.add(droneRim);
    droneTint = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({
      color: 0x8fd8ff, transparent: true, opacity: 0.12, depthWrite: false,
    }));
    droneTint.visible = false; droneG.add(droneTint);
    droneTag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nextTagTexture(), transparent: true, depthWrite: false }));
    droneTag.scale.set(40, 26, 1);
    droneTag.visible = false; droneG.add(droneTag);
    droneBeam = new THREE.Mesh(new THREE.ConeGeometry(19, 1, 4, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd447, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
    droneBeam.visible = false; scene.add(droneBeam);
  }

  /* ------------------------------ rival ------------------------------- */
  const RIV_WX = 168;   // rival world x: clear of the rig in the locked frame
  function buildRival() {
    rivalG = new THREE.Group(); scene.add(rivalG);
    rivalShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x14202c, transparent: true, opacity: 0.25, depthWrite: false }));
    rivalShadow.rotation.x = -Math.PI / 2; rivalShadow.scale.set(70, 34, 1);
    scene.add(rivalShadow);
    rivalPlatform = new THREE.Group(); rivalG.add(rivalPlatform);
    const plat = new THREE.Mesh(boxGeo, mat('#5c6570')); plat.scale.set(126, 16, 54); plat.position.y = -8; rivalPlatform.add(plat);
    const rimP = new THREE.Mesh(boxGeo, mat('#39404c')); rimP.scale.set(130, 4, 58); rimP.position.y = -2; rivalPlatform.add(rimP);
    for (const fx of [-50, 46]) {
      const fl = new THREE.Mesh(new THREE.ConeGeometry(6, 16, 6), mat('#ffd447', 'e'));
      fl.rotation.x = Math.PI; at(fl, fx, -22, 0); rivalPlatform.add(fl);
      rivalPlatform.userData['fl' + fx] = fl;
    }
    /* rival build = rival PARCEL tower: crate floors with straps + mixed types */
    const RIVAL_FLOOR = [
      ['#c9801f', '#ffc568', '#f0a63c'],   // standard crate
      ['#5f9e4a', '#bdf3a4', '#8fd07c'],   // green crate
      ['#b92c22', '#ff8574', '#f04a3e'],   // red crate
      ['#c9801f', '#ffc568', '#f0a63c'],
    ];
    for (let i = 0; i < 40; i++) {
      const f = new THREE.Group();
      const c = RIVAL_FLOOR[i % 4];
      const body = new THREE.Mesh(boxGeo, [mat(c[0]), mat(c[0]), mat(c[1]), mat(c[0]),
        new THREE.MeshLambertMaterial({ map: rivalWinTex(i) }), mat(c[0])]);
      body.position.x = ((i * 37) % 13) - 6;    // hand-stacked jitter
      f.add(body); f.userData.body = body;
      const strap = new THREE.Mesh(boxGeo, mat('#b3404a', 't0.9'));
      strap.scale.set(100, 5, 44); strap.position.y = 3; f.add(strap);
      f.visible = false; rivalG.add(f); rivalFloors.push(f);
    }
    /* roof: closed crate lid + antenna flag */
    const par = new THREE.Mesh(boxGeo, mat('#c9801f')); par.scale.set(106, 8, 46); rivalG.add(par); rivalG.userData.par = par;
    /* tenants */
    const tcols = ['#f2b98c', '#8fd07c', '#7fc4ff'];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(boxGeo, mat(tcols[i])); b.scale.set(7, 10, 6); b.position.y = 9; g.add(b);
      g.add(at(ball(3.4, mat('#f2c89c')), 0, 17, 0));
      rivalG.add(g); rivalTenants.push(g);
    }
    /* crane */
    const mast = tube(40, 0, 0, 40, 62, 0, 2.6, mat('#c9880f')); rivalG.add(mast); rivalCrane.mast = mast;
    const jib = new THREE.Mesh(boxGeo, mat('#c9880f')); jib.scale.set(78, 5, 5); jib.position.set(2, 62, 0); rivalG.add(jib); rivalCrane.jib = jib;
    const cw = new THREE.Mesh(boxGeo, mat('#8a5a2e')); cw.scale.set(14, 12, 10); cw.position.set(44, 58, 0); rivalG.add(cw); rivalCrane.cw = cw;
    const trolley = new THREE.Mesh(boxGeo, mat('#e8b23c')); trolley.scale.set(9, 7, 9); rivalG.add(trolley); rivalCrane.trolley = trolley;
    rivalCable = tube(0, 0, 0, 0, 30, 0, 1.1, mat('#54371b')); rivalG.add(rivalCable); rivalCrane.cable = rivalCable;
    rivalBlock = new THREE.Mesh(boxGeo, [mat('#b92c22'), mat('#b92c22'), mat('#ff8574'), mat('#b92c22'), new THREE.MeshLambertMaterial({ map: rivalWinTex(3) }), mat('#b92c22')]);
    rivalBlock.scale.set(32, 24, 26); rivalBlock.visible = false; rivalG.add(rivalBlock);
    rivalG.userData.topPlateY = 0;
  }
  const rivalTexCache = [];
  function rivalWinTex(i) {
    if (rivalTexCache[i]) return rivalTexCache[i];
    const cv = document.createElement('canvas'); cv.width = 48; cv.height = 32;
    const g = cv.getContext('2d');
    g.fillStyle = i % 4 === 2 ? '#f04a3e' : (i % 4 === 1 ? '#8fd07c' : '#f0a63c'); g.fillRect(0, 0, 48, 32);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, 0, 4, 32);
    g.fillStyle = 'rgba(60,30,10,0.30)'; g.fillRect(44, 0, 4, 32);
    // packing tape cross + route label: it is cargo, not an office block
    g.fillStyle = 'rgba(255,244,220,0.85)'; g.fillRect(21, 0, 6, 32); g.fillRect(0, 13, 48, 6);
    g.fillStyle = 'rgba(70,40,15,0.55)'; g.fillRect(8, 22, 12, 7);
    g.strokeStyle = 'rgba(70,40,15,0.8)'; g.lineWidth = 2; g.strokeRect(1, 1, 46, 30);
    const t = new THREE.CanvasTexture(cv);
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; else t.encoding = THREE.sRGBEncoding;
    rivalTexCache[i] = t;
    return t;
  }

  /* ---------------------------- particles ----------------------------- */
  function buildParticles() {
    const n = 380;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('pcolor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('psize', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('palpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'attribute float psize; attribute float palpha; attribute vec3 pcolor;' +
        'varying float vA; varying vec3 vC;' +
        'void main(){ vA=palpha; vC=pcolor; vec4 mv=modelViewMatrix*vec4(position,1.0);' +
        'gl_PointSize=psize*(360.0/max(1.0,-mv.z)); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'precision mediump float; varying float vA; varying vec3 vC;' +
        'void main(){ vec2 d=gl_PointCoord-vec2(0.5); float r=length(d);' +
        'float a=smoothstep(0.5,0.18,r)*vA; if(a<0.02) discard; gl_FragColor=vec4(vC,a); }',
    });
    particles = new THREE.Points(geo, material);
    particles.frustumCulled = false;
    scene.add(particles);
  }
  const colCache = new Map();
  function colRGB(s) {
    let c = colCache.get(s);
    if (!c) {
      COL.set(s);
      c = [COL.r, COL.g, COL.b];
      colCache.set(s, c);
      if (colCache.size > 60) colCache.clear();
    }
    return c;
  }

  /* ============================ resize ================================ */
  function resize() {
    if (!ok) return;
    W = window.innerWidth; H = window.innerHeight;
    DS = S;
    PX = VW / 2 - 14;
    DPR3 = clamp(window.devicePixelRatio || 1, 1, 2);
    if (lowMode) DPR3 = 1;
    renderer.setPixelRatio(DPR3);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  }

  /* ============================ per-frame ============================= */
  let lastDist = 0;
  function WX(x) { return x - PX; }
  function WY(y) { return GROUND + SIM.camOff - y; }

  function frame(dt) {
    if (!ok || !SIM) return;
    updateDisp(dt);
    syncRig(dt);
    syncStack(dt);
    blinkTNT(SIM.t);
    syncDrone();
    syncRival();
    syncDebris();
    syncParticles();
    syncTelegraph();
    syncBump();
    updateEnvironment(dt);
    updateCamera(dt);
    renderer.render(scene, camera);
    autoQuality(dt);
  }

  function autoQuality(dt) {
    if (lowMode || degraded > 3) return;
    autoQuality.acc = (autoQuality.acc || 0) + dt;
    autoQuality.n = (autoQuality.n || 0) + 1;
    if (autoQuality.acc > 4 && autoQuality.n > 30) {
      const fps = autoQuality.n / autoQuality.acc;
      autoQuality.acc = 0; autoQuality.n = 0;
      if (fps < 30) {
        degraded++;
        if (degraded === 1) {
          lowMode = true; resize();
          renderer.shadowMap.enabled = false;
          dirLight.castShadow = false;
          scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
        }
        else if (degraded === 2) { renderer.setPixelRatio(1); }
      }
    }
  }

  /* ------------------------- rig animation ---------------------------- */
  function syncRig(dt) {
    const t = SIM.t;
    const lean = SIM.angle, leanIn = SIM.leanIn;
    const n = SIM.stack.length;
    /* wheels spin with travelled distance */
    const dDist = (SIM.dist * 14 - lastDist); lastDist = SIM.dist * 14;
    for (const w of wheels) w.rotation.z -= dDist / 21;
    for (const w of trailerWheels) w.rotation.z -= dDist / 16;
    /* suspension bob + road rumble */
    const bob = Math.sin(t * 11) * 1.3 + Math.sin(t * 23) * 0.5;
    bikeBody.position.y = bob - (SIM.bumpKick || 0) * 3;
    bikeBody.rotation.z = -(lean * 0.15 + leanIn * 0.12);
    /* front steer wobble (procedural wheels only — GLB bike is a single mesh) */
    if (wheels[1]) wheels[1].rotation.y = Math.sin(t * 5) * 0.06;
    /* rider counterbalance */
    const rx = customHero ? HERO.riderPos[0] : 58;
    const ry = customHero ? HERO.riderPos[1] : 66;
    riderG.rotation.z = -(lean * 0.32 + leanIn * 0.38);
    riderG.position.x = rx - leanIn * 3;
    riderG.position.y = ry;
    if (riderMixer) riderMixer.update(dt || 0.016);
    if (rider && !rider.custom) poseRider(rider, riderMood(SIM, rider.mood), dt || 0.016, t);
    /* trailer tilts with the stack; suspension compresses a touch under load
     * (capped so the bed never drops below the stack base) */
    trailerG.rotation.z = -(lean * 0.42);
    trailerG.position.y = -Math.min(1.5, n * 0.2) + Math.sin(t * 11) * 0.5 - (SIM.bumpKick || 0) * 2.5;
    trailerDeck.rotation.z = 0;
  }

  /* ------------------------ stack + straps ---------------------------- */
  function syncStack(dt) {
    const n = SIM.stack.length;
    const sm = 1 - Math.exp(-(dt || 0.016) * 11);
    const spineCount = DISP.spine ? Math.max(0, n - T4) : 0;
    /* compressed spine: one textured column replaces the squeezed crates
     * below the full-scale top window (no sub-pixel moire at 60 crates) */
    if (spineG) {
      if (DISP.spine && n > T4) {
        const h = Math.max(0.4, stackMapY(DISP.hCut));
        const cb = Math.cos(SIM.angle), sb = Math.sin(SIM.angle);
        spineG.visible = true;
        spineBody.scale.set(66, h, 36);
        spineG.position.set((h / 2) * sb, (h / 2) * cb, 0);
        spineG.rotation.z = -SIM.angle;
        const pitch = clamp(50 * DISP.sLow, 3, 50);
        spineTex.repeat.y = Math.max(1, Math.round(h / pitch));
      } else spineG.visible = false;
    }
    for (let i = 0; i < Math.max(n, stackSlots.length); i++) {
      const slot = slotMesh(i);
      if (i >= n) { if (slot && slot.g) freeSlot(slot); continue; }
      const item = SIM.stack[i];
      if (i < spineCount) { if (slot.g) freeSlot(slot); continue; }
      setSlot(slot, item);
      /* chain x like the 2D draw: accX = px + sum(offsets) */
      let acc = 0;
      for (let k = 0; k <= i; k++) acc += SIM.stack[k].offset;
      /* rigid chain: every level tilts by the same bed-pivot angle, so the
       * tower stays one contiguous body at any height — but each level sits
       * at its split-scale display height and eases when the compression
       * window slides (a just-landed crate settles into the spine) */
      const si = (i + 0.5) * PH;
      const mh = stackMapY(si);
      if (slot.my === undefined) slot.my = mh;
      slot.my += (mh - slot.my) * sm;
      if (slot.f === undefined) slot.f = localF(si);
      slot.f += (localF(si) - slot.f) * sm;
      const cb = Math.cos(SIM.angle), sb = Math.sin(SIM.angle);
      const bx = acc * cb + slot.my * sb;
      let by = slot.my * cb - acc * sb;
      const g = slot.g;
      const sq = Math.min(0.6, item.squash);
      /* impact squash bulges the sides and sinks the crate onto its base */
      if (sq > 0.01) { g.scale.set(1 + 0.14 * sq, (1 - 0.12 * sq) * slot.f, 1 + 0.14 * sq); by -= 0.12 * sq * (BOX_H / 2) * slot.f; }
      else g.scale.set(1, slot.f, 1);
      g.position.set(bx, by, 0);
      g.rotation.z = -SIM.angle;
      /* balloon bunch: on top it floats up; once a crate sits on it, it swings out beside the tower */
      if (g.userData.bunch) animBunch(g, i < n - 1, dt, item.bob || 0);
    }
    /* straps wrap the actual stack: two rings + a front tie down to the bed */
    if (n >= 1) {
      let maxOff = 0, maxW = 34;
      for (const s of SIM.stack) { maxOff = Math.max(maxOff, Math.abs(s.offset)); maxW = Math.max(maxW, (PDIM[s.type] ? PDIM[s.type].w : 64) / 2); }
      const cb = Math.cos(SIM.angle), sb = Math.sin(SIM.angle);
      const mhA = stackMapY(4);
      const ring = (st, lv) => {
        let acc = 0;
        for (let k = 0; k <= lv && k < n; k++) acc += SIM.stack[k].offset;
        const h = lv === -1 ? 4 : Math.min(n - 1, lv + 0.5) * PH;
        const mh = stackMapY(h);
        st.visible = true;
        st.scale.set(maxW + 2 + maxOff * 0.15, 1, 21);
        st.position.set(acc * cb + mh * sb, STACK_BASE + mh * cb - acc * sb, 0);
        st.rotation.z = -SIM.angle;
      };
      ring(strapA, -1);                       // cinched at the trailer bed
      if (n >= 3) ring(strapB, Math.min(n - 1, 4) - 0.5); else strapB.visible = false;
      /* no front tie: the crates' own tape and +N label sit on the front centre-left */
      strapF.visible = false;
    } else { strapA.visible = strapB.visible = strapF.visible = false; }
    /* one shared translucent ice block per contiguous frozen run (AABBs are
     * derived from the display mapping, so shells track compressed slots) */
    let si = 0;
    const cbA = Math.cos(-SIM.angle), sbA = Math.sin(-SIM.angle);
    for (let i = 0; i < n;) {
      if (!SIM.stack[i].frozen) { i++; continue; }
      let j = i;
      while (j + 1 < n && SIM.stack[j + 1].frozen) j++;
      const sh = clumpShell(si++);
      const runKey = i + ':' + j;
      if (sh.userData.run !== runKey) { sh.userData.run = runKey; sh.userData.born = SIM.t; }
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, hz = 0;
      for (let k2 = i; k2 <= j; k2++) {
        const t2 = SIM.stack[k2].type, d2 = PDIM[t2];
        const e = { hx: d2.w / 2 + CRATE.lidOver + 2, y0: 26, y1: 27, hz: d2.d / 2 + CRATE.lidOver + 3 };
        let acc = 0;
        for (let k3 = 0; k3 <= k2; k3++) acc += SIM.stack[k3].offset;
        const mH = stackMapY((k2 + 0.5) * PH);
        const px = acc * cbA + mH * -sbA;
        const py = mH * cbA - acc * -sbA;
        const fy = localF((k2 + 0.5) * PH);
        for (const [lx, ly0] of [[-e.hx, -e.y0], [e.hx, -e.y0], [-e.hx, e.y1], [e.hx, e.y1]]) {
          const ly = ly0 * fy;
          const wx = px + lx * cbA - ly * sbA;
          const wy = py + lx * sbA + ly * cbA;
          if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
          if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
        }
        if (e.hz > hz) hz = e.hz;
      }
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const sx2 = (maxX - minX) + 10, sy2 = (maxY - minY) + 10, sz2 = hz * 2 + 8;
      /* 'FROZEN' sheen: the block pops brighter and slightly oversized the
       * moment the clump bonds, then settles into steady translucent frost */
      const age = SIM.t - sh.userData.born;
      const pop = age < 0.5 ? 1 - age / 0.5 : 0;
      sh.visible = true;
      sh.userData.blk.opacity = 0.55 + pop * 0.3 + 0.04 * Math.sin(SIM.t * 2.6 + si * 1.7);
      sh.userData.rim.material.opacity = 0.8 + pop * 0.2;
      const ps = 1 + pop * 0.06;
      sh.scale.set(sx2 * ps, sy2 * ps, sz2 * ps);
      sh.position.set(cx, cy, 0);
      i = j + 1;
    }
    for (; si < clumpShells.length; si++) clumpShells[si].visible = false;
  }

  function syncTelegraph() {
    const n = SIM.stack.length;
    const show = !!(SIM.parcel && n > 0 && SIM.incoming <= 0);
    teleGood.visible = telePerf.visible = tickA.visible = tickB.visible = show;
    if (!show) return;
    /* marker sits where the next crate lands as drawn: the tower rotates
     * about the bed pivot, so the tilt moves the top (matches sim aimX) */
    let acc = 0;
    for (let k = 0; k < n; k++) acc += SIM.stack[k].offset;
    const ax = tiltX(n);
    const ty = STACK_BASE + stackMapY(n * PH) * Math.cos(SIM.angle) - acc * Math.sin(SIM.angle) + 2; // on the tilted top
    teleGood.scale.set(0.80 * 64, 5, 10); teleGood.position.set(ax, ty, 20);
    telePerf.scale.set(0.38 * 64, 6, 10); telePerf.position.set(ax, ty, 20);
    const tick = 3 + Math.sin(SIM.t * 9) * 1.6;
    tickA.scale.set(3, tick, 10); tickA.position.set(ax - 0.38 * 64, ty + tick / 2, 20);
    tickB.scale.set(3, tick, 10); tickB.position.set(ax + 0.38 * 64, ty + tick / 2, 20);
  }

  /* ------------------------------ drone ------------------------------- */
  /* world x of level i's center as drawn by syncStack (same rotation) */
  function tiltX(i) {
    let acc = 0;
    for (let k = 0; k < i && k < SIM.stack.length; k++) acc += SIM.stack[k].offset;
    return acc * Math.cos(SIM.angle) + stackMapY((i + 0.5) * PH) * Math.sin(SIM.angle);
  }
  /* same amplitude as the sim claw (game.js clawX): the drawn crate is
   * exactly where the dropped crate starts its fall */
  function clawX() {
    const amp = 82 * (0.72 + clamp((SIM.speed - 6) / 10, 0, 1) * 0.35);
    return VW / 2 + Math.sin(SIM.swingPhase) * amp;
  }
  /* the drone hovers relative to the DISPLAYED tower top (never the sim top)
   * so the carried parcel stays in frame at full parcel scale */
  function droneHover() {
    const topS = STACK_BASE + stackMapY(DISP.F);
    const parcelH = topS + DISP.gap;
    /* drone body just above the claw so the whole cluster clears the HUD */
    return { topS, parcelH, clawH: parcelH + 33, baseH: parcelH + 91 };
  }
  function syncDrone() {
    if (!SIM.running && !SIM.parcel) {
      droneG.visible = false; droneBeam.visible = false; droneCarry.visible = false;
      droneSlingL.visible = droneSlingR.visible = false;
      droneRim.visible = droneTint.visible = droneTag.visible = false;
      return;
    }
    droneG.visible = true;
    let dx = clawX();
    if (SIM.incoming > 0) dx = lerp(VW + 80, clawX(), 1 - clamp(SIM.incoming, 0, 1));
    DISP.carryX = dx;
    const hv = droneHover();
    droneG.position.set(WX(dx), hv.baseH, 55);
    droneBody.rotation.z = Math.sin(SIM.swingPhase) * 0.12;
    const spin = SIM.t * 40;
    for (let i = 0; i < droneRotors.length; i++) droneRotors[i].rotation.y = spin * (i % 2 ? 1 : -1);
    /* rope + claw + carried parcel (full parcel scale, clear gap above top) */
    const ropeLen = Math.max(4, (hv.baseH - 13) - (hv.clawH + 12));
    droneRope.scale.set(1, ropeLen, 1);
    droneRope.position.y = -13 - ropeLen / 2;
    droneClaw.position.y = hv.clawH - hv.baseH;
    const carrying = !!(SIM.parcel && SIM.incoming <= 0);
    droneSlingL.visible = droneSlingR.visible = carrying;
    if (carrying) {
      if (droneCarry.userData.type !== SIM.parcel.type) {
        droneG.remove(droneCarry);
        droneCarry = buildParcel(SIM.parcel.type);
        droneG.add(droneCarry);
        const d0 = PDIM[SIM.parcel.type];
        const lo = 2 * CRATE.lidOver;
        droneRim.scale.set(d0.w + lo + 8, BOX_H + 8, d0.d + lo + 8);
        droneTint.scale.set(d0.w + lo + 13, BOX_H + 13, d0.d + lo + 13);
      }
      droneCarry.visible = true;
      droneCarry.position.y = hv.parcelH - hv.baseH;
      /* a carried balloon crate holds its bunch out to the sides, clear of the claw, cable and NEXT tag */
      if (droneCarry.userData.bunch) poseBunch(droneCarry, 1, Math.sin(SIM.t * 3) * 1.5);
      /* gentle pendulum sway: the parcel hangs as a crate, not a flag */
      droneCarry.rotation.z = Math.sin(SIM.swingPhase) * 0.12;
      /* carried identity: pulsing rim + tint (warm for the explosive), tag */
      const exp = SIM.parcel.type === 'explosive';
      const pu = 0.5 + 0.5 * Math.sin(SIM.t * 6.5);
      droneRim.visible = droneTint.visible = droneTag.visible = true;
      droneRim.position.y = droneTint.position.y = droneCarry.position.y;
      droneRim.material.color.set(exp ? 0xffb0a0 : 0xbff1ff);
      droneRim.material.opacity = 0.5 + 0.45 * pu;
      droneTint.material.color.set(exp ? 0xff6a3e : 0x8fd8ff);
      droneTint.material.opacity = (exp ? 0.17 : 0.1) + 0.09 * pu;
      droneTag.position.y = droneCarry.position.y + 25 + 26 + Math.sin(SIM.t * 3) * 2;
      droneTag.material.opacity = 0.75 + 0.25 * pu;
    } else {
      droneCarry.visible = false;
      droneRim.visible = droneTint.visible = droneTag.visible = false;
    }
    /* landing light beam toward the stack top */
    if (carrying && SIM.stack.length > 0) {
      let acc = 0;
      for (const s of SIM.stack) acc += s.offset;
      /* beam ends on the tilted top, where the marker sits */
      const tx = tiltX(SIM.stack.length);
      const tyw = STACK_BASE + stackMapY(DISP.F) * Math.cos(SIM.angle) - acc * Math.sin(SIM.angle);
      /* beam starts below the carried crate: no pole through the parcel */
      const cxw = WX(dx), cyw = hv.clawH - 30;
      droneBeam.visible = true;
      const hgt = Math.max(20, cyw - tyw);
      droneBeam.scale.set(1, hgt, 1);
      droneBeam.position.set((cxw + tx) / 2, (cyw + tyw) / 2, 20);
      droneBeam.rotation.z = Math.atan2(tx - cxw, cyw - tyw);
      droneBeam.material.opacity = 0.12 + 0.06 * Math.sin(SIM.t * 6);
    } else droneBeam.visible = false;
  }

  /* ------------------------------ rival ------------------------------- */
  /* The rival reads as a live race marker at every stack height: grounded
   * crate tower while short, then its floors compact so the tower top stays
   * just above the player's displayed top (never off-frame at tall stacks). */
  function rivalGeom() {
    const r = SIM.rival;
    const eff = r.count + (r.adding ? 1 : 0);
    const topCap = STACK_BASE + stackMapY(DISP.F) + 90;
    const grounded = eff * RIV_FH + 8;
    const topH = Math.min(grounded, topCap);
    const fh = grounded <= topCap ? RIV_FH : clamp((topCap - 8) / Math.max(1, eff), 8, RIV_FH);
    return { eff, topH, fh, baseH: topH - eff * fh };
  }
  function syncRival() {
    const r = SIM.rival;
    if (!r) { rivalG.visible = rivalShadow.visible = false; return; }
    rivalG.visible = true;
    const rg = rivalGeom();
    const fl = rg.baseH > 20;
    const fh = rg.fh;
    const bobY = fl ? Math.sin(SIM.t * 1.3) * 3 : 0;
    rivalG.position.set(RIV_WX, rg.baseH + bobY, -190);
    rivalShadow.visible = !fl;
    if (!fl) {
      rivalShadow.position.set(rivalG.position.x, 1.5, -190);
    }
    rivalPlatform.visible = fl;
    if (fl) {
      const flm = 6 + Math.sin(SIM.t * 21) * 3;
      for (const fx of [-50, 46]) {
        const f = rivalPlatform.userData['fl' + fx];
        f.scale.set(1, flm / 8, 1);
      }
    }
    /* floors */
    const eff = rg.eff;
    for (let f = 0; f < rivalFloors.length; f++) {
      const fo = rivalFloors[f];
      if (f >= eff) { fo.visible = false; continue; }
      fo.visible = true;
      const h = fh;
      fo.userData.body.scale.set(96, h, 40);
      fo.position.set(0, h / 2 + f * h, 0);
    }
    /* roof */
    const topY = eff * fh;
    rivalG.userData.par.position.set(0, topY + 3, 0);
    rivalG.userData.par.scale.set(106, 8, 46);
    for (let i = 0; i < rivalTenants.length; i++) {
      const tn = rivalTenants[i];
      const on = i < 2 || r.count >= 6;
      tn.visible = on && eff > 0;
      if (tn.visible) {
        tn.position.set([-30, 4, 30][i], topY + 7, 0);
        tn.position.y += Math.sin(SIM.t * 3 + i * 2) * 1.2;
      }
    }
    /* crane */
    rivalCrane.mast.visible = rivalCrane.jib.visible = rivalCrane.cw.visible = rivalCrane.trolley.visible = rivalCrane.cable.visible = true;
    const jibY = topY + 62;
    rivalCrane.mast.scale.set(2.6, 62, 2.6);
    rivalCrane.mast.position.set(40, topY + 31, 0);
    rivalCrane.jib.position.set(2, jibY, 0);
    rivalCrane.cw.position.set(44, jibY - 4, 0);
    const jx = 6 + Math.sin(r.ph) * 14;
    rivalCrane.trolley.position.set(jx, jibY - 3, 0);
    let cLen = 30;
    if (r.adding) {
      const bY = topY + 12 - 12 - 52 * ease(clamp(r.addAnim, 0, 1));
      const sway = Math.sin(r.ph) * 6 * r.addAnim;
      rivalBlock.visible = true;
      rivalBlock.position.set(jx + sway, bY, 0);
      cLen = Math.max(6, (jibY - 4) - bY - 12);
    } else {
      rivalBlock.visible = false;
      cLen = 30 + Math.sin(r.ph * 1.3) * 3;
    }
    rivalCrane.cable.scale.set(1, cLen, 1);
    rivalCrane.cable.position.set(jx, jibY - 4 - cLen / 2, 0);
  }
  function ease(t) { return t * t * (3 - 2 * t); }

  /* ------------------------------ debris ------------------------------ */
  function syncDebris() {
    for (let i = 0; i < debrisPool.length; i++) {
      const s = debrisPool[i];
      if (s.g) s.g.visible = false;
    }
    for (let i = 0; i < SIM.debris.length && i < 14; i++) {
      const d = SIM.debris[i];
      if (i >= debrisPool.length) debrisPool.push({ type: null, key: '', g: null });
      const s = debrisPool[i];
      if (!s.g) { s.g = buildParcel('standard'); scene.add(s.g); }
      const key = stateKey(d);
      if (s.key !== key) {
        scene.remove(s.g);
        s.g = buildParcel(d.type);
        scene.add(s.g);
        s.key = key;
        dress(s.g, d);
      }
      s.g.visible = true;
      s.g.position.set(WX(d.x), dispW(GROUND + SIM.camOff - d.y), 24);
      s.g.rotation.z = -d.rot;
      if (d.kind === 'float') {
        s.g.rotation.z += Math.sin(SIM.t * 5) * 0.15;
        s.g.position.y += 14;
      }
    }
  }

  /* ---------------------------- particles ----------------------------- */
  function syncParticles() {
    const pos = particles.geometry.attributes.position.array;
    const col = particles.geometry.attributes.pcolor.array;
    const siz = particles.geometry.attributes.psize.array;
    const alp = particles.geometry.attributes.palpha.array;
    let k = 0;
    for (let i = 0; i < POOL.length; i++) {
      const p = POOL[i];
      if (!p.on) { alp[i] = 0; siz[i] = 0; continue; }
      const a = clamp(p.life / p.max, 0, 1);
      pos[i * 3] = WX(p.x);
      pos[i * 3 + 1] = p.raw ? WY(p.y) : dispW(WY(p.y));
      pos[i * 3 + 2] = 26;
      const c = colRGB(p.col);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      siz[i] = p.shape === 2 ? p.size * 3.4 : p.size * 2.1;
      alp[i] = a;
      k++;
    }
    particles.geometry.attributes.position.needsUpdate = true;
    particles.geometry.attributes.pcolor.needsUpdate = true;
    particles.geometry.attributes.psize.needsUpdate = true;
    particles.geometry.attributes.palpha.needsUpdate = true;
  }

  /* --------------------------- environment ---------------------------- */
  const SKYC = [[86, 164, 235], [141, 206, 246], [205, 238, 255]];
  const SKYCL = [[36, 110, 205], [90, 158, 226], [168, 214, 246]];
  const SKYS = [[6, 9, 34], [19, 15, 58], [43, 27, 88]];
  function mix3(c1, c2, c3, f1, f2, out) {
    out.setRGB(
      lerp(lerp(c1[0], c2[0], f1), c3[0], f2) / 255,
      lerp(lerp(c1[1], c2[1], f1), c3[1], f2) / 255,
      lerp(lerp(c1[2], c2[2], f1), c3[2], f2) / 255);
    return out;
  }
  function updateEnvironment(dt) {
    const depth = SIM.depth;
    const st = clamp((depth - 0.62) / 0.38, 0, 1);
    const cl = clamp((depth - 0.2) / 0.42, 0, 1);
    /* keep the street grounded under the bike for the whole city tier; only
     * let the city drop away once the cloud sea has taken over (depth 0.38+) */
    const cityA = clamp(1 - (depth - 0.38) / 0.16, 0, 1);
    const f1 = clamp(depth / 0.3, 0, 1), f2 = clamp((depth - 0.3) / 0.7, 0, 1);

    /* sky + fog + light */
    mix3(SKYC[0], SKYCL[0], SKYS[0], f1, f2, COL);
    scene.background.copy(COL);
    mix3(SKYC[2], SKYCL[2], SKYS[2], f1, f2, COL);
    scene.fog.color.copy(COL).lerp(WHITEC, 0.12 * cityA);
    const dist = camera.position.distanceTo(camera.userData && camera.userData.look ? camera.userData.look : camera.position);
    /* haze: the rig stays clear, mid/far city layers sink into it */
    scene.fog.near = dist * 0.9;
    scene.fog.far = dist * 0.9 + 2300 + st * 900;
    hemi.intensity = lerp(0.85, 0.4, st);
    hemi.color.copy(mix3(SKYC[1], SKYCL[1], SKYS[1], f1, f2, COL2));
    dirLight.intensity = lerp(1.15, 0.55, st);
    dirLight.color.setHex(st > 0.5 ? 0xcdd8ff : 0xfff2d8);
    rim.intensity = lerp(0.3, 0.5, st);

    /* celestial: sun <-> moon */
    sunMesh.visible = st < 0.98;
    sunMesh.material.opacity = 1;
    sunMesh.userData.glow.material.opacity = (1 - st) * 0.8;
    sunMesh.material.color.setRGB(1, lerp(0.93, 0.85, st), lerp(0.59, 0.7, st));
    moonMesh.visible = st > 0.02;

    /* stars / aurora / planet / nebulae fade in with st */
    starsPts.material.opacity = st;
    for (const a of auroraPlanes) {
      a.material.opacity = st > 0.25 ? (st - 0.25) * 1.2 : 0;
      a.material.map.offset.x += dt * 0.012;
      a.rotation.z = Math.sin(SIM.t * 0.4 + a.position.y) * 0.03;
    }
    for (const n2 of nebulaSprites) n2.material.opacity = st * 0.55;
    planetMesh.visible = planetRing.visible = st > 0.1;
    if (planetMesh.visible) {
      planetMesh.rotation.y += dt * 0.02;
      planetRing.rotation.z += dt * 0.01;
    }
    for (const s of SHOOTS) {
      const sg = shootPool[SHOOTS.indexOf(s)];
      if (!sg) continue;
      sg.visible = s.on && st > 0.3;
      if (sg.visible) {
        sg.userData.head.position.set(WX(s.x) * 1.2, 769 - s.y, -900);
        const lp = sg.userData.line.geometry.attributes.position.array;
        lp[0] = WX(s.x) * 1.2; lp[1] = 769 - s.y; lp[2] = -900;
        lp[3] = WX(s.x - s.vx * 0.09) * 1.2; lp[4] = 769 - (s.y - s.vy * 0.09); lp[5] = -900;
        sg.userData.line.geometry.attributes.position.needsUpdate = true;
      }
    }
    for (let i = 0; i < asteroidMeshes.length; i++) {
      const a = ASTS[i], m = asteroidMeshes[i];
      m.visible = st > 0.3;
      if (m.visible) {
        m.position.set(WX(a.x) * 1.4, 769 - a.y - Math.sin(SIM.t * 0.5 + a.rot) * 9, -760);
        m.rotation.set(a.rot, a.rot * 0.7, a.rot * 1.3);
      }
    }
    ufoG.visible = UFO.on && st > 0.55;
    if (ufoG.visible) ufoG.position.set(WX(UFO.x) + 40, 769 - UFO.y - Math.sin(SIM.t * 2.2) * 7, -680);
    for (let i = 0; i < satMeshes.length; i++) {
      const sa = SATS[i], g = satMeshes[i];
      g.visible = st > 0.3;
      if (g.visible) g.position.set(WX(sa.u * (VW + 80) - 40) + 40, 769 - sa.y, -1100);
    }
    const stFade = clamp((st - 0.12) / 0.25, 0, 1);
    stationG.visible = stFade > 0.02;
    if (stationG.visible) {
      stationG.position.set(WX(STATION.x) + 40, 560 + Math.sin(SIM.t * 0.7) * 5, -520);
      stationG.scale.setScalar(1);
    }

    /* plane / blimp / birds */
    const pl = worldG.userData.plane;
    pl.visible = PLANE.on && st < 0.8;
    if (pl.visible) { pl.position.set(WX(PLANE.x) + 40, 769 - PLANE.y, -520); pl.rotation.z = 0; }
    const bl = worldG.userData.blimp;
    bl.visible = BLIMP.on && st < 0.7;
    if (bl.visible) bl.position.set(WX(BLIMP.x) + 40, 769 - BLIMP.y, -480);
    for (let i = 0; i < worldG.userData.birds.length; i++) {
      const b = birds[i], g = worldG.userData.birds[i];
      g.visible = b.on && st < 0.6;
      if (g.visible) {
        g.position.set(WX(b.x) + 20, 769 - b.y, -330);
        const fl2 = Math.sin(b.t * 12) * 0.5;
        g.userData.wl.rotation.z = fl2; g.userData.wr.rotation.z = -fl2;
      }
    }

    /* city fade: sink + hide */
    cityG.visible = cityA > 0.06;
    /* gentle recede: the city drops away only as the cloud tier takes over */
    if (cityG.visible) cityG.position.y = -Math.pow(1 - cityA, 1.8) * 1000;
    roadG.userData.road.material.color.setHex(st > 0.6 ? 0x2a3150 : 0x4a4f5c);
    dashesInst.material.color.setHex(st > 0.6 ? 0xcfe0ff : 0xf4f6fa);
    worldG.visible = true;
    roadG.visible = true;

    /* scrolling scenery — every grounded object shares the road's rate, so
     * the whole street moves as one world; parallax comes from perspective */
    const d = SIM.dist * 14;
    const FLATQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    let bi = 0;
    const putBlob = (x, z, sx, sz) => {
      if (bi >= 84) return;
      M4.compose(V1.set(x, 0.55, z), FLATQ, V2.set(sx, sz, 1));
      blobInst.setMatrixAt(bi++, M4);
    };
    for (let i = 0; i < worldG.userData.lamps.length; i++) {
      const g = worldG.userData.lamps[i];
      g.position.x = wrap(i * 260 - d, 1560) - 520;
      putBlob(g.position.x - 14, 140, 13, 9);
    }
    for (let i = 0; i < worldG.userData.props.length; i++) {
      const g = worldG.userData.props[i];
      g.position.x = wrap(i * 173 + 80 - d, 1560) - 520;
      putBlob(g.position.x, 158, 15, 10);
    }
    for (let i = 0; i < worldG.userData.peds.length; i++) {
      const p = PEDS[i % PEDS.length], g = worldG.userData.peds[i];
      g.position.x = wrap(p.x + i * 97 + SIM.t * p.sp - d, 1980) - 780;
      const step = SIM.t * 7 + p.ph;
      g.userData.legs[0].rotation.z = Math.sin(step) * 0.45;
      g.userData.legs[1].rotation.z = -Math.sin(step) * 0.45;
      g.position.y = Math.abs(Math.sin(step)) * 1.2;
      if (g.userData.waveArm) g.userData.waveArm.rotation.z = -2.1 + Math.sin(SIM.t * 4) * 0.35;
      putBlob(g.position.x, g.position.z, 9, 6);
    }
    for (const it of worldG.userData.mids) {
      const b = it.b;
      it.g.position.x = wrap(b.x - d, 2050) - 620;
      putBlob(it.g.position.x, -265, b.w * 0.95, 62);
    }
    for (let i = 0; i < FAR_B.length; i++) {
      const b = FAR_B[i];
      M4.makeScale(b.w, b.h * 1.5, 26);
      const fx = wrap(b.x - d, 2530) - 700;
      M4.setPosition(fx, b.h * 0.75, 0);
      farInst.setMatrixAt(i, M4);
      putBlob(fx, -560, b.w * 1.1, 40);
    }
    farInst.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 8; i++) {
      const H = 240 + (i * 97) % 260;
      M4.makeScale(64 + (i * 71) % 56, H, 30);
      M4.setPosition(wrap(i * 320 - d, 2530) - 760, H / 2, 0);
      far2Inst.setMatrixAt(i, M4);
    }
    far2Inst.instanceMatrix.needsUpdate = true;
    /* storefront row (camera side of the street) */
    for (const it of worldG.userData.stores) {
      const s = it.s;
      it.g.position.x = wrap(s.x - d, 1106) - 380;
      putBlob(it.g.position.x, s.z || 268, s.w * 0.72, 40);
    }
    /* parked cars along the near curb */
    let wi = 0;
    const putWheel = (x, y, z) => {
      M4.compose(V1.set(x, y, z), Q4.identity(), V2.set(9, 7, 2.6));
      wheelsInst.setMatrixAt(wi++, M4);
    };
    for (let i = 0; i < 7; i++) {
      const px = wrap(i * 120 - d, 840) - 300;
      M4.compose(V1.set(px, 8.5, 90), Q4.identity(), V2.set(46, 13, 13));
      parkBodyInst.setMatrixAt(i, M4);
      M4.compose(V1.set(px - 3, 16.5, 90), Q4.identity(), V2.set(24, 9, 11));
      parkCabInst.setMatrixAt(i, M4);
      for (const wx of [-15, 15]) { putWheel(px + wx, 3.5, 96); putWheel(px + wx, 3.5, 84); }
      putBlob(px, 90, 46, 14);
    }
    parkBodyInst.instanceMatrix.needsUpdate = true;
    parkCabInst.instanceMatrix.needsUpdate = true;
    /* street traffic on the road: far lane oncoming, near lane same-way */
    for (let i = 0; i < CARS.length; i++) {
      const c = CARS[i];
      const px = wrap(c.x - d * (c.dir > 0 ? 0.72 : 1.28), 2340) - 900;
      const z = c.dir > 0 ? 58 : -58;
      const truck = c.truck;
      M4.compose(V1.set(px, truck ? 10.5 : 7.5, z), Q4.identity(), V2.set(truck ? 54 : 40, truck ? 20 : 13, truck ? 13 : 12));
      trafBodyInst.setMatrixAt(i, M4);
      M4.compose(V1.set(px + (truck ? -8 : 3), truck ? 22.5 : 15, z), Q4.identity(), V2.set(truck ? 18 : 20, 9, truck ? 12 : 11));
      trafCabInst.setMatrixAt(i, M4);
      for (const wx of (truck ? [-18, 16] : [-13, 13])) {
        putWheel(px + wx, 3.5, z + (truck ? 6.5 : 6));
        putWheel(px + wx, 3.5, z - (truck ? 6.5 : 6));
      }
      putBlob(px, z, truck ? 54 : 42, 14);
    }
    trafBodyInst.instanceMatrix.needsUpdate = true;
    trafCabInst.instanceMatrix.needsUpdate = true;
    /* power line: poles + arms + sagging wires on the far side */
    const poleX = [];
    for (let i = 0; i < 8; i++) {
      const px = wrap(i * 190 - d, 1520) - 600;
      poleX.push(px);
      M4.makeScale(4, 150, 4);
      M4.setPosition(px, 75, -238);
      poleInst.setMatrixAt(i, M4);
      M4.makeScale(26, 3, 3);
      M4.setPosition(px, 142, -234);
      armInst.setMatrixAt(i, M4);
      putBlob(px, -238, 12, 8);
    }
    poleInst.instanceMatrix.needsUpdate = true;
    armInst.instanceMatrix.needsUpdate = true;
    {
      const wp = wires.geometry.attributes.position.array;
      let k = 0;
      for (let s = 0; s < 7; s++) {
        const x0 = poleX[s], x1 = poleX[s + 1];
        const ok = Math.abs(x1 - x0) < 300;
        for (let w2 = 0; w2 < 2; w2++) {
          const wz = w2 ? -8 : 8;
          if (ok) {
            const mx = (x0 + x1) / 2;
            wp[k++] = x0; wp[k++] = 141; wp[k++] = -234 + wz;
            wp[k++] = mx; wp[k++] = 134; wp[k++] = -234 + wz;
            wp[k++] = mx; wp[k++] = 134; wp[k++] = -234 + wz;
            wp[k++] = x1; wp[k++] = 141; wp[k++] = -234 + wz;
          } else {
            for (let q = 0; q < 12; q++) wp[k++] = 0;
            wp[k - 2] = -99999; wp[k - 5] = -99999; wp[k - 8] = -99999; wp[k - 11] = -99999;
          }
        }
      }
      wires.geometry.attributes.position.needsUpdate = true;
    }
    /* lane dashes */
    for (let i = 0; i < 30; i++) {
      M4.makeScale(46, 2.6, 7);
      M4.setPosition(wrap(i * 90 - d, 1800) - 620, 0.5, 0);
      dashesInst.setMatrixAt(i, M4);
    }
    dashesInst.instanceMatrix.needsUpdate = true;
    /* zebra crossings */
    let ci = 0;
    for (let k = 0; k < 3; k++) {
      const base = wrap(k * 1560 - d, 4680) - 1500;
      for (let j = 0; j < 8; j++) {
        M4.makeScale(16, 2, 176);
        M4.setPosition(base + j * 30 - 105, 0.55, 0);
        crossInst.setMatrixAt(ci++, M4);
      }
    }
    crossInst.instanceMatrix.needsUpdate = true;
    for (let i = bi; i < 84; i++) {
      M4.compose(V1.set(0, -99999, 0), FLATQ, V2.set(0.001, 0.001, 1));
      blobInst.setMatrixAt(i, M4);
    }
    blobInst.instanceMatrix.needsUpdate = true;
    while (wi < 64) { M4.compose(V1.set(0, -99999, 0), Q4.identity(), V2.set(0.01, 0.01, 0.01)); wheelsInst.setMatrixAt(wi++, M4); }
    wheelsInst.instanceMatrix.needsUpdate = true;

    /* clouds drift + scroll */
    const clA = 1 - st;
    let pi = 0;
    const put = (x, y, z, s, tint) => {
      if (pi >= 110) return;
      Q4.identity();
      M4.compose(V1.set(x, y, z), Q4, V2.set(s, s * 0.6, s));
      cloudPuffs.setMatrixAt(pi, M4);
      COL.set(tint || '#ffffff');
      cloudPuffs.setColorAt(pi, COL);
      pi++;
    };
    if (clA > 0.02) {
      for (const c of clouds) {
        c.x -= (c.sp + SIM.speed * 1.2) * 1.38 * dt;
        if (c.x < -140) { c.x = VW + 120; c.y = 60 + Math.random() * 280; }
        /* the locked camera never rides up: keep the cloud band inside the
         * upper frame at every stack height */
        const cy = clamp(769 - (c.y + camUp() * 0.12), 250, 720);
        const cx = c.x - VW / 2 + 60;
        put(cx, cy, -420, 20 * c.s, '#ffffff');
        put(cx + 20 * c.s, cy + 9 * c.s, -420, 24 * c.s, '#ffffff');
        put(cx + 44 * c.s, cy, -420, 19 * c.s, '#ffffff');
        put(cx + 24 * c.s, cy - 9 * c.s, -420, 20 * c.s, '#f4f9ff');
      }
    }
    /* foreground puffs */
    if (cl > 0.02) {
      for (const f of FGCL) {
        f.x -= f.sp * 0.96 * dt * (1 + SIM.speed * 0.06);
        if (f.x < -120) { f.x = VW + 110; f.y = 790 + Math.random() * 90; }
        const fy = f.y - clamp(camUp() * 0.5, 0, 300);
        if (fy > 844 + 60) continue;
        const cx = f.x - VW / 2 + 60, cy = 769 - fy;
        put(cx, cy, 300, 20 * f.s, '#ffffff');
        put(cx + 20 * f.s, cy + 9 * f.s, 300, 23 * f.s, '#ffffff');
        put(cx + 44 * f.s, cy, 300, 18 * f.s, '#ffffff');
        put(cx + 23 * f.s, cy - 9 * f.s, 300, 19 * f.s, '#ffffff');
      }
    }
    /* rival platform hover puffs */
    if (SIM.rival && SIM.camOff > 32) {
      const rx = rivalG.position.x;
      for (const ox of [-30, 30, 60]) put(rx + ox, rivalG.position.y - 20, -190, 22, '#ffffff');
    }
    /* cloud sea */
    seaG.visible = cl > 0.01;
    if (seaG.visible) {
      seaG.userData.plane.material.opacity = cl * 0.92;
      for (const b of seaG.userData.blobs) {
        b.x -= (SIM.speed * 0.3 + (b.bank ? 5 : 2)) * dt * 14;
        if (b.x < -1600) b.x = 1800;
        put(b.x, b.y, b.z, b.s, b.bank ? '#cfe4f5' : '#ffffff');
      }
    }
    /* hide unused puff slots */
    for (let i = pi; i < 110; i++) {
      M4.makeScale(0.001, 0.001, 0.001);
      M4.setPosition(0, -99999, 0);
      cloudPuffs.setMatrixAt(i, M4);
    }
    cloudPuffs.instanceMatrix.needsUpdate = true;
    if (cloudPuffs.instanceColor) cloudPuffs.instanceColor.needsUpdate = true;
  }
  function camUp() { return SIM.camOff; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function wrap(v, m) { return ((v % m) + m) % m; }

  /* ------------------- telegraphed road bump prop --------------------- */
  function syncBump() {
    const on = !!(bumpG && SIM.running && !SIM.over && SIM.bumpWarn > 0);
    bumpG.visible = on;
    if (!on) return;
    /* road-fixed: approaches at the road rate, arrives under the rig at 0 */
    bumpG.position.set(40 + 14 * SIM.speed * SIM.bumpWarn, 0, 0);
    const near = SIM.bumpWarn < 0.35 ? 1 + Math.sin(SIM.t * 26) * 0.06 : 1;
    bumpG.scale.setScalar(near);
  }

  /* ----------------------------- camera ------------------------------- */
  /* Split-scale framing: the camera never zooms out for tall stacks. It
   * solves the smallest distance that keeps the ground under the rig near
   * y=690 (bike + street 1:1, road life visible) and the carried-cluster top
   * clear of the top HUD (y=125), then LOCKS at DCAP. Whatever the lock
   * cannot fit is absorbed by the tower compression (DISP) — never by
   * shrinking the bike. */
  const look = new THREE.Vector3(70, 150, 0);
  const lookT = new THREE.Vector3();
  let punchFov = 50;
  let pitchBias = 0;           // keeps the rig base pinned near y=688 at lock
  function updateCamera(dt) {
    const n = SIM.stack.length;
    const norm = clamp((SIM.speed - 6) / 8, 0, 1);
    const drift = Math.sin(SIM.t * 0.5) * 10 * (0.4 + norm * 0.6);
    let topX = 0;
    for (let i = 0; i < n; i++) topX += SIM.stack[i].offset;
    const dTop = DISP.S;
    const topExt = STACK_BASE + dTop + DISP.head;
    const topH = STACK_BASE + dTop;
    const cy = clamp(172 + topH * 0.05, 172, 225);
    const lookY = cy + topH * 0.16 + 10 + pitchBias;
    const lx = 70 + drift;
    let lo = 620, hi = DCAP;
    const savedX = camera.position.x, savedY = camera.position.y, savedZ = camera.position.z;
    const savedFov = camera.fov;
    if (Math.abs(camera.fov - 50) > 0.01) { camera.fov = 50; camera.updateProjectionMatrix(); }
    for (let i = 0; i < 15; i++) {
      const d = (lo + hi) * 0.5;
      camera.position.set(lx - d * 0.14, cy, d * 0.94);
      camera.lookAt(lx, lookY, 0);
      camera.updateMatrixWorld(true);
      V3.set(topX, topExt, 0).project(camera);
      const ty = ((1 - (V3.y + 1) / 2)) * H / DS;
      V3.set(0, 0, 0).project(camera);
      const by = ((1 - (V3.y + 1) / 2)) * H / DS;
      if (ty < TOP_TGT || by > BASE_TGT) lo = d; else hi = d;
    }
    camera.position.set(savedX, savedY, savedZ);
    if (Math.abs(camera.fov - savedFov) > 0.01) { camera.fov = savedFov; camera.updateProjectionMatrix(); }
    camera.lookAt(look);
    DISP.locked = hi >= DCAP - 0.5;
    const d = hi * 1.02 * (1 - SIM.zoomPunch * 0.35);
    lookT.set(lx, lookY, 0);
    look.lerp(lookT, 1 - Math.exp(-6 * dt));
    V1.set(look.x - d * 0.14, cy, d * 0.94);
    if (SIM.shakeT > 0) {
      const m = SIM.shakeMag * clamp(SIM.shakeT / 0.3, 0, 1) * 2.2;
      V1.x += rnd(-m, m); V1.y += rnd(-m, m) * 0.6;
    }
    camera.position.lerp(V1, 1 - Math.exp(-9 * dt));
    camera.lookAt(look);
    if (!camera.userData) camera.userData = {};
    camera.userData.look = look;
    /* punch: brief zoom-in on perfect landings */
    punchFov = 50 * (1 - SIM.zoomPunch * 0.5);
    if (Math.abs(camera.fov - punchFov) > 0.01) { camera.fov = punchFov; camera.updateProjectionMatrix(); }
    /* compression controller: measure the cluster top at the solved camera.
     * Overflow shrinks the displayed top (compression), slack grows it back
     * toward the real tower top (identity) — the camera distance never does. */
    camera.updateMatrixWorld(true);
    V3.set(topX, topExt, 0).project(camera);
    const tyNow = ((1 - (V3.y + 1) / 2)) * H / DS;
    V3.set(topX, topExt - 50, 0).project(camera);
    const tyLo = ((1 - (V3.y + 1) / 2)) * H / DS;
    const pxPerUnit = Math.max(0.2, (tyLo - tyNow) / 50);
    let st;
    if (!DISP.locked || DISP.S >= n * PH - 0.01) {
      st = n * PH;                                     // fits: keep identity
    } else if (tyNow < TOP_TGT - 3) {
      st = DISP.S - (TOP_TGT - tyNow) / pxPerUnit;     // overflow: compress
    } else if (tyNow > TOP_TGT + 24) {
      st = Math.min(n * PH, DISP.S + 26 / pxPerUnit);  // slack: relax a touch
    } else st = DISP.S;
    DISP.STarget = clamp(st, 0, Math.max(0, n * PH));
    /* base pin: at the locked distance the anchors alone cannot place the
     * ground under the rig, so bias the look point until the base reads
     * ~y=688 (bike + street fully on-screen at every stack height) */
    V3.set(0, 0, 0).project(camera);
    const byNow = ((1 - (V3.y + 1) / 2)) * H / DS;
    if (DISP.locked) {
      if (Math.abs(byNow - 688) > 8) pitchBias += clamp((688 - byNow) * 0.05, -40, 40);
    } else pitchBias *= Math.exp(-3 * dt);
    pitchBias = clamp(pitchBias, -520, 220);
    /* shadow camera follows the rig */
    dirLight.position.set(look.x + 240, look.y + 620, 330);
    dirLight.target.position.set(look.x, Math.max(0, look.y - 200), 0);
  }

  /* -------------------------- public API ------------------------------ */
  function project(wx, wy, wz) {
    V3.set(wx, wy, wz || 0).project(camera);
    const x = ((V3.x + 1) / 2) * W / DS;
    const y = ((1 - (V3.y + 1) / 2)) * H / DS;
    return { x, y, vis: V3.z < 1 && V3.z > -1 && x > -80 && x < VW + 80 && y > -60 && y < VH + 60 };
  }
  function stackTopScreen() {
    return project(tiltX(SIM.stack.length), STACK_BASE + stackMapY(SIM.stack.length * PH), 0);
  }
  /* screen anchor just above the carried parcel (DEFUSE pill attaches here) */
  function carryScreen() {
    if (!SIM.parcel || SIM.incoming > 0) return { vis: false };
    return project(WX(DISP.carryX), STACK_BASE + DISP.S + DISP.gap + 58, 24);
  }
  function rivalTopScreen() {
    const r = SIM.rival;
    if (!r) return { vis: false };
    return project(RIV_WX, rivalGeom().topH - 10, -190);
  }
  function info() {
    if (!ok || !renderer) return { ok: false };
    return {
      ok: true, rev: THREE.REVISION,
      dpr: renderer.getPixelRatio(), lowMode,
      calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
      fps: Math.round(SIM ? SIM.fps : 0),
      customHero,
      dbg: {
        depth: +SIM.depth.toFixed(2), city: cityG.visible, cityY: Math.round(cityG.position.y), dist: Math.round(camera.position.z),
        /* split-scale display mapping (S = displayed top in stack space) */
        disp: {
          S: Math.round(DISP.S * 10) / 10, F: DISP.F, sLow: DISP.sLow, hCut: DISP.hCut,
          K: DISP.K, spine: DISP.spine, locked: DISP.locked, gap: Math.round(DISP.gap),
          simTopY: (() => { const st = stackTopScreen(); return Math.round(st.y); })(),
        },
        slots: { vis: stackSlots.filter(s => s.g && s.g.visible).length,
          spine: spineG ? spineG.visible : false,
          spineH: spineG ? Math.round(spineBody.scale.y * 10) / 10 : 0 },
        rival: (() => { const rg = rivalGeom(); return { topH: Math.round(rg.topH), baseH: Math.round(rg.baseH), fh: Math.round(rg.fh * 10) / 10, eff: rg.eff }; })(),
        /* frost clump shells: stack-space AABBs of every visible ice block */
        clumps: clumpShells.filter(s => s.visible).map(s => ({
          x: +s.position.x.toFixed(1), y: +s.position.y.toFixed(1),
          w: +s.scale.x.toFixed(1), h: +s.scale.y.toFixed(1), d: +s.scale.z.toFixed(1),
        })),
      },
    };
  }

  return {
    init, resize, frame, project, stackTopScreen, rivalTopScreen, carryScreen, info,
    heroTune,
    disp: DISP, dispW, mapY: stackMapY,
    get ok() { return ok; },
  };
})();
