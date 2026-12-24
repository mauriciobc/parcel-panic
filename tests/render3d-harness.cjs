/* Headless harness for render3d.js parcel art: loads the vendored three.js
 * and render3d.js in a Node vm with a stub 2D canvas (no WebGL, no renderer)
 * and exposes the crate builders, so the 3D crate model can be measured.
 * Inside the vm, the shared geometries are made the same way init() makes them.
 *
 *   const { loadR3D } = require('./render3d-harness.cjs');
 *   const R = loadR3D(); const g = R.buildParcel('standard');
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');

/* stub 2D context: records fillText so label/TNT text can be checked */
function stubCanvas(texts) {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return s => ({ width: String(s).length * 8 });
      if (k === 'fillText') return s => texts.push({ s: String(s), fill: t.fillStyle });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => grad;
      if (k === 'arc' || k === 'ellipse') return () => texts.push({ arc: true, fill: t.fillStyle });
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { width: 1, height: 1, style: {}, getContext: () => ctx, addEventListener() {} };
}

function loadR3D() {
  const texts = [];
  const sandbox = {
    console: { log() {}, warn() {}, error: console.error },
    document: { createElement: () => stubCanvas(texts), createElementNS: () => stubCanvas(texts), getElementById: () => null },
    navigator: { userAgent: 'node' },
    performance: { now: () => 0 },
    Math, Date, Float32Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int8Array, Int16Array, Uint8ClampedArray, Float64Array,
    ArrayBuffer, DataView, Map, Set, WeakMap, Symbol, Promise, JSON, Object, Array, Number, String, Boolean, Error, TypeError, RangeError,
    parseFloat, parseInt, isFinite, isNaN, Proxy, Reflect,
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };  // game.js global
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'terrain.js'), 'utf8'), sandbox, { filename: 'terrain.js' });
  vm.runInContext(fs.readFileSync(path.join(SRC, 'vendor', 'three.min.js'), 'utf8'), sandbox, { filename: 'three.min.js' });
  let r3 = fs.readFileSync(path.join(SRC, 'render3d.js'), 'utf8');
  const hook = `
  window.__R3DT = {
    setup() {
      SIM = { t: 0 };
      V1 = new THREE.Vector3(); V2 = new THREE.Vector3(); V3 = new THREE.Vector3();
      COL2 = new THREE.Color(); COL = new THREE.Color();
      M4 = new THREE.Matrix4(); Q4 = new THREE.Quaternion();
      sphGeo = new THREE.SphereGeometry(1, 10, 8);
      cylGeo = new THREE.CylinderGeometry(1, 1, 1, 9);
      boxGeo = new THREE.BoxGeometry(1, 1, 1);
      torusGeo = new THREE.TorusGeometry(1, 0.24, 9, 22);
      coneGeo = new THREE.ConeGeometry(1, 1, 12);
      rockGeo = new THREE.DodecahedronGeometry(1, 0);
    },
    buildParcel, dress, poseBunch, animBunch, crateGeom, blinkTNT, tntMats, PDIM, CRATE, BOX_H, BUNCH_TOP, BUNCH_SPREAD,
    tnt: () => ({ live: tntLiveMat, dead: tntDeadMat }),
    buildRider, poseRider, riderMood, RIDER, EDGE_LINE, WALK_BASE, buildRig,
    rig() { if (!scene) scene = new THREE.Scene(); buildRig(); return { bikeBody, riderG, rider }; },
    skyline() {
      scene = new THREE.Scene();
      SIM.world = { MID_B: [], FAR_B: [{ x: 0, w: 58, h: 42 }], CARS: [], clouds: [] };
      buildWorld();
      return { mid: MID_Z, far: farInst.position.z, horizon: far2Inst.position.z };
    },
    iceStack() {
      updateDisp(5); // settle the camera's height easing before measuring the shell
      syncStack(1);
      return clumpShells.filter(s => s.visible);
    },
    stackProbe() { return stackSlots.filter(s => s.g).map(s => ({ x: s.g.position.x, y: s.g.position.y, rot: s.g.rotation.z })); },
    jointGaps() { return stackSlots.filter(s => s.g && s.g.userData.jointGap).map(s => ({ vis: s.g.userData.jointGap.visible, h: s.g.userData.jointGap.scale.y })); },
    syncStack, updateDisp, tiltX, stackMapY, bendAt,
    sight(offset) {
      if (!droneG) buildDrone();
      DISP.carryX = PX + offset;
      syncTelegraph();
      return { aimMarker, droneBeam, telePerf, teleGood };
    },
    DIST, MOODS, syncDistrict, districtAt,
    walkMaterial, syncRig, RIDER_SCARED, turnHead, syncCheckpoint,
    checkpointProbe() {
      if (!scene) scene = new THREE.Scene();
      if (!checkpointG) buildCheckpoint();
      return { x: () => checkpointG.position.x, visible: () => checkpointG.visible };
    },
    customMoodProbe() {
      if (!scene) scene = new THREE.Scene();
      customHero = true;
      riderHead = new THREE.Bone();
      const p = new THREE.Object3D(); p.add(riderHead); scene.add(p);
      headHappy = 0; headScared = 0; headDroop = 0; headTurn = 0; closeK = 0;
      return riderHead;
    },
    setSim(o) { SIM = o; },
    /* drone hover height (tower top + gap), frame by frame, as crates land one by one */
    hoverTrace(crates, frames, dts) {
      if (!camera) camera = new THREE.PerspectiveCamera(50, W / H, 1, 5000);
      SIM.stack = []; const out = [];
      for (let n = 1; n <= crates; n++) {
        SIM.stack.push({}); const leg = [];
        for (let i = 0; i < frames; i++) {
          updateDisp(dts[i % dts.length]);
          const f = fitTower(DISP.F, 0, topTargetY());
          DISP.STarget = f.S; DISP.gapT = f.gap;
          leg.push(DISP.S + DISP.gap);
        }
        out.push(leg);
      }
      return out;
    },
  };
  return {`;
  const at = r3.lastIndexOf('\n  return {');
  if (at < 0) throw new Error('render3d.js: return block not found');
  r3 = r3.slice(0, at) + hook + r3.slice(at + '\n  return {'.length);
  vm.runInContext(r3, sandbox, { filename: 'render3d.js' });
  const R = sandbox.__R3DT;
  R.setup();
  R.THREE = sandbox.THREE;
  R.texts = texts;
  return R;
}

/* world-space box of a mesh (unit box geometry scaled), relative to its group */
function meshBox(m) {
  return {
    x0: m.position.x - m.scale.x / 2, x1: m.position.x + m.scale.x / 2,
    y0: m.position.y - m.scale.y / 2, y1: m.position.y + m.scale.y / 2,
    z0: m.position.z - m.scale.z / 2, z1: m.position.z + m.scale.z / 2,
  };
}

module.exports = { loadR3D, meshBox };
