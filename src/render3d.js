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
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  const GROUND = 769;          // design y of ground at camOff 0
  const STACK_BASE = 49;       // world y of parcel level 0 bottom = deck top (769 - RACK_Y)
  const PH = 50;               // PARCEL_H
  /* ------------- split-scale display mapping (R7) -------------
   * The camera follows the tower farther before locking, then compresses
   * lower levels while keeping every parcel as a separate model. The top T4
   * levels stay at full scale; the route gauge carries the absolute count. */
  const T4 = 4;                // top levels kept at full parcel scale
  const DCAP = 930;            // farther pullback keeps more of the parcel tower in frame
  const TOP_TGT = 170;         // screen y the carried-cluster top must clear (below the HUD band)
  const BASE_TGT = 690;        // screen y anchor for the ground under the rig
  const RIV_FH = 42;           // rival floor height at full scale
  const DISP = { n: -1, F: 0, S: 0, STarget: null, K: 0, sTop: 1, sLow: 1, hCut: 0,
    spine: false, locked: false, gap: 110, head: 165, fallK: 0.6, carryX: 195 };
  let inited = false, ok = false, degraded = 0;
  function viewW() { return SIM && SIM.view && SIM.view.VW ? SIM.view.VW : 390; }
  function viewH() { return SIM && SIM.view && SIM.view.VH ? SIM.view.VH : 844; }
  function viewS() { return SIM && SIM.view && SIM.view.S ? SIM.view.S : 1; }
  let FLATQ = null;
  let camSolveKey = '', camSolveHi = 0;
  function topTargetY() { return Math.max(TOP_TGT, (SIM && SIM.hudTop ? SIM.hudTop : 14) + 156); }
  let renderer = null, scene = null, camera = null;
  let dirLight = null, hemi = null, rim = null;
  let W = 390, H = 844, DPR3 = 1, DS = 1, PX = 176;
  let SIM = null;                // bound sim state (set in init)
  let lowMode = false;         // auto quality: shadows off when fps collapses


  let V1, V2, V3, M4, Q4, COL, WHITEC, COL2;

  /* ---------------- shared materials / geometry caches ---------------- */
  const MATS = new Map();
  /* G6: world back to MeshLambert so hard sun carves faces; candy hexes stay.
   * Pass 'e' for unlit emissive (bulbs/signs). shade() = bike/rider Lambert. */
  /* ---------------------- road relief (loop P5) ------------------------
   * The world (road, kerbs, lanes, buildings, traffic, rival, sign, holes) is
   * bent by a vertex-shader height ppRoadH(world x), a piecewise-linear profile
   * of up to 16 points around the rig, so ramps show ahead as the road rising
   * or dropping. The rig (bike, trailer, tower, crane, hazard bird) is not
   * bent: it sits in slopeG, which turns with the slope under the trailer.
   * x maps to route metres as the holes do: m = pos + (x + 41) / 14. */
  const PP_N = 16;
  const PP = { ppPts: { value: [] }, ppN: { value: 0 } };
  for (let i = 0; i < PP_N; i++) PP.ppPts.value.push(new THREE.Vector2());
  const PP_GLSL = [
    'uniform vec2 ppPts[' + PP_N + '];',
    'uniform int ppN;',
    'float ppRoadH(float x) {',
    '  if (ppN < 2) return 0.0;',
    '  if (x <= ppPts[0].x) return ppPts[0].y;',
    '  float h = ppPts[0].y;',
    '  for (int i = 1; i < ' + PP_N + '; i++) {',
    '    if (i >= ppN) break;',
    '    vec2 a = ppPts[i - 1], b = ppPts[i];',
    '    if (x <= b.x) return mix(a.y, b.y, clamp((x - a.x) / max(0.001, b.x - a.x), 0.0, 1.0));',
    '    h = b.y;',
    '  }',
    '  return h;',
    '}'].join('\n');
  const PP_PROJECT = [
    'vec4 ppW = vec4( transformed, 1.0 );',
    '#ifdef USE_INSTANCING',
    '  ppW = instanceMatrix * ppW;',
    '#endif',
    'ppW = modelMatrix * ppW;',
    'ppW.y += ppRoadH( ppW.x );',
    'vec4 mvPosition = viewMatrix * ppW;',
    'gl_Position = projectionMatrix * mvPosition;'].join('\n');
  const PP_WORLDPOS = [
    '#include <worldpos_vertex>',
    '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0',
    '  worldPosition.y += ppRoadH( worldPosition.x );',
    '#endif'].join('\n');
  const ppPatched = new Map();
  function ppPatch(m) {
    if (!m || m.userData.pp) return m;
    let c = ppPatched.get(m);
    if (!c) {
      c = m.clone();
      c.userData.pp = true;
      c.onBeforeCompile = (sh) => {
        sh.uniforms.ppPts = PP.ppPts; sh.uniforms.ppN = PP.ppN;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\n' + PP_GLSL)
          .replace('#include <project_vertex>', PP_PROJECT)
          .replace('#include <worldpos_vertex>', PP_WORLDPOS);
      };
      c.customProgramCacheKey = () => 'pp-relief';
      ppPatched.set(m, c);
    }
    return c;
  }
  /* bend every mesh of the world groups (all pooled at init); a mesh that casts
   * shadows also gets a bent depth material, so its shadow lands where it is drawn */
  let ppDepth = null;
  function ppScan() {
    for (const root of [worldG, rivalG, rivalShadow, checkpointG]) {
      if (!root) continue;
      root.traverse(o => {
        if (!(o.isMesh || o.isLine) || o.userData.ppDone) return;
        o.userData.ppDone = true;
        o.material = Array.isArray(o.material) ? o.material.map(ppPatch) : ppPatch(o.material);
        if (o.castShadow && o.isMesh) {
          if (!ppDepth) {
            ppDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
            ppDepth.onBeforeCompile = (sh) => {
              sh.uniforms.ppPts = PP.ppPts; sh.uniforms.ppN = PP.ppN;
              sh.vertexShader = sh.vertexShader
                .replace('#include <common>', '#include <common>\n' + PP_GLSL)
                .replace('#include <project_vertex>', PP_PROJECT);
            };
            ppDepth.customProgramCacheKey = () => 'pp-relief-depth';
          }
          o.customDepthMaterial = ppDepth;
        }
      });
    }
  }
  let longBox = null;
  function longBoxGeo() { return longBox || (longBox = new THREE.BoxGeometry(1, 1, 1, 130, 1, 1)); }
  function ppPos() {
    const r = SIM.route;
    return r ? Math.max(0, r.legLen - r.legLeft) : 0;
  }
  function profH(prof, m) { return TERRAIN.profH(prof, m); } // shared terrain module
  /* A new leg brings a new profile. So nothing pops (a failed delivery mid-ramp
   * starts a flat new leg at once; at a stop the next leg's first ramp would
   * appear ahead), the old profile keeps scrolling with the distance ridden
   * and the world blends from it to the new one over PP_BLEND s. */
  const PP_BLEND = 0.6;
  let ppCur = null, ppOld = null;   // { prof, pos0, dist0 } and the blend start time
  function relH(st, x) {           // world height at x for profile state st, relative to x 0 (shared terrain)
    const pos = st.pos0 + (SIM.dist - st.dist0);
    return TERRAIN.relH(st.prof, pos, x);
  }
  function ppK() { return ppOld ? clamp((SIM.t - ppOld.t0) / PP_BLEND, 0, 1) : 1; }
  /* the height of the bent world at world x, relative to the road under the rig (x 0) */
  function hRel(x) {
    if (!ppCur) return 0;
    const k = ppK(), hn = relH(ppCur, x);
    if (!ppOld || k >= 1) return hn;
    const e = k * k * (3 - 2 * k);
    return relH(ppOld, x) + (hn - relH(ppOld, x)) * e;
  }
  const ppXs = [];
  function addBreaks(st) {
    const pos = st.pos0 + (SIM.dist - st.dist0);
    for (const q of st.prof) for (const m of [q.a, q.b]) {
      const x = TERRAIN.worldX(m, pos);
      if (x > -1600 && x < 2600) ppXs.push(x);
    }
  }
  const rigFit = { a: 0, y: 0 };
  const EMPTY = [];
  const WHEEL_X = [-58, -24, 40, 116];  // trailer wheels, bike rear and front wheels
  function syncRelief() {
    const r = SIM.route, prof = r && r.prof;
    const pts = PP.ppPts.value;
    if (!r || (!SIM.running && !SIM.over)) { PP.ppN.value = 0; ppCur = ppOld = null; rigFit.a = rigFit.y = 0; return; }
    if (SIM.over && ppCur) return;   // behind the score screen the road stays as it was
    if (ppCur && SIM.dist < ppCur.dist0) ppCur = ppOld = null; // a new run: start flat, no blend
    const cur = prof || EMPTY;
    if (!ppCur || ppCur.prof !== cur) {
      const prev = ppCur;
      ppCur = { prof: cur, pos0: ppPos(), dist0: SIM.dist };
      ppOld = prev ? Object.assign(prev, { t0: SIM.t }) : null;   // from flat too: the first ramps rise in
    }
    if (ppOld && ppK() >= 1) ppOld = null;
    ppXs.length = 0; ppXs.push(-1600, 2600);
    addBreaks(ppCur); if (ppOld) addBreaks(ppOld);
    ppXs.sort((a, b) => a - b);
    // keep the points nearest the rig if there are too many
    while (ppXs.length > PP_N) { if (Math.abs(ppXs[0]) > Math.abs(ppXs[ppXs.length - 1])) ppXs.shift(); else ppXs.pop(); }
    let n = 0;
    for (let i = 0; i < ppXs.length; i++) if (!n || ppXs[i] - pts[n - 1].x > 0.5) pts[n++].set(ppXs[i], hRel(ppXs[i]));
    PP.ppN.value = (ppCur.prof.length || ppOld) ? n : 0;
    // the rig sits on the bent road: turned to the road between the trailer
    // wheels (x -58) and the front wheel (x 116), lifted to touch it at both
    const hb = hRel(-58), hf = hRel(116);
    rigFit.a = Math.atan2(hf - hb, 174);
    // lifted so no wheel sinks (over a crest the middle wheels would)
    const sn = Math.sin(rigFit.a);
    let y = -Infinity;
    for (const x of WHEEL_X) y = Math.max(y, hRel(x) - x * sn);
    rigFit.y = y;
  }
  /* the rig turns with the road under it; the camera turns half of it */
  let slopeG = null;
  function slopeVis() { return rigFit.a; }
  function rotSlope(v) {
    const a = rigFit.a;
    if (Math.abs(a) < 1e-5 && Math.abs(rigFit.y) < 1e-3) return v;
    const c = Math.cos(a), s = Math.sin(a), x = v.x, y = v.y;
    v.x = x * c - y * s; v.y = x * s + y * c + rigFit.y;
    return v;
  }

  function mat(hex, opt) {
    const o = opt || '';
    const key = hex + '|' + o;
    let m = MATS.get(key);
    if (!m) {
      if (o.includes('e')) m = new THREE.MeshBasicMaterial({ color: hex, fog: false });
      else m = new THREE.MeshLambertMaterial({ color: hex });
      if (o.includes('b')) { m.transparent = true; }
      if (o.includes('t')) { m.transparent = true; m.opacity = parseFloat(o.slice(1)) || 0.5; }
      MATS.set(key, m);
    }
    return m;
  }
  function shade(hex, opt) { return mat(hex, opt || ''); }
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
  // Batch rigid parts locally: the vehicle/prop still moves and culls as a unit.
  // min = 2 also folds pairs (cheap for small toy groups, no-op for the rest).
  function batchParts(group, min) {
    const need = min || 3;
    const parts = new Map();
    for (const m of group.children) {
      if (!m.isMesh || !m.material.isMeshLambertMaterial || m.material.transparent || m.material.map) continue;
      if (!parts.has(m.geometry)) parts.set(m.geometry, []);
      parts.get(m.geometry).push(m);
    }
    for (const [geo, meshes] of parts) {
      if (meshes.length < need) continue;
      const batch = new THREE.InstancedMesh(geo, mat('#ffffff'), meshes.length);
      meshes.forEach((m, i) => {
        m.updateMatrix();
        batch.setMatrixAt(i, m.matrix);
        batch.setColorAt(i, m.material.color);
        batch.castShadow ||= m.castShadow;
        batch.receiveShadow ||= m.receiveShadow;
        group.remove(m);
      });
      group.add(batch);
    }
  }
  function ball(r, material, wSeg, hSeg) {
    const m = new THREE.Mesh(sphGeo, material);
    m.scale.set(r, r, r);
    return m;
  }
  function at(obj, x, y, z) { obj.position.set(x, y, z); return obj; }
  /* shared-geometry toy piece: scaled + placed in one call */
  function piece(geo, material, sx, sy, sz, x, y, z) {
    const m = new THREE.Mesh(geo, material);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z);
    return m;
  }
  let coneGeo = null, rockGeo = null;

  /* ---------------------------- scene root ----------------------------- */
  let worldG, cityG, bldG, roadG, skyG, cloudG, seaG, spaceG, rivalG, rigRoot;
  let rider = null;
  let bikeG, bikeBody, riderG, wheels = [], trailerG, trailerDeck, trailerWheels = [];
  let riderMixer = null, customHero = false;
  let riderHead = null;          // GLB head bone: turns to the camera in the close-up
  let closeK = 0, countK = 0, headTurn = 0, headDroop = 0; // eased 0..1 stop-camera / head weights
  let customBikeRoot = null, customRiderRoot = null;
  let stackRoot, teleGood, telePerf, tickA, tickB, aimMarker, strapA, strapB, strapF;
  let droneG, droneBody, droneRotors = [], droneClaw, droneRope, droneBeam, droneCarry;
  let droneSlingL, droneSlingR, droneRim = null, droneTint = null;
  const holePool = [];   // pothole props on the road (loop P3)
  const HOLE_HIT_X = -41; // midpoint of the trailer wheels (x -24 and -58)
  let holeDip = 0;        // the bike dips as a hole passes under its own wheels
  let hazBird = null;     // the bird that crosses the tower (loop P4)
  const BIRD_V = 210;     // world units/s toward the tower: off screen when it is called
  const BIRD_REACH = 34 + 31; // crate half-width (PARCEL_W 64 + lid) + beak length: centre when the beak touches
  let rivalFloors = [], rivalTenants = [], rivalCrane = {}, rivalPlatform, rivalShadow, rivalBlock, rivalCable;
  let checkpointG = null;
  let sunMesh, moonMesh, planetMesh, planetRing, auroraPlanes = [], nebulaSprites = [], stationG;
  let starsPts, shootPool = [], asteroidMeshes = [], ufoG, satMeshes = [];
  let cloudPuffs = null;       // InstancedMesh for all cloud blobs
  let dashesInst = null, crossInst = null, farInst = null, far2Inst = null;
  let poleInst = null, armInst = null, blobInst = null, wires = null;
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
      /* tight frame: the top window keeps ~82% of the display budget and
       * lower parcel levels compress into the remaining space. */
      DISP.sTop = clamp(0.82 * DISP.S / K, 0.45, 1);
      DISP.sLow = Math.max(0.001, (DISP.S - DISP.sTop * K) / (F - K));
      DISP.hCut = F - K;
      DISP.spine = false;
    } else {
      DISP.sTop = 1;
      DISP.sLow = Math.max(0.001, (DISP.S - K) / (F - K));
      DISP.hCut = F - K;
      DISP.spine = false;
    }
    /* hover gap: wide dramatic hover while the tower fits the frame, tight
     * clear gap once compressed (keeps the top window at full scale) */
    const gapT = DISP.S >= F - 1 ? clamp(210 - DISP.S * 0.45, 80, 200) : 74;
    DISP.gap += (gapT - DISP.gap) * (1 - Math.exp(-dt * 5));
    DISP.head = DISP.gap + 116; // drone origin +91, plus rotor guards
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
    /* candy asphalt with Lambert so noon sun carves the lane */
    roadMat = new THREE.MeshLambertMaterial({ color: '#2f353e' });
    return roadMat;
  }
  const EDGE_LINE = '#f2c230', WALK_BASE = '#edd9a8';
  function walkMaterial() {
    if (walkMat) return walkMat;
    /* solid warm sidewalk — Lambert for face carve, no tile noise */
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = WALK_BASE; g.fillRect(0, 0, 64, 64);
    const t = srgb(new THREE.CanvasTexture(cv));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(160, 2);
    walkMat = new THREE.MeshLambertMaterial({ map: t });
    return walkMat;
  }
  function shadowTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    /* G8: hard noon contact stamp — opaque disk, no soft blob rim */
    g.clearRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(0,0,0,1)';
    g.beginPath(); g.ellipse(32, 32, 18, 14, 0, 0, Math.PI * 2); g.fill();
    return new THREE.CanvasTexture(cv);
  }

  /* ------------------------ parcel construction ------------------------ */
  /* one toy-crate model for every type (art direction, loop 8): body + a lid
   * that sticks out, thick dark outline, beige tape over the lid and down the
   * front, "+N" label bottom-left of the front. Only width, depth and colour
   * change by type; ice cream wears a cone sticker, the explosive "TNT". */
  const PDIM = {
    /* face contrast carries type ID — brighter tops, darker sides (less ink) */
    standard: { value: 10, w: 64, d: 34, front: '#f4a034', top: '#ffc25a', side: '#b86814' },
    fragile:  { value: 20, w: 58, d: 34, front: '#b07ef0', top: '#d0a8ff', side: '#6e3eb0' },
    icecream: { value: 15, w: 50, d: 32, front: '#8bd7f7', top: '#b9ecff', side: '#3486b8' },
    balloon:  { value: 30, w: 70, d: 38, front: '#84d650', top: '#b0ee78', side: '#4a9224' },
    explosive:{ value: 50, w: 52, d: 34, front: '#f04438', top: '#ff7868', side: '#a01e16' },
  };
  /* every boxed type is a flush-height crate (PH=50 level pitch, 0.2 working
   * seam) so a stacked tower reads as one bonded object from any angle */
  const BOX_H = 49.8;
  const CRATE = {
    lidH: 14, lidOver: 3.2, ink: '#24160c', tape: '#ecdcb8', tapeW: 11,
    tapeDown: 13,                         // tape runs this far down the body front
    label: { w: 23, h: 13, inset: 3.5 },  // bottom-left of the front
    band: { h: 8, gap: 1.2 },             // insulated / defused band under the lid
    sticker: 8.5,                         // ice-cream sticker radius
    tnt: { w: 22, h: 12 },
    balloonR: [10, 9.5, 9, 9, 8.5, 8.5, 8],
    selfLight: 0.34,                      // flatter faces under noon; less Lambert mush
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
      g.fillStyle = '#1d222b'; g.font = '900 45px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('+' + val, 64, 34);
    });
  }
  /* Shipping marks echo the logo. The glass also distinguishes fragile
   * parcels when their purple face is behind a layer of ice. */
  function handlingMark(type) {
    return cachedTex(type, 64, 64, g => {
      g.fillStyle = g.strokeStyle = type === 'fragile' ? '#381955' : '#6c320f';
      g.lineWidth = 5;
      rr(g, 4, 4, 56, 56, 7); g.stroke();
      if (type === 'fragile') {
        g.beginPath(); g.moveTo(17, 13); g.lineTo(47, 13);
        g.quadraticCurveTo(47, 38, 32, 38); g.quadraticCurveTo(17, 38, 17, 13); g.fill();
        g.fillRect(29, 36, 6, 13); g.fillRect(20, 46, 24, 5);
      } else {
        for (const x of [21, 43]) {
          g.beginPath(); g.moveTo(x - 10, 26); g.lineTo(x, 12); g.lineTo(x + 10, 26); g.fill();
          g.fillRect(x - 3, 24, 6, 17);
        }
        g.fillRect(13, 46, 38, 5);
      }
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
  /* one vertex-coloured material + one coloured box per type: body and lid are
   * a single draw each instead of a 6-material array (12 draws per crate) */
  let crateVMat = null;
  const crateGeos = new Map();
  function crateVertexMat() {
    if (!crateVMat) {
      // Painted folded edges and the shadow under the lid remain visible at night.
      const map = cachedTex('cardboard', 128, 96, g => {
        const fold = g.createLinearGradient(0, 0, 0, 96);
        fold.addColorStop(0, '#b8a1a4'); fold.addColorStop(0.16, '#fff');
        fold.addColorStop(0.86, '#f5edef'); fold.addColorStop(1, '#b89a92');
        g.fillStyle = fold; g.fillRect(0, 0, 128, 96);
        g.strokeStyle = '#785449'; g.lineWidth = 7; g.strokeRect(0, 0, 128, 96);
        g.fillStyle = '#fff'; g.fillRect(5, 6, 118, 4); g.fillRect(5, 10, 3, 76);
      });
      crateVMat = new THREE.MeshLambertMaterial({ vertexColors: true, map });
      crateVMat.emissive = new THREE.Color(0x161120);
    }
    return crateVMat;
  }
  function crateVGeo(type) {
    let geo = crateGeos.get(type);
    if (geo) return geo;
    const d = PDIM[type];
    geo = new THREE.BoxGeometry(1, 1, 1);
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    const arr = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const ny = nor.getY(i), nz = nor.getZ(i);
      c.set(ny > 0.5 ? d.top : nz > 0.5 ? d.front : d.side);
      if (nz > 0.5) c.multiplyScalar(1.34 + 0.26 * pos.getY(i));
      arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    crateGeos.set(type, geo);
    return geo;
  }
  const zebraMats = new Map();
  function zebraMaterial(k) {
    const key = Math.round(k.w);
    let m = zebraMats.get(key);
    if (!m) {
      const map = zebraTexture().clone(); map.needsUpdate = true;
      map.repeat.set(Math.max(1, Math.round(k.w / 9)), 1);
      m = new THREE.MeshLambertMaterial({ map });
      zebraMats.set(key, m);
    }
    return m;
  }
  let frostGlowMat = null;
  function frostGlowMaterial() {
    if (!frostGlowMat) frostGlowMat = new THREE.MeshBasicMaterial({
      color: '#4fc8ff', side: THREE.BackSide, transparent: true, opacity: 0.9, depthWrite: false,
      blending: THREE.AdditiveBlending });
    return frostGlowMat;
  }
  let seamMat = null;
  function seamMatOf() {
    if (!seamMat) seamMat = new THREE.MeshBasicMaterial({ color: CRATE.ink });
    return seamMat;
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
  /* A clear window with a cut-glass bevel. Cache a few aspect ratios so the
   * facets keep their thickness as the lower levels of the tower compress. */
  function frostTexture(aspect) {
    const h = 50 * clamp(Math.round(aspect * 2), 1, 6);
    return cachedTex('ice' + h, 300, 3 * h, g => {
      g.scale(3, 3);
      function facet(color, ...xy) {
        g.beginPath(); g.moveTo(xy[0], xy[1]);
        for (let k = 2; k < xy.length; k += 2) g.lineTo(xy[k], xy[k + 1]);
        g.closePath(); g.fillStyle = color; g.fill();
      }
      g.lineJoin = 'round';
      facet('#56dcff1a', 10, 1, 91, 1, 99, 9, 99, h - 11, 89, h - 1, 8, h - 1, 1, h - 8, 1, 10);
      g.strokeStyle = '#095989'; g.lineWidth = 2; g.stroke();
      g.clip();
      // Sky on the upper facets, deep blue refraction at the base.
      facet('#58edff', 0, 0, 100, 0, 91, 6, 14, 6, 7, 13, 7, h - 11, 0, h);
      facet('#109bdc', 100, 0, 100, h, 0, h, 8, h - 7, 85, h - 7, 92, h - 14, 92, 7);
      facet('#a0faff', 100, 5, 92, h * 0.56, 92, 7, 87, 6, 85, 19, 81, 6, 74, 5, 89, 2);
      facet('#edfaff', 82, 4, 85, 15, 86, 4, 91, 6, 95, 13, 94, 5);
      facet('#338beb', 1, h - 9, 7, h - 31, 7, h - 9, 33, h - 5, 8, h);
      facet('#73f6ff', 55, h, 92, h - 13, 99, h - 39, 99, h - 7, 90, h);
      facet('#fff', 1, 10, 10, 1, 82, 1, 12, 5, 5, 13, 2, h * 0.7);
      facet('#ffffff54', 42, 0, 63, 0, 0, 71, 0, 47);
      facet('#ffffff91', 71, 0, 75, 0, 0, 85, 0, 80);
      facet('#ffffff3d', 100, h - 84, 100, h - 48, 56, h, 24, h);
      facet('#fff', 88, h - 11, 92, h - 37, 94, h - 13, 100, h - 11, 93, h - 9,
        91, h - 2, 88, h - 8, 72, h - 9);
      if (h < 100) return;
      // Snowflake cut into the upper corner, clear of the price and type decals.
      g.translate(14, 14);
      g.fillStyle = '#098ad1'; g.beginPath(); g.arc(0, 0, 11, 0, TAU); g.fill();
      g.strokeStyle = '#efffff'; g.lineWidth = 1.9; g.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -8);
        g.moveTo(-2.6, -6.5); g.lineTo(0, -4); g.lineTo(2.6, -6.5); g.stroke();
        g.rotate(TAU / 6);
      }
    });
  }
  const STORE_TONES = ['#ff6b4a', '#ffb82e', '#3ec8d4', '#b894ff', '#5ed650'];
  /* darker sides so store face punches against the block volume */
  const STORE_TONES_D = ['#c03820', '#c0780c', '#1a8a94', '#6e48c0', '#2e9a2a'];
  const STORE_AWN = ['#ff3d3d', '#3a9ef0', '#ffc01e', '#3db83a', '#d080ff'];
  /* Build one parcel mesh group: the shared toy crate + type dress + state layers. */
  function buildParcel(type) {
    const g = new THREE.Group();
    const d = PDIM[type], C = CRATE, k = crateGeom(type);
    const vmat = crateVertexMat(), vgeo = crateVGeo(type);
    const body = new THREE.Mesh(vgeo, vmat);
    body.scale.set(k.w, k.bodyH, k.d); body.position.y = k.bodyY;
    body.castShadow = true; body.receiveShadow = true;
    const lid = new THREE.Mesh(vgeo, vmat);
    lid.scale.set(k.lidW, C.lidH, k.lidD); lid.position.y = k.lidY;
    lid.castShadow = true; lid.receiveShadow = true;
    /* type reads from face colour + thicker lid — no inkHull soup */
    g.add(body, lid);
    g.userData.body = body; g.userData.lid = lid;
    /* thin lid seam only (reads at near-level camera without wrapping every face) */
    const seam = at(box(k.lidW + 1.2, 1.1, 0.6, seamMatOf()), 0, k.lidY - C.lidH / 2 + 0.4, k.lidFront + 0.3);
    g.add(seam); g.userData.seam = seam;
    /* beige tape: over the lid, down the lid front and onto the body front */
    const tapeM = crateMat(C.tape);
    g.add(at(box(C.tapeW, 0.8, k.lidD + 0.6, tapeM), 0, k.top + 0.35, 0));
    g.add(at(box(C.tapeW, C.lidH + 0.6, 0.8, tapeM), 0, k.lidY, k.lidFront + 0.35));
    g.add(at(box(C.tapeW, C.tapeDown, 0.8, tapeM), 0, k.lidY - C.lidH / 2 - C.tapeDown / 2, k.front + 0.35));
    /* rounded bumper caps on the lid corners (kept inside the lid height so stacks stay flush) */
    const bumpM = mat('#3a2a1c');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      g.add(piece(sphGeo, bumpM, 2.4, C.lidH * 0.46, 2.4, sx * (k.lidW / 2 - 0.8), k.lidY, sz * (k.lidD / 2 - 0.8)));
    }
    if (type === 'fragile') {
      const fragM = mat('#ff4d6d');
      for (const sx of [-1, 1]) {
        const strip = piece(boxGeo, fragM, 2.6, C.lidH * 0.95, 0.6, sx * (k.lidW / 2 - 4.5), k.lidY, k.lidFront + 0.5);
        strip.rotation.z = sx * Math.PI / 4; g.add(strip);
      }
    }
    if (type === 'explosive') {
      const capX = -k.w * 0.3, capZ = -k.lidD * 0.22;
      /* low detonator: stays inside DET_H above the lid so the crate stacked on top
       * (flush, 50 px higher) hides it instead of the fuse poking through it */
      g.add(piece(cylGeo, mat('#26201a'), 3.2, 0.8, 3.2, capX, k.top + 0.4, capZ));
      g.add(piece(cylGeo, mat('#e8544a'), 2.4, 0.7, 2.4, capX, k.top + 1.15, capZ));
      g.add(tube(capX + 1.2, k.top + 0.6, capZ, capX + 4.6, k.top + 0.6, capZ + 1.6, 0.5, mat('#d9b878')));
      g.add(at(ball(0.9, mat('#ffd447', 'e')), capX + 4.9, k.top + 0.6, capZ + 1.8));
    }
    /* "+N" label, bottom-left of the front */
    const label = at(plane(C.label.w, C.label.h, decalMat('label' + d.value, labelTexture(d.value))),
      k.labelX, k.labelY, k.front + 0.5);
    g.add(label); g.userData.label = label;
    if (type === 'standard' || type === 'fragile') {
      const mark = plane(17, 17, decalMat(type, handlingMark(type)));
      g.add(at(mark, k.w / 2 - 13, k.labelY + 2, k.front + 0.5));
    }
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
    const band = new THREE.Mesh(boxGeo, zebraMaterial(k));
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
    const ice = new THREE.Mesh(boxGeo, mat('#81e6ff', 't0.14'));
    ice.scale.set(k.lidW + 5, BOX_H + 5, k.lidD + 5);
    ice.renderOrder = 4;
    const glow = new THREE.Mesh(boxGeo, frostGlowMaterial());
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
    /* state changes (frozen/cracked/defused/insulated) are visibility toggles
     * in dress(), never a full rebuild; only a type change rebuilds */
    if (!slot.g || slot.type !== item.type) {
      freeSlot(slot);
      slot.g = buildParcel(item.type);
      slot.type = item.type;
      stackRoot.add(slot.g);
    }
    slot.key = stateKey(item);
    dress(slot.g, item);
  }

  /* One volume and one illustrated face, shared style for crates and birds. */
  function iceBlock(aspect) {
    const g = new THREE.Group();
    const blk = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({
      color: '#31dfff', transparent: true, opacity: 0.28, depthWrite: false,
    }));
    blk.renderOrder = 5;
    const face = plane(1, 1, new THREE.MeshBasicMaterial({
      map: frostTexture(aspect), transparent: true, depthWrite: false,
    }));
    face.position.z = 0.501;
    face.renderOrder = 6;
    g.add(blk, face);
    g.visible = false;
    g.userData = { blk, face };
    return g;
  }
  const clumpShells = [];
  function clumpShell(i) {
    if (!clumpShells[i]) {
      const g = iceBlock(2);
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
    renderer.shadowMap.autoUpdate = false; // refreshed every other frame in frame()

    scene = new THREE.Scene();
    // A two-stop sky: saturated overhead, sunlit haze on the horizon.
    scene.background = new THREE.DataTexture(new Uint8Array(8), 1, 2);
    scene.background.magFilter = THREE.LinearFilter;
    scene.fog = new THREE.Fog(0x8ec8ea, 1400, 5200);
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
    coneGeo = new THREE.ConeGeometry(1, 1, 12);
    rockGeo = new THREE.DodecahedronGeometry(1, 0);

    /* lights: balanced toy daylight so rounded props read sculpted, not black */
    hemi = new THREE.HemisphereLight(0xbfe0ff, 0x6a9a4e, 0.55);
    scene.add(hemi);
    dirLight = new THREE.DirectionalLight(0xfff4dc, 1.35);
    /* high noon angle — short hard stamps glued to prop feet */
    dirLight.position.set(140, 980, 110);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    const sc = dirLight.shadow.camera;
    /* tight ortho around playfield so BasicShadowMap texels land hard under stack/props */
    sc.left = -260; sc.right = 540; sc.top = 480; sc.bottom = -180; sc.near = 40; sc.far = 1800;
    dirLight.shadow.bias = -0.0016;
    dirLight.shadow.normalBias = 0.035;
    scene.add(dirLight); scene.add(dirLight.target);
    rim = new THREE.DirectionalLight(0x88b4ff, 0.32);
    rim.position.set(-180, 260, -420);
    scene.add(rim);

    buildWorld();
    buildRig();
    buildDrone();
    buildRival();
    buildCheckpoint();
    buildParticles();
    slopeG = new THREE.Group(); scene.add(slopeG);
    for (const o of [rigRoot, stackRoot, strapA, strapB, strapF, teleGood, telePerf, tickA, tickB, aimMarker, droneG, droneBeam, hazBird]) {
      if (o) { scene.remove(o); slopeG.add(o); }
    }
    ppScan();
    resize();
    return true;
  }

  /* ---------------------------- environment --------------------------- */
  /* street scale vs the bike (tyre r ~21 ≈ 0.32 m, so 1 m ≈ 66 units) */
  const PED_S = 3.6, CAR_S = 2.95, TRUCK_S = 3.15, POLE_S = 2.65;
  /* buildings: a storey is ~3 m; rows sit back so 2-4 floors leave sky above */
  const STOREY = 200, MID_Z = -1250, FAR_Z = -2100, FAR2_Z = -2800;

  /* ---------------------------- toy townsfolk ---------------------------
   * Shared chunky toy-person builder for the sidewalk crowd and the rival
   * crane crew. Forward is +x (like the rider), y up, origin between the
   * soles. Returns the pivots the animation code drives. */
  let bandGeo = null;
  function toyBandGeo() {
    if (!bandGeo) {
      bandGeo = new THREE.TorusGeometry(1, 0.14, 5, 14, Math.PI);
      bandGeo.rotateY(Math.PI / 2);
    }
    return bandGeo;
  }
  function toyRing(material, rx, rz, ry, x, y, z) {
    const m = new THREE.Mesh(torusGeo, material);
    m.rotation.x = Math.PI / 2;
    m.scale.set(rx, rz, ry);
    m.position.set(x || 0, y || 0, z || 0);
    return m;
  }

  /* ============================ NPC FACE FACTORY ========================
   * Independent procedural head/face generator for the toy townsfolk and the
   * rival crew. Frame matches toyPerson: forward +x, up +y, lateral z.
   *
   * The skull/jaw is one parametric surface (not overlapping spheres), with
   * cheekbone/chin/jowl sculpting and eye-socket hollows. Eyes, brows, nose,
   * lips, teeth, beard, wrinkles and freckles are separate generators. Every
   * face is deterministic from `seed` (or from the legacy config when no seed
   * is supplied). Geometry is cached per feature key and merged per material.
   *
   * Config (all optional, legacy toyPerson keys keep working):
   *   seed: "pedestrian-042"
   *   appearance: { age, gender, skinTone, faceShape, nose, eyes, eyebrows,
   *                 beard, beardColor, hairColor, eyeColor, lipColor, freckles }
   *   expression: { eyes: normal|wink|wide|sleepy, mouth: smile|grin|neutral|
   *                 frown|open, intensity: 0..1 }
   *   style: { exaggeration: 1, detail: low|medium|high }
   */
  const NPCFaceFactory = (() => {
    const HY = 4.5, CX = 0.15, EYE_X = 4.28, EYE_Y = HY + 0.55, EYE_Z = 1.48;
    const R = { x: 4.65, y: 5.0, z: 4.4 };
    const cache = new Map();

    function hashStr(s) {
      let h = 2166136261 >>> 0; s = String(s);
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    }
    function makeRng(seed) {
      let a = hashStr(seed) || 1;
      return () => {
        a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
    }
    function sstep(a, b, x) {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    }
    function gauss(x, c, w) { const t = (x - c) / w; return Math.exp(-0.5 * t * t); }
    function mixHex(a, b, k) {
      const c = new THREE.Color(a).lerp(new THREE.Color(b), k);
      return '#' + c.getHexString();
    }

    function curveGeo(points, radius, tubular, radial) {
      const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
      return new THREE.TubeGeometry(curve, tubular || 12, radius, radial || 5, false);
    }
    function mergeGeos(geos) {
      const flat = geos.map(g => g.index ? g.toNonIndexed() : g);
      let n = 0; for (const g of flat) n += g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      let o = 0;
      for (const g of flat) {
        pos.set(g.attributes.position.array, o * 3);
        if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
        if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count;
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      return out;
    }

    /* face silhouette presets: widths at jaw/cheek/chin, length, chin/jaw
     * forward projection and cheek fullness */
    const SHAPES = {
      round:   { jawW: 1.04, cheekW: 1.06, chinW: 0.97, lenY: 0.98, chinF: 0.04, jawF: 0.04, cheekF: 0.30, browRidge: 0.50, jowl: 0.80 },
      oval:    { jawW: 0.93, cheekW: 0.99, chinW: 0.88, lenY: 1.05, chinF: 0.16, jawF: 0.10, cheekF: 0.14, browRidge: 0.70, jowl: 0.70 },
      square:  { jawW: 1.12, cheekW: 1.02, chinW: 1.08, lenY: 1.00, chinF: 0.26, jawF: 0.30, cheekF: 0.10, browRidge: 1.05, jowl: 0.85 },
      long:    { jawW: 0.95, cheekW: 0.96, chinW: 0.90, lenY: 1.14, chinF: 0.24, jawF: 0.14, cheekF: 0.05, browRidge: 0.90, jowl: 0.70 },
      heart:   { jawW: 0.86, cheekW: 1.08, chinW: 0.80, lenY: 1.01, chinF: 0.30, jawF: 0.00, cheekF: 0.24, browRidge: 0.55, jowl: 0.60 },
      diamond: { jawW: 0.88, cheekW: 1.12, chinW: 0.86, lenY: 1.03, chinF: 0.24, jawF: 0.02, cheekF: 0.16, browRidge: 0.80, jowl: 0.65 },
      soft:    { jawW: 0.92, cheekW: 1.03, chinW: 0.86, lenY: 1.00, chinF: 0.16, jawF: 0.03, cheekF: 0.26, browRidge: 0.40, jowl: 0.55 },
    };
    const NOSES = {
      button:   { tipX: 0.58, tipY: 0.42, tipZ: 0.64, tipPosX: 4.62, tipPosY: -0.28, bridgeW: 0.44, bridgeH: 0.95, bridgeY: 0.55, nostrilZ: 0.44 },
      average:  { tipX: 0.70, tipY: 0.48, tipZ: 0.76, tipPosX: 4.72, tipPosY: -0.34, bridgeW: 0.50, bridgeH: 1.18, bridgeY: 0.48, nostrilZ: 0.54 },
      broad:    { tipX: 0.82, tipY: 0.46, tipZ: 0.90, tipPosX: 4.68, tipPosY: -0.32, bridgeW: 0.58, bridgeH: 1.12, bridgeY: 0.50, nostrilZ: 0.66 },
      long:     { tipX: 0.66, tipY: 0.52, tipZ: 0.72, tipPosX: 4.78, tipPosY: -0.46, bridgeW: 0.48, bridgeH: 1.40, bridgeY: 0.48, nostrilZ: 0.52 },
      upturned: { tipX: 0.66, tipY: 0.44, tipZ: 0.72, tipPosX: 4.74, tipPosY: -0.18, bridgeW: 0.44, bridgeH: 1.05, bridgeY: 0.58, nostrilZ: 0.54 },
      sharp:    { tipX: 0.54, tipY: 0.44, tipZ: 0.62, tipPosX: 4.78, tipPosY: -0.40, bridgeW: 0.42, bridgeH: 1.36, bridgeY: 0.50, nostrilZ: 0.42 },
    };
    const BROWS = {
      thick:  { r: 0.22, arch: 0.36, len: 0.82, tilt: 0.02 },
      thin:   { r: 0.13, arch: 0.28, len: 0.78, tilt: 0.00 },
      bushy:  { r: 0.29, arch: 0.32, len: 0.86, tilt: 0.03 },
      arched: { r: 0.18, arch: 0.46, len: 0.80, tilt: -0.02 },
      flat:   { r: 0.19, arch: 0.12, len: 0.84, tilt: 0.00 },
    };
    const MOUTHS = {
      smile:   { cornerY: -0.98, centerY: -1.34, width: 1.28, lipR: 0.135, xOff: 0.07, cavX: 0.34, cavY: 0.46, cavZ: 1.14, cavYPos: -1.24, teethX: 0.22, teethY: 0.23, teethZ: 0.92, teethYPos: -1.04 },
      grin:    { cornerY: -0.92, centerY: -1.48, width: 1.38, lipR: 0.150, xOff: 0.07, cavX: 0.38, cavY: 0.58, cavZ: 1.20, cavYPos: -1.26, teethX: 0.24, teethY: 0.29, teethZ: 0.98, teethYPos: -1.01 },
      neutral: { cornerY: -1.16, centerY: -1.20, width: 1.08, lipR: 0.125, xOff: 0.07, cavX: 0.20, cavY: 0.20, cavZ: 0.86, cavYPos: -1.20, teethX: 0.12, teethY: 0.10, teethZ: 0.58, teethYPos: -1.12 },
      frown:   { cornerY: -1.36, centerY: -1.10, width: 1.08, lipR: 0.125, xOff: 0.07, cavX: 0.20, cavY: 0.22, cavZ: 0.84, cavYPos: -1.22, teethX: 0, teethY: 0, teethZ: 0 },
      open:    { cornerY: -0.94, centerY: -1.52, width: 1.24, lipR: 0.150, xOff: 0.07, cavX: 0.40, cavY: 0.70, cavZ: 1.12, cavYPos: -1.30, teethX: 0.24, teethY: 0.26, teethZ: 0.92, teethYPos: -1.00 },
    };

    function resolve(C) {
      const A = C.appearance || {}, E = C.expression || {}, ST = C.style || {};
      const rnd = makeRng(C.seed !== undefined ? C.seed : JSON.stringify(C));
      const pick = a => a[Math.min(a.length - 1, Math.floor(rnd() * a.length))];
      const age = A.age != null ? +A.age : (C.age != null ? +C.age : Math.round(18 + rnd() * 30));
      const gender = A.gender || (C.beard ? 'male' : pick(['male', 'female', 'female', 'male']));
      const exag = ST.exaggeration != null ? +ST.exaggeration : 1;
      const detail = ST.detail || 'medium';
      let shapeName = A.faceShape || A.headShape;
      if (!shapeName) shapeName = pick(gender === 'female' ? ['oval', 'round', 'heart', 'soft', 'diamond'] : ['round', 'oval', 'square', 'long', 'diamond', 'heart']);
      const S = Object.assign({ faceShape: SHAPES[shapeName] ? shapeName : 'oval' }, SHAPES[shapeName] || SHAPES.oval);
      const jit = amp => (rnd() * 2 - 1) * amp * exag;
      S.jawW *= 1 + jit(0.025); S.cheekW *= 1 + jit(0.03); S.chinW *= 1 + jit(0.03); S.lenY *= 1 + jit(0.02);
      S.cheekF = Math.max(0, S.cheekF + jit(0.05));
      if (age < 14) { S.lenY *= 0.96; S.jawW *= 0.94; S.cheekW *= 1.04; S.cheekF += 0.14; S.chinW *= 0.93; }
      if (age > 50) { S.jowl = Math.min(1.5, S.jowl + (age - 50) / 55); S.ageJowl = Math.min(1.2, (age - 42) / 40) * S.jowl; }
      else S.ageJowl = 0;

      const noseName = A.nose || pick(['button', 'average', 'broad', 'long', 'upturned']);
      const noseBase = NOSES[noseName] || NOSES.average;
      const noseScale = exag * (0.92 + rnd() * 0.16);

      const browName = A.eyebrows || (age > 58 ? 'bushy' : gender === 'female' ? pick(['arched', 'thin', 'thick']) : pick(['thick', 'thick', 'bushy', 'flat']));
      const brow = Object.assign({}, BROWS[browName] || BROWS.thick);
      brow.r *= (0.9 + rnd() * 0.2) * (gender === 'female' && !A.eyebrows ? 0.86 : 1);
      brow.arch *= exag;

      const eyeName = A.eyes || pick(['expressive', 'expressive', 'wide', 'sleepy']);
      const eyeExpr = E.eyes || (eyeName === 'wink' ? 'wink' : 'normal');
      const eyeScale = (eyeName === 'wide' || eyeExpr === 'wide' ? 1.08 : eyeName === 'sleepy' ? 0.95 : 1) * (age < 14 ? 1.07 : 1) * (0.97 + rnd() * 0.06);
      const eyeHeight = (eyeName === 'sleepy' || eyeExpr === 'sleepy') ? 0.82 : (eyeExpr === 'wide' ? 1.06 : 1);

      const mouthName = E.mouth || A.mouth || pick(['smile', 'smile', 'grin', 'neutral']);
      const intensity = Math.max(0, Math.min(1, E.intensity != null ? +E.intensity : (0.65 + rnd() * 0.3)));
      const mouthBase = MOUTHS[mouthName] || MOUTHS.smile;
      const mouth = Object.assign({}, mouthBase);
      mouth.cornerY = -1.2 + (mouthBase.cornerY + 1.2) * intensity;
      mouth.centerY = -1.2 + (mouthBase.centerY + 1.2) * intensity;
      mouth.width = mouthBase.width * (0.94 + intensity * 0.1);
      mouth.cavY *= 0.75 + 0.25 * intensity;

      let beardType = null, beardHex = null;
      if (C.beard) { beardType = 'full'; beardHex = typeof C.beard === 'string' ? C.beard : null; }
      if (A.beard !== undefined) {
        if (A.beard === false || A.beard === null || A.beard === 'none') beardType = null;
        else beardType = A.beard === true ? 'full' : String(A.beard);
      }
      if (beardType) beardHex = (typeof C.beard === 'string' && C.beard) || A.beardColor || C.hair || A.hairColor || '#3a2414';

      return {
        age, gender, exag, detail, S, noseName, noseBase, noseScale, browName, brow,
        eyeName, eyeExpr, eyeScale, eyeHeight, mouthName, mouth, intensity,
        beardType, beardHex, hairHex: A.hairColor || C.hair || '#3a2414',
        freckles: A.freckles != null ? !!A.freckles : age < 16,
      };
    }

    function shapeKey(S) {
      return [S.faceShape, S.jawW, S.cheekW, S.chinW, S.lenY, S.chinF, S.jawF, S.cheekF, S.browRidge, S.ageJowl]
        .map(v => typeof v === 'number' ? v.toFixed(3) : v).join(',');
    }

    /* Parametric face surface: unit-sphere direction -> sculpted head point
     * (skull-local, y up, +x forward). Shapes jaw/cheek/chin widths, projects
     * chin/jaw forward, fills cheeks, hollows eye sockets and sags jowls. */
    function sculptVertex(ux, uy, uz, S) {
      const gJaw = gauss(uy, -0.50, 0.24), gCheek = gauss(uy, -0.10, 0.24), gChin = gauss(uy, -0.80, 0.16);
      const wf = 1 + (S.jawW - 1) * gJaw + (S.cheekW - 1) * gCheek + (S.chinW - 1) * gChin;
      let x = ux * R.x, y = uy * R.y * S.lenY, z = uz * R.z * wf;
      const front = sstep(-0.15, 0.75, ux);
      x += front * (S.chinF * 1.25 * gauss(uy, -0.72, 0.20) + S.jawF * 1.0 * gauss(uy, -0.38, 0.24));
      const cheekBump = S.cheekF * gauss(uy, -0.22, 0.20) * gauss(Math.abs(uz), 0.52, 0.24) * sstep(0.0, 0.6, ux);
      z += (uz >= 0 ? 1 : -1) * R.z * 0.35 * cheekBump;
      x += 0.45 * cheekBump;
      x += R.x * 0.035 * S.browRidge * gauss(uy, 0.30, 0.13) * gauss(uz, 0, 0.45) * sstep(0.2, 0.9, ux);
      const eyeD = Math.exp(-Math.pow((uy - 0.11) / 0.12, 2) - Math.pow((Math.abs(uz) - 0.33) / 0.14, 2)) * sstep(0.25, 0.9, ux);
      x -= 0.14 * eyeD;
      x += 0.10 * gauss(uy, -0.26, 0.13) * gauss(uz, 0, 0.36) * sstep(0.35, 0.95, ux);
      x += 0.25 * S.chinF * gauss(uy, -0.85, 0.12) * gauss(uz, 0, 0.28) * sstep(0.1, 0.8, ux);
      if (S.ageJowl > 0.01) {
        const jow = S.ageJowl * gauss(uy, -0.58, 0.17) * gauss(Math.abs(uz), 0.42, 0.24) * sstep(0.05, 0.65, ux);
        z += (uz >= 0 ? 1 : -1) * R.z * 0.22 * jow;
        y -= R.y * 0.16 * jow;
      }
      return [x + CX, y + HY, z];   // head-local (origin at the head group pivot)
    }

    function headGeo(S) {
      const key = 'H|' + shapeKey(S);
      let g = cache.get(key);
      if (g) return g;
      g = new THREE.SphereGeometry(1, 30, 22);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const p = sculptVertex(pos.getX(i), pos.getY(i), pos.getZ(i), S);
        pos.setXYZ(i, p[0], p[1], p[2]);
      }
      pos.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
      cache.set(key, g);
      return g;
    }

    /* front surface x (head-local) at height offset yOff from HY and lateral z:
     * approximates the sculpted face (shape widths + jaw/chin/cheek/muzzle
     * projection) so features sit on the surface instead of sinking in */
    function surfaceX(yOff, z, S) {
      const ry = R.y * S.lenY;
      const uy = Math.max(-0.98, Math.min(0.98, yOff / ry));
      const gJaw = gauss(uy, -0.50, 0.24), gCheek = gauss(uy, -0.10, 0.24), gChin = gauss(uy, -0.80, 0.16);
      const wf = 1 + (S.jawW - 1) * gJaw + (S.cheekW - 1) * gCheek + (S.chinW - 1) * gChin;
      const rz = R.z * wf;
      const uz = Math.max(-0.95, Math.min(0.95, z / rz));
      const q = 1 - uy * uy - uz * uz;
      const ux = q > 0 ? Math.sqrt(q) : 0.05;
      let dx = 0;
      const front = sstep(-0.15, 0.75, ux);
      dx += front * (S.chinF * 1.25 * gauss(uy, -0.72, 0.20) + S.jawF * 1.0 * gauss(uy, -0.38, 0.24));
      const cheekBump = S.cheekF * gauss(uy, -0.22, 0.20) * gauss(Math.abs(uz), 0.52, 0.24) * sstep(0.0, 0.6, ux);
      dx += 0.45 * cheekBump;
      dx += R.x * 0.035 * S.browRidge * gauss(uy, 0.30, 0.13) * gauss(uz, 0, 0.45) * sstep(0.2, 0.9, ux);
      const eyeD = Math.exp(-Math.pow((uy - 0.11) / 0.12, 2) - Math.pow((Math.abs(uz) - 0.33) / 0.14, 2)) * sstep(0.25, 0.9, ux);
      dx -= 0.14 * eyeD;
      dx += 0.10 * gauss(uy, -0.26, 0.13) * gauss(uz, 0, 0.36) * sstep(0.35, 0.95, ux);
      dx += 0.25 * S.chinF * gauss(uy, -0.85, 0.12) * gauss(uz, 0, 0.28) * sstep(0.1, 0.8, ux);
      return CX + ux * R.x + dx;
    }

    /* beard membership mask in unit-sphere space; 0 = no hair, 1 = full thickness */
    function beardMask(ux, uy, uz, type) {
      const side = Math.abs(uz);
      if (type === 'moustache') return 0;
      if (type === 'goatee') {
        const m = sstep(-0.38, -0.50, uy) * sstep(0.20, 0.36, ux) * sstep(0.52, 0.38, side);
        const cut = sstep(0.40, 0.48, ux) * sstep(0.40, 0.30, side) * sstep(-0.52, -0.42, uy) * sstep(-0.04, -0.14, uy);
        return Math.max(0, m * (1 - cut));
      }
      const topJaw = -0.30 + 0.26 * side * side;
      const mJaw = sstep(0.02, 0.16, topJaw - uy) * sstep(-0.42, -0.22, ux);
      const mSide = sstep(0.58, 0.70, side) * sstep(-0.18, -0.04, ux) * sstep(0.38, 0.26, uy) * sstep(-0.60, -0.46, uy);
      const mUnder = sstep(-0.52, -0.66, uy);
      const m = Math.max(mJaw, mSide, mUnder);
      const cut = sstep(0.34, 0.48, ux) * sstep(0.44, 0.30, side) * sstep(-0.56, -0.42, uy) * sstep(0.02, -0.14, uy);
      return m * (1 - 0.96 * cut);
    }

    /* volumetric beard: a filtered, normal-offset shell of the sculpted face
     * (edges taper to the skin), plus a curved moustache tube; skull-local */
    function beardGeo(S, type) {
      const key = 'B|' + type + '|' + shapeKey(S);
      let g = cache.get(key);
      if (g) return g;
      const parts = [];
      if (type !== 'moustache') {
        const src = new THREE.SphereGeometry(1, 52, 38);
        const pos = src.attributes.position, idx = src.index.array;
        const vmap = new Map(), out = [];
        const getV = (i) => {
          if (vmap.has(i)) return vmap.get(i);
          const ux = pos.getX(i), uy = pos.getY(i), uz = pos.getZ(i);
          const m = beardMask(ux, uy, uz, type);
          const sp = sculptVertex(ux, uy, uz, S);
          const lx = sp[0] - CX, ly = sp[1] - HY;
          const nx = lx / (R.x * R.x), ny = ly / (R.y * R.y), nz = sp[2] / (R.z * R.z);
          const nl = Math.hypot(nx, ny, nz) || 1;
          const baseT = type === 'goatee' ? 0.24 : 0.24 + 0.30 * gauss(uy, -0.68, 0.34);
          const th = 0.012 + m * baseT;
          const p = [sp[0] + nx / nl * th, sp[1] + ny / nl * th, sp[2] + nz / nl * th];
          vmap.set(i, p);
          return p;
        };
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t], b = idx[t + 1], c = idx[t + 2];
          const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
          const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
          const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
          const cl = Math.hypot(cx, cy, cz) || 1;
          if (beardMask(cx / cl, cy / cl, cz / cl, type) < 0.035) continue;
          out.push(...getV(a), ...getV(b), ...getV(c));
        }
        if (out.length) {
          const sh = new THREE.BufferGeometry();
          sh.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
          sh.computeVertexNormals();
          parts.push(sh);
        }
        src.dispose();
      }
      if (type === 'moustache' || type === 'full' || type === 'goatee') {
        const pts = [];
        const mw = type === 'moustache' ? 0.98 : 0.92;
        for (let k = 0; k < 5; k++) {
          const zr = (k / 4) * 2 - 1;
          const z = zr * mw;
          const yOff = -0.56 - 0.26 * Math.pow(Math.abs(zr), 1.6);
          pts.push([surfaceX(yOff, z, S) + 0.10, HY + yOff, z]);
        }
        parts.push(curveGeo(pts, 0.20, 12, 6));
      }
      g = parts.length === 1 ? parts[0] : mergeGeos(parts);
      g.computeBoundingSphere();
      cache.set(key, g);
      return g;
    }

    function build(C) {
      C = C || {};
      const spec = resolve(C);
      const A = C.appearance || {};
      const skinHex = A.skinTone || C.skin || '#f2b98c';
      const hairHex = spec.hairHex;
      const skin = mat(skinHex), hairM = mat(hairHex);
      const eyeWhite = mat('#fbf7ee'), irisM = mat(A.eyeColor || C.eyeColor || '#3b261b'), pupilM = mat('#181211');
      const mouthM = mat('#4a1c16'), teethM = mat('#fbf7ee');
      const lipM = mat(A.lipColor || C.lipColor || mixHex(skinHex, spec.gender === 'female' ? '#a84646' : '#6e3028', 0.52));
      const lineM = mat(mixHex(skinHex, '#5a2a20', 0.55));
      const nostrilM = mat(mixHex(skinHex, '#4a2418', 0.42));
      const freckleM = mat(mixHex(skinHex, '#8a4a2a', 0.38));
      const S = spec.S;
      const head = new THREE.Group();
      head.position.set(0, 22.4, 0);

      const skinGeos = [headGeo(S)];
      const browGeos = [], lidGeos = [], lineGeos = [], lipGeos = [], freckleGeos = [];

      /* ears */
      for (const side of [-1, 1]) head.add(piece(sphGeo, skin, 0.9, 1.35, 0.82, 0.0, HY - 0.1, side * 4.22));

      /* eyes, eyelids, curved brows and age eye-bags */
      for (const side of [-1, 1]) {
        const zEye = side * EYE_Z;
        const winking = spec.eyeExpr === 'wink' && side < 0;
        if (winking) {
          const pts = [];
          for (let k = 0; k < 5; k++) {
            const zr = (k / 4) * 2 - 1;
            const z = zEye + zr * EYE_Z * 0.55;
            const yOff = EYE_Y - HY - 0.04 - 0.22 * (1 - zr * zr);
            pts.push([surfaceX(yOff, z, S) + 0.10, HY + yOff, z]);
          }
          skinGeos.push(curveGeo(pts, 0.095, 10, 5));
        } else {
          const eg = new THREE.Group();
          eg.position.set(EYE_X, EYE_Y, zEye);
          const es = spec.eyeScale, eh = spec.eyeHeight;
          eg.add(piece(sphGeo, eyeWhite, 0.62 * es, 0.9 * es * eh, 0.74 * es, 0, 0, 0));
          eg.add(piece(sphGeo, irisM, 0.26 * es, 0.58 * es * eh, 0.44 * es, 0.5 * es, -0.02, 0));
          eg.add(piece(sphGeo, pupilM, 0.18 * es, 0.34 * es * eh, 0.26 * es, 0.64 * es, -0.02, 0));
          eg.add(piece(sphGeo, eyeWhite, 0.09, 0.12, 0.09, 0.72 * es, 0.26, -0.17));
          batchParts(eg, 2);
          head.add(eg);
          const lidDrop = spec.eyeExpr === 'sleepy' ? 0.12 : 0;
          const lidPts = [];
          for (let k = 0; k < 5; k++) {
            const zr = (k / 4) * 2 - 1;
            const ar = 1 - Math.abs(zr);
            lidPts.push([
              EYE_X + (0.2 + 0.3 * ar) * es,
              EYE_Y + (0.52 + 0.36 * ar) * es * eh - lidDrop,
              zEye + zr * 0.66 * es,
            ]);
          }
          lidGeos.push(curveGeo(lidPts, 0.105, 10, 5));
        }
        const bp = spec.brow;
        const bpPts = [];
        for (let k = 0; k < 5; k++) {
          const zr = (k / 4) * 2 - 1;
          const z = zEye + zr * bp.len;
          const yOff = 1.78 + bp.arch * (1 - Math.abs(zr)) + bp.tilt * zr;
          bpPts.push([surfaceX(yOff, z, S) + 0.06, HY + yOff, z]);
        }
        browGeos.push(curveGeo(bpPts, bp.r, 12, 6));
        if (spec.age >= 46 && spec.detail !== 'low') {
          const bagPts = [];
          for (let k = 0; k < 5; k++) {
            const zr = (k / 4) * 2 - 1;
            const z = zEye + zr * EYE_Z * 0.62;
            const yOff = EYE_Y - HY - 1.02 - 0.16 * (1 - zr * zr);
            bagPts.push([surfaceX(yOff, z, S) + 0.14, HY + yOff, z]);
          }
          lineGeos.push(curveGeo(bagPts, 0.065, 10, 5));
        }
        if (spec.age >= 56 && spec.detail !== 'low') {
          /* crow's-feet lines from the outer eye corner */
          for (const tilt of [-0.28, 0.0, 0.28]) {
            const z0 = zEye + side * 0.78;
            const y0 = EYE_Y + 0.1;
            const z1 = z0 + side * 0.5;
            const y1 = y0 + tilt;
            lineGeos.push(curveGeo([
              [surfaceX(y0 - HY, z0, S) + 0.12, y0, z0],
              [surfaceX((y0 + y1) / 2 - HY, (z0 + z1) / 2, S) + 0.14, (y0 + y1) / 2, (z0 + z1) / 2],
              [surfaceX(y1 - HY, z1, S) + 0.12, y1, z1],
            ], 0.05, 6, 4));
          }
        }
      }

      /* nose: bridge, rounded tip and nostril shadows */
      const N = spec.noseBase, ns = spec.noseScale;
      head.add(piece(sphGeo, skin, N.bridgeW * ns, N.bridgeH * ns, N.bridgeW * 1.12 * ns, 4.42, HY + N.bridgeY * ns, 0));
      head.add(piece(sphGeo, skin, N.tipX * ns, N.tipY * ns, N.tipZ * ns, N.tipPosX, HY + N.tipPosY * ns, 0));
      const nzf = Math.min(0.8, (N.nostrilZ / N.tipZ) * 0.78);
      const nposX = N.tipPosX + (N.tipX * ns) * Math.sqrt(Math.max(0.05, 1 - 0.12 - nzf * nzf)) - 0.04;
      const nposY = HY + (N.tipPosY - 0.35 * N.tipY) * ns;
      for (const side of [-1, 1]) head.add(piece(sphGeo, nostrilM, 0.17 * ns, 0.13 * ns, 0.22 * ns, nposX, nposY, side * nzf * N.tipZ * ns));

      /* mouth: dark cavity, upper teeth band and a curved lip line */
      const mp = spec.mouth;
      const xCav = surfaceX(mp.cavYPos, 0, S) - 0.10;
      head.add(piece(sphGeo, mouthM, mp.cavX, mp.cavY, mp.cavZ, xCav, HY + mp.cavYPos, 0));
      if (mp.teethX > 0) {
        const xTeeth = surfaceX(mp.teethYPos, 0, S) + 0.05;
        head.add(piece(sphGeo, teethM, mp.teethX, mp.teethY, mp.teethZ, xTeeth, HY + mp.teethYPos, 0));
      }
      const NL = 7;
      const lipPts = [];
      for (let k = 0; k < NL; k++) {
        const zr = (k / (NL - 1)) * 2 - 1;
        const z = zr * mp.width;
        const yOff = mp.cornerY + (mp.centerY - mp.cornerY) * Math.cos(zr * Math.PI * 0.5);
        lipPts.push([surfaceX(yOff, z, S) + mp.xOff, HY + yOff, z]);
      }
      lipGeos.push(curveGeo(lipPts, mp.lipR, 14, 6));

      /* smile lines for older faces */
      if (spec.age >= 42 && spec.detail !== 'low') {
        for (const side of [-1, 1]) {
          const pts = [];
          for (let k = 0; k < 4; k++) {
            const t = k / 3;
            const z = side * (0.72 + 0.62 * t);
            const yOff = -0.42 - 0.82 * t;
            pts.push([surfaceX(yOff, z, S) + 0.15, HY + yOff, z]);
          }
          lineGeos.push(curveGeo(pts, 0.07, 8, 5));
        }
      }

      /* freckles for younger faces */
      if (spec.freckles && spec.detail !== 'low') {
        const rf = makeRng(String(C.seed !== undefined ? C.seed : JSON.stringify(C)) + '|freckles');
        for (let i = 0; i < 8; i++) {
          const side = i % 2 ? 1 : -1;
          const yOff = -0.35 - rf() * 0.55;
          const z = side * (0.78 + rf() * 0.85);
          const r = 0.07 + rf() * 0.045;
          freckleGeos.push(piece(sphGeo, freckleM, r, r * 0.8, r, surfaceX(yOff, z, S) + 0.015, HY + yOff, z));
        }
        for (const f of freckleGeos) head.add(f);
      }

      /* merged materials */
      head.add(new THREE.Mesh(mergeGeos(skinGeos.concat(lidGeos)), skin));
      if (browGeos.length) head.add(new THREE.Mesh(mergeGeos(browGeos), hairM));
      if (lipGeos.length) head.add(new THREE.Mesh(mergeGeos(lipGeos), lipM));
      if (lineGeos.length) head.add(new THREE.Mesh(mergeGeos(lineGeos), lineM));
      if (spec.beardType) {
        const bg = beardGeo(S, spec.beardType);
        if (bg) head.add(new THREE.Mesh(bg, mat(spec.beardHex || hairHex)));
      }
      return { head, HY, eyeX: EYE_X, eyeY: EYE_Y, eyeZ: EYE_Z };
    }

    return { build, resolve, HY, eyeX: EYE_X, eyeY: EYE_Y, eyeZ: EYE_Z };
  })();

  function toyPerson(C) {
    C = C || {};
    const bw = C.broad ? 1.12 : 1;
    const root = new THREE.Group();
    const skin = mat(C.skin || '#f2b98c');
    const shirt = mat(C.shirt || '#4a6fd0');
    const pants = mat(C.pants || '#39445c');
    const shoeM = mat(C.shoes || '#2a2f3a');
    const soleM = mat(C.sole || '#e8ecf2');
    const hairM = mat(C.hair || '#3a2414');

    /* legs — pivot at the hips so they swing forward/back (rotation.z) */
    const legs = [];
    for (const sz of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(0, 11.0, sz * 2.65 * bw);
      const topM = C.skirt ? (C.leggings ? mat(C.leggings) : skin) : pants;
      if (C.shorts) {
        leg.add(piece(cylGeo, pants, 2.0 * bw, 3.9, 2.0, 0, -1.95, 0));
        leg.add(piece(cylGeo, skin, 1.55, 5.2, 1.55, 0, -6.2, 0));
      } else {
        leg.add(piece(cylGeo, topM, 2.0 * bw, 8.4, 2.0, 0, -4.3, 0));
      }
      leg.add(piece(sphGeo, C.shorts ? skin : topM, 2.1 * bw, 2.1, 2.1, 0, -0.3, 0));
      /* sneaker with a rounded toe + pale sole */
      leg.add(piece(boxGeo, shoeM, 5.2, 2.3, 3.4, 1.2, -8.9, 0));
      leg.add(piece(sphGeo, shoeM, 2.0, 1.75, 1.9, 3.25, -9.2, 0));
      leg.add(piece(boxGeo, soleM, 7.0, 0.85, 3.7, 1.05, -10.55, 0));
      legs.push(leg);
      root.add(leg);
    }

    /* torso — chunky rounded chest; optional skirt, belt, chest details */
    if (C.skirt) root.add(piece(coneGeo, mat(C.skirt), 5.9 * bw, 6.8, 5.2, 0, 12.0, 0));
    const torso = new THREE.Group(); root.add(torso);
    torso.add(piece(sphGeo, shirt, 4.95 * bw, 5.9, 4.45, 0, 16.5, 0));
    torso.add(piece(sphGeo, shirt, 4.7 * bw, 4.6, 4.25, 0, 12.8, 0));
    if (C.skirt) {
      torso.add(piece(cylGeo, mat(C.skirt), 4.85 * bw, 1.5, 4.35, 0, 11.9, 0));
    } else {
      torso.add(piece(cylGeo, mat(C.belt || '#2a2f3a'), 4.78 * bw, 1.45, 4.32, 0, 11.9, 0));
      if (C.beltBuckle) torso.add(piece(boxGeo, mat('#ffd447'), 1.2, 1.3, 1.3, 4.95, 11.9, 0));
    }
    if (C.collar) torso.add(toyRing(mat(C.collar), 2.35, 2.15, 1.6, 0.1, 22.0, 0));
    if (C.scarf) {
      torso.add(toyRing(mat(C.scarf), 2.55, 2.35, 2.6, 0.1, 22.0, 0));
      torso.add(piece(sphGeo, mat(C.scarf), 0.95, 3.4, 1.25, 3.9, 18.6, 1.9));
    }
    if (C.tie) {
      torso.add(piece(sphGeo, mat(C.tie), 0.42, 2.9, 0.8, 4.82, 18.5, 0));
      torso.add(piece(sphGeo, mat(C.tie), 0.95, 1.0, 1.1, 4.38, 21.2, 0));
    }
    if (C.buttons) {
      for (const by of [19.6, 17.9, 16.2]) torso.add(piece(sphGeo, mat(C.buttons), 0.5, 0.5, 0.5, 4.82, by, 0));
    }
    if (C.stripes) {
      const sm = mat(C.stripes);
      torso.add(piece(sphGeo, sm, 5.05 * bw, 1.15, 4.56, 0, 18.5, 0));
      torso.add(piece(sphGeo, sm, 5.05 * bw, 1.15, 4.56, 0, 15.2, 0));
    }
    if (C.apron) {
      const am = mat(C.apron);
      torso.add(piece(sphGeo, am, 0.85, 5.5, 3.7, 4.75, 15.6, 0));
      torso.add(piece(boxGeo, am, 0.35, 1.5, 2.1, 5.5, 14.4, 0));
      torso.add(toyRing(am, 2.25, 2.05, 0.7, 0.1, 22.35, 0));
    }
    if (C.daypack) {
      const bc = mat(C.bagColor || '#8a5a2e'), bc2 = mat(C.bagColor2 || '#6a4420');
      torso.add(piece(sphGeo, bc, 3.4, 4.6, 3.9, -4.7, 16.8, 0));
      torso.add(piece(sphGeo, bc2, 2.3, 2.3, 2.6, -6.2, 14.9, 0));
      torso.add(piece(sphGeo, bc2, 3.25, 1.4, 3.85, -4.55, 20.0, 0));
      for (const sz of [-1, 1]) torso.add(piece(boxGeo, bc2, 3.4, 0.8, 1.0, 0.6, 21.6, sz * 2.5));
    }
    if (C.acc === 'camera') {
      const cd = mat('#2a2f3a'), cs = mat('#9aa6b6');
      torso.add(piece(boxGeo, cd, 1.5, 2.5, 3.6, 4.9, 16.9, 0));
      const lens = piece(cylGeo, cs, 1.3, 1.3, 1.3, 5.55, 16.9, 0);
      lens.rotation.z = Math.PI / 2; torso.add(lens);
      torso.add(piece(sphGeo, mat('#8fd8ff'), 0.8, 0.8, 0.35, 6.3, 16.9, 0));
      torso.add(piece(boxGeo, mat('#ffd447'), 0.45, 0.55, 0.9, 5.25, 18.35, 0));
      for (const sz of [-1, 1]) torso.add(tube(4.5, 18.0, sz * 1.3, 1.8, 21.7, sz * 2.4, 0.22, cd));
    }

    /* arms — sleeve + forearm + hand, pivot at the shoulder */
    const arms = [];
    for (const sz of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(0.15, 20.1, sz * 4.1 * bw);
      arm.rotation.x = -sz * 0.14;
      const upperM = C.sleeveless ? skin : shirt;
      arm.add(piece(sphGeo, upperM, 1.95, 1.95, 1.95, 0, 0.1, 0));
      arm.add(piece(cylGeo, upperM, 1.72, 3.6, 1.72, 0, -1.9, 0));
      const foreM = C.longSleeve ? shirt : skin;
      arm.add(piece(cylGeo, foreM, 1.36, 4.0, 1.36, 0, -5.5, 0));
      arm.add(piece(sphGeo, skin, 1.62, 1.62, 1.62, 0, -7.6, 0));
      arm.userData.swing = sz;               // +1 camera side, -1 far side
      root.add(arm);
      arms.push(arm);
    }
    const nearArm = arms[1], farArm = arms[0];
    const fixArm = (arm, rz) => { arm.userData.swing = 0; arm.rotation.z = rz; };

    /* hand props */
    if (C.acc === 'briefcase') {
      nearArm.add(piece(boxGeo, mat('#7a4a2a'), 1.5, 4.2, 5.2, 0.6, -10.8, 0));
      nearArm.add(piece(boxGeo, mat('#5c3418'), 1.75, 0.55, 5.4, 0.6, -8.65, 0));
      nearArm.add(piece(boxGeo, mat('#ffd447'), 0.45, 0.75, 0.95, 1.36, -10.5, 0));
      nearArm.add(piece(boxGeo, mat('#2a2f3a'), 0.55, 1.15, 1.9, 0.6, -7.95, 0));
      fixArm(nearArm, 0.12);
    } else if (C.acc === 'tote') {
      const tm = mat(C.bagColor || '#e05548'), tm2 = mat(C.bagColor2 || '#b8403a');
      nearArm.add(piece(boxGeo, tm, 2.0, 4.4, 3.8, 0.8, -10.8, 0));
      nearArm.add(piece(sphGeo, tm, 1.0, 2.4, 1.95, 0.8, -8.7, 0));
      for (const sz of [-1, 1]) nearArm.add(piece(boxGeo, tm2, 0.4, 2.8, 0.4, 0.6, -7.95, sz * 1.15));
      if (C.toteExtra === 'flowers') {
        const gM = mat('#3f9e4a');
        for (const [fx, fz, fc] of [[1.25, -1.15, '#ff6fa8'], [1.45, 0.0, '#ffe14a'], [1.3, 1.15, '#ffffff']]) {
          nearArm.add(piece(cylGeo, gM, 0.22, 3.7, 0.22, fx, -7.45, fz));
          nearArm.add(piece(sphGeo, mat(fc), 0.95, 0.95, 0.95, fx, -5.35, fz));
        }
      } else if (C.toteExtra === 'baguette') {
        nearArm.add(piece(cylGeo, mat('#d9a45a'), 0.78, 4.8, 0.78, 1.35, -7.0, 0.55));
        nearArm.add(piece(sphGeo, mat('#8fbf4a'), 0.95, 1.8, 0.95, 1.35, -6.3, -0.8));
      } else if (C.toteExtra === 'parcel') {
        nearArm.add(piece(boxGeo, mat('#ffc568'), 1.5, 1.9, 2.0, 1.15, -7.2, 0));
        nearArm.add(piece(boxGeo, mat('#fff3d6'), 1.56, 0.4, 0.52, 1.15, -7.2, 0));
        nearArm.add(piece(boxGeo, mat('#fff3d6'), 0.52, 1.96, 0.4, 1.15, -7.2, 0));
      }
      fixArm(nearArm, 0.1);
    } else if (C.acc === 'cane') {
      const cm = mat('#7a4a2a');
      nearArm.add(piece(cylGeo, cm, 0.36, 11.4, 0.36, 0.95, -14.3, 0.35));
      nearArm.add(piece(boxGeo, cm, 1.6, 0.55, 0.55, 0.45, -8.45, 0.35));
      nearArm.add(piece(sphGeo, cm, 0.62, 0.62, 0.62, -0.28, -8.45, 0.35));
      fixArm(nearArm, 0.2);
    } else if (C.acc === 'bottle') {
      const bm = mat(C.bagColor || '#4fd0ff'), bm2 = mat(C.bagColor2 || '#f4f6fa');
      nearArm.add(piece(cylGeo, bm, 0.95, 3.2, 0.95, 0.4, -9.4, 0.2));
      nearArm.add(piece(cylGeo, bm2, 1.0, 0.65, 1.0, 0.4, -8.0, 0.2));
      nearArm.add(piece(cylGeo, bm2, 0.65, 0.8, 0.65, 0.4, -7.2, 0.2));
      fixArm(nearArm, 0.5);
    } else if (C.acc === 'icecream') {
      const cone = piece(coneGeo, mat('#d9a45a'), 1.15, 3.5, 1.15, 0.75, -6.6, 0.2);
      cone.rotation.z = Math.PI; nearArm.add(cone);
      nearArm.add(piece(sphGeo, mat('#ff8fb8'), 1.25, 1.25, 1.25, 0.75, -4.8, 0.2));
      nearArm.add(piece(sphGeo, mat('#fff3d6'), 1.05, 1.05, 1.05, 0.75, -3.65, 0.2));
      nearArm.add(piece(sphGeo, mat('#e05548'), 0.42, 0.42, 0.42, 0.75, -2.55, 0.2));
      fixArm(nearArm, 0.6);
    } else if (C.acc === 'clipboard') {
      nearArm.add(piece(boxGeo, mat('#8a5a2e'), 1.2, 3.8, 2.9, 0.85, -9.3, 0));
      nearArm.add(piece(boxGeo, mat('#f8f5ee'), 0.35, 3.0, 2.3, 1.5, -9.3, 0));
      nearArm.add(piece(boxGeo, mat('#9aa6b6'), 0.5, 0.7, 1.1, 1.55, -7.7, 0));
      fixArm(nearArm, 0.55);
    } else if (C.acc === 'wrench') {
      const wm = mat('#b8c0cc'), wm2 = mat('#6e7885');
      nearArm.add(piece(cylGeo, wm, 0.48, 5.0, 0.48, 0, -11.0, 0));
      nearArm.add(piece(boxGeo, wm, 1.7, 1.1, 0.85, 0, -13.6, 0));
      for (const sz of [-1, 1]) nearArm.add(piece(boxGeo, wm, 0.5, 1.5, 0.85, sz * 0.62, -14.7, 0));
      nearArm.add(piece(sphGeo, wm2, 0.55, 0.55, 0.55, 0, -9.1, 0));
      fixArm(nearArm, 1.2);
    } else if (C.acc === 'toolbox') {
      const tm = mat('#e05548'), tm2 = mat('#9aa6b6');
      nearArm.add(piece(boxGeo, tm, 1.9, 3.1, 4.6, 0.75, -10.5, 0));
      nearArm.add(piece(boxGeo, tm, 2.0, 0.55, 4.7, 0.75, -8.85, 0));
      nearArm.add(piece(sphGeo, tm2, 0.45, 1.0, 1.9, 0.75, -7.95, 0));
      nearArm.add(piece(boxGeo, mat('#ffd447'), 0.5, 0.7, 1.2, 1.72, -9.9, 0));
      fixArm(nearArm, 0.05);
    }

    /* balloon — held by the far hand, floats above the head (sways in frame) */
    let balloon = null;
    if (C.acc === 'balloon') {
      fixArm(farArm, 0.05);
      balloon = new THREE.Group();
      balloon.position.set(0.25, 12.6, -5.1);
      const bm = mat(C.bagColor || '#ff5a68');
      balloon.add(tube(0, 0, 0, -1.8, 25.2, 0.7, 0.2, mat('#f4f6fa')));
      balloon.add(piece(sphGeo, bm, 2.75, 3.2, 2.75, -1.95, 28.1, 0.8));
      balloon.add(piece(sphGeo, bm, 0.55, 0.75, 0.55, -1.9, 25.0, 0.75));
      balloon.add(piece(sphGeo, mat('#ffffff'), 0.55, 0.85, 0.55, -3.0, 29.1, 1.7));
      root.add(balloon);
    }

    /* dog on a leash — a little friend trotting beside the walker */
    if (C.acc === 'dog') {
      fixArm(nearArm, 0.18);
      const dg = new THREE.Group(); dg.position.set(5.0, 0, 4.2); root.add(dg);
      const fur = mat(C.dogColor || '#c9801f'), furD = mat(C.dogColor2 || '#8a5a2e'), pale = mat('#f4e7cf');
      dg.add(piece(sphGeo, fur, 4.2, 2.4, 2.4, 0, 4.4, 0));
      dg.add(piece(sphGeo, pale, 2.5, 2.0, 2.1, 1.1, 4.1, 0));
      dg.add(piece(sphGeo, fur, 2.1, 2.1, 2.0, 4.0, 6.4, 0));
      dg.add(piece(sphGeo, pale, 1.5, 1.15, 1.25, 5.5, 5.9, 0));
      dg.add(piece(sphGeo, mat('#2a1f1a'), 0.55, 0.5, 0.55, 6.85, 6.05, 0));
      for (const sz of [-1, 1]) {
        dg.add(piece(sphGeo, furD, 0.85, 1.9, 0.65, 3.45, 7.7, sz * 1.5));
        dg.add(piece(sphGeo, mat('#2a1f1a'), 0.34, 0.38, 0.34, 5.25, 6.95, sz * 1.0));
        dg.add(piece(sphGeo, furD, 0.95, 0.5, 0.95, -2.4, 0.45, sz * 1.4));
        dg.add(piece(sphGeo, furD, 0.95, 0.5, 0.95, 2.4, 0.45, sz * 1.4));
      }
      for (const lx of [-2.4, 2.4]) for (const sz of [-1, 1]) dg.add(piece(cylGeo, furD, 0.8, 2.6, 0.8, lx, 1.7, sz * 1.4));
      dg.add(tube(-4.0, 5.1, 0, -6.0, 7.6, 0, 0.5, fur));
      dg.add(piece(sphGeo, pale, 0.7, 0.7, 0.7, -6.1, 7.8, 0));
      dg.add(piece(sphGeo, mat('#e05548'), 1.2, 1.2, 1.1, 2.8, 6.0, 0));
      root.add(tube(0.4, 12.4, 5.1, 7.8, 6.7, 4.6, 0.22, mat('#5c3418')));
    }

    /* head — sculpted independently by the NPC face factory (skull/jaw,
     * eyes, brows, nose, lips, beard, age details); hair, hats and
     * accessories follow below on the same head group */
    const face = NPCFaceFactory.build(C);
    const head = face.head, HY = face.HY;
    root.add(head);

    /* hair styles */
    const hs = C.hairStyle || 'short';
    const HAT = C.hat || null;
    const hsUse = HAT === 'hard' ? 'bald' : hs;   // hard hats hide the crown hair
    if (hsUse !== 'bald' && hsUse !== 'afro') {
      head.add(piece(sphGeo, hairM, 4.8, 4.35, 4.85, -0.85, HY + 2.05, 0));
    }
    if (hsUse === 'short') {
      head.add(piece(sphGeo, hairM, 2.15, 1.25, 3.9, 2.9, HY + 3.55, 0));
      head.add(piece(sphGeo, hairM, 1.6, 1.0, 1.5, 3.2, HY + 4.25, 0.7));
      for (const sz of [-1, 1]) head.add(piece(sphGeo, hairM, 0.55, 1.45, 0.7, 0.65, HY + 0.35, sz * 4.35));
    } else if (hsUse === 'long') {
      head.add(piece(sphGeo, hairM, 2.15, 1.25, 3.9, 2.9, HY + 3.55, 0));
      head.add(piece(sphGeo, hairM, 3.4, 5.4, 4.35, -3.3, HY - 0.4, 0));
      for (const sz of [-1, 1]) head.add(piece(sphGeo, hairM, 1.3, 4.1, 1.2, 0.55, HY - 1.0, sz * 4.3));
    } else if (hsUse === 'bun') {
      head.add(piece(sphGeo, hairM, 2.15, 1.25, 3.9, 2.9, HY + 3.55, 0));
      head.add(piece(sphGeo, hairM, 2.45, 2.45, 2.45, -4.6, HY + 3.35, 0));
      head.add(piece(sphGeo, hairM, 1.35, 1.0, 1.45, -4.2, HY + 4.75, 0));
    } else if (hsUse === 'afro') {
      head.add(piece(sphGeo, hairM, 5.3, 4.7, 5.2, -0.7, HY + 2.45, 0));
      for (const [ax, ay, az, r] of [[-1.4, HY + 5.5, 0, 2.1], [-4.3, HY + 3.9, 2.7, 2.0], [-4.3, HY + 3.9, -2.7, 2.0], [-0.9, HY + 4.4, 4.3, 1.8], [-0.9, HY + 4.4, -4.3, 1.8], [1.6, HY + 4.8, 0, 1.6]])
        head.add(piece(sphGeo, hairM, r, r, r, ax, ay, az));
      for (const sz of [-1, 1]) head.add(piece(sphGeo, hairM, 0.6, 1.4, 0.7, 0.65, HY + 0.35, sz * 4.35));
    } else if (hsUse === 'bald') {
      for (const sz of [-1, 1]) head.add(piece(sphGeo, hairM, 0.6, 1.25, 0.7, 0.0, HY + 0.35, sz * 4.35));
    } else if (hsUse === 'pigtails') {
      head.add(piece(sphGeo, hairM, 2.15, 1.25, 3.9, 2.9, HY + 3.55, 0));
      for (const sz of [-1, 1]) {
        head.add(piece(sphGeo, hairM, 1.75, 2.3, 1.75, 0.4, HY - 1.4, sz * 5.05));
        head.add(piece(sphGeo, mat(C.hatColor || '#ffe14a'), 0.65, 0.65, 0.65, 0.4, HY - 0.15, sz * 4.75));
      }
    }
    if (C.headband) head.add(piece(sphGeo, mat(C.headband), 4.55, 0.95, 4.45, 0.15, HY + 2.35, 0));

    /* hats */
    if (HAT === 'cap') {
      const hm = mat(C.hatColor || '#e05548'), hm2 = mat(C.hatColor2 || '#b8403a');
      head.add(piece(sphGeo, hm, 5.15, 3.7, 5.0, -0.25, HY + 3.05, 0));
      head.add(piece(sphGeo, hm2, C.hatBack ? 2.6 : 3.5, 0.62, C.hatBack ? 4.0 : 4.2,
        C.hatBack ? -5.0 : 4.15, HY + 2.7, 0));
      head.add(piece(sphGeo, hm2, 0.75, 0.55, 0.75, -0.25, HY + 6.75, 0));
    } else if (HAT === 'beanie') {
      const hm = mat(C.hatColor || '#c9a0f5'), hm2 = mat(C.hatColor2 || '#e6d8ff');
      head.add(piece(sphGeo, hm, 5.15, 3.1, 5.0, -0.2, 8.9, 0));
      head.add(piece(cylGeo, hm2, 4.75, 1.35, 4.6, -0.15, 7.85, 0));
      head.add(piece(sphGeo, hm2, 1.5, 1.5, 1.5, -0.15, 11.9, 0));
    } else if (HAT === 'chef') {
      const w = mat('#f8f5ee'), wd = mat('#e6e1d6');
      head.add(piece(cylGeo, wd, 3.05, 1.0, 3.05, 0, 7.95, 0));
      head.add(piece(cylGeo, w, 2.8, 2.8, 2.8, 0, 9.9, 0));
      head.add(piece(sphGeo, w, 3.8, 2.3, 3.8, 0, 11.55, 0));
      head.add(piece(sphGeo, w, 2.1, 1.6, 2.1, -2.1, 11.2, 1.1));
      head.add(piece(sphGeo, w, 1.9, 1.5, 1.9, 1.6, 11.3, -1.0));
    } else if (HAT === 'straw') {
      const st = mat(C.hatColor || '#e8c26a'), st2 = mat(C.hatColor2 || '#c8402e');
      head.add(piece(cylGeo, st, 7.2, 0.55, 7.2, 0.15, 7.65, 0));
      head.add(piece(cylGeo, st, 3.35, 2.4, 3.35, 0.15, 8.9, 0));
      head.add(piece(cylGeo, st2, 3.5, 0.65, 3.5, 0.15, 8.05, 0));
      head.add(piece(sphGeo, st, 3.35, 0.9, 3.35, 0.15, 10.15, 0));
    } else if (HAT === 'hard') {
      const hm = mat(C.hatColor || '#ffd447'), hm2 = mat(C.hatColor2 || '#e0a820');
      head.add(piece(sphGeo, hm, 5.25, 3.2, 5.1, 0.1, 8.5, 0));
      head.add(piece(cylGeo, hm, 5.55, 0.75, 5.35, 0.1, 7.35, 0));
      head.add(piece(sphGeo, hm2, 0.9, 0.55, 4.2, 0.1, 11.4, 0));
    }

    /* face accessories */
    if (C.glasses) {
      const gm = mat(C.glasses === true ? '#2a2f3a' : C.glasses);
      for (const sz of [-1, 1]) {
        const rim = new THREE.Mesh(torusGeo, gm);
        rim.rotation.y = Math.PI / 2;
        rim.scale.set(1.04, 1.20, 0.58);
        rim.position.set(face.eyeX + 0.8, face.eyeY, sz * face.eyeZ);
        head.add(rim);
      }
      head.add(piece(boxGeo, gm, 0.28, 0.24, 1.0, face.eyeX + 0.86, face.eyeY + 0.1, 0));
    }
    if (C.acc === 'headphones') {
      const hp = mat(C.hpColor || '#e05548'), hpd = mat('#2a2f3a');
      const band = new THREE.Mesh(toyBandGeo(), hpd);
      band.scale.set(2.4, 6.8, 5.0); band.position.set(0.05, 4.4, 0); head.add(band);
      for (const sz of [-1, 1]) {
        head.add(piece(sphGeo, hp, 1.35, 1.8, 1.1, 0.05, 4.4, sz * 4.95));
        head.add(piece(sphGeo, hpd, 0.9, 1.25, 0.45, 0.05, 4.4, sz * 5.75));
      }
    }

    if (C.wave) { nearArm.userData.swing = 0; nearArm.rotation.z = 3.5; nearArm.rotation.x = 0.15; }
    root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    batchParts(head, 2);
    batchParts(torso, 2);
    for (const leg of legs) batchParts(leg, 2);
    for (const arm of arms) batchParts(arm, 2);
    return { root, head, torso, legs, arms, balloon, waveArm: C.wave ? nearArm : null };
  }

  function buildWorld() {
    worldG = new THREE.Group(); scene.add(worldG);
    cityG = new THREE.Group(); worldG.add(cityG);
    bldG = new THREE.Group(); cityG.add(bldG);
    roadG = new THREE.Group(); worldG.add(roadG);
    skyG = new THREE.Group(); scene.add(skyG);
    cloudG = new THREE.Group(); scene.add(cloudG);
    seaG = new THREE.Group(); scene.add(seaG);
    spaceG = new THREE.Group(); scene.add(spaceG);

    /* G8: candy lane board — parallel bands with hard value/hue steps
     * far grass | dirt strip | sidewalk | asphalt | sidewalk | grass | hedge bed */
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(14000, 11000, 350, 1), mat('#4fd63a')); // 40-unit grid like the road
    carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, -1.5, 0);
    carpet.receiveShadow = true; cityG.add(carpet);
    const putLane = (w, d, hex, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, Math.round(w / 40), 1), mat(hex)); // the road's 40-unit grid: layers bend together
      m.rotation.x = -Math.PI / 2; m.position.set(0, y, z);
      m.receiveShadow = true; cityG.add(m); return m;
    };
    putLane(9040, 2400, '#45c832', -0.5, -1100);   /* far deep grass */
    putLane(9040, 260, '#4fd63a', -0.25, -992);    /* far grass lane */
    putLane(9040, 120, '#d4a05a', 0.0, -802);      /* dirt/sand strip (2nd content) */
    putLane(9040, 180, '#50c889', -0.1, 235);
    putLane(9040, 130, '#2e9e2a', -0.05, 325);     /* hedge-bed strip */
    putLane(9040, 500, '#3eb583', -0.2, 620);

    /* z layout: rig lane 0 | rival -560 | same-way -290 | oncoming -420 |
     * parked -530 | far curb -598 | far walk (peds, lamps) | dirt (trees, poles).
     * Everything tall lives behind the rig so the stack always reads. */
    const road = new THREE.Mesh(new THREE.PlaneGeometry(5200, 723, 130, 1), roadMaterial());
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.1, -236.5);
    road.receiveShadow = true; roadG.add(road);
    roadG.userData.road = road;
    /* curbs + paved sidewalks both sides — far walk wide enough for peds + lamps */
    for (const [cz, walkW] of [[-598, 140], [130, 96]]) {
      const curb = new THREE.Mesh(longBoxGeo(), mat('#d9c9a4'));
      curb.scale.set(5200, 5, 8); curb.position.set(0, 2.5, cz);
      roadG.add(curb);
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(5200, walkW, 130, 1), walkMaterial());
      walk.rotation.x = -Math.PI / 2; walk.position.set(0, 0.2, cz + Math.sign(cz) * (walkW / 2 + 4));
      walk.receiveShadow = true; roadG.add(walk);
    }
    /* continuous edge lines only — tyre-wear strips stripped (silhouette hierarchy) */
    for (const sz of [-582, 114]) {
      const edge = new THREE.Mesh(longBoxGeo(), mat(EDGE_LINE, 't0.85')); edge.userData.edgeLine = true;
      edge.scale.set(5200, 1.4, 4); edge.position.set(0, 0.45, sz); roadG.add(edge);
    }
    /* potholes (loop P3): a dark dish in the rig lane with a broken rim; a
     * big one is wider and has a traffic cone on its far edge. A small pool
     * is reused: the next 4 holes of the leg and up to 3 just passed. */
    {
      const discGeo = new THREE.CylinderGeometry(1, 1, 1, 20);
      const rimM = mat('#d6ccb6'), pitM = mat('#2b2622'), deepM = mat('#15110e'); // light broken rim: reads on the asphalt
      const coneM = mat('#ff7a2a'), bandM = mat('#ffffff');
      const coneGeo = new THREE.ConeGeometry(1, 1, 14);
      for (let i = 0; i < 7; i++) {
        const g = new THREE.Group();
        /* drawn above the zebra stripes (box tops at y 1.55) so a crossing never covers a hole */
        const rim = new THREE.Mesh(discGeo, rimM); rim.scale.set(20, 0.4, 25); rim.position.y = 1.8; g.add(rim);
        const pit = new THREE.Mesh(discGeo, pitM); pit.scale.set(15.5, 0.4, 20); pit.position.y = 2.05; g.add(pit);
        const deep = new THREE.Mesh(discGeo, deepM); deep.scale.set(9.5, 0.4, 12.5); deep.position.set(1.5, 2.3, -1); g.add(deep);
        for (let k = 0; k < 5; k++) { // asphalt chips around the rim
          const c = new THREE.Mesh(boxGeo, rimM), ang = k * 1.31 + 0.4;
          c.scale.set(4.2, 1.2, 3.2); c.rotation.y = ang;
          c.position.set(Math.cos(ang) * 22, 2.1, Math.sin(ang) * 27); g.add(c);
        }
        const cone = new THREE.Group();
        const cb = new THREE.Mesh(coneGeo, coneM); cb.scale.set(5.5, 18, 5.5); cb.position.y = 9; cone.add(cb);
        const band = new THREE.Mesh(cylGeo, bandM); band.scale.set(3.6, 3, 3.6); band.position.y = 10.5; cone.add(band);
        const foot = new THREE.Mesh(boxGeo, coneM); foot.scale.set(11, 1.6, 11); foot.position.y = 0.8; cone.add(foot);
        cone.position.set(4, 0, -30); g.add(cone);
        g.userData.cone = cone;
        g.visible = false; roadG.add(g); holePool.push(g);
      }
    }
    /* centre dashes + zebra crossings (instanced, scroll with the road) */
    dashesInst = new THREE.InstancedMesh(boxGeo, mat('#f4f6fa'), 30);
    dashesInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    roadG.add(dashesInst);
    crossInst = new THREE.InstancedMesh(boxGeo, mat('#8994a4'), 24);
    crossInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    roadG.add(crossInst);

    /* streetlights on the far walk, arm reaching over the road */
    worldG.userData.lamps = [];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      g.add(tube(0, 0, 0, 0, 86, 0, 2.4, mat('#3f4650')));
      g.add(tube(0, 86, 0, -24, 94, 0, 2.0, mat('#3f4650')));
      const head = new THREE.Mesh(boxGeo, mat('#39404c')); head.scale.set(14, 4, 7); at(head, -30, 91, 0); g.add(head);
      const bulb = new THREE.Mesh(boxGeo, mat('#ffe9a3', 'e')); bulb.scale.set(11, 2.2, 5); at(bulb, -30, 88.5, 0); g.add(bulb);
      const base = new THREE.Mesh(boxGeo, mat('#565e6a')); base.scale.set(9, 6, 9); at(base, 0, 3, 0); g.add(base);
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      g.scale.setScalar(3.6); g.rotation.y = Math.PI / 2;
      g.position.z = -615; cityG.add(g);
      worldG.userData.lamps.push(g);
    }
    /* street props: Crossy density — hard cube stamps packed on candy lanes */
    worldG.userData.props = [];
    /* 0 hedge, 1 hydrant, 2 tree, 3 bench, 4 bin, 5 rock, 6 cone */
    /* per kind: bike-true scale + lane z pools; the camera side only gets low
     * kinds, each set back far enough (z >= height / 0.28) to stay under the
     * lowest camera's sightline to the wheels */
    const PROP_S = [2.4, 2.0, 5.5, 2.6, 2.6, 2.5, 2.2];
    const NEAR_Z = { 0: [235, 260, 285], 1: [205], 5: [175, 240], 6: [190, 225] };
    const FAR_Z = { 0: [-775], 1: [-625], 2: [-805, -835], 3: [-720], 4: [-625], 5: [-795] };
    const NEAR_K = [0, 5, 6, 0, 1, 5, 0, 6], FAR_K = [2, 4, 3, 0, 2, 5, 1, 2];
    const propKinds = [];
    const propZs = [];
    for (let i = 0; i < 48; i++) {
      const near = i % 2 === 0, j = i >> 1;
      const k = (near ? NEAR_K : FAR_K)[j % 8];
      const pool = (near ? NEAR_Z : FAR_Z)[k];
      propKinds.push(k);
      propZs.push(pool[j % pool.length]);
    }
    const trunkGeo = new THREE.CylinderGeometry(0.7, 1, 1, 8);
    for (let i = 0; i < propKinds.length; i++) {
      const g = new THREE.Group(); const k = propKinds[i];
      if (k === 0) {
        g.add(piece(sphGeo, mat('#3db83a'), 11, 9, 9, -4, 9, 0));
        g.add(piece(sphGeo, mat('#48bf3c'), 9, 8, 8, 6, 8, 2));
        g.add(piece(sphGeo, mat('#5fd04a'), 8, 7.5, 7.5, 0, 16, -1));
        g.add(piece(sphGeo, mat('#ff6fa8'), 1.6, 1.6, 1.6, -6, 15, 7));
        g.add(piece(sphGeo, mat('#ffe14a'), 1.6, 1.6, 1.6, 5, 13, 8));
        g.add(piece(sphGeo, mat('#ffffff'), 1.5, 1.5, 1.5, 1, 20, 5));
      } else if (k === 1) {
        const red = mat('#ff3d3d'), redD = mat('#d42a2a'), steel = mat('#e8ecf2');
        g.add(piece(cylGeo, redD, 8, 3, 8, 0, 1.5, 0));
        g.add(piece(cylGeo, red, 5.5, 16, 5.5, 0, 11, 0));
        g.add(piece(cylGeo, redD, 6.6, 2, 6.6, 0, 18.5, 0));
        g.add(piece(sphGeo, red, 5.6, 4.4, 5.6, 0, 19.5, 0));
        g.add(piece(cylGeo, steel, 1.8, 3, 1.8, 0, 24.5, 0));
        for (const sz of [-1, 1]) {
          const noz = piece(cylGeo, steel, 2.2, 4, 2.2, 0, 12, sz * 6.5);
          noz.rotation.x = Math.PI / 2; g.add(noz);
        }
        const front = piece(cylGeo, steel, 2.8, 3, 2.8, 6.5, 12, 0);
        front.rotation.z = Math.PI / 2; g.add(front);
      } else if (k === 2) {
        g.add(piece(trunkGeo, mat('#8a5520'), 4.2, 26, 4.2, 0, 13, 0));
        g.add(piece(sphGeo, mat('#2fa838'), 14, 12, 14, 0, 32, 0));
        g.add(piece(sphGeo, mat('#3db83a'), 10, 9, 10, -8, 38, 4));
        g.add(piece(sphGeo, mat('#55c442'), 10, 9, 10, 7, 40, -3));
        g.add(piece(sphGeo, mat('#6ad452'), 8, 8, 8, 0, 47, 1));
      } else if (k === 3) {
        const iron = mat('#2f343c'), wood = mat('#d4893a'), woodD = mat('#b86f28');
        for (const lx of [-12, 12]) {
          g.add(piece(boxGeo, iron, 2.4, 11, 10, lx, 5.5, 0));
          g.add(piece(boxGeo, iron, 2.4, 13, 2.4, lx, 15, -5));
        }
        for (let s = 0; s < 3; s++) g.add(piece(boxGeo, s % 2 ? woodD : wood, 30, 1.8, 3.4, 0, 11.5, -3.8 + s * 3.8));
        for (let s = 0; s < 2; s++) g.add(piece(boxGeo, s % 2 ? woodD : wood, 30, 3.2, 1.6, 0, 16 + s * 4.6, -6));
      } else if (k === 4) {
        g.add(piece(cylGeo, mat('#2f9e6a'), 8, 18, 8, 0, 9, 0));
        g.add(piece(cylGeo, mat('#1f7a50'), 8.4, 2.2, 8.4, 0, 12, 0));
        g.add(piece(cylGeo, mat('#1f7a50'), 9, 2, 9, 0, 19, 0));
        g.add(piece(sphGeo, mat('#2a8a5c'), 8.6, 3.6, 8.6, 0, 20, 0));
        g.add(piece(boxGeo, mat('#10261a'), 7, 1.2, 2, 0, 22.6, 4));
      } else if (k === 6) {
        g.add(piece(boxGeo, mat('#ff6a18'), 14, 2, 14, 0, 1, 0));
        g.add(piece(coneGeo, mat('#ff6a18'), 5.6, 20, 5.6, 0, 12, 0));
        const collar = piece(torusGeo, mat('#ffffff'), 3.4, 3.4, 6, 0, 12, 0);
        collar.rotation.x = Math.PI / 2; g.add(collar);
      } else {
        g.add(piece(rockGeo, mat('#8a909a'), 8, 6, 7, 0, 5, 0));
        g.add(piece(rockGeo, mat('#6e747e'), 5, 4.5, 5, 6, 9, 3));
        g.add(piece(rockGeo, mat('#a0a6b0'), 3.6, 3, 3.6, -7, 2.6, 4));
      }
      g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      batchParts(g);
      const s = PROP_S[k];
      g.scale.set(k === 3 ? s * 1.42 : s, s, s);
      g.position.z = propZs[i];
      cityG.add(g);
      worldG.userData.props.push(g);
    }
    /* G8 second strip: hedge row + short billboard cubes on dirt + hedge bed */
    worldG.userData.nearStrip = [];
    for (let i = 0; i < 20; i++) {
      const g = new THREE.Group();
      if (i % 5 === 0) {
        const body = new THREE.Mesh(boxGeo, mat(STORE_TONES_D[i % 5]));
        body.scale.set(24 + (i % 3) * 5, 18 + (i % 2) * 5, 8); body.position.y = body.scale.y / 2;
        body.castShadow = true; g.add(body);
        const face = new THREE.Mesh(boxGeo, mat(STORE_TONES[i % 5]));
        face.scale.set(body.scale.x - 3, body.scale.y - 5, 1.4); at(face, 0, body.scale.y / 2 + 0.4, 4.5); g.add(face);
      } else if (i % 5 === 1) {
        g.add(piece(rockGeo, mat('#9aa0aa'), 9, 6, 8, 0, 5, 0));
        g.add(piece(rockGeo, mat('#7a808a'), 5.5, 5, 5.5, -6, 9, 2));
      } else if (i % 5 === 2) {
        g.add(piece(boxGeo, mat('#ff6a18'), 12, 2, 12, 0, 1, 0));
        g.add(piece(coneGeo, mat('#ff6a18'), 4.8, 17, 4.8, 0, 10.5, 0));
        const collar = piece(torusGeo, mat('#ffffff'), 2.9, 2.9, 5, 0, 10.5, 0);
        collar.rotation.x = Math.PI / 2; g.add(collar);
      } else {
        g.add(piece(sphGeo, mat('#3db83a'), 12, 10, 10, -5, 10, 0));
        g.add(piece(sphGeo, mat('#48bf3c'), 10, 9, 9, 7, 9, 1));
        g.add(piece(sphGeo, mat('#5fd04a'), 9, 8, 8, 1, 18, -1));
      }
      g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      batchParts(g);
      g.scale.setScalar(2.4);
      g.position.z = (i % 2 === 0) ? 262 + (i % 4) * 10 : -780 - (i % 4) * 10;
      cityG.add(g);
      worldG.userData.nearStrip.push(g);
    }
    /* pedestrians: a lively toy crowd (see toyPerson) — varied faces, outfits,
     * hats and props, walking the far sidewalk with a bounce and a wave */
    worldG.userData.peds = [];
    const PED_DEFS = [
      /* 0 commuter: navy suit, red tie, glasses, briefcase */
      { seed: 'ped-commuter', appearance: { age: 38, gender: 'male', faceShape: 'square', nose: 'average', eyes: 'expressive', eyebrows: 'thick' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.75 }, skin: '#f2b98c', hair: '#2a1c12', hairStyle: 'short', shirt: '#3b4b6e', pants: '#2c3650', shoes: '#221a16', sole: '#d8dce4', longSleeve: true, collar: '#f4f1e8', tie: '#e05548', acc: 'briefcase', glasses: '#2a2f3a', beard: '#2a1c12' },
      /* 1 baker: chef hat, apron, baguette tote */
      { seed: 'ped-baker', appearance: { age: 47, gender: 'male', faceShape: 'round', nose: 'broad', eyes: 'expressive', eyebrows: 'bushy' }, expression: { eyes: 'normal', mouth: 'grin', intensity: 0.9 }, skin: '#e2a678', hair: '#6a3a1a', hairStyle: 'short', shirt: '#f4ede0', pants: '#3a4356', shoes: '#6a4420', sole: '#f4f1e8', hat: 'chef', apron: '#e8dcc4', acc: 'tote', bagColor: '#c9a26a', bagColor2: '#8a5a2e', toteExtra: 'baguette', beard: '#6a3a1a' },
      /* 2 kid: backwards cap, balloon, waves at the camera */
      { seed: 'ped-kid', appearance: { age: 10, gender: 'male', faceShape: 'round', nose: 'button', eyes: 'wide', eyebrows: 'thin' }, expression: { eyes: 'normal', mouth: 'grin', intensity: 0.9 }, skin: '#c9865a', hair: '#2a1c12', hairStyle: 'short', shirt: '#f0a63c', pants: '#3a5fae', shoes: '#e05548', sole: '#f4f1e8', shorts: true, hat: 'cap', hatColor: '#e05548', hatColor2: '#b03a34', hatBack: true, acc: 'balloon', bagColor: '#ff5a68', scale: 0.78, wave: true },
      /* 3 gardener: straw hat, apron, flower tote */
      { seed: 'ped-gardener', appearance: { age: 54, gender: 'male', faceShape: 'oval', nose: 'broad', eyes: 'expressive', eyebrows: 'bushy' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.7 }, skin: '#8d5a3c', hair: '#1f1610', hairStyle: 'short', shirt: '#54b86a', pants: '#6a5a3a', shoes: '#3f6e3a', sole: '#e8dcc4', hat: 'straw', hatColor: '#e8c26a', hatColor2: '#c8402e', apron: '#3f8e4c', acc: 'tote', bagColor: '#b8783e', bagColor2: '#7a4a2a', toteExtra: 'flowers', beard: '#1f1610' },
      /* 4 hipster: purple beanie, scarf, glasses, daypack */
      { seed: 'ped-hipster', appearance: { age: 29, gender: 'male', faceShape: 'heart', nose: 'long', eyes: 'sleepy', eyebrows: 'thick' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.6 }, skin: '#f6c9a8', hair: '#5a2f1a', hairStyle: 'long', shirt: '#5a4a7a', pants: '#2f3a52', shoes: '#e8ecf2', sole: '#6a7888', hat: 'beanie', hatColor: '#c9a0f5', hatColor2: '#e6d8ff', longSleeve: true, scarf: '#f0b23e', glasses: '#2a2f3a', daypack: true, bagColor: '#8a5a2e', bagColor2: '#5c3418' },
      /* 5 grandma: grey bun, lavender cardigan, skirt, cane */
      { seed: 'ped-grandma', appearance: { age: 74, gender: 'female', faceShape: 'soft', nose: 'button', eyes: 'sleepy', eyebrows: 'thin' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.85 }, skin: '#f2b98c', hair: '#d8d8dc', hairStyle: 'bun', shirt: '#c9a0f5', pants: '#5a6a8a', shoes: '#4a3a34', sole: '#d8c8b8', longSleeve: true, skirt: '#5a6a8a', collar: '#f4f1e8', acc: 'cane', glasses: '#2a2f3a', broad: true },
      /* 6 tourist: straw hat, sky-blue shirt, shorts, camera */
      { seed: 'ped-tourist', appearance: { age: 35, gender: 'female', faceShape: 'heart', nose: 'upturned', eyes: 'expressive', eyebrows: 'arched' }, expression: { eyes: 'normal', mouth: 'grin', intensity: 0.85 }, skin: '#e2a678', hair: '#3a2414', hairStyle: 'short', shirt: '#7fc4ff', pants: '#e8dcc4', shoes: '#e05548', sole: '#f4f1e8', shorts: true, hat: 'straw', hatColor: '#f0d08a', hatColor2: '#3a9ef0', acc: 'camera' },
      /* 7 student: afro, headphones, red hoodie, daypack */
      { seed: 'ped-student', appearance: { age: 21, gender: 'male', faceShape: 'oval', nose: 'broad', eyes: 'expressive', eyebrows: 'thick' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.65 }, skin: '#a86a44', hair: '#1f1610', hairStyle: 'afro', shirt: '#e05548', pants: '#3b4b6e', shoes: '#f4f6fa', sole: '#e05548', longSleeve: true, acc: 'headphones', hpColor: '#8fd8ff', daypack: true, bagColor: '#3a4356', bagColor2: '#2a3248' },
      /* 8 jogger: teal tank top, shorts, headband, water bottle */
      { seed: 'ped-jogger', appearance: { age: 28, gender: 'female', faceShape: 'diamond', nose: 'average', eyes: 'wide', eyebrows: 'arched' }, expression: { eyes: 'normal', mouth: 'grin', intensity: 0.8 }, skin: '#8d5a3c', hair: '#1f1610', hairStyle: 'short', shirt: '#38c6a8', pants: '#2a2f3a', shoes: '#ffe14a', sole: '#f4f6fa', shorts: true, sleeveless: true, headband: '#f4f6fa', acc: 'bottle', bagColor: '#4fd0ff', bagColor2: '#f4f6fa' },
      /* 9 postie: yellow cap, blue uniform, satchel with a parcel */
      { seed: 'ped-postie', appearance: { age: 42, gender: 'male', faceShape: 'square', nose: 'average', eyes: 'expressive', eyebrows: 'thick' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.75 }, skin: '#f2b98c', hair: '#8a4a22', hairStyle: 'short', shirt: '#3a6fd0', pants: '#2c3650', shoes: '#2a2f3a', sole: '#d8dce4', longSleeve: true, hat: 'cap', hatColor: '#ffd447', hatColor2: '#e0a820', acc: 'tote', bagColor: '#c9801f', bagColor2: '#8a5a2e', toteExtra: 'parcel', beard: '#8a4a22' },
      /* 10 dog walker: green beanie, mustard jacket, little dog on a leash */
      { seed: 'ped-dogwalker', appearance: { age: 32, gender: 'female', faceShape: 'oval', nose: 'button', eyes: 'expressive', eyebrows: 'arched' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.7 }, skin: '#f6c9a8', hair: '#a85428', hairStyle: 'short', shirt: '#f0b23e', pants: '#3a4356', shoes: '#2a2f3a', sole: '#e8ecf2', hat: 'beanie', hatColor: '#54b86a', hatColor2: '#a8e6b0', longSleeve: true, acc: 'dog', dogColor: '#c9801f', dogColor2: '#8a5a2e' },
      /* 11 ice-cream lover: pigtails, pink tee, white skirt, cone in hand */
      { seed: 'ped-icecream', appearance: { age: 13, gender: 'female', faceShape: 'round', nose: 'button', eyes: 'wide', eyebrows: 'thin' }, expression: { eyes: 'normal', mouth: 'grin', intensity: 0.95 }, skin: '#c9865a', hair: '#e8c26a', hairStyle: 'pigtails', hatColor: '#ff5a68', shirt: '#ff7fb2', pants: '#f4f0e6', shoes: '#ffd447', sole: '#f4f1e8', skirt: '#f4f0e6', acc: 'icecream' },
    ];
    for (let i = 0; i < 12; i++) {
      const def = PED_DEFS[i % PED_DEFS.length];
      const tp = toyPerson(def);
      const g = tp.root;
      const hk = def.scale || 1;
      g.scale.setScalar(PED_S * hk);
      g.rotation.y = -0.38 - (i % 3) * 0.09;   // walking +x, turned slightly to camera
      tp.head.rotation.y = -0.42;               // head turned to the player for a readable face
      g.position.z = i < 6 ? -650 : -700;
      g.userData.legs = tp.legs;
      g.userData.arms = tp.arms;
      g.userData.waveArm = tp.waveArm;
      g.userData.balloon = tp.balloon;
      g.userData.sizeK = hk;
      cityG.add(g);
      worldG.userData.peds.push(g);
    }

    /* mid skyline: punchy face vs side + 3D facade relief + toy roof details */
    worldG.userData.mids = [];
    for (const b of SIM.world.MID_B) {
      const g = new THREE.Group();
      const n = 2 + Math.floor((b.h - 48) / 18), w = b.w * 5, h = n * STOREY, D = 200;
      const tex = buildingTexture(b, n, w);
      const faceM = new THREE.MeshLambertMaterial({ map: tex });
      const bodyMats = [mat(MID_TONES_D[b.tone]), mat(MID_TONES_D[b.tone]), mat(MID_TONES[b.tone]), mat(MID_TONES_D[b.tone]),
        faceM, mat(MID_TONES_D[b.tone])];
      const body = new THREE.Mesh(boxGeo, bodyMats);
      body.scale.set(w, h, D); body.position.y = h / 2;
      g.add(body);
      /* shopfront: door step + canopy, awnings over the shop windows, string course */
      const trimM = mat('#e8e0d0'), fz = D / 2;
      g.add(piece(boxGeo, trimM, 100, 8, 24, 0, 4, fz + 12));
      g.add(piece(boxGeo, mat(MID_TONES_D[b.tone]), 100, 10, 30, 0, 152, fz + 15));
      const awnM = mat(STORE_AWN[b.tone]), awnW = w / 2 - 80;
      for (const sx of [-1, 1]) {
        const awn = piece(boxGeo, awnM, awnW, 8, 56, sx * (15 + w / 4), 168, fz + 26);
        awn.rotation.x = 0.32; g.add(awn);
      }
      g.add(piece(boxGeo, trimM, w + 8, 16, D + 6, 0, STOREY, 0));
      /* 3D window sills under each upper row */
      for (let r = 1; r < n; r++) g.add(piece(boxGeo, trimM, w - 24, 8, 12, 0, r * STOREY + 51, fz + 4));
      /* stepped roof cornice / parapet */
      g.add(piece(boxGeo, trimM, w + 20, 12, D + 12, 0, h + 6, 0));
      const cap = new THREE.Mesh(boxGeo, mat(MID_TONES[b.tone]));
      cap.scale.set(w + 32, 20, D + 24); at(cap, 0, h + 22, 0); g.add(cap);
      /* rooftop details varying by b.roof */
      const roof = new THREE.Group();
      roof.position.y = h - 6; roof.scale.setScalar(5); g.add(roof);
      const metalM = mat('#6e7888'), darkM = mat('#3e4652');
      if (b.roof === 0) {
        /* cylindrical water tank on legs + conical cap */
        const tx = b.w * 0.2;
        for (const [lx, lz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
          roof.add(piece(cylGeo, darkM, 1.1, 8, 1.1, tx + lx, 11.5, lz));
        }
        roof.add(piece(cylGeo, mat('#c49a6c'), 7.5, 11, 7.5, tx, 20.5, 0));
        roof.add(piece(coneGeo, mat('#8c6844'), 8.4, 5, 8.4, tx, 28.5, 0));
      } else if (b.roof === 1) {
        /* antenna mast + crossbar + glowing beacon + small AC box */
        const ax = b.w * 0.2;
        roof.add(piece(boxGeo, metalM, 10, 6, 10, ax, 10.5, 0));
        roof.add(piece(cylGeo, darkM, 1.4, 24, 1.4, ax, 25, 0));
        roof.add(piece(boxGeo, metalM, 12, 1.5, 1.5, ax, 30, 0));
        roof.add(piece(sphGeo, mat('#ff5a68', 'e'), 3.2, 3.2, 3.2, ax, 38, 0));
      } else {
        /* twin AC units with fan grilles */
        for (const ox of [-10, 10]) {
          roof.add(piece(boxGeo, mat('#cfd6e0'), 14, 9, 12, b.w * 0.14 + ox, 12, 0));
          roof.add(piece(cylGeo, darkM, 4.2, 1.4, 4.2, b.w * 0.14 + ox, 16.8, 0));
        }
      }
      if (b.sign) g.add(piece(boxGeo, mat(['#ff6a5e', '#4ee3a5', '#ffd447'][b.tone % 3], 'e'), 40, (n - 1) * STOREY - 80, 24, w / 2 - 24, STOREY * (n + 1) / 2, fz + 14));
      g.position.z = MID_Z;
      bldG.add(g);
      worldG.userData.mids.push({ g, x: b.x * 3.4, w });
    }
    /* far skyline: short candy blocks so sun still carves silhouettes */
    farInst = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), SIM.world.FAR_B.length);
    for (let i = 0; i < SIM.world.FAR_B.length; i++) {
      const b = SIM.world.FAR_B[i];
      M4.makeScale(b.w, b.h * 1.1, 22);
      M4.setPosition(0, b.h * 0.55, 0);
      farInst.setMatrixAt(i, M4);
    }
    farInst.frustumCulled = false;
    farInst.position.z = FAR_Z;
    const FARC = ['#e8a898', '#9ed4b5', '#c5b4e0', '#e8d698', '#e8a898', '#a8d4c0', '#d2bce8', '#e8d8a8', '#9ed4b5', '#e8b4a0', '#c5b4e0'];
    for (let i = 0; i < SIM.world.FAR_B.length; i++) farInst.setColorAt(i, COL.set(FARC[i % FARC.length]));
    farInst.instanceColor.needsUpdate = true;
    farInst.instanceMatrix.needsUpdate = true;
    bldG.add(farInst);
    far2Inst = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), 8);
    far2Inst.frustumCulled = false;
    far2Inst.position.z = FAR2_Z;
    for (let i = 0; i < 8; i++) far2Inst.setColorAt(i, COL.set(['#f0c0b0', '#b8e0cc', '#d8c8ec', '#f0e4b0', '#f0c0b0', '#c0e0d0', '#e0d0f0', '#f0e8c0'][i]));
    far2Inst.instanceColor.needsUpdate = true;
    bldG.add(far2Inst);

    /* stylized low-poly toy vehicles (+X = front, wheels touch y = 0) */
    const buildCar = (colHex, isTruck, variant) => {
      const g = new THREE.Group();
      const paint = COL.set(colHex).lerp(COL2.set('#9cbfdc'), 0.42);
      const bodyM = mat('#' + paint.getHexString()), glassM = mat('#547a9b'), bumpM = mat('#899eb3');
      const tyreM = mat('#435772'), hubM = mat('#dce2ec');
      const headM = mat('#fff4ad', 'e'), tailM = mat('#ff3b3b', 'e');
      const addWheel = (wx, wz, r) => {
        const tyre = piece(cylGeo, tyreM, r, 3.4, r, wx, r, wz);
        tyre.rotation.x = Math.PI / 2; g.add(tyre);
        const hub = piece(cylGeo, hubM, r * 0.55, 3.9, r * 0.55, wx, r, wz);
        hub.rotation.x = Math.PI / 2; g.add(hub);
      };
      if (isTruck) {
        /* cargo box (rear -X) + coloured stripe + cab (front +X) */
        const cargo = piece(boxGeo, mat('#eef2f7'), 46, 26, 20, -13, 18.5, 0);
        cargo.castShadow = true; cargo.receiveShadow = true; g.add(cargo);
        g.add(piece(boxGeo, bodyM, 46.6, 5.5, 20.6, -13, 16, 0));
        g.add(piece(boxGeo, mat('#cfd6e0'), 47.4, 2, 20.8, -13, 32, 0));
        const cab = piece(boxGeo, bodyM, 22, 13, 18.5, 22, 12, 0);
        cab.castShadow = true; cab.receiveShadow = true; g.add(cab);
        g.add(piece(boxGeo, glassM, 15, 9, 17, 21, 21.5, 0));
        g.add(piece(boxGeo, bodyM, 16, 2.5, 17.6, 20.5, 26.8, 0));
        g.add(piece(boxGeo, bumpM, 3, 3.6, 19.5, 33.8, 7.2, 0));
        g.add(piece(boxGeo, bumpM, 2.8, 3.4, 20.4, -36.5, 7.2, 0));
        for (const sz of [-6.5, 6.5]) {
          g.add(piece(boxGeo, headM, 1.6, 3, 3.4, 33.4, 11, sz));
          g.add(piece(boxGeo, tailM, 1.4, 3, 3.4, -36.3, 11, sz));
        }
        for (const sz of [-10.4, 10.4]) g.add(piece(boxGeo, bodyM, 2.4, 2.6, 2.2, 25, 19.5, sz));
        for (const wx of [-25, -13, 21]) { addWheel(wx, 9.6, 5.2); addWheel(wx, -9.6, 5.2); }
        return g;
      }
      /* 0 = sedan, 1 = hatchback, 2 = small van */
      const v = variant % 3;
      const len = v === 1 ? 52 : 58;
      const bodyH = v === 2 ? 12.5 : 10.5;
      const bodyY = 4.6 + bodyH / 2;
      const mainBody = piece(boxGeo, bodyM, len, bodyH, 19, 0, bodyY, 0);
      mainBody.castShadow = true; mainBody.receiveShadow = true; g.add(mainBody);
      /* rounded upper beltline / hood step */
      g.add(piece(boxGeo, bodyM, len - 4, 2.6, 17.8, 0, bodyY + bodyH / 2 + 1, 0));
      /* cabin + tinted glass + body roof */
      const cabW = v === 2 ? 36 : (v === 1 ? 26 : 27);
      const cabH = v === 2 ? 10.5 : 9.2;
      const cabX = v === 2 ? -3 : (v === 1 ? -5 : -2);
      const cabY = bodyY + bodyH / 2 + cabH / 2 + 1.2;
      g.add(piece(boxGeo, glassM, cabW, cabH, 16.2, cabX, cabY, 0));
      g.add(piece(boxGeo, bodyM, cabW - 1.5, 2.4, 16.8, cabX, cabY + cabH / 2 + 1.1, 0));
      /* grey bumpers front & back */
      const hx = len / 2;
      g.add(piece(boxGeo, bumpM, 2.8, 3.4, 19.8, hx + 0.8, 6.8, 0));
      g.add(piece(boxGeo, bumpM, 2.8, 3.4, 19.8, -hx - 0.8, 6.8, 0));
      /* headlights (front +X) & tail-lights (rear -X) */
      for (const sz of [-6.2, 6.2]) {
        g.add(piece(boxGeo, headM, 1.4, 2.8, 3.4, hx + 0.4, bodyY + 1.5, sz));
        g.add(piece(boxGeo, tailM, 1.4, 2.8, 3.4, -hx - 0.4, bodyY + 1.5, sz));
      }
      /* small side mirrors */
      for (const sz of [-10.2, 10.2]) g.add(piece(boxGeo, bodyM, 2.2, 2.2, 2.2, cabX + cabW * 0.42, bodyY + bodyH / 2 + 2.2, sz));
      /* 4 round wheels with light hubcaps */
      const wxOff = v === 1 ? 15 : 17.5;
      for (const wx of [-wxOff, wxOff]) { addWheel(wx, 9.2, 4.6); addWheel(wx, -9.2, 4.6); }
      return g;
    };

    /* street traffic behind the rig (same-way lane, then oncoming) */
    worldG.userData.trafCars = [];
    for (let i = 0; i < SIM.world.CARS.length; i++) {
      const c = SIM.world.CARS[i];
      const g = buildCar(c.col, c.truck, i);
      batchParts(g);
      g.scale.setScalar(c.truck ? TRUCK_S : CAR_S);
      g.rotation.y = c.dir > 0 ? 0 : Math.PI;
      cityG.add(g);
      worldG.userData.trafCars.push(g);
    }

    /* parked cars along the far curb, facing the oncoming flow */
    const PARK_COLS = ['#ff3d3d', '#3a9ef0', '#ffc01e', '#5ed650', '#e8ecf2', '#d080ff', '#ff6b4a'];
    worldG.userData.parkCars = [];
    for (let i = 0; i < 7; i++) {
      const g = buildCar(PARK_COLS[i], false, i + 1);
      batchParts(g);
      g.scale.setScalar(CAR_S); g.rotation.y = Math.PI;
      cityG.add(g);
      worldG.userData.parkCars.push(g);
    }

    /* power line along the far side (recedes with perspective) */
    poleInst = new THREE.InstancedMesh(cylGeo, mat('#8197ac'), 8);
    poleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    armInst = new THREE.InstancedMesh(boxGeo, mat('#6f839a'), 8);
    armInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cityG.add(poleInst); cityG.add(armInst);
    const wirePos = new Float32Array(7 * 2 * 12); // 7 spans x 2 wires x 4 sag points
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.BufferAttribute(wirePos, 3));
    wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x3c4350, transparent: true, opacity: 0.28 }));
    wires.frustumCulled = false;
    cityG.add(wires);

    /* contact shadows under every grounded object (instanced hard stamps) */
    blobInst = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, alphaTest: 0.7, depthWrite: false }), 220);
    blobInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    blobInst.renderOrder = 2;
    blobInst.frustumCulled = false;
    cityG.add(blobInst);

    /* sky life: sun/moon, plane, blimp, birds */
    sunMesh = new THREE.Mesh(new THREE.SphereGeometry(73, 12, 10), mat('#ffec96', 'e'));
    sunMesh.position.set(419, 1436, -3400); scene.add(sunMesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,236,150,'), transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
    glow.scale.set(497, 497, 1); glow.position.copy(sunMesh.position); scene.add(glow);
    sunMesh.userData.glow = glow;
    moonMesh = new THREE.Mesh(new THREE.SphereGeometry(106, 12, 10), new THREE.MeshBasicMaterial({ map: moonTexture(), fog: false }));
    moonMesh.position.set(425, 1452, -3380); moonMesh.visible = false; scene.add(moonMesh);

    worldG.userData.plane = buildPlane();
    worldG.userData.blimp = buildBlimp();
    worldG.userData.birds = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const dark = mat('#33465e'), dark2 = mat('#27384e');
      g.add(piece(sphGeo, dark, 4.4, 1.7, 1.9, 0, 0, 0));                 // body
      g.add(piece(sphGeo, dark2, 1.75, 1.7, 1.7, 3.9, 0.45, 0));         // head
      const beak = piece(coneGeo, mat('#5f7694'), 0.55, 1.9, 0.55, 5.9, 0.3, 0);
      beak.rotation.z = -Math.PI / 2; g.add(beak);                       // beak (+x = flight)
      const wl = new THREE.Group(); wl.position.set(0.2, 0.6, 0.8); g.add(wl);
      wl.add(piece(sphGeo, dark, 2.4, 0.55, 4.0, -0.4, 0, -1.7));
      const wr = new THREE.Group(); wr.position.set(0.2, 0.6, -0.8); g.add(wr);
      wr.add(piece(sphGeo, dark, 2.4, 0.55, 4.0, -0.4, 0, 1.7));
      g.add(piece(sphGeo, dark2, 2.4, 0.9, 1.7, -4.0, 0.2, 0));          // tail
      g.userData.wl = wl; g.userData.wr = wr;
      g.position.z = -330; scene.add(g);
      worldG.userData.birds.push(g);
    }
    /* the hazard bird (loop P4): much bigger than the sky birds, a chunky grey
     * cartoon gull with an orange beak, flying in the tower's plane (z 0) at
     * the top crate's height. Faces -x (comes from the right, flies left). */
    {
      const g = new THREE.Group();
      const grey = mat('#8f99a6'), greyD = mat('#6b7582'), light = mat('#cdd5de'),
        pale = mat('#eef2f7'), beakM = mat('#ff9a2a'), beakD = mat('#e07a12'),
        eyeM = mat('#1b1f26'), white = mat('#fbfbf6');
      /* chunky body with layered pale belly */
      g.add(piece(sphGeo, grey, 17.2, 10.2, 10.2, 0, 0, 0));
      g.add(piece(sphGeo, light, 12.4, 6.2, 8.4, -1.4, -3.5, 0));
      g.add(piece(sphGeo, pale, 8.2, 4.2, 6.2, -3.2, -4.4, 0));
      /* neck + round head + swept crest tuft */
      g.add(piece(sphGeo, grey, 7.6, 7.3, 7.2, -14.6, 6.4, 0));
      g.add(piece(sphGeo, grey, 5.2, 4.4, 5.4, -13.4, 3.8, 0));
      g.add(piece(sphGeo, greyD, 2.2, 3.2, 1.6, -10.0, 12.2, 0));
      g.add(piece(sphGeo, grey, 1.8, 2.6, 1.3, -8.2, 11.4, 0));
      /* big cartoon eyes + angry brows on both sides */
      for (const ez of [-3.4, 3.4]) {
        g.add(piece(sphGeo, white, 2.5, 2.9, 1.5, -17.1, 8.1, ez));
        g.add(piece(sphGeo, eyeM, 1.25, 1.45, 1.1, -18.2, 7.95, ez));
        g.add(piece(sphGeo, white, 0.5, 0.55, 0.45, -18.85, 8.5, ez));
        const brow = piece(boxGeo, greyD, 1.6, 1.15, 4.4, -17.5, 10.15, ez);
        brow.rotation.x = -ez * 0.1; brow.rotation.z = -0.25; g.add(brow);
      }
      /* two-part open beak (tip reaches x ≈ -31, matching BIRD_REACH) */
      const beakU = piece(coneGeo, beakM, 3.3, 14.0, 3.5, -24.0, 5.7, 0);
      beakU.rotation.z = Math.PI / 2 + 0.06; g.add(beakU);
      const beakL = piece(coneGeo, beakD, 2.3, 10.0, 2.6, -22.0, 2.1, 0);
      beakL.rotation.z = Math.PI / 2 - 0.14; g.add(beakL);
      /* tucked orange feet (perched birds stand on them) */
      for (const fz of [-2.6, 2.6]) {
        g.add(piece(cylGeo, beakD, 0.85, 3.2, 0.85, -0.5, -7.0, fz));
        g.add(piece(sphGeo, beakM, 1.7, 0.65, 1.5, -1.4, -8.6, fz));
      }
      /* swept, feathered wings — each pivots at the shoulder, folds when perched */
      const wings = [];
      for (const sz of [-1, 1]) {
        const piv = new THREE.Group(); piv.position.set(0.5, 4.0, sz * 3.6);
        piv.add(piece(sphGeo, light, 3.4, 2.6, 3.2, 0.2, 0, sz * 1.6));
        piv.add(piece(sphGeo, light, 9.6, 2.1, 11.8, 1.0, 0, sz * 7.2));
        const feats = [
          [1.8, 0.0, 9.6, 5.2, 1.8, 8.6, grey, 0.10],
          [4.2, -0.4, 12.8, 4.6, 1.5, 8.2, grey, 0.22],
          [6.8, -0.8, 15.4, 3.8, 1.2, 6.8, greyD, 0.34],
          [9.2, -1.1, 17.0, 2.8, 1.0, 4.6, greyD, 0.46],
        ];
        for (const [cx, cy, cz, sx, sy, sz2, fm, yaw] of feats) {
          const f = piece(sphGeo, fm, sx, sy, sz2, cx, cy, sz * cz);
          f.rotation.y = sz * yaw;
          piv.add(f);
        }
        g.add(piv); wings.push(piv);
      }
      /* fanned tail feathers */
      const tail = new THREE.Group(); tail.position.set(14.5, 1.2, 0); g.add(tail);
      tail.add(piece(sphGeo, greyD, 8.5, 1.9, 3.4, 3.5, 0, 0));
      for (const sz of [-1, 1]) {
        const tf = piece(sphGeo, grey, 7.4, 1.7, 3.0, 3.0, 0.3, sz * 3.4);
        tf.rotation.y = sz * 0.42; tail.add(tf);
      }
      tail.add(piece(sphGeo, light, 4.8, 1.4, 2.6, 5.2, 0.6, 0));
      g.userData.wings = wings;
      const ice = iceBlock(0.5);
      ice.scale.set(62, 32, 66);
      ice.position.set(-5, 1, 0);
      g.add(ice); g.userData.ice = ice;
      g.visible = false; scene.add(g);
      hazBird = g;
    }
    /* cloud puffs: one instanced mesh for every soft blob in the scene */
    cloudPuffs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9),
      new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#bcd2e8', emissiveIntensity: 0.6, fog: false }), 70);
    cloudPuffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cloudPuffs.frustumCulled = false;
    scene.add(cloudPuffs);
    for (let i = 0; i < 70; i++) cloudPuffs.setColorAt(i, COL.set('#ffffff'));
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
    const tp = new THREE.Group(); // tiny astronaut waving from the station
    const suitM = mat('#f4f6fa'), suitD = mat('#c7d2e4'), visorM = mat('#2b4a6e');
    tp.add(piece(sphGeo, suitM, 4.2, 5.2, 3.8, 0, 9.4, 0));
    tp.add(piece(boxGeo, suitM, 5.2, 6.2, 3.0, 0, 10.0, -3.2));
    tp.add(piece(boxGeo, mat('#ff8a2a'), 3.2, 1.4, 2.4, 0, 10.6, -4.9));
    tp.add(piece(sphGeo, suitM, 4.2, 4.2, 4.0, 0, 17.4, 0));
    tp.add(piece(sphGeo, visorM, 3.1, 2.7, 1.8, 0, 17.6, 2.6));
    tp.add(piece(sphGeo, mat('#8fd8ff'), 0.9, 0.7, 0.6, -1.2, 18.5, 4.0));
    for (const lx of [-2.0, 2.0]) {
      tp.add(piece(cylGeo, suitM, 1.35, 4.4, 1.35, lx, 3.0, 0));
      tp.add(piece(sphGeo, suitD, 1.7, 1.2, 2.0, lx, 0.8, 0.4));
    }
    tp.add(tube(-3.8, 12.6, 0, -7.2, 16.2, 0, 1.15, suitM));
    tp.add(piece(sphGeo, suitD, 1.5, 1.5, 1.5, -7.5, 16.8, 0));
    tp.add(tube(3.8, 12.4, 0, 6.2, 9.6, 0.4, 1.15, suitM));
    tp.add(piece(sphGeo, suitD, 1.5, 1.5, 1.5, 6.6, 9.0, 0.5));
    at(tp, 12, 5, 0); stationG.add(tp);
    stationG.visible = false; skyG.add(stationG);
  }

  /* facade painted in world units (origin bottom-centre, y up): one window
   * row per storey, lit shop windows + door on the ground floor */
  function buildingTexture(b, n, w) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64 * n;
    const g = cv.getContext('2d');
    g.fillStyle = MID_TONES[b.tone]; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(256 / w, 0, 0, -64 / STOREY, 128, cv.height);
    const cols = Math.max(2, Math.round(w / 140));
    for (let r = 1; r < n; r++) for (let c = 0; c < cols; c++) {
      const lit = ((r * 7 + c * 13 + b.x) % 9) < 5;
      const x = -w / 2 + (c + 0.5) * w / cols - 36, y = r * STOREY + 55;
      g.fillStyle = '#5c7391'; g.fillRect(x - 5, y, 82, 105);
      g.fillStyle = lit ? '#ffe3a5' : '#8dc3e8'; g.fillRect(x, y, 72, 98);
      g.fillStyle = '#fff3de'; g.fillRect(x + 33, y, 6, 98); g.fillRect(x, y + 62, 72, 5);
      g.fillStyle = '#354e752e'; g.fillRect(x, y + 83, 72, 15);
    }
    g.fillStyle = '#ffe08a';
    g.fillRect(-w / 2 + 30, 40, w / 2 - 90, 110); g.fillRect(60, 40, w / 2 - 90, 110);
    g.fillStyle = '#2c3545'; g.fillRect(-35, 0, 70, 140);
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
    const R = RIDER, M = k => shade(R[k]);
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
      const d = at(ball(1, shade('#7cc8ff')), hx + dx, hy + dy, 4); d.scale.set(r, r * 1.5, r); sweat.add(d);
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
    const lim = SIM && typeof SIM.fallAngle === 'number' ? SIM.fallAngle : 0.30;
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
    const frameM = shade('#e8544a'), chrome = shade('#aab2be'), engM = shade('#3a4048'), darkM = shade('#26201a');
    bikeBody.add(tube(44, 26, 0, 96, 58, 0, 4.2, frameM));
    bikeBody.add(tube(96, 58, 0, 110, 26, 0, 3.8, frameM));
    bikeBody.add(tube(44, 26, 0, 64, 58, 0, 3.4, frameM));
    const eng = new THREE.Mesh(boxGeo, engM); eng.scale.set(26, 17, 19); at(eng, 80, 36, 0); eng.castShadow = true; bikeBody.add(eng);
    const crank = new THREE.Mesh(boxGeo, shade('#565e6a')); crank.scale.set(30, 6, 21); at(crank, 80, 28, 0); bikeBody.add(crank);
    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(boxGeo, shade('#565e6a')); fin.scale.set(20, 2.2, 21); at(fin, 88, 42 + f * 4, 0); bikeBody.add(fin);
    }
    const tank = at(ball(1, shade('#e8544a')), 97, 65, 0); tank.scale.set(18, 11, 13); tank.castShadow = true; bikeBody.add(tank);
    const tankTop = new THREE.Mesh(boxGeo, shade('#f26d5e')); tankTop.scale.set(20, 2.6, 7); at(tankTop, 97, 74, 0); bikeBody.add(tankTop);
    const seat = new THREE.Mesh(boxGeo, darkM); seat.scale.set(30, 6, 14); at(seat, 62, 63, 0); seat.castShadow = true; bikeBody.add(seat);
    const pillion = new THREE.Mesh(boxGeo, shade('#39404c')); pillion.scale.set(12, 4.5, 13); at(pillion, 52, 66, 0); bikeBody.add(pillion);
    bikeBody.add(tube(80, 30, 8, 58, 23, 8, 2.2, chrome));
    const muffler = new THREE.Mesh(cylGeo, chrome); muffler.scale.set(3.6, 22, 3.6); muffler.rotation.z = Math.PI / 2; at(muffler, 46, 23, 8); bikeBody.add(muffler);
    const muffleTip = new THREE.Mesh(cylGeo, shade('#20242c')); muffleTip.scale.set(2.2, 2.5, 2.2); muffleTip.rotation.z = Math.PI / 2; at(muffleTip, 35, 23, 8); bikeBody.add(muffleTip);
    bikeBody.add(tube(104, 66, 0, 112, 72, 0, 3.2, frameM));
    bikeBody.add(tube(112, 75, -15, 112, 75, 15, 2.4, darkM));
    bikeBody.add(at(ball(3.4, darkM), 112, 75, -15));
    bikeBody.add(at(ball(3.4, darkM), 112, 75, 15));
    for (const fz of [-7, 7]) {
      bikeBody.add(tube(110, 68, fz, 115, 30, fz * 0.8, 2.2, chrome));
      bikeBody.add(tube(115, 34, fz * 0.8, 116, 21, fz * 0.8, 2.8, shade('#565e6a')));
    }
    const hlBucket = at(ball(1, chrome), 121, 62, 1); hlBucket.scale.set(6, 7.5, 7.5); hlBucket.castShadow = true;
    hlBucket.userData.part = 'headlight'; bikeBody.add(hlBucket);
    const hlRim = new THREE.Mesh(new THREE.TorusGeometry(7, 1.7, 8, 18), shade('#e4e8ef'));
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
      const tire = new THREE.Mesh(new THREE.TorusGeometry(14.5, 6.5, 10, 20), shade('#2b2f38'));
      tire.castShadow = true; w.add(tire);
      const rimR = new THREE.Mesh(new THREE.TorusGeometry(7.5, 2.6, 7, 16), shade('#c7ccd6')); w.add(rimR);
      for (let s = 0; s < 5; s++) {
        const sp = tube(0, 0, 0, 0, 6.5, 0, 1.5, shade('#8a92a2'));
        sp.rotation.z = s * TAU / 5; w.add(sp);
      }
      const hub = new THREE.Mesh(cylGeo, shade('#39404c')); hub.scale.set(5, 9, 5); hub.rotation.x = Math.PI / 2; w.add(hub);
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
      riderHead = null;
      rroot.traverse(o => { if (!riderHead && o.isBone && /head$/i.test(o.name)) riderHead = o; });
      const seat = seatRiderOnBike(bike, rroot);
      customRiderRoot = rroot;
      customHero = true;
      rider = { mood: 'ride', custom: true };
      /* debug handle for live inspection */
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
  function buildRig() {
    rigRoot = new THREE.Group(); scene.add(rigRoot);
    /* rig built with the 2D pivot (px) shifted +76 so the cargo bed centers on
     * the world origin (stack anchor) and the bike sits ahead of the trailer */
    const OX = 76;
    bikeG = new THREE.Group(); rigRoot.add(bikeG);

    /* trailer (two-wheel cargo trailer with hitch) */
    trailerG = new THREE.Group(); bikeG.add(trailerG);
    /* plastic toy cargo bed (deck only — bike/rider stay frozen) */
    trailerDeck = new THREE.Mesh(boxGeo, mat('#a06a34'));
    /* deck sits just over the wheel tops (r 16 at y 16 -> top 32; mudguards to 35):
     * bottom 34.5, top 50.5 = STACK_BASE + 1.5 */
    trailerDeck.scale.set(108, 16, 50); trailerDeck.position.set(-14, 42.5, 0);
    trailerDeck.castShadow = true; trailerDeck.receiveShadow = true;
    trailerG.add(trailerDeck);
    for (const sz of [-22, 22]) {
      const rail = new THREE.Mesh(boxGeo, mat('#6a4420')); rail.scale.set(104, 15, 3); rail.position.set(-14, 56, sz); trailerG.add(rail);
    }
    const railF = new THREE.Mesh(boxGeo, mat('#6a4420')); railF.scale.set(3, 15, 47); railF.position.set(38, 56, 0); trailerG.add(railF);
    const railB = new THREE.Mesh(boxGeo, mat('#6a4420')); railB.scale.set(3, 15, 47); railB.position.set(-66, 56, 0); trailerG.add(railB);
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
    /* plank slats + corner posts + tail-lights + axle bar */
    const plankM = mat('#8a5a2e'), postM = mat('#4a2f16');
    for (const sz of [-1, 1]) {
      for (const py of [51, 56, 61]) trailerG.add(piece(boxGeo, plankM, 100, 2.6, 1, -14, py, sz * 23.8));
      for (const px of [-40, 12]) trailerG.add(piece(boxGeo, postM, 2.2, 15, 1.2, px, 56, sz * 24));
      trailerG.add(piece(boxGeo, mat('#39404c'), 4, 4, 4, -66, 36, sz * 18));
      trailerG.add(piece(sphGeo, mat('#ff3b3b', 'e'), 1.8, 2.4, 2.8, -68.4, 36, sz * 18));
      trailerG.add(tube(-58, 16, sz * 4.6, -24, 16, sz * 4.6, 1.3, mat('#aab2be')));
    }
    for (const sz of [-1, 1]) for (const px of [38, -66]) trailerG.add(piece(cylGeo, postM, 2.4, 18, 2.4, px, 56, sz * 23));
    for (const py of [51, 61]) trailerG.add(piece(boxGeo, plankM, 1, 2.6, 44, -67.8, py, 0));
    /* hitch: tongue from bike rear axle up to the deck front */
    bikeG.add(tube(40, 21, 0, 40, 34, 0, 2.6, shade('#54371b')));
    bikeG.add(at(ball(3.4, shade('#39404c')), 40, 36, 0));

    /* motorcycle body (bobs on its suspension) — shade() keeps Lambert; meshes frozen */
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
    /* landing telegraph */
    teleGood = box(1, 1, 1, mat('#ffb03a', 'e'));
    telePerf = box(1, 1, 1, mat('#36ffaf', 'e'));
    tickA = box(1, 1, 1, mat('#ffffff', 'e'));
    tickB = box(1, 1, 1, mat('#ffffff', 'e'));
    aimMarker = new THREE.Group();
    // A downward pointer for a supported landing; a cross if it will miss.
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.rotation.z = side * Math.PI / 4;
      arm.add(box(13, 5, 1, mat('#142742', 'e')));
      arm.add(at(box(10, 2.5, 1, mat('#ffffff', 'e')), 0, 0, 1));
      aimMarker.add(arm);
    }
    scene.add(teleGood, telePerf, tickA, tickB, aimMarker);
  }

  /* ------------------------------ drone ------------------------------- */
  function buildDrone() {
    droneG = new THREE.Group(); scene.add(droneG);
    droneBody = new THREE.Group(); droneG.add(droneBody);
    /* toy quadcopter: layered rounded shell, visor lens, LED, guarded rotors */
    const shellM = mat('#ff9229'), shellD = mat('#233451'), darkM = mat('#101d34'), metal = mat('#e8edf6');
    const body = piece(sphGeo, shellM, 24, 10, 15, 0, 6, 0); body.castShadow = true; droneBody.add(body);
    droneBody.add(piece(cylGeo, shellD, 22, 4, 13.5, 0, 1, 0));
    droneBody.add(piece(sphGeo, mat('#ffcd53'), 14, 7, 10, -2, 13, 0));
    const bezel = piece(cylGeo, darkM, 6.2, 2.4, 6.2, 11, 5, 13);
    bezel.rotation.x = Math.PI / 2; droneBody.add(bezel);
    droneBody.add(piece(sphGeo, mat('#5ac8ff'), 4.6, 4.6, 2.4, 11, 5, 14.4));
    droneBody.add(at(ball(1.2, mat('#ffffff', 'e')), 12.6, 6.6, 16.4));
    droneBody.add(at(ball(2, mat('#ff5a68', 'e')), -12, 12, 11));
    const guardGeo = new THREE.TorusGeometry(1, 0.07, 6, 24);
    const bladeM = mat('#ffffff', 't0.75');
    for (const sx of [-26, 26]) for (const sz of [-15, 15]) {
      const ax = Math.sign(sx) * 8;
      droneBody.add(tube(ax, 8, sz * 0.4, sx, 17, sz * 0.4, 1.8, shellD));
      const strut = piece(cylGeo, shellD, 1.6, Math.abs(sz) * 0.6, 1.6, sx, 17, sz * 0.7);
      strut.rotation.x = Math.PI / 2; droneBody.add(strut);
      droneBody.add(piece(cylGeo, darkM, 2.8, 5, 2.8, sx, 19, sz));
      const guard = piece(guardGeo, metal, 12, 12, 12, sx, 21, sz);
      guard.rotation.x = Math.PI / 2; droneBody.add(guard);
      const rotor = new THREE.Group(); rotor.position.set(sx, 22, sz);
      rotor.add(piece(boxGeo, bladeM, 21, 0.8, 2.4, 0, 0, 0));
      rotor.add(piece(boxGeo, bladeM, 2.4, 0.8, 21, 0, 0, 0));
      rotor.add(at(ball(1.6, metal), 0, 0.6, 0));
      droneBody.add(rotor); droneRotors.push(rotor);
    }
    batchParts(droneBody);
    droneRope = tube(0, 0, 0, 0, -60, 0, 1.2, mat('#39404c')); droneG.add(droneRope);
    /* sling ropes: the carried parcel hangs from the claw as a crate */
    droneSlingL = tube(-18, -106, 0, -9, -98, 0, 1.5, mat('#6b4318')); droneG.add(droneSlingL);
    droneSlingR = tube(18, -106, 0, 9, -98, 0, 1.5, mat('#6b4318')); droneG.add(droneSlingR);
    droneClaw = new THREE.Group(); droneG.add(droneClaw);
    /* pincer: hub + two-segment hooked metal jaws with joint knuckles */
    const jawM = mat('#aab2be'), jointM = mat('#39404c');
    droneClaw.add(piece(cylGeo, jointM, 5, 4, 5, 0, -1, 0));
    droneClaw.add(piece(sphGeo, jawM, 4, 2.4, 4, 0, 1.2, 0));
    for (const s of [-1, 1]) {
      droneClaw.add(tube(s * 3, -2, 0, s * 9, -8, 0, 1.8, jawM));
      droneClaw.add(at(ball(2.2, jointM), s * 9, -8, 0));
      droneClaw.add(tube(s * 9, -8, 0, s * 5, -14, 0, 1.6, jawM));
      droneClaw.add(at(ball(1.6, jawM), s * 5, -14, 0));
    }
    droneCarry = buildParcel('standard'); droneCarry.visible = false; droneG.add(droneCarry);
    /* A rim distinguishes the held parcel from the landed stack. */
    droneRim = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo),
      new THREE.LineBasicMaterial({ color: 0xbff1ff, transparent: true, opacity: 0.35 }));
    droneRim.visible = false; droneG.add(droneRim);
    droneTint = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({
      color: 0x8fd8ff, transparent: true, opacity: 0.05, depthWrite: false,
    }));
    droneTint.visible = false; droneG.add(droneTint);
    sizeCarryHalo('standard');
    droneBeam = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    droneBeam.visible = false; scene.add(droneBeam);
  }
  function sizeCarryHalo(type) {
    const { w, d } = PDIM[type], lo = 2 * CRATE.lidOver;
    droneRim.scale.set(w + lo + 8, BOX_H + 8, d + lo + 8);
    droneTint.scale.set(w + lo + 13, BOX_H + 13, d + lo + 13);
  }

  /* ------------------------------ rival ------------------------------- */
  const RIV_WX = 228;   // rival sits right of the rig, in a separate midground plane
  const RIV_Z = -560;
  const RIV_TENANT_S = 1.85; // toy crew size on the roof (shrinks with compressed floors)
  function buildRival() {
    rivalG = new THREE.Group(); scene.add(rivalG);
    rivalShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: 0x0c121a, transparent: true, opacity: 0.62, depthWrite: false }));
    rivalShadow.rotation.x = -Math.PI / 2; rivalShadow.scale.set(74, 36, 1);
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
    /* tenants — the rival's toy construction crew cheering their tower on */
    const crewDefs = [
      /* 0 site manager: white hard hat, hi-vis orange, clipboard */
      { seed: 'crew-manager', appearance: { age: 46, gender: 'male', faceShape: 'square', nose: 'broad', eyes: 'expressive', eyebrows: 'bushy' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.75 }, skin: '#f2b98c', hair: '#3a2414', hairStyle: 'short', shirt: '#ff8a2a', pants: '#2f3a52', shoes: '#2a2f3a', sole: '#d8dce4', longSleeve: true, stripes: '#f4f6fa', hat: 'hard', hatColor: '#f4f6fa', hatColor2: '#d8dee8', acc: 'clipboard', broad: true, beard: '#3a2414' },
      /* 1 worker: yellow hard hat, hi-vis lime, waves a wrench */
      { seed: 'crew-worker', appearance: { age: 30, gender: 'male', faceShape: 'round', nose: 'button', eyes: 'wide', eyebrows: 'thick' }, expression: { eyes: 'normal', mouth: 'grin', intensity: 0.9 }, skin: '#c9865a', hair: '#1f1610', hairStyle: 'short', shirt: '#d9e84a', pants: '#3a5fae', shoes: '#2a2f3a', sole: '#d8dce4', longSleeve: true, stripes: '#f4f6fa', hat: 'hard', hatColor: '#ffd447', hatColor2: '#e0a820', acc: 'wrench', wave: true },
      /* 2 engineer: orange hard hat, blue shirt, toolbox */
      { seed: 'crew-engineer', appearance: { age: 55, gender: 'male', faceShape: 'long', nose: 'long', eyes: 'expressive', eyebrows: 'thick' }, expression: { eyes: 'normal', mouth: 'smile', intensity: 0.6 }, skin: '#8d5a3c', hair: '#1f1610', hairStyle: 'short', shirt: '#3a9ef0', pants: '#39445c', shoes: '#2a2f3a', sole: '#d8dce4', longSleeve: true, stripes: '#ff8a2a', hat: 'hard', hatColor: '#ff7a3a', hatColor2: '#d85a20', acc: 'toolbox', beard: '#1f1610' },
    ];
    for (let i = 0; i < 3; i++) {
      const tp = toyPerson(crewDefs[i]);
      tp.root.rotation.y = [-2.05, -1.85, -2.2][i];   // facing the player, turned to camera
      rivalG.add(tp.root); rivalTenants.push(tp);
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
  function buildCheckpoint() {
    checkpointG = new THREE.Group(); scene.add(checkpointG);
    checkpointG.scale.setScalar(0.82);
    const post = new THREE.Mesh(boxGeo, mat('#4a5563'));
    post.scale.set(8, 118, 8); post.position.set(0, 59, 0); post.castShadow = true;
    checkpointG.add(post);
    const foot = new THREE.Mesh(boxGeo, mat('#ffd447'));
    foot.scale.set(22, 8, 22); foot.position.y = 4; checkpointG.add(foot);
    const board = new THREE.Mesh(boxGeo, mat('#c83930'));
    board.scale.set(104, 54, 10); board.position.set(0, 132, 0); board.castShadow = true;
    checkpointG.add(board);
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffd447'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#192538'; g.fillRect(9, 9, 238, 110);
    g.strokeStyle = '#fff3d6'; g.lineWidth = 7; g.strokeRect(14, 14, 228, 100);
    g.fillStyle = '#ffd447'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 35px system-ui, sans-serif'; g.fillText('DELIVERY', 128, 48);
    g.font = '900 42px system-ui, sans-serif'; g.fillText('STOP', 128, 88);
    const tex = texSRGB(new THREE.CanvasTexture(cv)); tex.anisotropy = 2;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(96, 48),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    face.position.set(0, 132, 5.2); checkpointG.add(face);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 8), mat('#ff6a5e', 'e'));
    beacon.position.set(0, 166, 0); checkpointG.add(beacon);
    checkpointG.userData.beacon = beacon;
  }
  function syncCheckpoint() {
    if (!checkpointG || !SIM.route) return;
    const r = SIM.route;
    /* stays up through the whole stop (count included) so it does not blink */
    const active = r.phase === 'ride' || r.phase === 'brake' || r.phase === 'count' || r.phase === 'choose';
    checkpointG.visible = active;
    if (!active) return;
    /* Road-fixed stop sign: parked at world x=150 when the bike reaches the
     * stop, so it scrolls in at the road's exact rate (PPM world units per
     * metre) and stays planted while braking/counting. */
    const left = Math.max(0, r.legLeft);
    checkpointG.position.set(150 + left * TERRAIN.PPM, 0, -50);
    const pulse = 0.5 + 0.5 * Math.sin(SIM.t * 7);
    checkpointG.userData.beacon.scale.setScalar(left < 60 ? 0.9 + pulse * 0.45 : 0.8);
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
    geo.setAttribute('pshape', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('palpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        attribute float psize, palpha, pshape;
        attribute vec3 pcolor;
        varying float alpha, shape;
        varying vec3 tint;
        void main() {
          alpha = palpha;
          shape = pshape;
          tint = pcolor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * 360.0 / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float alpha, shape;
        varying vec3 tint;
        void main() {
          vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
          float r = length(p);
          float mask = 1.0 - smoothstep(0.36, 1.0, r);
          if (shape == 1.0) mask = 1.0 - smoothstep(0.7, 1.0, p.x + p.y + 4.0 * p.x * p.y);
          if (shape == 3.0) mask = 1.0 - smoothstep(0.02, 0.08, abs(r - 0.91));
          if (mask * alpha < 0.02) discard;
          gl_FragColor = vec4(tint, mask * alpha);
          #include <encodings_fragment>
        }`,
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
    DS = viewS();
    PX = viewW() / 2 - 14;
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
    syncRelief();   // first: the rig frame and the bent road for everything below
    if (slopeG) { slopeG.rotation.z = rigFit.a; slopeG.position.y = rigFit.y; }
    syncRig(dt);
    syncStack(dt);
    blinkTNT(SIM.t);
    syncDrone();
    syncRival();
    syncCheckpoint();
    syncDebris();
    syncParticles();
    syncTelegraph();
    syncHoles();
    syncHazBird();
    updateEnvironment(dt);
    updateCamera(dt);
    renderer.render(scene, camera);
    autoQuality();
    if (renderer.shadowMap.enabled) {
      shadowFrame = (shadowFrame + 1) & 1;
      renderer.shadowMap.needsUpdate = shadowFrame === 0;
    }
  }

  let shadowFrame = 0;
  function autoQuality() {
    if (lowMode || degraded > 3 || window.__beauty) return;
    autoQuality.n = (autoQuality.n || 0) + 1;
    const now = performance.now();
    if (!autoQuality.t0) autoQuality.t0 = now;
    const acc = (now - autoQuality.t0) / 1000;
    if (acc >= 3 && autoQuality.n > 30) {
      const fps = autoQuality.n / acc; // real wall-clock fps, not the clamped dt
      autoQuality.n = 0; autoQuality.t0 = now;
      if (fps < 45) {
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
    bikeBody.position.y = bob - (SIM.bumpKick || 0) * 3 - holeDip;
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
    turnHead(dt || 0.016);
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
    let acc = 0;
    let flashAge = 0.35, flashSlot = null, flashItem = null;
    for (let i = 0; i < Math.max(n, stackSlots.length); i++) {
      const slot = slotMesh(i);
      if (i >= n) { if (slot && slot.g) freeSlot(slot); continue; }
      const item = SIM.stack[i];
      setSlot(slot, item);
      /* chain x like the 2D draw: accX = px + sum(offsets) */
      acc += item.offset;
      /* rigid chain: every level tilts by the same bed-pivot angle, so the
       * tower stays one contiguous body at any height — but each level sits
       * at its split-scale display height and eases when the compression
       * window slides. */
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
      /* counted at the stop: a quick pop and a white flash as its value shows */
      if (item.countAt !== undefined && SIM.route && (SIM.route.phase === 'count' || SIM.route.phase === 'done')) {
        const age = Math.max(0, SIM.t - item.countAt);
        const pop = 0.16 * Math.exp(-age * 7);
        if (pop > 0.002) g.scale.multiplyScalar(1 + pop);
        if (age < flashAge) { flashAge = age; flashSlot = slot; flashItem = item; }
      }
      g.position.set(bx, by, 0);
      g.rotation.z = -SIM.angle;
      /* balloon bunch: on top it floats up; once a crate sits on it, it swings out beside the tower */
      if (g.userData.bunch) animBunch(g, i < n - 1, dt, item.bob || 0);
    }
    syncCountFlash(flashSlot, flashItem, flashAge);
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
    /* Fit the displayed crates in tower space, including squash and compression. */
    let si = 0;
    const c = Math.cos(SIM.angle), s = Math.sin(SIM.angle);
    for (let i = 0; i < n;) {
      if (!SIM.stack[i].frozen) { i++; continue; }
      let j = i;
      while (j + 1 < n && SIM.stack[j + 1].frozen) j++;
      const sh = clumpShell(si++), u = sh.userData;
      if (u.top !== SIM.stack[j]) { u.top = SIM.stack[j]; u.born = SIM.t; }
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, hz = 0;
      for (let k = i; k <= j; k++) {
        const g = stackSlots[k].g, d = PDIM[SIM.stack[k].type];
        g.userData.frost.visible = false; // single-crate frost is for detached parcels
        const x = g.position.x * c - g.position.y * s, y = g.position.y * c + g.position.x * s;
        const hx = (d.w / 2 + CRATE.lidOver) * g.scale.x, hy = BOX_H / 2 * g.scale.y;
        minX = Math.min(minX, x - hx); maxX = Math.max(maxX, x + hx);
        minY = Math.min(minY, y - hy); maxY = Math.max(maxY, y + hy);
        hz = Math.max(hz, (d.d / 2 + CRATE.lidOver) * g.scale.z);
      }
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const w = maxX - minX + 12, h = maxY - minY + 4;
      const pop = Math.max(0, 1 - (SIM.t - u.born) / 0.38) ** 2;
      const ps = SIM.settings.motion ? 1 + pop * 0.045 : 1;
      sh.visible = true;
      u.blk.material.opacity = 0.13 + (SIM.settings.flash ? pop * 0.32 : 0);
      u.face.material.map = frostTexture(h / w);
      sh.scale.set(w * ps, h * ps, (hz * 2 + 6) * ps);
      sh.rotation.z = -SIM.angle;
      sh.position.set(cx * c + cy * s, cy * c - cx * s, 0);
      i = j + 1;
    }
    for (; si < clumpShells.length; si++) clumpShells[si].visible = false;
  }

  function syncTelegraph() {
    const n = SIM.stack.length;
    const show = !!(SIM.running && SIM.route.phase === 'ride' && SIM.parcel && n && SIM.incoming <= 0 && SIM.closeOut <= 0.25);
    droneBeam.visible = aimMarker.visible = teleGood.visible = telePerf.visible = tickA.visible = tickB.visible = show;
    if (!show) return;
    const ax = tiltX(n);
    let acc = 0;
    for (let k = 0; k < n; k++) acc += SIM.stack[k].offset;
    const cos = Math.cos(SIM.angle);
    const ty = STACK_BASE + stackMapY(n * PH) * cos - acc * Math.sin(SIM.angle) + 4;
    const radius = SIM.perfectRadius(SIM.speed) * cos;
    const x = WX(DISP.carryX), error = Math.abs(x - ax);
    const centred = error < radius;
    teleGood.scale.set(2 * SIM.goodRadius * cos, 5, 3); teleGood.position.set(ax, ty, 33);
    telePerf.scale.set(2 * radius, centred ? 8 : 6, 3); telePerf.position.set(ax, ty, 35);
    const tick = centred ? 11 : 7;
    tickA.scale.set(3, tick, 3); tickA.position.set(ax - radius, ty + 1, 37);
    tickB.scale.set(3, tick, 3); tickB.position.set(ax + radius, ty + 1, 37);
    // The sight follows the release point, even off the edge. It never homes in.
    const h = Math.max(1, STACK_BASE + DISP.S + DISP.gap - 26 - ty);
    droneBeam.scale.set(centred ? 7 : 3, h, 2);
    droneBeam.position.set(x, ty + h / 2, 34);
    const miss = error > SIM.supportRadius;
    droneBeam.material.color.setHex(centred ? 0x00ef92 : miss ? 0xff4137 : 0xffa51d);
    droneBeam.material.opacity = centred ? 0.92 : 0.75;
    aimMarker.position.set(x, ty + 16, 38);
    aimMarker.scale.setScalar(centred ? 1.4 : 1);
    aimMarker.children[0].position.x = miss ? 0 : -4;
    aimMarker.children[1].position.x = miss ? 0 : 4;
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
    return viewW() / 2 + Math.sin(SIM.swingPhase) * amp;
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
      droneRim.visible = droneTint.visible = false;
      return;
    }
    droneG.visible = true;
    let dx = clawX();
    if (SIM.incoming > 0) dx = lerp(viewW() + 80, clawX(), 1 - clamp(SIM.incoming, 0, 1));
    DISP.carryX = dx;
    const hv = droneHover();
    droneG.position.set(WX(dx), hv.baseH, 0);
    droneBody.rotation.z = Math.sin(SIM.swingPhase) * 0.12;
    const spin = SIM.t * 40;
    for (let i = 0; i < droneRotors.length; i++) droneRotors[i].rotation.y = spin * (i % 2 ? 1 : -1);
    /* rope + claw + carried parcel (full parcel scale, clear gap above top) */
    const ropeLen = hv.baseH - hv.clawH;
    droneRope.scale.set(1, ropeLen, 1);
    droneRope.position.y = -ropeLen / 2;
    droneClaw.position.y = hv.clawH - hv.baseH;
    const carrying = !!(SIM.parcel && SIM.incoming <= 0);
    droneSlingL.visible = droneSlingR.visible = carrying;
    if (carrying) {
      if (droneCarry.userData.type !== SIM.parcel.type) {
        droneG.remove(droneCarry);
        droneCarry = buildParcel(SIM.parcel.type);
        droneG.add(droneCarry);
        sizeCarryHalo(SIM.parcel.type);
      }
      droneCarry.visible = true;
      droneCarry.position.y = hv.parcelH - hv.baseH;
      /* a carried balloon crate holds its bunch clear of the claw and cable */
      if (droneCarry.userData.bunch) poseBunch(droneCarry, 1, Math.sin(SIM.t * 3) * 1.5);
      /* gentle pendulum sway: the parcel hangs as a crate, not a flag */
      droneCarry.rotation.z = Math.sin(SIM.swingPhase) * 0.12;
      /* carried identity: pulsing rim + tint (warm for the explosive) */
      const exp = SIM.parcel.type === 'explosive';
      const pu = 0.5 + 0.5 * Math.sin(SIM.t * 6.5);
      droneRim.visible = droneTint.visible = true;
      droneRim.position.y = droneTint.position.y = droneCarry.position.y;
      droneRim.rotation.z = droneTint.rotation.z = droneCarry.rotation.z;
      droneRim.material.color.set(exp ? 0xffb0a0 : 0xbff1ff);
      droneRim.material.opacity = 0.12 + 0.1 * pu;
      droneTint.material.color.set(exp ? 0xff6a3e : 0x8fd8ff);
      droneTint.material.opacity = (exp ? 0.05 : 0.025) + 0.025 * pu;
    } else {
      droneCarry.visible = false;
      droneRim.visible = droneTint.visible = false;
    }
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
    rivalG.position.set(RIV_WX, rg.baseH + bobY, RIV_Z);
    rivalShadow.visible = !fl;
    if (!fl) {
      rivalShadow.position.set(rivalG.position.x, 1.5, RIV_Z);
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
    const tS = RIV_TENANT_S * clamp(fh / RIV_FH, 0.32, 1);
    for (let i = 0; i < rivalTenants.length; i++) {
      const tn = rivalTenants[i];
      const on = i < 2 || r.count >= 6;
      tn.root.visible = on && eff > 0;
      if (tn.root.visible) {
        tn.root.position.set([-30, 4, 30][i], topY + 7, 0);
        tn.root.position.y += Math.sin(SIM.t * 3 + i * 2) * 1.6;
        tn.root.scale.setScalar(tS);
        tn.root.rotation.z = Math.sin(SIM.t * 2.2 + i * 1.7) * 0.035;
        if (tn.waveArm) {
          tn.waveArm.rotation.z = 2.6 + Math.sin(SIM.t * 6 + i * 1.3) * 0.3;
          tn.waveArm.rotation.x = -0.5;
        }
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
      if (!s.g) { s.g = buildParcel('standard'); s.type = 'standard'; scene.add(s.g); }
      if (s.type !== d.type) {
        scene.remove(s.g);
        s.g = buildParcel(d.type);
        s.type = d.type;
        scene.add(s.g);
      }
      s.key = stateKey(d);
      dress(s.g, d);
      s.g.visible = true;
      if (d.kind === 'falling') {
        const landingY = GROUND + SIM.camOff - STACK_BASE - DISP.F - PH / 2;
        const progress = clamp((d.y - d.releaseY) / Math.max(1, landingY - d.releaseY), 0, 1);
        s.g.position.set(WX(d.x), STACK_BASE + DISP.S + lerp(DISP.gap, PH / 2, progress), 0);
      } else s.g.position.set(WX(d.x), dispW(GROUND + SIM.camOff - d.y), 24);
      rotSlope(s.g.position);              // crates come off the tower in the rig's frame
      s.g.rotation.z = -d.rot + rigFit.a;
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
    const shape = particles.geometry.attributes.pshape.array;
    const alp = particles.geometry.attributes.palpha.array;
    let k = 0;
    const POOL = SIM.pool || [];
    for (let i = 0; i < POOL.length; i++) {
      const p = POOL[i];
      if (!p.on) { alp[i] = 0; siz[i] = 0; continue; }
      const a = clamp(p.life / p.max, 0, 1);
      V2.set(WX(p.x), p.raw ? WY(p.y) : dispW(WY(p.y)), p.z === undefined ? 26 : p.z); /* rival bursts sit at RIV_Z */
      if (V2.z < -200) V2.y += hRel(V2.x); else rotSlope(V2);  // the rival's on the bent road; the rest on the rig
      pos[i * 3] = V2.x; pos[i * 3 + 1] = V2.y; pos[i * 3 + 2] = V2.z;
      const c = colRGB(p.col);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      shape[i] = p.shape;
      const ring = p.shape === 3;
      const size = ring ? (1 - a * a) * 240 : p.size * (p.shape === 1 ? 6 : 3.4);
      siz[i] = size * DPR3 * DS;
      if (ring && (!SIM.settings.motion || !SIM.settings.flash)) { alp[i] = 0; continue; }
      alp[i] = a;
      k++;
    }
    if (k > 0 || syncParticles.was) {
      particles.geometry.attributes.position.needsUpdate = true;
      particles.geometry.attributes.pcolor.needsUpdate = true;
      particles.geometry.attributes.psize.needsUpdate = true;
      particles.geometry.attributes.pshape.needsUpdate = true;
      particles.geometry.attributes.palpha.needsUpdate = true;
    }
    syncParticles.was = k > 0;
  }

  /* --------------------------- environment ---------------------------- */
  const SKYC = [[20, 128, 255], [205, 226, 255], [146, 201, 252]];
  const SKYCL = [[48, 130, 210], [100, 170, 230], [168, 214, 246]];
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
    /* G7: city holds until biome depth really climbs (mid stacks stay dense) */
    const cityA = clamp(1 - (depth - 0.48) / 0.22, 0, 1);
    const f1 = clamp(depth / 0.3, 0, 1), f2 = clamp((depth - 0.3) / 0.7, 0, 1);

    /* sky + fog + light */
    mix3(SKYC[0], SKYCL[0], SKYS[0], f1, f2, COL);
    const pixels = scene.background.image.data;
    COL.multiplyScalar(0.88 * 255).toArray(pixels, 4);
    pixels[7] = 255;
    mix3(SKYC[2], SKYCL[2], SKYS[2], f1, f2, COL);
    /* Blue aerial perspective separates the traffic from the playable lane. */
    scene.fog.color.copy(COL).lerp(WHITEC, 0.18 * cityA);
    COL.lerp(WHITEC, 0.42 * cityA).multiplyScalar(255).toArray(pixels, 0);
    pixels[3] = 255;
    scene.background.needsUpdate = true;
    const dist = camera.position.distanceTo(camera.userData && camera.userData.look ? camera.userData.look : camera.position);
    scene.fog.near = lerp(dist * 1.35, dist + 60, cityA);
    scene.fog.far = lerp(dist * 1.35 + 4200 + st * 700, dist + 1750, cityA);
    hemi.intensity = lerp(0.78, 0.28, st);
    hemi.color.copy(mix3(SKYC[1], SKYCL[1], SKYS[1], f1, f2, COL2));
    dirLight.intensity = lerp(1.15, 0.55, st);
    dirLight.color.setHex(st > 0.5 ? 0xcdd8ff : 0xfff2d8);
    rim.intensity = 0.48;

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
    for (const s of SIM.world.SHOOTS) {
      const sg = shootPool[SIM.world.SHOOTS.indexOf(s)];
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
      const a = SIM.world.ASTS[i], m = asteroidMeshes[i];
      m.visible = st > 0.3;
      if (m.visible) {
        m.position.set(WX(a.x) * 1.4, 769 - a.y - Math.sin(SIM.t * 0.5 + a.rot) * 9, -760);
        m.rotation.set(a.rot, a.rot * 0.7, a.rot * 1.3);
      }
    }
    ufoG.visible = SIM.world.UFO.on && st > 0.55;
    if (ufoG.visible) ufoG.position.set(WX(SIM.world.UFO.x) + 40, 769 - SIM.world.UFO.y - Math.sin(SIM.t * 2.2) * 7, -680);
    for (let i = 0; i < satMeshes.length; i++) {
      const sa = SIM.world.SATS[i], g = satMeshes[i];
      g.visible = st > 0.3;
      if (g.visible) g.position.set(WX(sa.u * (viewW() + 80) - 40) + 40, 769 - sa.y, -1100);
    }
    const stFade = clamp((st - 0.12) / 0.25, 0, 1);
    stationG.visible = stFade > 0.02;
    if (stationG.visible) {
      stationG.position.set(WX(SIM.world.STATION.x) + 40, 560 + Math.sin(SIM.t * 0.7) * 5, -520);
      stationG.scale.setScalar(1);
    }

    /* plane / blimp / birds */
    const pl = worldG.userData.plane;
    pl.visible = SIM.world.PLANE.on && st < 0.8;
    if (pl.visible) { pl.position.set(WX(SIM.world.PLANE.x) + 40, 769 - SIM.world.PLANE.y, -520); pl.rotation.z = 0; }
    const bl = worldG.userData.blimp;
    bl.visible = SIM.world.BLIMP.on && st < 0.7;
    if (bl.visible) bl.position.set(WX(SIM.world.BLIMP.x) + 40, 769 - SIM.world.BLIMP.y, -480);
    for (let i = 0; i < worldG.userData.birds.length; i++) {
      const b = SIM.world.birds[i], g = worldG.userData.birds[i];
      g.visible = b.on && st < 0.6;
      if (g.visible) {
        g.position.set(WX(b.x) + 20, 769 - b.y, -330);
        const fl2 = Math.sin(b.t * 12) * 0.5;
        g.userData.wl.rotation.x = fl2; g.userData.wr.rotation.x = -fl2;
      }
    }

    /* city fade: sink + hide */
    cityG.visible = cityA > 0.06;
    /* gentle recede: the city drops away only as the cloud tier takes over */
    if (cityG.visible) cityG.position.y = -Math.pow(1 - cityA, 1.8) * 1000;
    /* the tall skyline must be under the cloud sea before the city hides */
    bldG.position.y = -Math.pow(1 - cityA, 1.8) * 700;
    roadG.userData.road.material.color.setHex(st > 0.6 ? 0x242a42 : 0x2f353e);
    dashesInst.material.color.setHex(st > 0.6 ? 0xcfe0ff : 0xf4f6fa);
    worldG.visible = true;
    roadG.visible = true;

    /* scrolling scenery — every grounded object shares the road's rate, so
     * the whole street moves as one world; parallax comes from perspective */
    const d = SIM.dist * 14;
    if (!FLATQ) FLATQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    let bi = 0;
    const putBlob = (x, z, sx, sz) => {
      if (bi >= 220) return;
      /* slight sun-side offset so stamps read attached at noon */
      M4.compose(V1.set(x + 4, 0.55, z + 3), FLATQ, V2.set(sx, sz, 1));
      blobInst.setMatrixAt(bi++, M4);
    };
    /* hard contact under trailer bed + bike footprint (stack casts BasicShadowMap too) */
    putBlob(-14, 0, 40, 16);
    putBlob(80, 0, 26, 10);
    for (let i = 0; i < worldG.userData.lamps.length; i++) {
      const g = worldG.userData.lamps[i];
      g.position.x = wrap(i * 260 - d, 1560) - 520;
      putBlob(g.position.x, g.position.z, 30, 36);
    }
    for (let i = 0; i < worldG.userData.props.length; i++) {
      const g = worldG.userData.props[i];
      g.position.x = wrap(i * 46 + 18 - d, 2210) - 740;
      putBlob(g.position.x, g.position.z, 11 * g.scale.x, 8 * g.scale.z);
    }
    /* G8 hedge/billboard strip scrolls with the street */
    for (let i = 0; i < worldG.userData.nearStrip.length; i++) {
      const g = worldG.userData.nearStrip[i];
      g.position.x = wrap(i * 62 + 12 - d, 1240) - 400;
      putBlob(g.position.x, g.position.z, 34, 24);
    }
    /* stride grows with the figure, so walk speed scales too (no foot slide) */
    const pedK = PED_S / 1.12;
    for (let i = 0; i < worldG.userData.peds.length; i++) {
      const p = SIM.world.PEDS[i % SIM.world.PEDS.length], g = worldG.userData.peds[i];
      g.position.x = wrap(p.x + i * 97 + SIM.t * p.sp * pedK - d, 1980) - 780;
      const step = SIM.t * 7 + p.ph;
      const sw = Math.sin(step), u = g.userData;
      u.legs[0].rotation.z = sw * 0.5;
      u.legs[1].rotation.z = -sw * 0.5;
      for (const a of u.arms) if (a.userData.swing) a.rotation.z = sw * 0.3 * a.userData.swing;
      if (u.waveArm) {
        u.waveArm.rotation.z = 3.5 + Math.sin(SIM.t * 7) * 0.32;
        u.waveArm.rotation.x = 0.15;
      }
      if (u.balloon) u.balloon.rotation.z = Math.sin(SIM.t * 1.8 + p.ph) * 0.08;
      g.position.y = Math.abs(sw) * 1.0 * g.scale.x;
      putBlob(g.position.x, g.position.z, 9 * pedK * u.sizeK, 6 * pedK * u.sizeK);
    }
    for (const it of worldG.userData.mids) {
      it.g.position.x = wrap(it.x - d, 6970) - 2600;
      putBlob(it.g.position.x, MID_Z, it.w * 0.6, 130);
    }
    for (let i = 0; i < SIM.world.FAR_B.length; i++) {
      const b = SIM.world.FAR_B[i], H = 500 + b.h * 8;
      M4.makeScale(b.w * 6, H, 120);
      const fx = wrap(b.x * 3.2 - d, 8096) - 3000;
      M4.setPosition(fx, H / 2, 0);
      farInst.setMatrixAt(i, M4);
    }
    farInst.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 8; i++) {
      const H = 700 + ((i * 29) % 52) * 12;
      M4.makeScale((44 + (i * 41) % 32) * 9, H, 120);
      M4.setPosition(wrap(i * 1000 - d, 8000) - 3000, H / 2, 0);
      far2Inst.setMatrixAt(i, M4);
    }
    far2Inst.instanceMatrix.needsUpdate = true;
    /* parked cars along the far curb */
    const parkCars = worldG.userData.parkCars;
    for (let i = 0; i < parkCars.length; i++) {
      const px = wrap(i * 330 - d, 2310) - 900;
      parkCars[i].position.set(px, 0, -530);
      putBlob(px, -530, 48 * CAR_S, 14 * CAR_S);
    }
    /* street traffic behind the rig: same-way lane, then oncoming */
    const trafCars = worldG.userData.trafCars;
    for (let i = 0; i < SIM.world.CARS.length; i++) {
      const c = SIM.world.CARS[i];
      const px = wrap(c.x - d * (c.dir > 0 ? 0.72 : 1.28), 2600) - 1100;
      const z = c.dir > 0 ? -290 : -420;
      trafCars[i].position.set(px, 0, z);
      putBlob(px, z, c.truck ? 56 * TRUCK_S : 44 * CAR_S, 14 * (c.truck ? TRUCK_S : CAR_S));
    }
    /* power line: poles + arms + sagging wires behind the far walk */
    const poleX = [];
    const PZ = -748, AZ = PZ + 4 * POLE_S, AY = 142 * POLE_S, SAG = 7 * POLE_S;
    for (let i = 0; i < 8; i++) {
      const px = wrap(i * 380 - d, 3040) - 1200;
      poleX.push(px);
      M4.makeScale(2.5 * POLE_S, 150 * POLE_S, 2.5 * POLE_S);
      M4.setPosition(px, 75 * POLE_S, PZ);
      poleInst.setMatrixAt(i, M4);
      M4.makeScale(26 * POLE_S, 3 * POLE_S, 3 * POLE_S);
      M4.setPosition(px, AY, AZ);
      armInst.setMatrixAt(i, M4);
      putBlob(px, PZ, 10 * POLE_S, 7 * POLE_S);
    }
    poleInst.instanceMatrix.needsUpdate = true;
    armInst.instanceMatrix.needsUpdate = true;
    {
      const wp = wires.geometry.attributes.position.array;
      let k = 0;
      for (let s = 0; s < 7; s++) {
        const x0 = poleX[s], x1 = poleX[s + 1];
        const ok = Math.abs(x1 - x0) < 600;
        const wy = AY - POLE_S;
        for (let w2 = 0; w2 < 2; w2++) {
          const wz = AZ + (w2 ? -8 : 8) * POLE_S;
          if (ok) {
            const mx = (x0 + x1) / 2;
            wp[k++] = x0; wp[k++] = wy; wp[k++] = wz;
            wp[k++] = mx; wp[k++] = wy - SAG; wp[k++] = wz;
            wp[k++] = mx; wp[k++] = wy - SAG; wp[k++] = wz;
            wp[k++] = x1; wp[k++] = wy; wp[k++] = wz;
          } else {
            for (let q = 0; q < 12; q++) wp[k++] = 0;
            wp[k - 2] = -99999; wp[k - 5] = -99999; wp[k - 8] = -99999; wp[k - 11] = -99999;
          }
        }
      }
      wires.geometry.attributes.position.needsUpdate = true;
    }
    /* lane dashes: rig-lane divider + centre line between the traffic lanes */
    for (let i = 0; i < 30; i++) {
      M4.makeScale(110, 2.6, 10);
      M4.setPosition(wrap((i >> 1) * 200 - d, 3000) - 1100, 0.5, i % 2 ? -355 : -232);
      dashesInst.setMatrixAt(i, M4);
    }
    dashesInst.instanceMatrix.needsUpdate = true;
    /* zebra crossings span the whole road, near edge line to far edge line */
    let ci = 0;
    for (let k = 0; k < 3; k++) {
      const base = wrap(k * 1560 - d, 4680) - 880;
      for (let j = 0; j < 8; j++) {
        M4.makeScale(30, 2, 692);
        M4.setPosition(base + j * 60 - 210, 0.55, -234);
        crossInst.setMatrixAt(ci++, M4);
      }
    }
    crossInst.instanceMatrix.needsUpdate = true;
    blobInst.count = bi;
    blobInst.instanceMatrix.needsUpdate = true;

    /* clouds drift + scroll */
    const clA = 1 - st;
    let pi = 0;
    const put = (x, y, z, s, tint, sy = 0.6) => {
      if (pi >= 70) return;
      Q4.identity();
      M4.compose(V1.set(x, y, z), Q4, V2.set(s, s * sy, s));
      cloudPuffs.setMatrixAt(pi, M4);
      COL.set(tint || '#ffffff');
      cloudPuffs.setColorAt(pi, COL);
      pi++;
    };
    /* cartoon cloud: flat wide base, two side lobes, two big round crowns.
     * Laid out as seen at z -420, then pushed along the eye ray to sit
     * behind the skyline at the same screen size */
    const CK = 3850 / 1070;
    const sky = (x, y, s, tint, sy) => put(-20 + (x + 20) * CK, 200 + (y - 200) * CK, -3200, s * CK, tint, sy);
    const cloud = (cx, cy, s) => {
      sky(cx + 22 * s, cy - 6 * s, 30 * s, '#e6f0fa', 0.36);
      sky(cx + 2 * s, cy, 15 * s, '#f4f9ff', 0.82);
      sky(cx + 43 * s, cy, 14 * s, '#f4f9ff', 0.82);
      sky(cx + 14 * s, cy + 9 * s, 18 * s, '#ffffff', 0.92);
      sky(cx + 31 * s, cy + 12 * s, 21 * s, '#ffffff', 0.92);
    };
    cloudPuffs.material.emissiveIntensity = 0.6 * (1 - st * 0.7);
    if (clA > 0.02) {
      for (const c of SIM.world.clouds) {
        c.x -= (c.sp + SIM.speed * 1.2) * 1.38 * dt;
        if (c.x < -140) { c.x = viewW() + 120; c.y = 60 + Math.random() * 280; }
        /* the locked camera never rides up: keep the cloud band inside the
         * upper frame at every stack height */
        const cy = clamp(769 - (c.y + camUp() * 0.12), 250, 720);
        const cx = c.x - viewW() / 2 + 60;
        cloud(cx, cy, c.s);
      }
    }
    /* rival platform hover puffs */
    if (SIM.rival && SIM.camOff > 32) {
      const rx = rivalG.position.x;
      for (const ox of [-30, 30, 60]) put(rx + ox, rivalG.position.y - 20, RIV_Z, 22, '#ffffff');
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
    cloudPuffs.count = pi;
    cloudPuffs.instanceMatrix.needsUpdate = true;
    if (cloudPuffs.instanceColor) cloudPuffs.instanceColor.needsUpdate = true;
  }
  function camUp() { return SIM.camOff; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function wrap(v, m) { return ((v % m) + m) % m; }

  /* ------------------------- pothole props --------------------------- */
  /* road-fixed: each planned hole sits at its distance ahead of the trailer
   * wheels and scrolls in with the road; it rolls under the bike's wheels
   * first (a small dip), compresses the trailer suspension at HOLE_HIT_X,
   * and stays drawn as it scrolls off behind. */
  function placeHole(g, h, pos) {
    const x = HOLE_HIT_X + 14 * (h.at - pos);
    g.visible = x > -700 && x < 1100;
    if (!g.visible) return;
    g.position.set(x, 0, 0);
    const s = h.big ? 1.45 : 1;
    g.scale.set(s, 1, s);
    g.userData.cone.visible = h.big;
    for (const wx of [116, 40]) if (Math.abs(x - wx) < 10 * s) holeDip = Math.max(holeDip, h.big ? 2.4 : 1.6);
  }
  function syncHoles() {
    const r = SIM.route;
    const on = !!(r && SIM.running && !SIM.over && r.phase === 'ride' && r.holes);
    const pos = on ? r.legLen - r.legLeft : 0;
    holeDip = 0;
    let k = 0;
    if (on) {
      for (let i = 0; i < r.holes.length && i < 4; i++) placeHole(holePool[k++], r.holes[i], pos);
      const past = r.passed || [];
      for (let i = 0; i < past.length && k < holePool.length; i++) placeHole(holePool[k++], past[i], pos);
    }
    for (; k < holePool.length; k++) holePool[k].visible = false;
  }

  /* the hazard bird: it closes on the tower at BIRD_V, crosses the top crate
   * at its planned time, then either tumbles back up and away after a hit or
   * flies on to the left after a miss */
  function syncHazBird() {
    if (!hazBird) return;
    const b = SIM.bird, r = SIM.route;
    const on = !!(b && r && SIM.running && !SIM.over && r.phase === 'ride');
    hazBird.visible = on;
    if (!on) return;
    const t = r.t - b.tc;                          // < 0 before the crossing
    const i = Math.min(SIM.stack.length, Math.floor(b.level));
    const cx = tiltX(i), cy = STACK_BASE + stackMapY(b.level * PH) * Math.cos(SIM.angle);
    const face = cx + BIRD_REACH;                  // beak on the crate's front face at the crossing
    let x, y, z = 8, roll = 0, rotY = 0;
    if (b.perch) {
      /* a percher glides in onto the top crate's lid, sits on the side it
       * weighs on (b.dir), and flies off up and back when it leaves */
      const n = SIM.stack.length;
      const sx = tiltX(n) + b.dir * 16, sy = STACK_BASE + stackMapY(n * PH) * Math.cos(SIM.angle) + 9;
      if (t < 0) { x = sx - BIRD_V * 0.6 * t; y = sy - 70 * t; }
      else if (b.frozen) { x = sx + 30; y = sy - 260 * t * t; z = 70; roll = 0.3; }
      else if (b.perched || b.leftAt === undefined) { x = sx; y = sy; rotY = b.dir > 0 ? Math.PI : 0; roll = SIM.angle; }
      else { const l = r.t - b.leftAt; x = sx - 150 * l; y = sy + 130 * l; }
    }
    else if (t < 0 || !b.hit) { x = face - BIRD_V * t; y = cy + Math.sin(SIM.t * 5) * 3; }
    else if (b.frozen) { x = face; y = cy - 260 * t * t; z = 70; roll = 0.3; } // an ice block drops in front of the tower
    else { x = face + 90 * t; y = cy + 160 * t - 120 * t * t; roll = t * 9; }   // knocked back up and away
    const icy = !!(b.frozen && t >= 0);
    hazBird.userData.ice.visible = icy;
    hazBird.position.set(x, y, z);   // world = stackRoot space shifted by STACK_BASE
    hazBird.rotation.set(0, rotY, roll);
    const sitting = b.perched;                     // wings folded, a flap now and then
    const fl = icy ? 0.2 : sitting ? (Math.sin(SIM.t * 3) > 0.92 ? Math.sin(SIM.t * 40) * 0.5 : -0.72)
      : Math.sin(SIM.t * (b.hit && t >= 0 ? 30 : 16)) * 0.7;
    hazBird.userData.wings[0].rotation.x = fl; hazBird.userData.wings[1].rotation.x = -fl;
  }

  /* ----------------------------- camera ------------------------------- */
  /* Split-scale framing: the camera never zooms out for tall stacks. It
   * solves the smallest distance that keeps the ground under the rig near
   * y=690 (bike + street 1:1, road life visible) and the carried-cluster top
   * clear of the top HUD (y=125), then LOCKS at DCAP. Whatever the lock
   * cannot fit is absorbed by the tower compression (DISP) — never by
   * shrinking the bike. */
  const look = new THREE.Vector3(70, 150, 0);
  const SUN_LOOK_Y = 150;  // camera look height at the start; the sun rises above it
  const lookT = new THREE.Vector3();
  let punchFov = 50;
  let fastFov = 0;             // eased 0..1 share of the speed-ramp FOV widening
  let pitchBias = 0;           // keeps the rig base pinned near y=688 at lock
  function updateCamera(dt) {
    /* the stop close-up blends from the normal framing each frame: put the
     * normal pose back before it is solved again (no feedback through the lerp) */
    if (closeApplied) { camera.position.copy(camNormal); closeApplied = false; }
    const n = SIM.stack.length;
    const norm = clamp((SIM.speed - 6) / 8, 0, 1);
    const motion = !(SIM.settings && SIM.settings.motion === false);
    const shakeK = SIM.settings && typeof SIM.settings.shake === 'number' ? SIM.settings.shake : 1;
    const TOP = topTargetY();
    const drift = motion ? Math.sin(SIM.t * 0.5) * 10 * (0.4 + norm * 0.6) : 0;
    let topX = 0;
    for (let i = 0; i < n; i++) topX += SIM.stack[i].offset;
    const dTop = DISP.S;
    const topExt = STACK_BASE + dTop + DISP.head;
    const topH = STACK_BASE + dTop;
    const cy = clamp(172 + topH * 0.05, 172, 225);
    const lookY = cy + topH * 0.16 + 10 + pitchBias;
    const lx = 43 + drift;
    let lo = 620, hi = DCAP;
    /* cache the binary solve when the framing inputs are effectively unchanged */
    const solveKey = [n, topX.toFixed(1), topExt.toFixed(1), lookY.toFixed(1), lx.toFixed(1), H, DS, rigFit.a.toFixed(3), rigFit.y.toFixed(1)].join('|');
    if (solveKey === camSolveKey && camSolveHi >= lo && camSolveHi <= hi) hi = camSolveHi;
    else {
      const savedX = camera.position.x, savedY = camera.position.y, savedZ = camera.position.z;
      const savedFov = camera.fov;
      if (Math.abs(camera.fov - 50) > 0.01) { camera.fov = 50; camera.updateProjectionMatrix(); }
      for (let i = 0; i < 10; i++) {
        const d = (lo + hi) * 0.5;
        camera.position.set(lx - d * 0.14, cy, d * 0.94);
        camera.lookAt(lx, lookY, 0);
        camera.updateMatrixWorld(true);
        rotSlope(V3.set(topX, topExt, 0)).project(camera);
        const ty = ((1 - (V3.y + 1) / 2)) * H / DS;
        V3.set(0, 0, 0).project(camera);
        const by = ((1 - (V3.y + 1) / 2)) * H / DS;
        if (ty < TOP || by > BASE_TGT) lo = d; else hi = d;
      }
      camera.position.set(savedX, savedY, savedZ);
      if (Math.abs(camera.fov - savedFov) > 0.01) { camera.fov = savedFov; camera.updateProjectionMatrix(); }
      camSolveKey = solveKey; camSolveHi = hi;
    }
    camera.lookAt(look);
    DISP.locked = hi >= DCAP - 0.5;
    const d = hi * 1.02 * (1 - SIM.zoomPunch * 0.35);
    lookT.set(lx, lookY, 0);
    look.lerp(lookT, 1 - Math.exp(-6 * dt));
    V1.set(look.x - d * 0.14, cy, d * 0.94);
    if (SIM.shakeT > 0 && motion && shakeK > 0) {
      /* summed sines: same feel every frame rate, no per-frame static noise */
      const m = SIM.shakeMag * clamp(SIM.shakeT / 0.3, 0, 1) * 2.2 * shakeK;
      V1.x += (Math.sin(SIM.t * 71.3) + 0.5 * Math.sin(SIM.t * 113.7)) * 0.6 * m;
      V1.y += (Math.sin(SIM.t * 83.1 + 1.3) + 0.5 * Math.sin(SIM.t * 127.9)) * 0.35 * m;
    }
    camera.position.lerp(V1, 1 - Math.exp(-9 * dt));
    camera.lookAt(look);
    if (!camera.userData) camera.userData = {};
    camera.userData.look = look;
    /* punch: brief zoom-in on perfect landings */
    punchFov = motion ? 50 * (1 - SIM.zoomPunch * 0.5) : 50;
    if (Math.abs(camera.fov - punchFov) > 0.01) { camera.fov = punchFov; camera.updateProjectionMatrix(); }
    /* compression controller: measure the cluster top at the solved camera.
     * Overflow shrinks the displayed top (compression), slack grows it back
     * toward the real tower top (identity) — the camera distance never does. */
    camera.updateMatrixWorld(true);
    rotSlope(V3.set(topX, topExt, 0)).project(camera);
    const tyNow = ((1 - (V3.y + 1) / 2)) * H / DS;
    rotSlope(V3.set(topX, topExt - 50, 0)).project(camera);
    const tyLo = ((1 - (V3.y + 1) / 2)) * H / DS;
    const pxPerUnit = Math.max(0.2, (tyLo - tyNow) / 50);
    let st;
    if (!DISP.locked || DISP.S >= n * PH - 0.01) {
      st = n * PH;                                     // fits: keep identity
    } else if (tyNow < TOP - 3) {
      st = DISP.S - (TOP - tyNow) / pxPerUnit;     // overflow: compress
    } else if (tyNow > TOP + 24) {
      st = Math.min(n * PH, DISP.S + 26 / pxPerUnit);  // slack: relax a touch
    } else st = DISP.S;
    /* the stop close-up moves the camera on purpose: hold the tower's
     * compression and the base pin while it plays */
    const closing = closeK > 0.02;
    if (!closing) DISP.STarget = clamp(st, 0, Math.max(0, n * PH));
    /* base pin: keep the rig base near y=688 at lock */
    V3.set(0, 0, 0).project(camera);
    const byNow = ((1 - (V3.y + 1) / 2)) * H / DS;
    if (closing) { /* hold pitchBias */ } else if (DISP.locked) {
      if (Math.abs(byNow - 688) > 8) pitchBias += clamp((688 - byNow) * 0.05, -40, 40);
    } else pitchBias *= Math.exp(-3 * dt);
    pitchBias = clamp(pitchBias, -520, 220);
    /* The key light and target rise with the camera once it climbs,
     * so a tall stack, the drone and the carried crate stay inside the shadow box */
    const sunUp = Math.max(0, look.y - SUN_LOOK_Y);
    dirLight.position.set(look.x - 340, 980 + sunUp, 390);
    dirLight.target.position.set(look.x, 20 + sunUp, 40);
    dirLight.shadow.camera.updateProjectionMatrix();
    /* speed ramp: the view widens up to +3 deg over the last stretch of a ride
     * (top speed, from 80% of the leg), eased in and out so it never jumps.
     * Applied after the compression and base-pin measurements above, so the
     * tower framing is always measured at the normal FOV. */
    const fastT = motion ? clamp(((SIM.rampP || 0) - 0.8) / 0.1, 0, 1) : 0;
    fastFov = lerp(fastFov, fastT, 1 - Math.exp(-3 * (dt || 0.016)));
    if (fastFov > 0.002) { camera.fov = punchFov + 3 * fastFov; camera.updateProjectionMatrix(); }
    stopCamera(dt || 0.016);
    // on a slope the camera turns half of it: the ramp reads, the screen does not tilt fully
    if (motion && Math.abs(slopeVis()) > 1e-4) camera.rotateZ(slopeVis() * 0.5);
  }
  /* one shared white box lights the crate just counted (fades in ~0.35 s) */
  let countFlash = null;
  function syncCountFlash(slot, item, age) {
    if (!countFlash) {
      countFlash = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      countFlash.visible = false; stackRoot.add(countFlash);
    }
    if (!slot || !slot.g) { countFlash.visible = false; return; }
    const P = PDIM[item.type] || PDIM.standard, g = slot.g;
    countFlash.visible = true;
    countFlash.position.copy(g.position);
    countFlash.rotation.copy(g.rotation);
    countFlash.scale.set((P.w + 4) * g.scale.x, (BOX_H + 4) * g.scale.y, (P.d + 4) * g.scale.z);
    countFlash.material.opacity = 0.55 * (1 - age / 0.35);
  }
  /* ---------------------- stop camera: count + close-up ----------------------
   * count: the view leans toward the crate being counted (bottom to top).
   * close-up (after a delivery): the camera moves in on the rider in ~1.2 s,
   * the rider turns to it (turnHead) and his textured grin faces the player;
   * it eases back out as the next leg pulls away. Applied after the normal
   * framing, so the tower compression and base pin never see it (held above). */
  const CLOSE_OFF = new THREE.Vector3(120, 26, 175);   // from the head: front-right, a touch above
  const headW = new THREE.Vector3(), headS = new THREE.Vector3(), closeLook = new THREE.Vector3(), closePos = new THREE.Vector3();
  const camNormal = new THREE.Vector3();
  let closeApplied = false;
  function riderHeadWorld(out) {
    if (customHero && riderHead) return riderHead.getWorldPosition(out);
    riderG.updateMatrixWorld(true);
    return out.set(0, 56, 0).applyMatrix4(riderG.matrixWorld);
  }
  function stopCamera(dt) {
    if (SIM.settings && SIM.settings.motion === false) { closeK = 0; countK = 0; return; }
    const r = SIM.route;
    const wantCount = r && r.phase === 'count' ? 1 : 0;
    countK = lerp(countK, wantCount, 1 - Math.exp(-4 * dt));
    /* close-up weight by the clock: in over 1.2 s after a delivery, back out
     * over ROUTE.closeOut (0.6 s) as the next leg pulls away */
    const prevK = closeK;
    if (r && r.phase === 'done' && r.closeUp) closeK = clamp((r.since || 0) / 1.2, 0, 1);
    else closeK = clamp((SIM.closeOut || 0) / 0.6, 0, 1);
    if (closeK < 0.001 && countK < 0.001) return;
    camNormal.copy(camera.position); closeApplied = true;
    closeLook.copy(look);
    if (countK > 0.001 && SIM.stack.length) {
      const i = clamp((r.countI || 1) - 1, 0, SIM.stack.length - 1);
      const y = STACK_BASE + stackMapY((i + 0.5) * PH) * Math.cos(SIM.angle);
      closeLook.y += (y - closeLook.y) * 0.35 * countK;
    }
    if (closeK > 0.001) {
      /* follow a smoothed head point: the Drive clip keeps the head bobbing */
      riderHeadWorld(headW);
      if (prevK < 0.001) headS.copy(headW); else headS.lerp(headW, 1 - Math.exp(-4 * dt));
      const e = closeK * closeK * (3 - 2 * closeK);
      closePos.copy(headS).add(CLOSE_OFF);
      camera.position.lerp(closePos, e);
      closeLook.lerp(headS, e);
    }
    camera.lookAt(closeLook);
  }
  /* GLB rider: in the close-up the head turns toward the camera (on top of the
   * Drive clip, which rewrites the bones every frame); after a failed delivery
   * it droops for a moment. +Z is the face direction in the Head bone's space
   * (the GLB's headfront marker sits at +Z). */
  const QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), QP = new THREE.Quaternion();
  const VF = new THREE.Vector3(), VC = new THREE.Vector3(), HEADV = new THREE.Vector3(), AXY = new THREE.Vector3(0, 1, 0), AXX = new THREE.Vector3(1, 0, 0);
  let headMood = 'ride', headHappy = 0, headScared = 0;
  function turnHead(dt) {
    if (!customHero || !riderHead || !riderHead.parent) return;
    headTurn = lerp(headTurn, closeK > 0.05 ? 1 : 0, 1 - Math.exp(-5 * dt));
    const mood = riderMood(SIM, headMood);
    const sad = mood === 'sad' ? 1 : 0;
    const happy = mood === 'happy' ? 1 : 0;
    const scared = mood === 'scared' ? 1 : 0;
    headDroop = lerp(headDroop, sad, 1 - Math.exp(-6 * dt));
    headHappy = lerp(headHappy, happy, 1 - Math.exp(-7 * dt));
    headScared = lerp(headScared, scared, 1 - Math.exp(-7 * dt));
    headMood = mood;
    if (headTurn < 0.002 && headDroop < 0.002 && headHappy < 0.002 && headScared < 0.002) return;
    riderHead.updateMatrixWorld(true);
    riderHead.getWorldQuaternion(QA);
    riderHead.getWorldPosition(HEADV);
    riderHead.parent.getWorldQuaternion(QP);
    if (headTurn >= 0.002) {
      VF.set(0, 0, 1).applyQuaternion(QA);
      VC.copy(camera.position).sub(HEADV);
      const yaw = clamp(Math.atan2(VF.z * VC.x - VF.x * VC.z, VF.x * VC.x + VF.z * VC.z), -1.1, 1.1) * headTurn;
      QB.setFromAxisAngle(AXY, yaw);
      QA.premultiply(QB);
    }
    /* GLB mood cues: a happy nod, a scared side-to-side glance, a sad droop */
    if (headHappy >= 0.002) QA.multiply(QB.setFromAxisAngle(AXX, -0.18 * headHappy + Math.sin(SIM.t * 9) * 0.05 * headHappy));
    if (headScared >= 0.002) QA.multiply(QB.setFromAxisAngle(AXY, Math.sin(SIM.t * 12) * 0.14 * headScared));
    if (headDroop >= 0.002) QA.multiply(QB.setFromAxisAngle(AXX, 0.38 * headDroop));
    riderHead.quaternion.copy(QP.invert().multiply(QA));
  }

  /* -------------------------- public API ------------------------------ */
  function project(wx, wy, wz, world) {
    V3.set(wx, wy, wz || 0);
    if (world || V3.z < -200) V3.y += hRel(wx); else rotSlope(V3); // the bent world (the rival's depth too), or the rig
    V3.project(camera);
    const x = ((V3.x + 1) / 2) * W / DS;
    const y = ((1 - (V3.y + 1) / 2)) * H / DS;
    return { x, y, vis: V3.z < 1 && V3.z > -1 && x > -80 && x < viewW() + 80 && y > -60 && y < viewH() + 60 };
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
    return project(RIV_WX, rivalGeom().topH - 10, RIV_Z, true);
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
        slots: { vis: stackSlots.filter(s => s.g && s.g.visible).length },
        rival: (() => { const rg = rivalGeom(); return { topH: Math.round(rg.topH), baseH: Math.round(rg.baseH), fh: Math.round(rg.fh * 10) / 10, eff: rg.eff }; })(),
        /* centres and local dimensions of the visible ice blocks */
        clumps: clumpShells.filter(s => s.visible).map(s => ({
          x: +s.position.x.toFixed(1), y: +s.position.y.toFixed(1),
          w: +s.scale.x.toFixed(1), h: +s.scale.y.toFixed(1), d: +s.scale.z.toFixed(1),
        })),
      },
    };
  }

  function forceQuality() {
    lowMode = false; degraded = 0;
    if (renderer) {
      renderer.shadowMap.enabled = true;
      /* undo the auto-quality downgrade fully: the light casts again, materials recompile */
      if (dirLight) dirLight.castShadow = true;
      if (scene) scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
      resize();
    }
  }

  /* G8 beauty gate: city up + lane stamp in the portrait */
  function streetReady() {
    if (!ok || !cityG || !cityG.visible || !worldG) return false;
    const props = worldG.userData.props || [];
    for (let i = 0; i < props.length; i++) {
      const g = props[i];
      const p = project(g.position.x, 12, g.position.z, true);
      if (p.vis && p.x > 20 && p.x < W / DS - 20 && p.y > H / DS * 0.35 && p.y < H / DS - 30) return true;
    }
    return false;
  }

  return {
    init, resize, frame, project, stackTopScreen, rivalTopScreen, carryScreen, info,
    rivalZ: RIV_Z, stackBase: STACK_BASE, ground: GROUND,
    forceQuality, streetReady,
    disp: DISP, dispW, mapY: stackMapY,
    get ok() { return ok; },
  };
})();
