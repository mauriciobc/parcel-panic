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
   * lower levels while keeping every parcel as a separate model. The top FULL_TOP
   * levels stay at full scale; the route gauge carries the absolute count. */
  const FULL_TOP = 2;          // top levels kept at full parcel scale; the rest share the height left, so each stays readable
  const DCAP = 930;            // farther pullback keeps more of the parcel tower in frame
  const TOP_TGT = 170;         // screen y the carried-cluster top must clear (below the HUD band)
  const BASE_TGT = 690;        // screen y anchor for the ground under the rig
  const RIV_FH = 42;           // rival floor height at full scale
  const DISP = { n: -1, F: 0, S: 0, STarget: null, K: 0, sTop: 1, sLow: 1, hCut: 0,
    spine: false, locked: false, gap: 110, head: 165, fallK: 0.6, carryX: 195, cap: null, gapT: null };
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


  let V1, V2, V3, M4, Q4, EUL, COL, COL2;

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
  function ppPatch(m, role) {
    if (!m || m.userData.pp) return m;
    if (m.fog === false) role = 'glow';
    let byRole = ppPatched.get(m);
    if (!byRole) ppPatched.set(m, byRole = {});
    let c = byRole[role];
    if (!c) {
      c = m.clone();
      c.userData.pp = true;
      c.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, PP, PPD, ppRole(role));
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\n' + PP_GLSL + '\n' + PP_VERT)
          .replace('#include <project_vertex>', PP_PROJECT + PP_TAG)
          .replace('#include <worldpos_vertex>', PP_WORLDPOS);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\n' + PP_FRAG)
          .replace('#include <color_fragment>', PP_PAINT);
      };
      c.customProgramCacheKey = () => 'pp-relief';
      byRole[role] = c;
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
        let role = 'none';
        for (let q = o; q && q !== root; q = q.parent) if (q.userData.role) { role = q.userData.role; break; }
        o.material = Array.isArray(o.material) ? o.material.map(m => ppPatch(m, role)) : ppPatch(o.material, role);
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
  function batchParts(group) {
    const parts = new Map();
    for (const m of group.children) {
      if (!m.isMesh || !m.material.isMeshLambertMaterial || m.material.transparent || m.material.map) continue;
      if (!parts.has(m.geometry)) parts.set(m.geometry, []);
      parts.get(m.geometry).push(m);
    }
    for (const [geo, meshes] of parts) {
      if (meshes.length < 3) continue;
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
  let blobInst = null;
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
  const GAP_MIN = 74;               // clear gap over a tower that fills the frame
  const hoverGap = F => clamp(210 - F * 0.45, 80, 200); // wide, dramatic hover over a short one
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
    const tgt = Math.min(DISP.STarget, F, DISP.cap ?? F);   // cap: held under the stop bridge
    DISP.S += (tgt - DISP.S) * (1 - Math.exp(-dt * (tgt < DISP.S ? 7 : 3.2)));
    if (Math.abs(tgt - DISP.S) < 0.4) DISP.S = tgt;
    DISP.S = clamp(DISP.S, 0, Math.max(0, F));
    const K = Math.min(n, FULL_TOP) * PH;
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
    /* hover gap: decided by fitTower from the tower's final height, never from
     * the height still easing toward it (that made the drone dip and spring
     * back on every landing). Held under the stop bridge: tight. */
    const gapT = DISP.cap != null && DISP.S < F - 1 ? GAP_MIN : DISP.gapT ?? hoverGap(F);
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
    /* Darken the gutters, leaving the riding lane clear of busy markings. */
    const map = cachedTex('asphalt', 8, 256, g => {
      const shade = g.createLinearGradient(0, 0, 0, 256);
      for (const [y, color] of [[0, '#abb6c9'], [0.09, '#e2eaff'], [0.52, '#fff'], [0.94, '#eff4ff'], [1, '#a6b3ce']]) shade.addColorStop(y, color);
      g.fillStyle = shade; g.fillRect(0, 0, 8, 256);
    });
    roadMat = new THREE.MeshLambertMaterial({ color: '#393e50', map });
    return roadMat;
  }
  const EDGE_LINE = '#f2c230', WALK_BASE = '#edd9a8';
  function walkMaterial() {
    if (walkMat) return walkMat;
    /* Large paving slabs, with a sunlit rim and a recessed joint. */
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = WALK_BASE; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#b78f78'; g.fillRect(0, 0, 2, 64); g.fillRect(0, 0, 64, 3);
    g.fillStyle = '#fff3d5'; g.fillRect(2, 3, 2, 61); g.fillRect(2, 3, 62, 3);
    const t = srgb(new THREE.CanvasTexture(cv));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(65, 2);
    walkMat = new THREE.MeshLambertMaterial({ map: t, color: '#d4c6bc' });
    return walkMat;
  }
  function shadowTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const shade = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    shade.addColorStop(0, '#151732b0'); shade.addColorStop(0.6, '#1e234871'); shade.addColorStop(1, '#23274800');
    g.fillStyle = shade; g.fillRect(0, 0, 64, 64);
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
    safe:     { value: 25, w: 60, d: 34, front: '#5d6b82', top: '#93a3bd', side: '#333e57' },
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
    t.userData = { draw };
    crateTexCache.set(key, t);
    return t;
  }
  /* "+N" label: white card, dark outline, dark digits (all types alike) */
  function labelTexture(val) {
    return cachedTex('label' + val, 128, 64, (g) => {
      g.fillStyle = '#fbf7ee'; rr(g, 5, 5, 118, 54, 12); g.fill();
      g.strokeStyle = CRATE.ink; g.lineWidth = 7; rr(g, 5, 5, 118, 54, 12); g.stroke();
      g.fillStyle = 'rgba(36,22,12,0.12)'; g.fillRect(9, 44, 110, 10);
      g.fillStyle = '#1d222b'; g.font = '900 51.5px "Barlow Condensed", system-ui, sans-serif';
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
      g.fillStyle = '#ffffff'; g.font = '900 66.5px "Barlow Condensed", system-ui, sans-serif';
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
  /* a lit TNT blinks faster (2 Hz at most); without flash it stays lit */
  let tntLitMat = null;
  function litMat() {
    if (!tntLitMat) tntLitMat = new THREE.MeshBasicMaterial({ map: tntTexture(), transparent: true, alphaTest: 0.08, color: '#ffb02e' });
    return tntLitMat;
  }
  function blinkLit(t, flash) {
    if (!tntLitMat) return;
    tntLitMat.color.set(!flash || Math.sin(t * TAU * 2) > 0 ? TNT_BLINK.glow : '#140c0a');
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
  /* many small coloured parts as ONE geometry (one draw, nothing per crate to
   * dispose). part: [geo, hex, sx, sy, sz, x, y, z, rx, rz] */
  function mergedGeo(parts) {
    const pos = [], nor = [], col = [], c = new THREE.Color(), m = new THREE.Matrix4();
    const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const [geo, hex, sx, sy, sz, x, y, z, rx, rz] of parts) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.applyMatrix4(m.compose(v.set(x, y, z), q.setFromEuler(e.set(rx || 0, 0, rz || 0)), sc.set(sx, sy, sz)));
      c.set(hex);
      for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
      pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return out;
  }
  /* safe: brass plates, dial and hinges; the state band (stack only, see
   * syncStack) says whether it steadies (low) or drags (high) */
  let safeTrim = null, safeChev = null;
  const SAFE_STATE = {};
  function dressSafe(g, k) {
    if (!safeTrim) {
      const brass = '#ffc93c', cream = '#fff3d6', parts = [], flat = Math.PI / 2;
      const bottom = k.bodyY - k.bodyH / 2, dx = k.w / 2 - 14;
      for (const x of [-1, 1]) for (const y of [bottom + 3.5, bottom + k.bodyH - 3.5]) {
        parts.push([boxGeo, brass, 7, 7, 0.3, x * (k.w / 2 - 3.5), y, k.front + 0.15]);   // flat: the label draws over one
      }
      const disc = (hex, r, depth) => parts.push([cylGeo, hex, r, depth, r, dx, k.bodyY, k.front + depth / 2, flat]);
      disc(brass, 11, 1.8); disc('#333e57', 8, 2.6);
      parts.push([boxGeo, cream, 18, 2.4, 1.2, dx, k.bodyY, k.front + 2.9, 0, Math.PI / 4]);
      parts.push([boxGeo, cream, 18, 2.4, 1.2, dx, k.bodyY, k.front + 2.9, 0, -Math.PI / 4]);
      disc(cream, 2.8, 3.8);
      for (const y of [-8, 8]) parts.push([cylGeo, '#c9880f', 2.6, 7, 2.6, -(k.w / 2 + 1.5), k.bodyY + y, 0]);
      safeTrim = { geo: mergedGeo(parts), mat: new THREE.MeshLambertMaterial({ vertexColors: true }) };
      safeTrim.mat.emissive = new THREE.Color(0x2a200c);
      const ch = [];
      for (const x of [-17, 17]) for (const sx of [-1, 1]) {
        ch.push([boxGeo, '#ffffff', 5, 1.6, 1, x + sx * 1.9, 0, k.lidFront + 1.6, 0, sx * 0.6]);
      }
      safeChev = { geo: mergedGeo(ch), mat: new THREE.MeshBasicMaterial({ vertexColors: true }) };
      SAFE_STATE.low = new THREE.MeshBasicMaterial({ color: '#55edb0' });
      SAFE_STATE.high = new THREE.MeshBasicMaterial({ color: '#ff6a5e', transparent: true });
      SAFE_STATE.air = new THREE.MeshBasicMaterial({ color: '#7fe3ff' });
    }
    const trim = new THREE.Mesh(safeTrim.geo, safeTrim.mat);
    trim.castShadow = true;
    g.add(trim);
    const state = new THREE.Group();
    const band = at(box(k.lidW + 2, 5, k.lidD + 2, SAFE_STATE.low), 0, k.bandY, 0);
    const chev = at(new THREE.Mesh(safeChev.geo, safeChev.mat), 0, k.bandY, 0);
    state.add(band, chev); state.visible = false; g.add(state);
    g.userData.state = { group: state, band, chev };
  }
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
    /* per-joint strain cue (display-only): a dark gap shadow under upper
     * crates that opens on the trailing side as the shared bend grows */
    const jointGap = box(k.w * 0.86, 1, 0.6, mat('#1b1210', 't0.55'));
    jointGap.position.set(0, -BOX_H / 2 - 0.6, k.front + 0.8);
    jointGap.visible = false;
    g.add(jointGap); g.userData.jointGap = jointGap;
    /* beige tape: over the lid, down the lid front and onto the body front */
    const tapeM = crateMat(C.tape);
    g.add(at(box(C.tapeW, 0.8, k.lidD + 0.6, tapeM), 0, k.top + 0.35, 0));
    g.add(at(box(C.tapeW, C.lidH + 0.6, 0.8, tapeM), 0, k.lidY, k.lidFront + 0.35));
    g.add(at(box(C.tapeW, C.tapeDown, 0.8, tapeM), 0, k.lidY - C.lidH / 2 - C.tapeDown / 2, k.front + 0.35));
    /* rounded bumper caps on the lid corners (kept inside the lid height so stacks stay flush) */
    const bumpM = mat(type === 'safe' ? '#ffc93c' : '#3a2a1c'), bumpR = type === 'safe' ? 3.4 : 2.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      g.add(piece(sphGeo, bumpM, bumpR, C.lidH * 0.46, bumpR, sx * (k.lidW / 2 - 0.8), k.lidY, sz * (k.lidD / 2 - 0.8)));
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
    if (type === 'safe') dressSafe(g, k);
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
    return it.type + '|' + (it.frozen ? 1 : 0) + '|' + (it.defused ? 'd' : '') + (it.insulated ? 'i' : '') + (it.cracked ? 'c' : '') + (it.soaked ? 's' : '') + (it.fuse > 0 ? 'f' : '');
  }
  function dress(g, it) {
    const u = g.userData;
    if (u.frost) u.frost.visible = !!it.frozen;
    if (u.band) u.band.visible = !!it.insulated && !it.defused;
    if (u.defuse) u.defuse.visible = !!(it.defused || it.soaked);
    if (u.crack) u.crack.visible = !!it.cracked;
    /* TNT blinks only while live (not defused, not a cracked dud) */
    if (u.tnt) { tntMats(); u.tnt.material = (it.defused || it.cracked || it.soaked) ? tntDeadMat : it.fuse > 0 ? litMat() : tntLiveMat; }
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
    // Vertical sky ramp, sampled in screen space so the horizon stays soft.
    scene.background = srgb(new THREE.DataTexture(new Uint8Array(daySky.length), 1, daySky.length / 4));
    scene.background.magFilter = THREE.LinearFilter;
    scene.fog = new THREE.Fog(0x8ec8ea, 1400, 5200);
    camera = new THREE.PerspectiveCamera(50, 390 / 844, 4, 12000);
    camera.position.set(-60, 420, 700);
    camera.lookAt(70, 150, 0);

    V1 = new THREE.Vector3(); V2 = new THREE.Vector3(); V3 = new THREE.Vector3();
    COL2 = new THREE.Color();
    M4 = new THREE.Matrix4(); Q4 = new THREE.Quaternion(); EUL = new THREE.Euler(); COL = new THREE.Color();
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
    /* the speed blur draws the street on layer 0 and the rig sharp on layer 1 */
    hemi.layers.enableAll(); dirLight.layers.enableAll(); rim.layers.enableAll();
    dirLight.shadow.camera.layers.enableAll();

    buildWorld();
    buildRig();
    buildDrone();
    buildRival();
    buildCheckpoint();
    buildBridge();
    buildParticles();
    buildBooms();
    slopeG = new THREE.Group(); scene.add(slopeG);
    for (const o of [rigRoot, stackRoot, strapA, strapB, strapF, teleGood, telePerf, tickA, tickB, aimMarker, droneG, droneBeam, hazBird]) {
      if (o) { scene.remove(o); slopeG.add(o); }
    }
    ppScan();
    for (const it of worldG.userData.mids) it.g.traverse(o => { if (Array.isArray(o.material)) for (const m of o.material) if (m.emissiveMap) glowFaces.push(m); });
    resize();
    return true;
  }

  /* ---------------------------- environment --------------------------- */
  /* street scale vs the bike (tyre r ~21 ≈ 0.32 m, so 1 m ≈ 66 units) */
  const PED_S = 3.6, CAR_S = 2.95, TRUCK_S = 3.15;
  /* buildings: a storey is ~3 m; rows sit back so 2-4 floors leave sky above */
  const STOREY = 200, MID_Z = -1250, FAR_Z = -2100, FAR2_Z = -2800;

  /* ---------------------------- pedestrians ----------------------------
   * One GLB, packed by tools/build-pedestrians.mjs: a skinned, vertex-coloured
   * mesh per character with a walk (or run) clip. Models face -z, in metres.
   * The first 6 walk the front row, the rest the back row. The rival's crew
   * comes from the same file. */
  const PED_URL = 'assets/pedestrians.glb';
  const PED_M = 97;            // world units per metre: the shortest adult still shows a face over the parked cars
  const PED_CAST = [
    { id: 'office-worker' }, { id: 'baker' }, { id: 'kid-balloon' }, { id: 'gardener' }, { id: 'hipster' }, { id: 'granny' },
    { id: 'tourist' }, { id: 'student' }, { id: 'jogger', clip: 'Run', pace: 2.5 }, { id: 'postwoman' }, { id: 'cat-lady' }, { id: 'sundress-girl' },
  ];
  /* the rival's crew on its tower: x on the roof, turn towards the camera */
  const CREW_CAST = [
    { id: 'foreman', clip: 'Idle', x: -30, yaw: -2.05 }, { id: 'builder', clip: 'Cheer', x: 4, yaw: -1.85 }, { id: 'electrician', clip: 'Cheer', x: 30, yaw: -2.2 },
  ];
  const CREW_M = 23.5;         // tower units per metre, before RIV_TENANT_S
  function makeCrew(gltf, def, material) {
    const root = gltf.scene.getObjectByName(def.id), mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(gltf.animations.find(a => a.name === def.id + ':' + def.clip)).play();
    root.traverse(o => { if (o.isMesh) { o.material = material; o.castShadow = true; o.receiveShadow = true; } });
    root.rotation.y = def.yaw - Math.PI / 2;
    return { root, mixer, x: def.x };
  }
  /* ground covered by one clip cycle, in metres: twice the reach of a foot */
  function pedStride(root, mixer, clip) {
    let foot = null, lo = Infinity, hi = -Infinity;
    root.traverse(o => { if (!foot && o.isBone && /LeftFoot/.test(o.name)) foot = o; });
    const v = new THREE.Vector3();
    for (let i = 0; i < 16; i++) {
      mixer.setTime(i / 16 * clip.duration);
      root.updateMatrixWorld(true);
      foot.getWorldPosition(v);
      lo = Math.min(lo, v.z); hi = Math.max(hi, v.z);
    }
    return 2 * (hi - lo);
  }
  function makePed(gltf, def, i, material) {
    const g = gltf.scene.getObjectByName(def.id);
    const clip = gltf.animations.find(a => a.name === def.id + ':' + (def.clip || 'Walk'));
    /* the head looks at the player: turned inside the clip, as the mixer owns the bone */
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.42), q = new THREE.Quaternion();
    for (const t of clip.tracks) {
      if (!/Head(_\d+)?\.quaternion$/.test(t.name)) continue;
      for (let k = 0; k < t.values.length; k += 4) q.fromArray(t.values, k).multiply(turn).toArray(t.values, k);
    }
    const mixer = new THREE.AnimationMixer(g);
    const act = mixer.clipAction(clip); act.play();
    const p = SIM.world.PEDS[i % SIM.world.PEDS.length];
    const speed = p.sp * (PED_S / 1.12) * (def.pace || 1);
    /* cadence matches the ground covered, with a floor: true to scale, the slowest
     * strolls look like slow motion, and faster walkers would outrun the bike */
    act.timeScale = Math.max(0.7, speed * clip.duration / (pedStride(g, mixer, clip) * PED_M));
    g.traverse(o => { if (o.isMesh) { o.material = material; o.castShadow = true; o.receiveShadow = true; } });
    g.scale.setScalar(PED_M);
    g.rotation.y = -Math.PI / 2 - 0.38 - (i % 3) * 0.09;   // walking +x, turned slightly to camera
    g.position.z = i < 6 ? -650 : -700;
    Object.assign(g.userData, { mixer, speed, x0: p.x + i * 97, ph: p.ph });
    return g;
  }
  /* ------------------------- customer portraits ------------------------
   * One 128×128 bust per street character, rendered once from the loaded GLB
   * in a scene of its own (its own material: the shared ones are bent with the
   * road). Must run before makePed, which turns the head tracks. */
  const portraits = new Map();
  const PORTRAIT_PX = 128;
  function renderPortraits(gltf) {
    if (!renderer) return;
    const px = PORTRAIT_PX;
    const stage = new THREE.Scene();
    stage.add(new THREE.HemisphereLight(0xffffff, 0x9a8f9a, 0.95));
    const sun = new THREE.DirectionalLight(0xfff4dc, 0.62); sun.position.set(-0.7, 1.4, 2); stage.add(sun);
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const target = new THREE.WebGLRenderTarget(px, px, { samples: 4 });
    const buf = new Uint8Array(px * px * 4), head = new THREE.Vector3();
    const lin2srgb = v => v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    const oldTarget = renderer.getRenderTarget(), oldColor = renderer.getClearColor(new THREE.Color()), oldAlpha = renderer.getClearAlpha();
    const sm = renderer.shadowMap, oldShadow = sm.enabled, oldNeeds = sm.needsUpdate;
    try {
      sm.enabled = false;
      renderer.setClearColor(0x000000, 0);
      for (const def of PED_CAST) {
        const obj = gltf.scene.getObjectByName(def.id);
        const clip = ['Idle', 'Walk', def.clip].map(c => gltf.animations.find(a => a.name === def.id + ':' + c)).find(Boolean);
        if (!obj || !clip) continue;
        const parent = obj.parent, yaw = obj.rotation.y, mixer = new THREE.AnimationMixer(obj), mats = [];
        try {
          mixer.clipAction(clip).play(); mixer.setTime(0);
          obj.traverse(o => { if (o.isMesh) { mats.push([o, o.material, o.frustumCulled]); o.material = material; o.frustumCulled = false; } });
          stage.add(obj);
          obj.rotation.y = Math.PI - 0.38;          // the model faces -z: turn it to the camera
          obj.updateMatrixWorld(true);
          let bone = null;
          obj.traverse(o => { if (!bone && o.isBone && /Head(_\d+)?$/.test(o.name)) bone = o; });
          if (bone) {
            bone.getWorldPosition(head);
            cam.position.set(head.x, head.y + 0.18, head.z + 2); cam.lookAt(head.x, head.y + 0.13, head.z);
            renderer.setRenderTarget(target); renderer.clear(); renderer.render(stage, cam);
            renderer.readRenderTargetPixels(target, 0, 0, px, px, buf);
            const cv = document.createElement('canvas'); cv.width = cv.height = px;
            const ctx = cv.getContext('2d'), img = ctx.createImageData(px, px);
            for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
              const i = ((px - 1 - y) * px + x) * 4, o = (y * px + x) * 4, a = buf[i + 3];
              /* render targets are linear (r152) and edge pixels premultiplied */
              for (let c = 0; c < 3; c++) img.data[o + c] = a ? Math.round(255 * lin2srgb(Math.min(1, buf[i + c] / a))) : 0;
              img.data[o + 3] = a;
            }
            ctx.putImageData(img, 0, 0);
            portraits.set(def.id, cv);
          }
        } finally {                               // the street needs this walker back, whatever happened
          mixer.stopAllAction(); mixer.uncacheRoot(obj);
          obj.rotation.y = yaw;
          for (const [o, m, f] of mats) { o.material = m; o.frustumCulled = f; }
          stage.remove(obj);
          if (parent) parent.add(obj);
        }
      }
    } finally {
      renderer.setRenderTarget(oldTarget);
      renderer.setClearColor(oldColor, oldAlpha);
      sm.enabled = oldShadow; sm.needsUpdate = oldNeeds;
      target.dispose(); material.dispose();
    }
  }
  function portrait(id) { return portraits.get(id) || null; }

  function loadPedestrians() {
    if (typeof THREE.GLTFLoader !== 'function') { console.warn('R3D: GLTFLoader missing — no pedestrians'); return; }
    new THREE.GLTFLoader().load(PED_URL, (gltf) => {
      const material = new THREE.MeshLambertMaterial({ vertexColors: true });
      try { renderPortraits(gltf); } catch (e) { console.warn('R3D: portraits failed', e); }
      const peds = PED_CAST.map((def, i) => makePed(gltf, def, i, material));
      for (const g of peds) { cityG.add(g); worldG.userData.peds.push(g); }
      for (const def of CREW_CAST) {
        const tn = makeCrew(gltf, def, material);
        rivalG.add(tn.root); rivalTenants.push(tn);
      }
      ppScan();   // they arrive after init: bend them with the road too
    }, undefined, (err) => console.warn('R3D: pedestrians failed to load', err));
  }

  /* ----------------------------- districts -----------------------------
   * Every signature level is a district with its own light, paint, scenery and
   * weather. The border is a line across the road, just past the delivery stop:
   * the next district is already in view on arrival and scrolls in with the
   * street, while sky and light change as the rig rides over the line.
   * tint: [colour at the role's usual brightness, strength]; mul dims the world
   * (never the rig), so the tower stands out at night. */
  const MOODS = {
    day: {
      sky: [[22, 126, 227], [91, 198, 250], [255, 235, 194]], cloud: '#ffffff', cloudA: 1,
      hemi: '#dfedff', ground: '#6a9a4e', hemiK: 1, dir: '#fff2d8', dirK: 1, rim: '#88b4ff',
      sun: '#ffed96', glowA: 0.8, sunY: 1436, sunS: 1, windows: 0, lamp: 0, stars: 0, fog: 1, mul: '#ffffff', tint: {},
    },
    bridge: {              // amber sunset over a brick town
      sky: [[74, 84, 168], [226, 138, 140], [255, 220, 150]], cloud: '#ffd2b4', cloudA: 0.95,
      hemi: '#f4e4ea', ground: '#a8805c', hemiK: 1, dir: '#ffe0b0', dirK: 1.08, rim: '#ff9a6a',
      sun: '#ffd27a', glowA: 1, sunY: 830, sunS: 1.75, windows: 0.35, lamp: 0.35, stars: 0, fog: 0.95, mul: '#e8d8dc',
      tint: { lane: ['#a9a052', 0.95], leaf: ['#d9702c', 0.95], water: ['#8c7460', 0.95], dirt: ['#94665a', 0.8],
        road: ['#443c50', 0.8], walk: ['#d8b49a', 0.6], bld: ['#94607c', 0.72], far: ['#c08aa4', 0.85] },
    },
    fireworks: {           // night on the harbour
      sky: [[10, 14, 52], [38, 40, 112], [150, 78, 150]], cloud: '#6a68b0', cloudA: 0.55,
      hemi: '#ccd2ff', ground: '#5a68a6', hemiK: 1.12, dir: '#f2ecff', dirK: 0.92, rim: '#ff8ad0',
      sun: '#fff6dc', glowA: 0.45, sunY: 1500, sunS: 0.62, windows: 1, lamp: 1, stars: 1, fog: 1, mul: '#969cd6',
      tint: { lane: ['#2c6a72', 0.9], leaf: ['#2f8a7c', 0.8], water: ['#2f74d0', 1], dirt: ['#8a6a5a', 0.7],
        road: ['#3a3f66', 0.8], walk: ['#a890b0', 0.6], bld: ['#6a64b4', 0.6], far: ['#4a50a4', 0.9] },
    },
    bank: {                // rain on pale marble
      sky: [[62, 84, 104], [120, 148, 162], [196, 208, 204]], cloud: '#8fa2b0', cloudA: 1,
      hemi: '#dbe8ee', ground: '#5c7672', hemiK: 1.08, dir: '#e6eef0', dirK: 0.72, rim: '#a8d8e0',
      sun: '#eef4f0', glowA: 0.3, sunY: 1436, sunS: 0.7, windows: 0.75, lamp: 0.55, stars: 0, fog: 0.8, mul: '#c6d4da',
      tint: { lane: ['#47756a', 0.9], leaf: ['#2f7060', 0.9], water: ['#5f8088', 0.95], dirt: ['#8f9a98', 0.9],
        road: ['#2a3440', 0.9], walk: ['#aab8be', 0.85], bld: ['#dcdcd2', 0.85], far: ['#9ab2bc', 0.9] },
    },
    ice: {                 // pink dawn, everything iced
      sky: [[126, 150, 240], [240, 170, 220], [255, 238, 214]], cloud: '#ffe2f2', cloudA: 1,
      hemi: '#ffeaf6', ground: '#b8d8e8', hemiK: 1.05, dir: '#fff0e8', dirK: 1, rim: '#ffb0e0',
      sun: '#fff0c8', glowA: 0.7, sunY: 1100, sunS: 1.15, windows: 0, lamp: 0, stars: 0, fog: 0.95, mul: '#ffffff',
      tint: { lane: ['#dcf0f6', 0.95], leaf: ['#ff9cc8', 0.92], water: ['#96dcf0', 0.95], dirt: ['#f2c0d8', 0.9],
        road: ['#6a6488', 0.75], walk: ['#fbe4ee', 0.85], bld: ['#ffc4dc', 0.42], far: ['#e8c4ee', 0.85] },
    },
  };
  /* what a mesh is painted as: usual brightness, greens only, one colour per
   * object (1) or per instance (2) instead of along the road (0) */
  const ROLES = {
    lane: [0.32, 1, 0], leaf: [0.3, 1, 1], water: [0.4, 0, 0], dirt: [0.4, 0, 0], road: [0.05, 0, 0],
    walk: [0.6, 0, 0], bld: [0.42, 0, 1], far: [0.75, 0, 2], none: [1, 0, 0], set: [1, 0, 0], glow: [1, 0, 0],
  };
  const PPD = { ppEdge: { value: 1e6 }, ppMulA: { value: new THREE.Vector3() }, ppMulB: { value: new THREE.Vector3() } };
  const ppRoles = {};
  function ppRole(name) {
    let u = ppRoles[name];
    if (!u) {
      const [ref, green, obj] = ROLES[name];
      u = ppRoles[name] = { ppTintA: { value: new THREE.Vector4() }, ppTintB: { value: new THREE.Vector4() },
        ppRef: { value: ref }, ppGreen: { value: green }, ppObj: { value: obj },
        ppMulK: { value: name === 'glow' ? 0 : name === 'set' ? 0.45 : 1 } };
    }
    return u;
  }
  const PP_VERT = 'uniform float ppObj;\nvarying float ppVX;\n';
  const PP_TAG = [
    '',
    'vec4 ppO = vec4( 0.0, 0.0, 0.0, 1.0 );',
    '#ifdef USE_INSTANCING',
    '  if ( ppObj > 1.5 ) ppO = instanceMatrix * ppO;',
    '#endif',
    'ppVX = ppObj > 0.5 ? ( modelMatrix * ppO ).x : ppW.x;'].join('\n');
  const PP_FRAG = ['uniform float ppEdge, ppRef, ppGreen, ppMulK, ppObj;', 'uniform vec4 ppTintA, ppTintB;', 'uniform vec3 ppMulA, ppMulB;', 'varying float ppVX;', ''].join('\n');
  const PP_PAINT = [
    '#include <color_fragment>',
    'float ppW2 = ppObj > 0.5 ? 40.0 : 200.0;',    // objects change whole, the ground fades
    'float ppT = smoothstep( ppEdge - ppW2, ppEdge + ppW2, ppVX );',
    'vec4 ppC = mix( ppTintA, ppTintB, ppT );',
    'float ppL = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / ppRef;',
    'float ppM = ppGreen > 0.5 ? clamp( ( diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) ) * 12.0, 0.0, 1.0 ) : 1.0;',
    'diffuseColor.rgb = mix( diffuseColor.rgb, ppC.rgb * ppL, ppC.a * ppM );',
    'diffuseColor.rgb *= mix( vec3( 1.0 ), mix( ppMulA, ppMulB, ppT ), ppMulK );'].join('\n');

  const DIST = { route: null, stop: 0, d: 0, a: 'day', b: 'day', edge: null, k: 0, dirty: true };
  const GATE = 270;                                // the border stands this far past the stop
  function districtAt(x) { return DIST.edge === null || x < DIST.edge ? DIST.a : DIST.b; }
  function syncDistrict() {
    const r = SIM.route, d = SIM.dist * 14, D = DIST;
    const here = r && r.level || 'day', next = r && r.nextLevel || 'day';
    const right = 420 + 1800 * viewW() / viewH();  // out of view past this, even at the skyline
    const set = (a, b, edge) => { D.a = a; D.b = b; D.edge = edge; D.dirty = true; };
    if (r !== D.route) { D.route = r; D.stop = r ? r.stop : 0; set(here, here, null); }   // a new run is a cut
    else if (D.edge !== null) D.edge -= d - D.d;
    D.d = d;
    if (r && r.stop !== D.stop) {
      D.stop = r.stop;
      if (D.edge !== null && D.b === here) D.edge = Math.min(D.edge, right);   // failed early: bring it closer
      else if (D.a !== here) set(D.a, here, right);
      else set(here, here, null);
    }
    if (D.edge !== null && D.edge < -right) set(D.b, D.b, null);
    if (D.edge === null && r && r.phase === 'ride' && next !== D.a) {
      const x = GATE + r.legLeft * TERRAIN.PPM;
      if (x < right) set(D.a, next, x);
    }
    const t = D.edge === null ? 0 : clamp((340 - D.edge) / 860, 0, 1);
    D.k = t * t * (3 - 2 * t);
    PPD.ppEdge.value = D.edge === null ? 1e6 : D.edge;
    if (!D.dirty) return;
    D.dirty = false;
    const A = MOODS[D.a], B = MOODS[D.b];
    PPD.ppMulA.value.setFromColor(COL.set(A.mul)); PPD.ppMulB.value.setFromColor(COL.set(B.mul));
    for (const name in ROLES) {
      const u = ppRole(name), ta = A.tint[name], tb = B.tint[name];
      const put = (v, own, other) => { COL.set((own || other || ['#ffffff'])[0]); v.set(COL.r, COL.g, COL.b, own ? own[1] : 0); };
      put(u.ppTintA.value, ta, tb); put(u.ppTintB.value, tb, ta);
    }
  }
  /* the blended light of this frame */
  const MOOD = { sky: null };
  const moodRamps = {};
  function syncMood() {
    const A = MOODS[DIST.a], B = MOODS[DIST.b], k = DIST.k;
    if (!MOOD.sky) {
      MOOD.sky = new Float32Array(daySky.length);
      for (const c of ['cloud', 'hemi', 'ground', 'dir', 'rim', 'sun']) MOOD[c] = new THREE.Color();
      for (const id in MOODS) moodRamps[id] = skyRamp(...MOODS[id].sky);
    }
    const sa = moodRamps[DIST.a], sb = moodRamps[DIST.b];
    for (let i = 0; i < sa.length; i++) MOOD.sky[i] = lerp(sa[i], sb[i], k);
    for (const c of ['cloud', 'hemi', 'ground', 'dir', 'rim', 'sun']) MOOD[c].set(A[c]).lerp(COL.set(B[c]), k);
    for (const n of ['cloudA', 'hemiK', 'dirK', 'glowA', 'sunY', 'sunS', 'windows', 'lamp', 'stars', 'fog']) MOOD[n] = lerp(A[n], B[n], k);
    MOOD.own = lerp(DIST.a === 'day' ? 0 : 1, DIST.b === 'day' ? 0 : 1, k);  // how far from the everyday look
  }

  /* ------------------------- district scenery --------------------------
   * Four slots of 700 units behind the street, each merged to one or two
   * draws. A slot shows the set of the district it stands in. */
  let setMat = null, setGlow = null, train = null, trainX = null;
  const wheelsF = [];
  function setMesh(parts, glow) {
    if (!setMat) {
      setMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      setGlow = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    }
    const m = new THREE.Mesh(mergedGeo(parts), glow ? setGlow : setMat);
    if (!glow) { m.castShadow = true; m.receiveShadow = true; }
    m.userData.role = glow ? 'glow' : 'set';
    return m;
  }
  function viaductGeo() {
    const s = new THREE.Shape();
    s.moveTo(-350, 0); s.lineTo(350, 0); s.lineTo(350, 330); s.lineTo(-350, 330); s.closePath();
    for (const c of [-175, 175]) {
      const h = new THREE.Path();
      h.moveTo(c - 128, 0.1); h.lineTo(c - 128, 150); h.absarc(c, 150, 128, Math.PI, 0, true); h.lineTo(c + 128, 0.1); h.closePath();
      s.holes.push(h);
    }
    return new THREE.ExtrudeGeometry(s, { depth: 80, bevelEnabled: false, curveSegments: 9 });
  }
  const BULBS = ['#ffd23a', '#ff6fae', '#5fd0ff', '#ffffff', '#ff8a2a'];
  const SPARKS = ['#ffc21a', '#ff4f9a', '#3fc4ff', '#7dff6a', '#ff7a2a'];
  const SETS = {
    bridge(g) {            // brick railway viaduct, unbroken from slot to slot
      const p = [[viaductGeo(), '#a8584e', 1, 1, 1, 0, 0, -1060]];
      const cream = '#e3c49a', dark = '#7c4640';
      p.push([boxGeo, cream, 700, 12, 96, 0, 318, -1020], [boxGeo, dark, 700, 30, 12, 0, 345, -978], [boxGeo, cream, 700, 8, 18, 0, 362, -978]);
      for (const x of [-350, 0, 350]) p.push([boxGeo, dark, 50, 318, 16, x, 159, -976], [boxGeo, cream, 60, 14, 22, x, 150, -974], [boxGeo, cream, 60, 20, 24, x, 10, -974]);
      for (const c of [-175, 175]) for (let i = 0; i <= 8; i++) {
        const a = Math.PI * i / 8;
        p.push([boxGeo, i % 2 ? cream : '#c98a6a', 28, 46, 10, c + Math.cos(a) * 146, 150 + Math.sin(a) * 146, -976, 0, a - Math.PI / 2]);
      }
      g.add(setMesh(p));
    },
    fireworks(g, i) {      // ferris wheel, or boats on the canal; bulbs strung along the quay
      const p = [], l = [];
      if (i % 2 === 0) {
        const wheel = new THREE.Group(), R = 235, w = [], wl = [], cab = ['#ff5a68', '#ffd23a', '#45a8f0', '#a65ee8'];
        for (let k = 0; k < 16; k++) {
          const a = k * TAU / 16, x = Math.cos(a), y = Math.sin(a);
          if (k < 8) w.push([boxGeo, '#c9c4ea', R * 2, 6, 6, 0, 0, 0, 0, a]);
          w.push([boxGeo, '#f2eeff', R * 0.4, 9, 14, x * R * 0.98, y * R * 0.98, 0, 0, a + Math.PI / 2]);
          if (k % 2) w.push([sphGeo, cab[(k >> 1) % 4], 24, 21, 20, x * R, y * R, 16]);
          wl.push([sphGeo, BULBS[k % 5], 7, 7, 7, x * (R + 12), y * (R + 12), 12], [sphGeo, '#ffe9a3', 4.5, 4.5, 4.5, x * R * 0.55, y * R * 0.55, 8]);
        }
        w.push([cylGeo, '#ff5a68', 30, 26, 30, 0, 0, 0, Math.PI / 2]);
        wheel.add(setMesh(w), setMesh(wl, true)); wheel.position.set(0, 300, -1090);
        g.add(wheel); wheelsF.push(wheel);
        for (const s of [-1, 1]) p.push([boxGeo, '#8f8ac8', 16, 325, 16, s * 78, 152, -1090, 0, s * 0.5]);
        p.push([boxGeo, '#5c4a72', 330, 22, 90, 0, 11, -1080]);
      } else {
        for (const [x, hull, sail, s] of [[-190, '#ff6a5e', '#fff1dc', 1], [130, '#3a9ef0', '#ffd9a0', 1.25]]) {
          p.push([boxGeo, hull, 120 * s, 26 * s, 44, x, 20 * s, -960], [boxGeo, '#fff6e4', 128 * s, 7, 50, x, 34 * s, -960]);
          p.push([coneGeo, hull, 22, 46 * s, 22, x + 76 * s, 20 * s, -960, 0, -Math.PI / 2], [cylGeo, '#8a5a3a', 4, 230 * s, 4, x, 140 * s, -960]);
          for (const q of [-1, 1]) p.push([cone4Geo(), sail, 92 * s, 170 * s, 5, x + q * 30 * s, 150 * s, -960]);
          l.push([sphGeo, '#ffd23a', 7, 7, 7, x, 260 * s, -960]);
        }
      }
      for (const x of [-350, 0]) p.push([cylGeo, '#4a4a72', 5, 300, 5, x, 150, -770]);
      for (let k = 0; k < 20; k++) {
        const u = (k % 10 + 0.5) / 10, x = -350 + (k / 10 | 0) * 350 + u * 350;
        l.push([sphGeo, BULBS[k % 5], 8.5, 10, 8.5, x, 292 - 62 * 4 * u * (1 - u), -770]);
      }
      g.add(setMesh(p), setMesh(l, true));
    },
    bank(g, i) {           // marble colonnade, or a gold statue on stacked coins
      const p = [], m = '#e6e2d4', m2 = '#c9c6ba', gold = '#ffc93c', goldD = '#c98f1c';
      if (i % 2 === 0) {
        p.push([boxGeo, m2, 640, 16, 120, 0, 8, -1010], [boxGeo, m, 610, 14, 100, 0, 23, -1010]);
        for (let k = 0; k < 7; k++) {
          const x = -270 + k * 90;
          p.push([cylGeo, m, 19, 290, 19, x, 175, -1000], [boxGeo, m2, 52, 14, 52, x, 37, -1000], [boxGeo, gold, 50, 15, 50, x, 325, -1000]);
        }
        p.push([boxGeo, m, 640, 44, 96, 0, 354, -1005], [boxGeo, gold, 644, 7, 100, 0, 380, -1005], [boxGeo, m2, 664, 14, 112, 0, 391, -1005]);
        for (const x of [-290, 0, 290]) p.push([sphGeo, gold, 25, 25, 25, x, 420, -1005]);
      } else {
        for (const [x, n, r] of [[-150, 5, 62], [150, 7, 56], [0, 10, 78]]) {
          for (let k = 0; k < n; k++) p.push([cylGeo, k % 2 ? gold : goldD, r, 22, r, x + (k * 7) % 9 - 4, 11 + k * 22, -990 + (x ? 40 : 0)]);
        }
        p.push([cylGeo, gold, 74, 16, 74, 0, 300, -990, Math.PI / 2], [cylGeo, goldD, 54, 20, 54, 0, 300, -990, Math.PI / 2], [boxGeo, '#fff0b8', 15, 62, 24, 0, 300, -990]);
      }
      g.add(setMesh(p));
    },
    ice(g, i) {            // lollipops and candy canes, or cupcakes; snow banks all along
      const p = [];
      const lolly = (x, h, r, c1, c2, z) => {
        p.push([cylGeo, '#ffffff', 7, h, 7, x, h / 2, z]);
        [[r, c1], [r * 0.76, c2], [r * 0.52, c1], [r * 0.26, c2]].forEach(([q, c], k) => p.push([cylGeo, c, q, 16 + k * 5, q, x, h + r * 0.8, z, Math.PI / 2]));
      };
      if (i % 2 === 0) {
        lolly(-210, 250, 84, '#ff6fae', '#fff6fa', -980); lolly(40, 330, 96, '#5fd0ff', '#ffffff', -1010); lolly(230, 210, 70, '#a65ee8', '#ffe2f2', -970);
        for (const x of [-90, 140]) for (let k = 0; k < 13; k++) {
          const c = k % 2 ? '#ffffff' : '#f0384a';
          if (k < 8) p.push([cylGeo, c, 13, 27, 13, x, 13 + k * 26, -930]);
          else { const a = Math.PI * (k - 8) / 4; p.push([sphGeo, c, 14, 14, 14, x + 38 - Math.cos(a) * 38, 216 + Math.sin(a) * 38, -930]); }
        }
      } else {
        for (const [x, s, cup, top] of [[-180, 1, '#ff8a2a', '#fff6fa'], [130, 1.35, '#45a8f0', '#ffb3d6']]) {
          p.push([cylGeo, cup, 88 * s, 120 * s, 88 * s, x, 60 * s, -990]);
          for (let k = 0; k < 9; k++) { const a = Math.PI * k / 8; p.push([boxGeo, '#ffffff', 7, 118 * s, 7, x + Math.cos(a) * 87 * s, 60 * s, -990 + Math.sin(a) * 87 * s]); }
          [[106, 142], [82, 196], [56, 244], [28, 284]].forEach(([r, y]) => p.push([sphGeo, top, r * s, 40 * s, r * s, x, y * s, -990]));
          p.push([sphGeo, '#e0244a', 24 * s, 24 * s, 24 * s, x, 322 * s, -990]);
        }
      }
      for (let k = 0; k < 7; k++) p.push([sphGeo, k % 2 ? '#ffffff' : '#e6f4fb', 74, 24 + (k * 13) % 17, 40, -300 + k * 100, 0, -868]);
      g.add(setMesh(p));
    },
  };
  function cone4Geo() { return cone4Geo.g || (cone4Geo.g = new THREE.CylinderGeometry(0.02, 0.5, 1, 4)); }
  /* weather and sky life: a few pooled instanced meshes outside the bent world */
  const WX_N = 150, FW_N = 4, FW_P = 40;
  const WEATHER = {        // colours, size, fall speed, own drift, sway, share of the pool
    bridge: { cols: ['#ff9a2e', '#e8622c', '#ffc93c', '#c94a2a'], s: [9, 2, 7], vy: 58, vx: 60, sway: 26, share: 0.36, spin: 1 },
    bank: { cols: ['#d4e6f0', '#b9d2e2'], s: [2, 52, 2], vy: 980, vx: 170, sway: 0, share: 1, spin: 0 },
    ice: { cols: ['#ffffff', '#ffffff', '#ff6fae', '#ffffff', '#5fd0ff', '#ffffff', '#ffd23a'], s: [6, 6, 6], vy: 66, vx: 24, sway: 20, share: 0.75, spin: 1 },
  };
  let wxInst = null, fwInst = null, lampPool = null, nightStars = null;
  const lampGlows = [], glowFaces = [];
  function buildDistricts() {
    const sets = worldG.userData.sets = {};
    for (const id in SETS) {
      sets[id] = [];
      for (let i = 0; i < MARK_N; i++) {
        const g = new THREE.Group(); SETS[id](g, i); g.visible = false; cityG.add(g); sets[id].push(g);
      }
    }
    /* the train: engine first, it runs to the left along the viaduct */
    const p = [], win = [];
    for (let c = 0; c < 4; c++) {
      const x = c * 172, col = c ? ['#2f7f8c', '#d9a53c', '#2f7f8c'][c - 1] : '#c23b34';
      p.push([boxGeo, col, 158, 62, 52, x, 51, 0], [boxGeo, '#f3e2c0', 160, 9, 54, x, 60, 0], [boxGeo, '#3a3440', 150, 14, 44, x, 13, 0], [boxGeo, '#4a4352', 162, 9, 58, x, 86, 0]);
      for (const w of [-52, 0, 52]) { p.push([cylGeo, '#241f2a', 13, 54, 13, x + w, 12, 0, Math.PI / 2]); win.push([boxGeo, '#ffe2a0', 30, 22, 2, x + w, 62, 27.5]); }
    }
    p.push([cylGeo, '#3a3440', 13, 44, 13, -48, 108, 0], [coneGeo, '#ffd23a', 18, 30, 18, -92, 24, 0, 0, Math.PI / 2]);
    train = new THREE.Group(); train.add(setMesh(p), setMesh(win, true));
    train.position.set(0, 330, -1020); train.visible = false; cityG.add(train);

    const loose = o => new THREE.MeshBasicMaterial(Object.assign({ color: '#ffffff', fog: false }, o));
    wxInst = new THREE.InstancedMesh(boxGeo, loose({ transparent: true, opacity: 0.85, depthWrite: false }), WX_N);
    fwInst = new THREE.InstancedMesh(sphGeo, loose({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), FW_N * FW_P);
    for (const m of [wxInst, fwInst]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0;
      for (let i = 0; i < m.instanceMatrix.count; i++) m.setColorAt(i, COL.set('#ffffff'));
      scene.add(m);
    }
    /* light pools on the pavement and a halo on every street lamp */
    const pool = glowTexture('rgba(255,186,84,');
    lampPool = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ map: pool, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }), worldG.userData.lamps.length);
    lampPool.frustumCulled = false; lampPool.renderOrder = 3; lampPool.userData.role = 'glow'; cityG.add(lampPool);
    for (const lamp of worldG.userData.lamps) {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: pool, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      halo.scale.set(62, 62, 1); halo.position.set(-30, 88, 0); lamp.add(halo); lampGlows.push(halo);
    }
    const n = 150, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = hash(i, 1) * 6400 - 3200; pos[i * 3 + 1] = 500 + hash(i, 2) * 1900; pos[i * 3 + 2] = -3450; }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    nightStars = new THREE.Points(gg, new THREE.PointsMaterial({ color: 0xfff4dc, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    nightStars.frustumCulled = false; scene.add(nightStars);
  }
  function hash(i, k) { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); }

  function syncDistrictScenery(dt, d, cityA) {
    const calm = !!(SIM.settings && SIM.settings.motion === false), t = SIM.t;
    for (const id in worldG.userData.sets) {
      const list = worldG.userData.sets[id];
      for (let i = 0; i < list.length; i++) {
        const g = list[i];
        g.position.x = wrap(i * MARK_GAP - d, MARK_N * MARK_GAP) - 1100;
        g.visible = districtAt(g.position.x) === id;
      }
    }
    if (!calm) for (const w of wheelsF) w.rotation.z = t * 0.12;
    /* the train needs track under all of it: it leaves once the viaduct fills the view */
    const right = 420 + 1800 * viewW() / viewH(), allBridge = DIST.edge === null && DIST.a === 'bridge';
    if (trainX === null && allBridge && !calm && cityA > 0.5) trainX = Math.min(right, 1500);
    if (trainX !== null) {
      trainX -= dt * 330;
      if (trainX < -right - 700 || !(DIST.a === 'bridge' || DIST.b === 'bridge')) trainX = null;
    }
    train.visible = trainX !== null && districtAt(trainX) === 'bridge' && districtAt(trainX + 600) === 'bridge';
    if (train.visible) train.position.x = trainX;

    /* windows, lamps, stars */
    for (const m of glowFaces) m.emissiveIntensity = MOOD.windows;
    lampPool.visible = MOOD.lamp > 0.01;
    lampPool.material.opacity = MOOD.lamp * 0.75;
    for (let i = 0; i < lampGlows.length; i++) {
      lampGlows[i].visible = lampPool.visible; lampGlows[i].material.opacity = MOOD.lamp * 0.8;
      M4.compose(V1.set(worldG.userData.lamps[i].position.x, 2.4, -530), FLATQ, V2.set(150, 80, 1));
      lampPool.setMatrixAt(i, M4);
    }
    lampPool.instanceMatrix.needsUpdate = true;
    nightStars.material.opacity = MOOD.stars * cityA; nightStars.visible = nightStars.material.opacity > 0.01;

    /* weather falls behind the tower only, and stays below the clouds */
    let n = 0;
    if (!calm && cityA > 0.05 && (WEATHER[DIST.a] || WEATHER[DIST.b])) {
      const span = 900 + 900 * viewW() / viewH(), top = 1050, max = lowMode ? WX_N >> 1 : WX_N;
      for (let i = 0; i < max; i++) {
        const h1 = hash(i, 3), h2 = hash(i, 4), h3 = hash(i, 5);
        const probe = wrap(h1 * span * 2 - d, span * 2) - span;      // moves with the street: a soft front of rain
        const w = WEATHER[districtAt(probe + (h2 - 0.5) * 420)];
        if (!w || h3 > w.share) continue;
        const x = wrap(h1 * span * 2 - d - t * w.vx, span * 2) - span;
        const y = wrap(h2 * top - t * w.vy * (0.8 + 0.4 * h3), top) - 40, z = -70 - h3 / w.share * 420;
        if (w.spin) Q4.setFromEuler(EUL.set(t * (1 + h1 * 2) + i, i, t * (0.6 + h2))); else Q4.setFromEuler(EUL.set(0, 0, -0.17));
        const s = cityA * (0.75 + 0.5 * h1);
        M4.compose(V1.set(x + Math.sin(t * (0.8 + h2) + i) * w.sway, y, z), Q4, V2.set(w.s[0] * s, w.s[1] * s, w.s[2] * s));
        wxInst.setMatrixAt(n, M4); wxInst.setColorAt(n, COL.set(w.cols[i % w.cols.length])); n++;
      }
      wxInst.instanceMatrix.needsUpdate = true; wxInst.instanceColor.needsUpdate = true;
    }
    wxInst.count = n; wxInst.visible = n > 0;

    /* fireworks high over the harbour, to the sides of the tower */
    n = 0;
    const night = (DIST.a === 'fireworks' ? 1 - DIST.k : 0) + (DIST.b === 'fireworks' ? DIST.k : 0);
    if (night > 0.35 && !calm && cityA > 0.4) {
      const half = 1250 * viewW() / viewH();
      for (let b = 0; b < FW_N; b++) {
        const life = t / 2.9 + b / FW_N, round = Math.floor(life), u = life - round;
        const seed = round * 7 + b * 31, side = (b + round) % 2 ? 1 : -1;
        const cx = 40 + side * half * (0.4 + 0.5 * hash(seed, 6)), cy = 830 + hash(seed, 7) * 480, col = SPARKS[seed % 5];
        for (let i = 0; i < FW_P; i++) {
          const a = i * 2.39996, e = 1 - Math.pow(1 - u, 3), r = (150 + 150 * hash(seed, 8)) * e * (0.35 + 0.65 * hash(i, 9));
          const s = (9 + 9 * hash(i, 10)) * (1 - u * u) * night;
          M4.makeScale(s, s, s); M4.setPosition(cx + Math.cos(a) * r, cy + Math.sin(a) * r - 90 * u * u, -1900);
          fwInst.setMatrixAt(n, M4); fwInst.setColorAt(n, COL.set(i % 5 ? col : '#ffffff')); n++;
        }
      }
      fwInst.instanceMatrix.needsUpdate = true; fwInst.instanceColor.needsUpdate = true;
    }
    fwInst.count = n; fwInst.visible = n > 0;
  }

  /* ----------------------------- landmarks -----------------------------
   * One per signature level, four copies behind the road so one is nearly
   * always in view. */
  const MARK_Z = -750, MARK_N = 4, MARK_GAP = 700, MARK_CLEAR = 90;
  const markXs = [];             // visible landmarks this frame
  function nearMark(g) {
    if (g.position.z >= 0) return false;
    for (let i = 0; i < markXs.length; i++) if (Math.abs(markXs[i] - g.position.x) < MARK_CLEAR * 1.5) return true;
    return false;
  }
  const MARK_S = { bridge: 1.8, fireworks: 1.35, bank: 1.3, ice: 1.4 };
  function cone4(hex, w, h, d, x, y, z) {           // square-based roof / pediment
    const geo = cone4.geo || (cone4.geo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4));
    return piece(geo, mat(hex), w, h, d, x, y, z);
  }
  function maxSignTexture() {
    return cachedTex('max12', 216, 88, drawMaxSign);
  }
  function drawMaxSign(g) {
    g.fillStyle = '#ffd447'; g.font = '900 53px "Barlow Condensed", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('\u25bc ' + ((window.I18N && I18N.t) ? I18N.t('sign.max', { n: 12 }) : 'MAX 12'), 108, 46, 204);
  }
  const LANDMARKS = {
    bridge(g) {            // height-limit sign
      g.add(tube(0, 0, 0, 0, 138, 0, 5, mat('#516980')));
      g.add(piece(boxGeo, mat('#ffd447'), 120, 56, 10, 0, 162, 0));
      g.add(piece(boxGeo, mat('#142742'), 108, 44, 1, 0, 162, 5.5));
      g.add(at(plane(108, 44, decalMat('max12', maxSignTexture())), 0, 162, 6.4));
      for (let i = 0; i < 6; i++) g.add(piece(boxGeo, mat('#1d1a16'), 10, 7, 11, -50 + i * 20, 187, 0));
    },
    fireworks(g) {         // lighthouse, three giant rockets, water
      [34, 31, 28, 25, 22].forEach((r, i) =>
        g.add(piece(cylGeo, mat(i % 2 ? '#fff1bc' : '#e95443'), r, 46, r, 0, 23 + i * 46, 0)));
      g.add(piece(sphGeo, mat('#ffe9a3', 'e'), 18, 18, 18, 0, 244, 0));
      g.add(piece(coneGeo, mat('#a93736'), 26, 30, 26, 0, 273, 0));
      [['#45a8f0', -104, 62], ['#a65ee8', -66, 100], ['#ff8a2a', 80, 80]].forEach(([hex, x, y]) => {
        g.add(tube(x, 0, 10, x, y, 10, 1.6, mat('#54371b')));
        g.add(piece(cylGeo, mat(hex), 10, 70, 10, x, y + 35, 10));
        g.add(piece(coneGeo, mat('#ffd23a'), 14, 28, 14, x, y + 84, 10));
      });
      g.add(piece(boxGeo, mat('#3a9ec8'), 300, 3, 60, 0, 1.5, 24));
    },
    bank(g) {              // columned bank front
      g.add(piece(boxGeo, mat('#c9bfa8'), 260, 10, 74, 0, 5, 0));
      g.add(piece(boxGeo, mat('#c9bfa8'), 244, 10, 66, 0, 15, 0));
      g.add(piece(boxGeo, mat('#516980'), 224, 130, 16, 0, 85, -20));   // shaded wall behind the columns
      for (const x of [-100, -36, 36, 100]) {
        g.add(piece(cylGeo, mat('#f4ead2'), 14, 130, 14, x, 85, 12));
        g.add(piece(boxGeo, mat('#e8e0d0'), 36, 8, 36, x, 146, 12));
      }
      g.add(piece(boxGeo, mat('#e8e0d0'), 260, 26, 60, 0, 163, 0));
      g.add(cone4('#346282', 276, 74, 50, 0, 213, 0));
      for (const [hex, r, d] of [['#ffc93c', 30, 8], ['#c9880f', 21, 10]]) {
        const coin = piece(cylGeo, mat(hex), r, d, r, 0, 205, 26);
        coin.rotation.x = Math.PI / 2; g.add(coin);
      }
    },
    ice(g) {               // giant soft-serve on a kiosk
      g.add(piece(boxGeo, mat('#8bd7f7'), 130, 80, 70, 0, 40, 0));
      g.add(piece(boxGeo, mat('#142742'), 70, 30, 2, 0, 44, 35.5));
      for (let i = 0; i < 6; i++) g.add(piece(boxGeo, mat(i % 2 ? '#fbf7ee' : '#ff6fae'), 24, 14, 92, -60 + i * 24, 85, 2));
      const cone = piece(coneGeo, mat('#e39a4c'), 42, 90, 42, 0, 137, 0);
      cone.rotation.z = Math.PI; g.add(cone);
      [['#fbf7ee', 44, 188], ['#ff8fc0', 34, 240], ['#b9ecff', 23, 280]].forEach(([hex, r, y]) =>
        g.add(piece(sphGeo, mat(hex), r, r * 0.82, r, 0, y, 0)));
      g.add(piece(sphGeo, mat('#e0244a'), 10, 10, 10, 0, 303, 0));
    },
  };
  function buildLandmarks() {
    const marks = worldG.userData.marks = {};
    for (const id in LANDMARKS) {
      marks[id] = [];
      for (let i = 0; i < MARK_N; i++) {
        const g = new THREE.Group();
        LANDMARKS[id](g); g.userData.role = 'set';
        g.traverse(o => { if (o.isMesh && !o.material.map) { o.castShadow = true; o.receiveShadow = true; } });
        batchParts(g);
        g.position.z = MARK_Z; g.visible = false;
        g.scale.setScalar(MARK_S[id]);          // larger than drawn: at this depth the real sizes vanish behind cars and walkers
        cityG.add(g); marks[id].push(g);
      }
    }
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
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(14000, 11000, 350, 1), mat('#49a966')); // 40-unit grid like the road
    carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, -1.5, 0);
    carpet.receiveShadow = true; carpet.userData.role = 'lane'; cityG.add(carpet);
    const putLane = (w, d, hex, y, z, role = 'lane') => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d, Math.round(w / 40), 1), mat(hex)); // the road's 40-unit grid: layers bend together
      m.rotation.x = -Math.PI / 2; m.position.set(0, y, z);
      m.receiveShadow = true; m.userData.role = role; cityG.add(m); return m;
    };
    putLane(9040, 2400, '#429875', -0.5, -1100);   /* far deep grass */
    putLane(9040, 260, '#70bc69', -0.25, -992, 'water');    /* far grass lane: a canal on the quay */
    putLane(9040, 120, '#d4a05a', 0.0, -802, 'dirt');      /* dirt/sand strip (2nd content) */
    putLane(9040, 180, '#88bf54', -0.1, 235);
    putLane(9040, 130, '#439651', -0.05, 325);     /* hedge-bed strip */
    putLane(9040, 500, '#317960', -0.2, 620);

    /* z layout: rig lane 0 | rival -560 | same-way -290 | oncoming -420 |
     * parked -530 | far curb -598 | far walk (peds, lamps) | dirt (trees).
     * Everything tall lives behind the rig so the stack always reads. */
    const road = new THREE.Mesh(new THREE.PlaneGeometry(5200, 723, 130, 1), roadMaterial());
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.1, -236.5);
    road.receiveShadow = true; road.userData.role = 'road'; roadG.add(road);
    roadG.userData.road = road;
    /* curbs + paved sidewalks both sides — far walk wide enough for peds + lamps */
    for (const [cz, walkW] of [[-598, 140], [130, 96]]) {
      const curb = new THREE.Mesh(longBoxGeo(), mat('#d9c9a4'));
      curb.scale.set(5200, 5, 8); curb.position.set(0, 2.5, cz);
      roadG.add(curb);
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(5200, walkW, 130, 1), walkMaterial());
      walk.rotation.x = -Math.PI / 2; walk.position.set(0, 0.2, cz + Math.sign(cz) * (walkW / 2 + 4));
      walk.receiveShadow = true; walk.userData.role = 'walk'; roadG.add(walk);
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
      g.add(tube(0, 0, 0, 0, 86, 0, 1.6, mat('#516980')));
      g.add(tube(0, 86, 0, -24, 94, 0, 1.6, mat('#516980')));
      const head = new THREE.Mesh(boxGeo, mat('#39404c')); head.scale.set(14, 4, 7); at(head, -30, 91, 0); g.add(head);
      const bulb = new THREE.Mesh(boxGeo, mat('#ffe9a3', 'e')); bulb.scale.set(11, 2.2, 5); at(bulb, -30, 88.5, 0); g.add(bulb);
      const base = new THREE.Mesh(boxGeo, mat('#565e6a')); base.scale.set(9, 6, 9); at(base, 0, 3, 0); g.add(base);
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      g.scale.setScalar(3.15); g.rotation.y = Math.PI / 2;
      g.position.z = -615; cityG.add(g);
      worldG.userData.lamps.push(g);
    }
    /* street props: Crossy density — hard cube stamps packed on candy lanes */
    worldG.userData.props = [];
    /* 0 hedge, 1 hydrant, 2 tree, 3 bench, 4 bin, 5 rock, 6 cone */
    /* per kind: bike-true scale + lane z pools; the camera side only gets low
     * kinds, each set back far enough (z >= height / 0.28) to stay under the
     * lowest camera's sightline to the wheels */
    const PROP_S = [1.85, 1.65, 5.5, 2.6, 2.6, 1.8, 1.65];
    const NEAR_Z = { 0: [235, 260, 285], 1: [205], 5: [175, 240], 6: [190, 225] };
    const FAR_PROP_Z = { 0: [-775], 1: [-625], 2: [-805, -835], 3: [-720], 4: [-625], 5: [-795] };
    const NEAR_K = [0, 5, 6, 0, 1, 5, 0, 6], FAR_K = [2, 4, 3, 0, 2, 5, 1, 2];
    const propKinds = [];
    const propZs = [];
    for (let i = 0; i < 48; i++) {
      const near = i % 2 === 0, j = i >> 1;
      const k = (near ? NEAR_K : FAR_K)[j % 8];
      const pool = (near ? NEAR_Z : FAR_PROP_Z)[k];
      propKinds.push(k);
      propZs.push(pool[j % pool.length]);
    }
    const trunkGeo = new THREE.CylinderGeometry(0.7, 1, 1, 8);
    for (let i = 0; i < propKinds.length; i++) {
      const g = new THREE.Group(); const k = propKinds[i];
      if (k === 0) {
        g.add(piece(sphGeo, mat('#138454'), 11, 9, 9, -4, 9, 0));
        g.add(piece(sphGeo, mat('#219d59'), 9, 8, 8, 6, 8, 2));
        g.add(piece(sphGeo, mat('#67bf48'), 8, 7.5, 7.5, 0, 16, -1));
        for (const [x, y, col] of [[-7, 15, '#ff8284'], [6, 13, '#fff6cf'], [1, 20, '#fff6cf']]) {
          for (let p = 0; p < 5; p++) {
            const a = p * TAU / 5;
            g.add(piece(sphGeo, mat(col), 1.3, 1.3, 1, x + Math.cos(a) * 1.7, y + Math.sin(a) * 1.7, 8));
          }
          g.add(piece(sphGeo, mat('#ffa625'), 1.3, 1.3, 1, x, y, 9));
        }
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
        const leaves = i % 3 ? ['#177f64', '#30a964', '#64bf5f', '#9bd857'] : ['#267b75', '#389d80', '#58bc84', '#79d987'];
        g.add(piece(sphGeo, mat(leaves[0]), 14, 12, 14, 0, 32, 0));
        g.add(piece(sphGeo, mat(leaves[1]), 10, 9, 10, -8, 38, 4));
        g.add(piece(sphGeo, mat(leaves[2]), 10, 9, 10, 7, 40, -3));
        g.add(piece(sphGeo, mat(leaves[3]), 8, 8, 8, 0, 47, 1));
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
      g.scale.set(k === 3 ? s * 1.42 : s, k === 2 ? s * (0.85 + 0.07 * (i % 5)) : s, s);
      g.position.z = propZs[i];
      g.userData.role = 'leaf'; cityG.add(g);
      worldG.userData.props.push(g);
    }
    /* Low streetside details stay below the sightline to the trailer. */
    worldG.userData.nearStrip = [];
    for (let i = 0; i < 20; i++) {
      const g = new THREE.Group();
      if (i % 5 === 0) {
        g.add(piece(boxGeo, mat('#a93736'), 17, 21, 12, 0, 10.5, 0));
        g.add(piece(boxGeo, mat('#e95443'), 19, 5, 14, 0, 22, 0));
        g.add(piece(boxGeo, mat('#402f43'), 12, 2, 1, 0, 17, 6));
        g.add(piece(boxGeo, mat('#fff1bc'), 9, 6, 1, 0, 10, 6));
      } else if (i % 5 === 1) {
        g.add(piece(rockGeo, mat('#9aa0aa'), 9, 6, 8, 0, 5, 0));
        g.add(piece(rockGeo, mat('#7a808a'), 5.5, 5, 5.5, -6, 9, 2));
      } else if (i % 5 === 2) {
        g.add(piece(boxGeo, mat('#ff6a18'), 12, 2, 12, 0, 1, 0));
        g.add(piece(coneGeo, mat('#ff6a18'), 4.8, 17, 4.8, 0, 10.5, 0));
        const collar = piece(torusGeo, mat('#ffffff'), 2.9, 2.9, 5, 0, 10.5, 0);
        collar.rotation.x = Math.PI / 2; g.add(collar);
      } else {
        g.add(piece(sphGeo, mat('#127450'), 12, 10, 10, -5, 10, 0));
        g.add(piece(sphGeo, mat('#29944c'), 10, 9, 9, 7, 9, 1));
        g.add(piece(sphGeo, mat('#64ac3e'), 9, 8, 8, 1, 18, -1));
      }
      g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      batchParts(g);
      g.scale.setScalar(i % 2 ? 2.4 : 1.65);
      g.position.z = (i % 2 === 0) ? 262 + (i % 4) * 10 : -780 - (i % 4) * 10;
      g.userData.role = 'leaf'; cityG.add(g);
      worldG.userData.nearStrip.push(g);
    }
    buildLandmarks();
    buildDistricts();
    /* pedestrians: walkers from pedestrians.glb, added when it loads */
    worldG.userData.peds = [];
    loadPedestrians();

    /* mid skyline: punchy face vs side + 3D facade relief + toy roof details */
    worldG.userData.mids = [];
    if (SIM.world.MID_B.length) ensureMidTones();
    for (const b of SIM.world.MID_B) {
      const g = new THREE.Group();
      const n = 2 + Math.floor((b.h - 48) / 23), w = b.w * 5, h = n * STOREY, D = 200;
      const tex = buildingTexture(b, n, w);
      const faceM = new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffc268', emissiveMap: windowTexture(b, n, w), emissiveIntensity: 0 });
      const bodyMats = [mat(MID_SIDE[b.tone]), mat(MID_SIDE[b.tone]), mat(MID_FACE[b.tone]), mat(MID_SIDE[b.tone]),
        faceM, mat(MID_SIDE[b.tone])];
      const body = new THREE.Mesh(boxGeo, bodyMats);
      body.scale.set(w, h, D); body.position.y = h / 2;
      g.add(body);
      /* shopfront: door step + canopy, awnings over the shop windows, string course */
      const trimM = mat('#e8e0d0'), fz = D / 2;
      g.add(piece(boxGeo, trimM, 100, 8, 24, 0, 4, fz + 12));
      g.add(piece(boxGeo, mat(MID_SIDE[b.tone]), 100, 10, 30, 0, 152, fz + 15));
      const awnW = w / 2 - 80;
      for (const sx of [-1, 1]) {
        for (let stripe = -2; stripe <= 2; stripe++) {
          const awnM = stripe % 2 ? trimM : mat(STORE_AWN[b.tone]);
          const x = sx * (15 + w / 4) + stripe * awnW / 5;
          const awn = piece(boxGeo, awnM, awnW / 5, 19, 56, x, 159, fz + 26);
          awn.rotation.x = 0.42; g.add(awn);
        }
      }
      g.add(piece(boxGeo, trimM, w + 8, 16, D + 6, 0, STOREY, 0));
      /* stepped roof cornice / parapet */
      g.add(piece(boxGeo, trimM, w + 20, 12, D + 12, 0, h + 6, 0));
      const cap = new THREE.Mesh(boxGeo, mat(MID_FACE[b.tone]));
      cap.scale.set(w + 32, 20, D + 24); at(cap, 0, h + 22, 0); g.add(cap);
      /* rooftop details varying by b.roof */
      const roof = new THREE.Group();
      roof.position.y = h - 6; roof.scale.setScalar(5); g.add(roof);
      const metalM = mat('#6e7888'), darkM = mat('#3e4652');
      if (b.sign && b.tone % 2) {
        // The post office has a copper mansard roof and a clock dormer.
        const tiles = mat('#346282');
        const hip = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 1, 1, 4), tiles);
        hip.geometry.rotateY(Math.PI / 4);
        hip.scale.set((w + 32) / Math.SQRT2, 83, (D + 24) / Math.SQRT2);
        g.add(at(hip, 0, h + 73, 0));
        g.add(piece(boxGeo, trimM, w * 0.78, 8, 176, 0, h + 117, 0));
        const clock = plane(110, 110, new THREE.MeshBasicMaterial({ map: clockTexture(), alphaTest: 0.5 }));
        g.add(at(clock, 0, h + 68, fz + 16));
      } else if (b.roof === 0) {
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
      if (b.sign) {
        // A projecting mail sign, visible above the passing traffic.
        const y = h - 96;
        g.add(piece(boxGeo, darkM, 107, 9, 12, w / 2 + 34, y + 49, fz + 8));
        g.add(piece(boxGeo, darkM, 8, 32, 10, w / 2 + 46, y + 36, fz + 8));
        const sign = plane(104, 80, new THREE.MeshBasicMaterial({ map: mailSign(), alphaTest: 0.5 }));
        g.add(at(sign, w / 2 + 46, y, fz + 17));
      }
      batchParts(g);
      g.position.z = MID_Z; g.userData.role = 'bld';
      bldG.add(g);
      worldG.userData.mids.push({ g, x: b.x * 3.4 + 245, w });
    }
    /* Glass towers keep the PR #13 skyline, with deeper panes so the longer
     * sky-matched fog can haze them without flattening the silhouette. */
    const glass = cachedTex('skyline', 128, 256, g => {
      const light = g.createLinearGradient(0, 0, 0, 256);
      light.addColorStop(0, '#6eacd4'); light.addColorStop(0.8, '#c5e4f4');
      g.fillStyle = light; g.fillRect(0, 0, 128, 256);
      g.fillStyle = '#e8f6ff48'; g.fillRect(0, 0, 24, 256);
      g.fillStyle = '#3d6ea355'; g.fillRect(104, 0, 24, 256);
      for (let row = 13; row < 240; row += 21) {
        for (let col = 9; col < 118; col += 23) g.fillRect(col, row, 15, 10);
      }
      g.fillStyle = '#ffffff38'; g.fillRect(0, 0, 128, 6);
    });
    const towerM = new THREE.MeshBasicMaterial({ map: glass });
    farInst = new THREE.InstancedMesh(boxGeo, towerM, SIM.world.FAR_B.length);
    farInst.frustumCulled = false;
    farInst.position.z = FAR_Z; farInst.userData.role = 'far';
    for (let i = 0; i < SIM.world.FAR_B.length; i++) farInst.setColorAt(i, COL.set(['#d5eefb', '#eadcf6', '#d2f3ee'][i % 3]));
    farInst.instanceColor.needsUpdate = true;
    bldG.add(farInst);
    far2Inst = new THREE.InstancedMesh(boxGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), 8);
    far2Inst.frustumCulled = false;
    far2Inst.position.z = FAR2_Z; far2Inst.userData.role = 'far';
    for (let i = 0; i < 8; i++) far2Inst.setColorAt(i, COL.set(['#b7d7ea', '#c9d4ee', '#b5e0dc', '#c5d8ea', '#b7d7ea', '#c0dce8', '#c9d4ee', '#c5d8ea'][i]));
    far2Inst.instanceColor.needsUpdate = true;
    bldG.add(far2Inst);

    /* stylized low-poly toy vehicles (+X = front, wheels touch y = 0) */
    const buildCar = (colHex, isTruck, variant) => {
      const g = new THREE.Group();
      const paint = COL.set(colHex).lerp(COL2.set('#83a6ca'), 0.32);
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
      g.add(piece(boxGeo, bodyM, 1.8, cabH, 16.6, cabX - 1, cabY, 0));
      g.add(piece(boxGeo, mat('#93cfe2'), cabW - 2, 1.4, 16.4, cabX, cabY + cabH / 2 - 1, 0));
      g.add(piece(boxGeo, mat('#dbe6ed'), len - 4, 0.9, 19.3, 0, bodyY + bodyH / 2 - 1, 0));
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

    /* Soft contact shadows under the street props and traffic. */
    blobInst = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }), 220);
    blobInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    blobInst.renderOrder = 2;
    blobInst.frustumCulled = false;
    cityG.add(blobInst);

    /* sky life: sun/moon, plane, blimp, birds */
    sunMesh = new THREE.Mesh(new THREE.SphereGeometry(116, 32, 16), mat('#ffec96', 'e'));
    sunMesh.position.set(1120, 1436, -3400); scene.add(sunMesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,236,150,'), transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
    glow.scale.set(1080, 1080, 1); glow.position.copy(sunMesh.position); scene.add(glow);
    sunMesh.userData.glow = glow;
    moonMesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false }));
    moonMesh.position.set(15, 1452, -3380); moonMesh.visible = false; scene.add(moonMesh);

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
    /* Distant cumulus have a painted light edge. Keep the near cloud sea in 3D. */
    const cloudM = new THREE.SpriteMaterial({ map: cloudTexture(), fog: false, depthWrite: false });
    for (const [i, c] of SIM.world.clouds.entries()) {
      c.x = (i + 0.5) * (viewW() + 260) / SIM.world.clouds.length - 140;
      const puff = new THREE.Sprite(cloudM);
      puff.scale.set(520 * c.s, 234 * c.s, 1);
      cloudG.add(puff);
    }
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
    planetMesh = new THREE.Mesh(new THREE.SphereGeometry(196, 32, 20), new THREE.MeshLambertMaterial({
      map: planetTexture(), emissive: '#713152', fog: false,
    }));
    planetMesh.position.set(830, 600, -1750); planetMesh.rotation.z = 0.3; planetMesh.visible = false; spaceG.add(planetMesh);
    planetRing = new THREE.Mesh(new THREE.TorusGeometry(330, 16, 8, 40), new THREE.MeshBasicMaterial({ color: 0xf0d2a0, transparent: true, opacity: 0.75, fog: false }));
    planetRing.rotation.set(1.28, 0.32, 0, 'YXZ'); planetRing.position.copy(planetMesh.position); planetRing.visible = false; spaceG.add(planetRing);
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(['rgba(90,60,200,', 'rgba(30,160,200,', 'rgba(200,60,180,'][i]), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.set(760, 760, 1);
      sp.position.set([-620, 900, -80][i], [560, 340, -260][i], -1400 - i * 180);
      nebulaSprites.push(sp); spaceG.add(sp);
    }
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(5200, 680), new THREE.MeshBasicMaterial({ map: auroraTexture(i), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
      p.position.set(0, 880 + i * 170, -2300 - i * 160);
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

  function clockTexture() {
    return cachedTex('clock', 128, 128, g => {
      g.translate(64, 64);
      g.fillStyle = '#fff5d5'; g.strokeStyle = '#274663'; g.lineWidth = 9;
      g.beginPath(); g.arc(0, 0, 57, 0, TAU); g.fill(); g.stroke();
      g.fillStyle = '#a76849';
      for (let i = 0; i < 12; i++) {
        g.fillRect(-3, -47, 6, 9); g.rotate(TAU / 12);
      }
      g.lineCap = 'round'; g.beginPath(); g.moveTo(-20, -15); g.lineTo(0, 0); g.lineTo(26, -22); g.stroke();
    });
  }
  function mailSign() {
    return cachedTex('mail', 128, 96, g => {
      rr(g, 0, 0, 128, 96, 20); g.fillStyle = '#285074'; g.fill();
      rr(g, 5, 5, 118, 86, 15); g.fillStyle = '#fff3cc'; g.fill();
      rr(g, 10, 10, 108, 76, 11); g.fillStyle = '#d64d40'; g.fill();
      g.fillStyle = '#fffbda'; g.fillRect(27, 25, 74, 46);
      g.beginPath(); g.moveTo(25, 27); g.lineTo(64, 53); g.lineTo(103, 27);
      g.strokeStyle = '#d64d40'; g.lineWidth = 6; g.stroke();
    });
  }

  /* Soften candy mid-rise paint so the street, rider and stack stay in front. */
  function muteCandy(hex, sat, haze) {
    COL.set(hex);
    const hsl = { h: 0, s: 0, l: 0 };
    COL.getHSL(hsl);
    COL.setHSL(hsl.h, hsl.s * sat, hsl.l);
    COL.lerp(COL2.set('#8eabc0'), haze);
    return '#' + COL.getHexString();
  }
  let MID_FACE = null, MID_SIDE = null;
  function ensureMidTones() {
    if (MID_FACE) return;
    MID_FACE = MID_TONES.map(hex => muteCandy(hex, 0.76, 0.13));
    MID_SIDE = MID_TONES_D.map(hex => muteCandy(hex, 0.78, 0.11));
  }

  /* Paint in storey units, starting at the roof. Recessed glass, cast shadows
   * and planters are baked into the facade rather than drawn as tiny meshes. */
  function buildingTexture(b, n, w) {
    ensureMidTones();
    const cv = document.createElement('canvas'); cv.width = w; cv.height = STOREY * n;
    const g = cv.getContext('2d');
    const wall = g.createLinearGradient(0, 0, w * 0.5, cv.height);
    wall.addColorStop(0, MID_FACE[b.tone]); wall.addColorStop(1, MID_SIDE[b.tone]);
    g.fillStyle = wall; g.fillRect(0, 0, w, cv.height);
    g.fillStyle = '#ffefbc26'; g.fillRect(0, 0, w, cv.height - STOREY);
    g.fillStyle = '#55395945'; g.fillRect(0, 0, w, 21); g.fillRect(w - 14, 0, 14, cv.height);
    g.fillStyle = '#fff3c559'; g.fillRect(7, 0, 9, cv.height);
    const cols = Math.max(2, Math.round(w / 140));
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < cols; c++) {
      const seed = r * 7 + c * 13 + b.x;
      const arch = b.tone % 2 === 0 && r === 0;
      g.save(); g.translate((c + 0.5) * w / cols, r * STOREY + 40);
      g.beginPath();
      if (arch) g.arc(0, 40, 40, Math.PI, TAU);
      else { g.moveTo(-40, 0); g.lineTo(40, 0); }
      g.lineTo(40, 112); g.lineTo(-40, 112); g.closePath();
      g.lineWidth = 15; g.strokeStyle = '#fff0ce'; g.stroke();
      g.save(); g.clip();
      const glass = g.createLinearGradient(0, 0, 0, 112);
      glass.addColorStop(0, '#315271'); glass.addColorStop(1, '#78bdcc');
      g.fillStyle = glass; g.fillRect(-40, 0, 80, 112);
      g.fillStyle = '#d3f7ff69';
      g.beginPath(); g.moveTo(-40, 59); g.lineTo(40, 0); g.lineTo(40, 26); g.lineTo(-40, 85); g.fill();
      if (seed % 3) {
        const blind = 18 + (seed % 4) * 10;
        g.fillStyle = '#24375b66'; g.fillRect(-40, 0, 80, blind + 9);
        g.fillStyle = seed % 2 ? '#ffcd87' : '#fff0c9'; g.fillRect(-40, 0, 80, blind);
      }
      g.fillStyle = '#fff0ce'; g.fillRect(-3, 0, 6, 112); g.fillRect(-40, 42, 80, 5);
      g.restore();
      g.fillStyle = '#4c385f42'; g.fillRect(-50, 123, 105, 13);
      g.fillStyle = '#ffefcd'; g.fillRect(-53, 112, 106, 12);
      if (seed % 4 === 0) {
        for (let i = -2; i <= 2; i++) {
          g.fillStyle = i % 2 ? '#3e9964' : '#67bb51';
          g.beginPath(); g.arc(i * 17, 99, i % 2 ? 15 : 12, 0, TAU); g.fill();
          g.fillStyle = i % 2 ? '#ffe677' : '#ff9384'; g.fillRect(i * 17, 90, 8, 8);
        }
        g.fillStyle = '#b74a3e'; g.fillRect(-44, 99, 88, 16);
      }
      g.restore();
    }
    g.translate(0, cv.height - STOREY);
    g.fillStyle = '#ffecbf'; g.fillRect(0, 0, w, STOREY);
    g.fillStyle = '#336285'; g.fillRect(20, 44, w - 40, 128);
    g.fillStyle = '#80c6d5'; g.fillRect(28, 70, w - 56, 94);
    g.fillStyle = '#24425d'; g.fillRect(w / 2 - 42, 56, 84, 144);
    g.fillStyle = '#ffd788'; g.fillRect(w / 2 - 31, 70, 62, 80);
    return texSRGB(new THREE.CanvasTexture(cv));
  }
  /* the same windows, lit: glows at dusk and at night (a quarter of the facade's size) */
  function windowTexture(b, n, w) {
    const cv = document.createElement('canvas'); cv.width = w / 4; cv.height = STOREY * n / 4;
    const g = cv.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
    g.scale(0.25, 0.25);
    const cols = Math.max(2, Math.round(w / 140));
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < cols; c++) {
      const seed = r * 5 + c * 11 + Math.round(b.x);
      if (seed % 5 === 0) continue;                // somebody is out
      const x = (c + 0.5) * w / cols, y = r * STOREY + 40;
      g.fillStyle = seed % 3 ? '#fff' : '#b8a090';
      g.fillRect(x - 36, y + (b.tone % 2 === 0 && r === 0 ? 14 : 4), 33, 104); g.fillRect(x + 3, y + (b.tone % 2 === 0 && r === 0 ? 14 : 4), 33, 104);
    }
    g.fillStyle = '#fff'; g.fillRect(28, (n - 1) * STOREY + 70, w - 56, 94);
    return texSRGB(new THREE.CanvasTexture(cv));
  }
  function glowTexture(prefix) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, prefix + '0.55)'); gr.addColorStop(1, prefix + '0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  }
  function cloudTexture() {
    return cachedTex('cloud', 256, 116, g => {
      const light = g.createLinearGradient(0, 0, 0, 103);
      light.addColorStop(0, '#fffdf1'); light.addColorStop(0.58, '#fff');
      light.addColorStop(1, '#c8eafc');
      g.fillStyle = light;
      g.beginPath(); g.moveTo(7, 88);
      g.quadraticCurveTo(10, 69, 41, 68);
      g.bezierCurveTo(40, 44, 64, 30, 88, 41);
      g.bezierCurveTo(99, -9, 181, -8, 183, 55);
      g.quadraticCurveTo(213, 45, 220, 74);
      g.quadraticCurveTo(248, 71, 249, 90);
      g.quadraticCurveTo(106, 110, 7, 88); g.fill();
      g.fillStyle = '#ffffffa6';
      g.beginPath(); g.ellipse(59, 108, 45, 3, 0, 0, TAU); g.fill();
    });
  }
  function moonTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const light = g.createLinearGradient(0, 0, 42, 64);
    light.addColorStop(0.3, '#fffce4'); light.addColorStop(1, '#9bb4f7');
    g.fillStyle = light; g.beginPath(); g.arc(32, 32, 31, 0, TAU); g.fill();
    g.fillStyle = '#889edf86';
    for (const [x, y, r] of [[20, 22, 6], [42, 40, 5], [34, 14, 4]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    return texSRGB(new THREE.CanvasTexture(cv));
  }
  function planetTexture() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#c96f3a'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#f0a05a'; g.fillRect(0, 0, 64, 12);
    g.fillStyle = 'rgba(120,60,30,0.5)'; g.fillRect(0, 28, 64, 10); g.fillRect(0, 44, 64, 7);
    g.fillStyle = '#7e3d22'; g.fillRect(0, 56, 64, 8);
    return texSRGB(new THREE.CanvasTexture(cv));
  }
  function auroraTexture(i) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
    const g = cv.getContext('2d');
    const tint = ['#37ffca', '#bf71ff', '#49bcff'][i];
    const gr = g.createLinearGradient(0, 0, 0, 102);
    gr.addColorStop(0, tint + '00'); gr.addColorStop(0.7, tint + '42');
    gr.addColorStop(0.87, tint + '98'); gr.addColorStop(1, tint + '00');
    g.fillStyle = gr;
    for (let x = 0; x < cv.width; x++) {
      const a = x / cv.width * TAU + i * 0.7;
      g.setTransform(1, 0, 0, 1, x, 45 + 28 * Math.sin(a) + 14 * Math.cos(3 * a));
      g.globalAlpha = 0.56 + 0.23 * Math.sin(2 * a) + 0.06 * Math.cos(31 * a);
      g.fillRect(0, 0, 1, 102);
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3;
    return texSRGB(t);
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
    /* the construction crew on the roof arrives with pedestrians.glb (CREW_CAST) */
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
  let checkpointCanvas = null, checkpointTex = null;
  function paintCheckpointSign(cv) {
    const g = cv.getContext('2d');
    g.fillStyle = '#ffd447'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#192538'; g.fillRect(9, 9, 238, 110);
    g.strokeStyle = '#fff3d6'; g.lineWidth = 7; g.strokeRect(14, 14, 228, 100);
    g.fillStyle = '#ffd447'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const top = (window.I18N && I18N.t) ? I18N.t('sign.delivery') : 'DELIVERY';
    const bot = (window.I18N && I18N.t) ? I18N.t('sign.stop') : 'STOP';
    g.font = '900 40px "Barlow Condensed", system-ui, sans-serif';
    g.fillText(top, 128, 48, 220);
    g.font = '900 48.5px "Barlow Condensed", system-ui, sans-serif';
    g.fillText(bot, 128, 88, 220);
  }
  /* repaint every texture with words on it: new language, or the font has arrived */
  function refreshCheckpointSign() {
    if (!checkpointCanvas) return;
    paintCheckpointSign(checkpointCanvas);
    if (checkpointTex) checkpointTex.needsUpdate = true;
    for (const [key, t] of crateTexCache) {         // crate labels, TNT, MAX 12
      if (!/^(label.*|tnt|max12)$/.test(key)) continue;
      const g = t.image.getContext('2d');
      g.clearRect(0, 0, t.image.width, t.image.height);
      t.userData.draw(g); t.needsUpdate = true;
    }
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
    checkpointCanvas = cv;
    paintCheckpointSign(cv);
    const tex = texSRGB(new THREE.CanvasTexture(cv)); tex.anisotropy = 2;
    checkpointTex = tex;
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
  /* ---------------------------- stop bridge ----------------------------
   * Low Bridge level: a deck across the road at the stop. The tower stops
   * growing on screen, so its height is set from the displayed top (the sign
   * carries the "12"). The sim removes the crates; this only draws and holds
   * the tower under the deck until it has scrolled past. */
  const BR = { deck: 36, wide: 64, long: 640, minUnder: 160, max: 12, latchM: 25, hitT: 0.25 };
  let bridgeG = null, br = null;
  function buildBridge() {
    bridgeG = new THREE.Group(); worldG.add(bridgeG);   // road-fixed: bends with it
    const deck = new THREE.Group(), z = 24 - BR.long / 2;
    deck.add(piece(boxGeo, mat('#b85c45'), BR.wide, BR.deck, BR.long, BR.wide / 2, BR.deck / 2, z));
    deck.add(piece(boxGeo, mat('#d9c9a4'), BR.wide + 3, 6, BR.long + 3, BR.wide / 2, BR.deck - 3, z));
    const stripes = (w, x, y, sz, ry) => {
      const map = zebraTexture().clone(); map.needsUpdate = true;
      map.repeat.set(Math.max(1, Math.round(w / 56)), 1);
      const m = at(plane(w, 14, new THREE.MeshLambertMaterial({ map })), x, y, sz);
      m.rotation.y = ry; deck.add(m);
    };
    stripes(BR.long, -0.4, 7, z, -Math.PI / 2);
    stripes(BR.wide, BR.wide / 2, 7, 24.4, 0);
    deck.traverse(o => { if (o.isMesh) o.castShadow = true; });
    batchParts(deck);
    /* pier on the far side only; its height follows the deck (unit tall) */
    const pier = new THREE.Group();
    pier.add(piece(boxGeo, mat('#9a4a3a'), 80, 1, 50, BR.wide / 2, 0.5, -615));
    for (const f of [0.25, 0.5, 0.75]) pier.add(piece(boxGeo, mat('#d9c9a4'), 81, 0.012, 51, BR.wide / 2, f, -615));
    pier.traverse(o => { if (o.isMesh) o.castShadow = true; });
    batchParts(pier);
    bridgeG.add(deck, pier);
    bridgeG.userData = { deck, pier };
    bridgeG.visible = false;
  }
  function syncBridge() {
    const r = SIM.route, d = SIM.dist;
    /* a new run or the title screen drops it */
    if (br && (!r || r !== br.route || d < br.dist || (!SIM.running && !SIM.over))) br = null;
    const here = !!(r && r.level === 'bridge' && (SIM.running || SIM.over));
    if (br && br.dist0 === null && (!here || r.stop !== br.stop)) {
      if (br.hit) br.dist0 = br.dist; else br = null;   // left after the stop, or failed on the way in
    }
    if (br && br.dist0 !== null && r.stop > br.stop + 1) br = null;
    if (!br && here) br = { route: r, stop: r.stop, hit: false, latched: false, dist0: null, dist: d };
    DISP.cap = null;
    if (bridgeG) bridgeG.visible = false;
    if (!br) return;
    br.dist = d;
    let x;
    if (br.dist0 === null) {
      const n = SIM.stack.length;
      const contact = !!r.bridge || (r.phase === 'brake' ? r.t >= BR.hitT : r.phase !== 'ride');
      /* never re-read at contact: the sim has already popped a crate this frame */
      if (br.under === undefined || (!contact && (!br.latched || (n > BR.max) !== br.over))) {
        br.over = n > BR.max;
        br.under = Math.max(BR.minUnder, DISP.S + (br.over ? -25 : 14));   // stack space
        let acc = 0;
        for (const s of SIM.stack) acc += s.offset;
        br.topX = acc * Math.cos(SIM.angle) + stackMapY((n - 0.5) * PH) * Math.sin(SIM.angle);
        br.latched = r.legLeft <= BR.latchM;
      }
      if (contact) br.hit = true;
      if (r.phase === 'ride') x = br.topX + 40 + Math.max(0, r.legLeft) * TERRAIN.PPM;
      else x = br.topX + 40 - 70 * ease(r.phase === 'brake' ? clamp(r.t / BR.hitT, 0, 1) : 1);
      if (br.hit) DISP.cap = br.under;
    } else {
      const gone = (d - br.dist0) * TERRAIN.PPM;
      x = br.topX - 30 - gone;
      if (gone < 170) DISP.cap = br.under;          // until the deck is past topX - 200
      if (x < -900) { br = null; return; }
    }
    if (!bridgeG || x > 1500) return;
    const y = STACK_BASE + br.under;
    bridgeG.visible = true;
    /* x and y are in the rig's frame: meet the tower where the slope tilts it
     * to, less the height the shader adds to road-fixed things there */
    const top = rotSlope(V1.set(x, y, 0)), deckY = top.y - hRel(top.x);
    bridgeG.position.set(top.x, 0, 0);
    bridgeG.userData.deck.position.y = deckY;
    bridgeG.userData.pier.scale.y = deckY;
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
    const vv = window.visualViewport;
    W = (vv && vv.width > 0) ? vv.width : window.innerWidth;
    H = (vv && vv.height > 0) ? vv.height : window.innerHeight;
    DS = viewS();
    PX = viewW() / 2 - 14;
    DPR3 = clamp(window.devicePixelRatio || 1, 1, 2);
    if (lowMode) DPR3 = 1;
    renderer.setPixelRatio(DPR3);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    if (blurRT) { blurRT.dispose(); blurRT = null; }
  }

  /* Speed blur: one cheap horizontal pass, skipped on low quality, beauty
   * captures and when the player turned camera motion off. */
  let blurRT = null, blurScene = null, blurCam = null, blurQuad = null;
  let sceneCalls = 0, sceneTris = 0;
  function ensureBlur() {
    if (blurQuad) return;
    blurCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    blurScene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, amount: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv;',
        'void main(){',
        '  vec4 c = texture2D(tDiffuse, vUv) * 0.40;',
        '  c += texture2D(tDiffuse, vUv + vec2(amount, 0.0)) * 0.22;',
        '  c += texture2D(tDiffuse, vUv - vec2(amount, 0.0)) * 0.22;',
        '  c += texture2D(tDiffuse, vUv + vec2(amount * 2.0, 0.0)) * 0.08;',
        '  c += texture2D(tDiffuse, vUv - vec2(amount * 2.0, 0.0)) * 0.08;',
        '  gl_FragColor = c;',
        /* the render target holds linear colour (r152): convert to the screen's
         * sRGB like every other material, or the blurred street shows darker
         * than the sharp rig the moment the blur starts */
        '  #include <encodings_fragment>',
        '}',
      ].join('\n'),
      depthTest: false, depthWrite: false,
    });
    blurQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    blurScene.add(blurQuad);
  }
  function markSharp(obj) { if (obj) obj.traverse(o => o.layers.set(1)); }
  function present() {
    const motion = !(SIM.settings && SIM.settings.motion === false);
    /* blur the street from the speed the ride actually uses; the tower stays sharp */
    const amount = (motion && !lowMode && !window.__beauty) ? clamp(((SIM.speed || 0) - 3.2) / 10.8, 0, 1) * 0.014 : 0;
    camera.layers.enableAll();
    if (amount < 0.0011 || typeof THREE.WebGLRenderTarget !== 'function') {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      sceneCalls = renderer.info.render.calls;
      sceneTris = renderer.info.render.triangles;
      return;
    }
    markSharp(slopeG);
    markSharp(particles);
    for (let i = 0; i < debrisPool.length; i++) markSharp(debrisPool[i] && debrisPool[i].g);
    for (let i = 0; i < boomPool.length; i++) markSharp(boomPool[i].g);
    ensureBlur();
    const bw = Math.max(1, Math.floor(W * DPR3)), bh = Math.max(1, Math.floor(H * DPR3));
    if (!blurRT || blurRT.width !== bw || blurRT.height !== bh) {
      if (blurRT) blurRT.dispose();
      blurRT = new THREE.WebGLRenderTarget(bw, bh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    }
    camera.layers.set(0);
    renderer.setRenderTarget(blurRT);
    renderer.render(scene, camera);
    sceneCalls = renderer.info.render.calls;
    sceneTris = renderer.info.render.triangles;
    blurQuad.material.uniforms.tDiffuse.value = blurRT.texture;
    blurQuad.material.uniforms.amount.value = amount;
    renderer.setRenderTarget(null);
    renderer.render(blurScene, blurCam);
    const bg = scene.background, clear = renderer.autoClear;
    scene.background = null;
    renderer.autoClear = false;
    renderer.clear(false, true, false);
    camera.layers.set(1);
    renderer.render(scene, camera);
    scene.background = bg;
    renderer.autoClear = clear;
    camera.layers.enableAll();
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
    blinkLit(SIM.t, SIM.settings.flash);
    syncDrone();
    syncRival();
    syncCheckpoint();
    syncBridge();
    syncDebris();
    syncBooms();
    syncParticles();
    syncTelegraph();
    syncHoles();
    syncHazBird();
    updateEnvironment(dt);
    updateCamera(dt);
    present();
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
    const kick = SIM.landKick || 0;
    const spd = clamp(((SIM.speed || 0) - 6) / 8, 0, 1);
    bikeBody.position.y = bob - (SIM.bumpKick || 0) * 3 - holeDip - kick * 3.4;
    bikeBody.rotation.z = -(lean * 0.15 + leanIn * 0.12);
    /* front steer wobble (procedural wheels only — GLB bike is a single mesh) */
    if (wheels[1]) wheels[1].rotation.y = Math.sin(t * 5) * 0.06;
    /* rider counterbalance, plus a small follow of the tower's spin */
    const rx = customHero ? HERO.riderPos[0] : 58;
    const ry = customHero ? HERO.riderPos[1] : 66;
    riderG.rotation.z = -(lean * 0.32 + leanIn * 0.38) - (SIM.omega || 0) * 0.045;
    riderG.position.x = rx - leanIn * 3;
    riderG.position.y = ry - kick * 2.2;
    if (riderMixer) riderMixer.timeScale = 0.94 + spd * 0.14;
    if (riderMixer) riderMixer.update(dt || 0.016);
    turnHead(dt || 0.016);
    if (rider && !rider.custom) poseRider(rider, riderMood(SIM, rider.mood), dt || 0.016, t);
    /* trailer tilts with the stack; suspension compresses a touch under load
     * (capped so the bed never drops below the stack base) */
    trailerG.rotation.z = -(lean * 0.42);
    trailerG.position.y = -Math.min(1.5, n * 0.2) + Math.sin(t * 11) * 0.5 - (SIM.bumpKick || 0) * 2.5 - kick * 2.0;
    trailerDeck.rotation.z = 0;
  }

  /* ------------------------ stack + straps ---------------------------- */
  function syncStack(dt) {
    const n = SIM.stack.length;
    const topH = stackMapY((n + 0.5) * PH);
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
      /* progressive bend: the same pure function game.js:levelX() uses, so
       * the drawn crate centre matches the aim and the landing check */
      const b = bendAt(mh, topH);
      const cb = Math.cos(SIM.angle), sb = Math.sin(SIM.angle);
      const bx = (acc + b.x) * cb + slot.my * sb;
      let by = slot.my * cb - (acc + b.x) * sb;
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
      g.rotation.z = -(SIM.angle + b.rot);
      /* per-joint seam/gap cue: the joint opens a dark wedge on the side the
       * upper crate lifts away from, sized by the ACTUAL rotation delta between
       * this crate and the one below it (so each joint opens with its own bend,
       * the top hinge reads loudest). Purely display-only — crate centres, aim
       * and landing are untouched. */
      const jg = g.userData.jointGap;
      if (jg) {
        const prevMh = i >= 1 ? stackMapY((i - 0.5) * PH) : mh;
        const delta = i >= 1 ? b.rot - bendAt(prevMh, topH).rot : 0;
        const d = Math.abs(delta);
        const show = i >= 1 && d > 0.004;
        jg.visible = show;
        if (show) {
          const w = (PDIM[item.type] ? PDIM[item.type].w : 64) * 0.86;
          const open = -Math.sign(delta); // upper crate lifts away on the opposite side
          jg.scale.set(w, Math.max(0.8, w * Math.sin(d) * 0.9), 0.6);
          jg.position.x = open * w * 0.26 * Math.min(1, d / 0.12);
          jg.rotation.z = -delta * 0.6;
        }
      }
      const st = g.userData.state;
      if (st) {
        const high = i >= 8;
        st.group.visible = true;
        const bh = clamp(7 / slot.f, 5, 18);     // keeps a few pixels of colour on a squashed level
        st.band.scale.y = bh; st.chev.scale.y = bh / 5;
        st.band.material = item.airlift ? SAFE_STATE.air : high ? SAFE_STATE.high : SAFE_STATE.low;
        st.chev.visible = high && !item.airlift;
        SAFE_STATE.high.opacity = SIM.settings && SIM.settings.motion === false ? 1 : 0.72 + 0.28 * Math.sin(SIM.t * TAU);
      }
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
        const b = bendAt(mh, topH);
        st.visible = true;
        st.scale.set(maxW + 2 + maxOff * 0.15, 1, 21);
        st.position.set((acc + b.x) * cb + mh * sb, STACK_BASE + mh * cb - (acc + b.x) * sb, 0);
        st.rotation.z = -(SIM.angle + b.rot);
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
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, hz = 0, rotSum = 0;
      for (let k = i; k <= j; k++) {
        const g = stackSlots[k].g, d = PDIM[SIM.stack[k].type];
        g.userData.frost.visible = false; // single-crate frost is for detached parcels
        const x = g.position.x * c - g.position.y * s, y = g.position.y * c + g.position.x * s;
        const hx = (d.w / 2 + CRATE.lidOver) * g.scale.x, hy = BOX_H / 2 * g.scale.y;
        minX = Math.min(minX, x - hx); maxX = Math.max(maxX, x + hx);
        minY = Math.min(minY, y - hy); maxY = Math.max(maxY, y + hy);
        hz = Math.max(hz, (d.d / 2 + CRATE.lidOver) * g.scale.z);
        rotSum += g.rotation.z;
      }
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const w = maxX - minX + 12, h = maxY - minY + 4;
      const pop = Math.max(0, 1 - (SIM.t - u.born) / 0.38) ** 2;
      const ps = SIM.settings.motion ? 1 + pop * 0.045 : 1;
      sh.visible = true;
      u.blk.material.opacity = 0.13 + (SIM.settings.flash ? pop * 0.32 : 0);
      u.face.material.map = frostTexture(h / w);
      sh.scale.set(w * ps, h * ps, (hz * 2 + 6) * ps);
      /* the shell hugs the flexing crates: its angle is the mean of the actual
       * level rotations it wraps (shared bend + top hinge), never rigid */
      sh.rotation.z = rotSum / (j - i + 1);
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
    const bt = bendAt(stackMapY((n + 0.5) * PH), stackMapY((n + 0.5) * PH));
    const ty = STACK_BASE + stackMapY(n * PH) * cos - (acc + bt.x) * Math.sin(SIM.angle) + 4;
    /* one honest landing window: the same shrunk support tolerance the sim
     * uses at the brink bounds the good/perf bars and the red miss cross */
    const tol = Math.min(SIM.supportRadius, SIM.supportTol !== undefined ? SIM.supportTol : SIM.supportRadius);
    const radius = Math.min(SIM.perfectRadius(SIM.speed), tol) * cos;
    const x = WX(DISP.carryX), error = Math.abs(x - ax);
    const centred = error < radius;
    teleGood.scale.set(2 * Math.min(SIM.goodRadius, tol) * cos, 5, 3); teleGood.position.set(ax, ty, 33);
    telePerf.scale.set(2 * radius, centred ? 8 : 6, 3); telePerf.position.set(ax, ty, 35);
    const tick = centred ? 11 : 7;
    tickA.scale.set(3, tick, 3); tickA.position.set(ax - radius, ty + 1, 37);
    tickB.scale.set(3, tick, 3); tickB.position.set(ax + radius, ty + 1, 37);
    // The sight follows the release point, even off the edge. It never homes in.
    const h = Math.max(1, STACK_BASE + DISP.S + DISP.gap - 26 - ty);
    droneBeam.scale.set(centred ? 7 : 3, h, 2);
    droneBeam.position.set(x, ty + h / 2, 34);
    const miss = error > tol;
    droneBeam.material.color.setHex(centred ? 0x00ef92 : miss ? 0xff4137 : 0xffa51d);
    droneBeam.material.opacity = centred ? 0.92 : 0.75;
    aimMarker.position.set(x, ty + 16, 38);
    aimMarker.scale.setScalar(centred ? 1.4 : 1);
    aimMarker.children[0].position.x = miss ? 0 : -4;
    aimMarker.children[1].position.x = miss ? 0 : 4;
  }

  /* ------------------------------ drone ------------------------------- */
  /* the shared progressive bend (terrain.js:bend), with the same inputs as
   * game.js:levelX(): angle, omega, claw phase, displayed height, motion,
   * the actual top crate's fall angle and the displayed tower top */
  function topFall() {
    const top = SIM.stack && SIM.stack[SIM.stack.length - 1];
    return TERRAIN.fallAngle(top && top.type, SIM.fallAngle);
  }
  function bendAt(h, topH) {
    return TERRAIN.bend(SIM.angle || 0, SIM.omega || 0, SIM.swingPhase || 0, h,
      !SIM.settings || SIM.settings.motion !== false, topFall(), topH);
  }
  /* world x of level i's center as drawn by syncStack (same rotation + bend) */
  function tiltX(i) {
    let acc = 0;
    for (let k = 0; k < i && k < SIM.stack.length; k++) acc += SIM.stack[k].offset;
    const mh = stackMapY((i + 0.5) * PH);
    const th = stackMapY((SIM.stack.length + 0.5) * PH);
    const top = SIM.stack && SIM.stack[SIM.stack.length - 1];
    const fall = TERRAIN.fallAngle(top && top.type, SIM.fallAngle);
    const b = TERRAIN.bend(SIM.angle || 0, SIM.omega || 0, SIM.swingPhase || 0, mh,
      !SIM.settings || SIM.settings.motion !== false, fall, th);
    return (acc + b.x) * Math.cos(SIM.angle) + mh * Math.sin(SIM.angle);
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
        tn.root.position.set(tn.x, topY + 7, 0);
        tn.root.scale.setScalar(tS * CREW_M);
        tn.mixer.setTime(SIM.t + i * 0.37);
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
      /* loose crates tumble on the other axes too, from the spin they already have */
      if (d.kind === 'lost') {
        s.g.rotation.x = Math.sin(d.rot * 1.15) * 0.42;
        s.g.rotation.y = d.rot * 0.22;
      } else { s.g.rotation.x = 0; s.g.rotation.y = 0; }
      if (d.kind === 'float') {
        s.g.rotation.z += Math.sin(SIM.t * 5) * 0.15;
        s.g.position.y += 14;
      }
    }
  }

  /* TNT fireball: core, fire, smoke and a shock ring, pooled with the sim */
  const boomPool = [];
  function buildBooms() {
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const mat = (col, add) => new THREE.MeshBasicMaterial({
        color: col, transparent: true, opacity: 0, depthWrite: false,
        blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const smoke = new THREE.Mesh(sphGeo, mat(0x4a4550, false));
      const fire = new THREE.Mesh(sphGeo, mat(0xff6a2a, false));
      const core = new THREE.Mesh(sphGeo, mat(0xfff4c8, true));
      const ring = new THREE.Mesh(torusGeo, mat(0xffe08a, true));
      smoke.renderOrder = 1; fire.renderOrder = 2; ring.renderOrder = 3; core.renderOrder = 4;
      smoke.position.z = -6; ring.position.z = 4; core.position.z = 6;
      g.add(smoke, fire, ring, core);
      g.visible = false;
      scene.add(g);
      boomPool.push({ g, core, fire, smoke, ring });
    }
  }
  function syncBooms() {
    const list = SIM.booms || [];
    const motion = !(SIM.settings && SIM.settings.motion === false);
    const flash = !(SIM.settings && SIM.settings.flash === false);
    for (let i = 0; i < boomPool.length; i++) {
      const slot = boomPool[i], b = list[i];
      if (!b || !b.on) { slot.g.visible = false; continue; }
      const u = clamp(b.t / Math.max(0.05, b.life), 0, 1);
      const fade = 1 - u;
      const pop = motion ? ease(clamp(u / 0.18, 0, 1)) : 0.7;
      const lick = Math.sin(b.seed) * 5;
      slot.g.visible = true;
      V2.set(WX(b.x), dispW(GROUND + SIM.camOff - b.y), 32);
      rotSlope(V2);
      slot.g.position.copy(V2);
      slot.g.rotation.z = rigFit.a;
      slot.core.scale.setScalar(14 + pop * 22);
      slot.core.material.opacity = (u < 0.22 ? 1 : fade * fade) * 0.95;
      slot.fire.scale.setScalar((26 + pop * 48 + lick) * (1 - u * 0.22));
      slot.fire.material.opacity = fade * 0.82;
      slot.smoke.position.y = motion ? 6 + u * 46 : 12;
      slot.smoke.scale.setScalar(22 + (motion ? u : 0.4) * 70);
      slot.smoke.material.opacity = clamp((u - 0.08) / 0.16, 0, 1) * fade * 0.5;
      slot.ring.visible = motion && flash;
      if (slot.ring.visible) {
        const ru = clamp(u / 0.42, 0, 1);
        slot.ring.scale.setScalar(18 + ease(ru) * 118);
        slot.ring.material.opacity = (1 - ru) * 0.9;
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
  // Bake three vertical gradients once; blend them as the tower climbs.
  function skyRamp(top, mid, horizon) {
    const pixels = new Uint8Array(64 * 4);
    for (let i = 0; i < 64; i++) {
      const y = 1 - i / 63;
      const a = y < 0.27 ? top : mid, b = y < 0.27 ? mid : horizon;
      const t = y < 0.27 ? y / 0.27 : Math.min(1, (y - 0.27) / 0.4);
      for (let k = 0; k < 3; k++) pixels[4 * i + k] = lerp(a[k], b[k], t);
      pixels[4 * i + 3] = 255;
    }
    return pixels;
  }
  const daySky = skyRamp([22, 126, 227], [91, 198, 250], [255, 235, 194]);
  const cloudSky = skyRamp([40, 92, 199], [130, 191, 255], [255, 208, 179]);
  const nightSky = skyRamp([13, 19, 66], [53, 53, 123], [164, 106, 191]);
  function updateEnvironment(dt) {
    const depth = SIM.depth;
    const st = clamp((depth - 0.62) / 0.38, 0, 1);
    const cl = clamp((depth - 0.2) / 0.42, 0, 1);
    /* G7: city holds until biome depth really climbs (mid stacks stay dense) */
    const cityA = clamp(1 - (depth - 0.48) / 0.22, 0, 1);
    const f1 = clamp(depth / 0.3, 0, 1), f2 = clamp((depth - 0.3) / 0.7, 0, 1);

    /* sky + fog + light: the district's, giving way to the height's */
    syncDistrict(); syncMood();
    const own = MOOD.own * (1 - 0.85 * f2);
    const pixels = scene.background.image.data;
    for (let i = 0; i < pixels.length; i++) pixels[i] = lerp(lerp(lerp(daySky[i], cloudSky[i], f1), nightSky[i], f2), MOOD.sky[i], own);
    scene.background.needsUpdate = true;
    /* Fog follows the sky: horizon pulled toward zenith blue, so distant
     * geometry dissolves into the sky instead of bleaching to flat white. */
    const hz = 0, zn = pixels.length - 4, pull = 0.45 * cityA;
    const fogR = pixels[hz] + (pixels[zn] - pixels[hz]) * pull;
    const fogG = pixels[hz + 1] + (pixels[zn + 1] - pixels[hz + 1]) * pull;
    const fogB = pixels[hz + 2] + (pixels[zn + 2] - pixels[hz + 2]) * pull;
    scene.fog.color.setStyle('rgb(' + Math.round(fogR) + ',' + Math.round(fogG) + ',' + Math.round(fogB) + ')');
    const dist = camera.position.distanceTo(camera.userData && camera.userData.look ? camera.userData.look : camera.position);
    scene.fog.near = lerp(dist * 1.35, dist + 60, cityA);
    /* city fog keeps three readable layers: mid still holds hue, far is hazy,
     * far2 is nearly sky — silhouettes hold instead of washing out */
    scene.fog.far = lerp(dist * 1.35 + 4200 + st * 700, dist + 3600, cityA);
    scene.fog.far *= lerp(1, MOOD.fog, cityA);
    hemi.intensity = lerp(0.78, 0.64, st);
    hemi.intensity *= lerp(MOOD.hemiK, 1, st);
    hemi.color.copy(MOOD.hemi).lerp(COL.set('#a3b5ff'), st);
    hemi.groundColor.copy(MOOD.ground);
    dirLight.intensity = lerp(1.15, 0.95, st);
    dirLight.intensity *= lerp(MOOD.dirK, 1, st);
    dirLight.color.copy(MOOD.dir).lerp(COL.set('#dcdfff'), st);
    rim.intensity = 0.48; rim.color.copy(MOOD.rim);

    /* celestial: sun <-> moon */
    sunMesh.visible = st < 0.5;
    sunMesh.scale.setScalar(Math.max(0, 1 - 2 * st) * MOOD.sunS);
    sunMesh.position.y = MOOD.sunY;
    const sunGlow = sunMesh.userData.glow;
    sunGlow.position.y = MOOD.sunY; sunGlow.scale.setScalar(1080 * (0.4 + 0.6 * MOOD.sunS));
    sunGlow.material.opacity = (1 - st) * MOOD.glowA; sunGlow.material.color.copy(MOOD.sun);
    sunMesh.material.color.copy(MOOD.sun);
    moonMesh.visible = st > 0.5;
    moonMesh.scale.setScalar(212 * Math.max(0, st * 2 - 1));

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
    roadG.userData.road.material.color.set('#393e50').lerp(COL.set('#2c335a'), st);
    dashesInst.material.color.set('#f4f6fa').lerp(COL.set('#cfe0ff'), st);
    worldG.visible = true;
    roadG.visible = true;

    /* scrolling scenery — every grounded object shares the road's rate, so
     * the whole street moves as one world; parallax comes from perspective */
    const d = SIM.dist * 14;
    walkMat.map.offset.x = (d / 80) % 1;
    if (!FLATQ) FLATQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    let bi = 0;
    const putBlob = (x, z, sx, sz) => {
      if (bi >= 220) return;
      /* slight sun-side offset so stamps read attached at noon */
      M4.compose(V1.set(x + 4, 0.55, z + 3), FLATQ, V2.set(sx, sz, 1));
      blobInst.setMatrixAt(bi++, M4);
    };
    /* Contact under the trailer and bike, even with dynamic shadows off. */
    putBlob(-14, 0, 40, 16);
    putBlob(80, 0, 26, 10);
    for (let i = 0; i < worldG.userData.lamps.length; i++) {
      const g = worldG.userData.lamps[i];
      g.position.x = wrap(i * 385 - d, 2310) - 800;
      putBlob(g.position.x, g.position.z, 30, 36);
    }
    /* the level's landmark, and far-side low props cleared from around it */
    markXs.length = 0;
    for (const id in worldG.userData.marks) {
      const marks = worldG.userData.marks[id];
      for (let i = 0; i < marks.length; i++) {
        const g = marks[i];
        g.position.x = wrap(i * MARK_GAP - d, MARK_N * MARK_GAP) - 800;
        g.visible = districtAt(g.position.x) === id;
        if (!g.visible) continue;
        markXs.push(g.position.x);
        putBlob(g.position.x, MARK_Z, id === 'bridge' ? 30 : 130, 40);
      }
    }
    for (let i = 0; i < worldG.userData.props.length; i++) {
      const g = worldG.userData.props[i];
      g.position.x = wrap(i * 46 + 18 - d, 2210) - 740;
      g.visible = !nearMark(g);
      if (!g.visible) continue;
      putBlob(g.position.x, g.position.z, 11 * g.scale.x, 8 * g.scale.z);
    }
    syncDistrictScenery(dt, d, cityA);
    /* The hedge and mailboxes scroll with the street. */
    for (let i = 0; i < worldG.userData.nearStrip.length; i++) {
      const g = worldG.userData.nearStrip[i];
      g.position.x = wrap(i * 62 + 12 - d, 1240) - 400;
      g.visible = !nearMark(g);
      if (!g.visible) continue;
      putBlob(g.position.x, g.position.z, 34, 24);
    }
    for (const g of worldG.userData.peds) {
      const u = g.userData;
      g.position.x = wrap(u.x0 + SIM.t * u.speed - d, 1980) - 780;
      u.mixer.setTime(SIM.t + u.ph);
      putBlob(g.position.x, g.position.z, 32, 21);
    }
    for (const it of worldG.userData.mids) {
      it.g.position.x = wrap(it.x - d, 6970) - 2600;
      putBlob(it.g.position.x, MID_Z, it.w * 0.6, 130);
    }
    for (let i = 0; i < SIM.world.FAR_B.length; i++) {
      const b = SIM.world.FAR_B[i], H = 360 + b.h * 6;
      M4.makeScale(b.w * 5, H, 120);
      const fx = wrap(b.x * 3.2 - d, 8096) - 3000;
      M4.setPosition(fx, H / 2, 0);
      farInst.setMatrixAt(i, M4);
    }
    farInst.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 8; i++) {
      const H = 620 + ((i * 29) % 52) * 9;
      M4.makeScale((44 + (i * 41) % 32) * 6, H, 120);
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
    cloudPuffs.material.emissiveIntensity = 0.6 * (1 - st * 0.7);
    cloudG.visible = clA > 0.02;
    if (cloudG.visible) {
      for (let i = 0; i < SIM.world.clouds.length; i++) {
        const c = SIM.world.clouds[i], puff = cloudG.children[i];
        c.x -= (c.sp + SIM.speed * 1.2) * 1.38 * dt;
        if (c.x < -140) { c.x = viewW() + 120; c.y = 60 + Math.random() * 280; }
        puff.material.opacity = clA * 0.91 * MOOD.cloudA; puff.material.color.copy(MOOD.cloud);
        puff.position.set(530 + (c.x - viewW() / 2) * 4.5, 1990 - c.y * 3.2 - camUp() * 0.16, -3200);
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
  /* screen y of a point at height h over the rig, seen by the settled camera at
   * its farthest: no zoom punch, shake, drift or easing. The framing decisions
   * use only this, so an effect on the live camera can never feed back into them */
  function steadyY(S, x, h) {
    const cy = clamp(172 + (STACK_BASE + S) * 0.05, 172, 225), d = DCAP * 1.02;
    camera.position.set(43 - d * 0.14, cy, d * 0.94);
    camera.lookAt(43, cy + (STACK_BASE + S) * 0.16 + 10 + pitchBias, 0);
    camera.updateMatrixWorld(true);
    V3.set(x, h, 0).project(camera);
    return (1 - (V3.y + 1) / 2) * H / DS;
  }
  let fitKey = '';
  const fitOut = { S: 0, gap: 0, base: 688 };
  /* how tall the tower may be drawn and how high the drone hovers over it. The
   * hover gives way first, down to GAP_MIN; only then is the tower compressed. */
  function fitTower(F, topX, TOP) {
    const key = [F, topX.toFixed(1), TOP, pitchBias.toFixed(1), H, DS].join('|');
    if (key === fitKey) return fitOut;
    fitKey = key;
    const px = camera.position.x, py = camera.position.y, pz = camera.position.z, fov = camera.fov;
    camera.fov = 50; camera.updateProjectionMatrix();
    const fits = (S, gap) => steadyY(S, topX, STACK_BASE + S + gap + 116) >= TOP + 4;
    const most = (lo, hi, ok) => { // the largest value that still fits
      if (ok(hi)) return hi;
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
      return lo;
    };
    if (fits(F, GAP_MIN)) { fitOut.S = F; fitOut.gap = most(GAP_MIN, hoverGap(F), g => fits(F, g)); }
    else { fitOut.gap = GAP_MIN; fitOut.S = most(0, F, S => fits(S, GAP_MIN)); }
    fitOut.base = steadyY(fitOut.S, 0, 0);
    camera.position.set(px, py, pz); camera.fov = fov; camera.updateProjectionMatrix();
    camera.lookAt(look);
    return fitOut;
  }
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
    const lx = 43 + drift + (motion ? (SIM.angle || 0) * 14 : 0);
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
      V1.x += (Math.sin(SIM.t * 71.3) + 0.5 * Math.sin(SIM.t * 113.7)) * 0.6 * m + (SIM.shakeDir || 0) * m * 0.28;
      V1.y += (Math.sin(SIM.t * 83.1 + 1.3) + 0.5 * Math.sin(SIM.t * 127.9)) * 0.35 * m;
    }
    camera.position.lerp(V1, 1 - Math.exp(-9 * dt));
    camera.lookAt(look);
    if (!camera.userData) camera.userData = {};
    camera.userData.look = look;
    /* punch: brief zoom-in on perfect landings */
    punchFov = motion ? 50 * (1 - SIM.zoomPunch * 0.5) : 50;
    if (Math.abs(camera.fov - punchFov) > 0.01) { camera.fov = punchFov; camera.updateProjectionMatrix(); }
    /* the stop close-up moves the camera on purpose: hold the tower's
     * compression and the base pin while it plays */
    const closing = closeK > 0.02;
    const fit = fitTower(n * PH, topX, TOP);
    if (!closing) DISP.STarget = clamp(fit.S, 0, n * PH);
    if (!closing) DISP.gapT = fit.gap;
    /* base pin: keep the rig base near y=688 at lock */
    if (closing) { /* hold pitchBias */ } else if (DISP.locked) {
      if (Math.abs(fit.base - 688) > 8) pitchBias += clamp((688 - fit.base) * 0.05, -40, 40);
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
    /* wider view as the bike speeds up, measured after the tower fit so aim framing stays put */
    const speedWiden = motion ? clamp(((SIM.speed || 3.2) - 3.2) / 10.8, 0, 1) * 5.0 : 0;
    const wantFov = punchFov + 3 * fastFov + speedWiden;
    if (Math.abs(camera.fov - wantFov) > 0.01) { camera.fov = wantFov; camera.updateProjectionMatrix(); }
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
  /* front face of stack crate i on screen: centre and half size (the fuse cue sits on it) */
  function crateScreen(i) {
    const slot = stackSlots[i], it = SIM.stack[i];
    if (!ok || !slot || !slot.g || !it) return { vis: false };
    const k = crateGeom(it.type);
    const at = (lx, ly) => {
      slot.g.localToWorld(V3.set(lx, ly, k.front)).project(camera);
      return { x: ((V3.x + 1) / 2) * W / DS, y: ((1 - V3.y) / 2) * H / DS, z: V3.z };
    };
    slot.g.updateWorldMatrix(true, false);
    const c = at(0, 0), hw = Math.abs(at(k.w / 2, 0).x - c.x), hh = Math.abs(at(0, BOX_H / 2).y - c.y);
    return { x: c.x, y: c.y, hw, hh, vis: c.z < 1 && c.z > -1 };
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
      dpr: renderer.getPixelRatio(), lowMode, degraded, shadows: renderer.shadowMap.enabled,
      calls: sceneCalls || renderer.info.render.calls, tris: sceneTris || renderer.info.render.triangles,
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
    init, resize, frame, project, stackTopScreen, rivalTopScreen, carryScreen, crateScreen, info,
    rivalZ: RIV_Z, stackBase: STACK_BASE, ground: GROUND,
    forceQuality, streetReady, portrait, refreshCheckpointSign,
    disp: DISP, dispW, mapY: stackMapY,
    get ok() { return ok; },
  };
})();
