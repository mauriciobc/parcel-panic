/* Packs the street crowd and the rival's crew into src/assets/pedestrians.glb.
 *
 *   node tools/build-pedestrians.mjs [packDir] [outFile]
 *
 * Source: the Box Folks Pack (3d-asset.com), kept in assets/pack and NOT in git:
 * its licence allows shipping the models inside a game but not republishing the
 * pack. Reads dcc/ (no Draco, so the game needs no decoder). Per character it
 * keeps the mesh, the clips the game plays and the bones that move a vertex. */
import fs from 'node:fs';
import path from 'node:path';

const [packDir = 'assets/pack', outFile = 'src/assets/pedestrians.glb'] = process.argv.slice(2);
/* character -> clips (PED_CAST and CREW_CAST in src/render3d.js plays them) */
const CAST = {
  'office-worker': ['Walk'], baker: ['Walk'], 'kid-balloon': ['Walk'], gardener: ['Walk'],
  hipster: ['Walk'], granny: ['Walk'], tourist: ['Walk'], student: ['Walk'],
  jogger: ['Run'], postwoman: ['Walk'], 'cat-lady': ['Walk'], 'sundress-girl': ['Walk'],
  foreman: ['Idle'], builder: ['Cheer'], electrician: ['Cheer'],
};

const F32 = 5126, U16 = 5123, U8 = 5121, I8 = 5120;
const ARR = { [F32]: Float32Array, [U16]: Uint16Array, [U8]: Uint8Array, [I8]: Int8Array, 5122: Int16Array, 5125: Uint32Array };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readGlb(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12);
  const json = JSON.parse(b.toString('utf8', 20, 20 + n));
  const bin = b.subarray(28 + n);
  const get = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], T = ARR[a.componentType], c = NUM[a.type];
    if (a.sparse) throw new Error('sparse accessor: ' + file);
    const size = c * T.BYTES_PER_ELEMENT, stride = v.byteStride || size, out = Buffer.alloc(a.count * size);
    for (let k = 0; k < a.count; k++) bin.copy(out, k * size, (v.byteOffset || 0) + (a.byteOffset || 0) + k * stride, (v.byteOffset || 0) + (a.byteOffset || 0) + k * stride + size);
    return { ...a, data: new T(out.buffer, out.byteOffset, a.count * c) };
  };
  return { json, get };
}

const out = {
  asset: { version: '2.0', generator: 'parcel-panic build-pedestrians', copyright: 'Characters: Box Folks Pack, 3d-asset.com. Licensed for use in this game; not for redistribution.' },
  extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
  scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], skins: [], animations: [],
  materials: [{ name: 'pedestrian', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } }],
  accessors: [], bufferViews: [], buffers: [],
};
const chunks = []; let bytes = 0;
function put(data, type, componentType, extra = {}, stride = 0, target) {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength), pad = (4 - buf.length % 4) % 4;
  const view = { buffer: 0, byteOffset: bytes, byteLength: buf.length };
  if (stride) view.byteStride = stride;
  if (target) view.target = target;
  out.bufferViews.push(view);
  chunks.push(buf, Buffer.alloc(pad)); bytes += buf.length + pad;
  const count = stride ? buf.length / stride : data.length / NUM[type];
  return out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType, count, type, ...extra }) - 1;
}

for (const [name, clips] of Object.entries(CAST)) {
  const { json, get } = readGlb(path.join(packDir, 'dcc', `box-folks-${name}.glb`));
  const meshNode = json.nodes.find(n => n.mesh != null), prims = json.meshes[meshNode.mesh].primitives;
  if (prims.length !== 1 || json.skins.length !== 1) throw new Error(name + ': expected one skinned primitive');
  const p = prims[0], skin = json.skins[0], A = p.attributes, n = json.accessors[A.POSITION].count;
  const J = get(A.JOINTS_0).data, W = get(A.WEIGHTS_0).data;

  const parent = new Map(); json.nodes.forEach((q, i) => (q.children || []).forEach(c => parent.set(c, i)));
  const keep = new Set();
  for (let i = 0; i < J.length; i++) if (W[i] > 0) for (let q = skin.joints[J[i]]; q != null; q = parent.get(q)) keep.add(q);
  const base = out.nodes.length, ids = [...keep].sort((a, b) => a - b), map = new Map(ids.map((q, i) => [q, base + 1 + i]));
  const joints = skin.joints.filter(q => keep.has(q)), slot = skin.joints.map(q => joints.indexOf(q));

  const joint = new Uint8Array(n * 4), weight = new Uint8Array(n * 4), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4);
  const N = get(A.NORMAL).data, C = get(A.COLOR_0).data;
  for (let v = 0; v < n; v++) {
    let sum = 0, top = 0;
    for (let k = 0; k < 4; k++) {
      const i = v * 4 + k; weight[i] = Math.round(W[i] * 255); joint[i] = weight[i] ? slot[J[i]] : 0;
      sum += weight[i]; if (weight[i] > weight[v * 4 + top]) top = k;
    }
    weight[v * 4 + top] += 255 - sum;
    for (let k = 0; k < 3; k++) { nor[v * 4 + k] = Math.round(N[v * 3 + k] * 127); col[v * 4 + k] = Math.round(Math.min(1, C[v * 3 + k]) * 255); }
    col[v * 4 + 3] = 255;
  }
  const pos = get(A.POSITION), ib = skin.inverseBindMatrices, IB = get(ib).data;
  const ibm = new Float32Array(joints.length * 16);
  joints.forEach((q, i) => ibm.set(IB.subarray(skin.joints.indexOf(q) * 16, skin.joints.indexOf(q) * 16 + 16), i * 16));
  out.meshes.push({ name, primitives: [{
    material: 0,
    indices: put(Uint16Array.from(get(p.indices).data), 'SCALAR', U16, {}, 0, 34963),
    attributes: {
      POSITION: put(pos.data, 'VEC3', F32, { min: pos.min, max: pos.max }, 12, 34962),
      NORMAL: put(nor, 'VEC3', I8, { normalized: true }, 4, 34962),
      COLOR_0: put(col, 'VEC4', U8, { normalized: true }, 4, 34962),
      JOINTS_0: put(joint, 'VEC4', U8, {}, 4, 34962),
      WEIGHTS_0: put(weight, 'VEC4', U8, { normalized: true }, 4, 34962),
    } }] });
  out.skins.push({ joints: joints.map(q => map.get(q)), inverseBindMatrices: put(ibm, 'MAT4', F32) });

  const roots = ids.filter(q => !keep.has(parent.get(q))).map(q => map.get(q));
  out.scenes[0].nodes.push(base);
  out.nodes.push({ name, children: [...roots, base + 1 + ids.length] });
  for (const q of ids) {
    const { children, ...rest } = json.nodes[q], kids = (children || []).filter(c => keep.has(c)).map(c => map.get(c));
    out.nodes.push(kids.length ? { ...rest, children: kids } : rest);
  }
  out.nodes.push({ name: name + '-mesh', mesh: out.meshes.length - 1, skin: out.skins.length - 1 });

  for (const clip of clips) {
    const src = json.animations.find(a => a.name === clip);
    if (!src) throw new Error(`${name}: no ${clip} clip`);
    const anim = { name: `${name}:${clip}`, channels: [], samplers: [] }, done = new Map();
    const acc = (i) => { if (!done.has(i)) { const a = get(i); done.set(i, put(a.data, a.type, a.componentType, { ...(a.normalized && { normalized: true }), ...(a.min && { min: a.min, max: a.max }) })); } return done.get(i); };
    for (const c of src.channels) {
      if (!keep.has(c.target.node)) continue;
      const s = src.samplers[c.sampler];
      anim.samplers.push({ input: acc(s.input), output: acc(s.output), interpolation: s.interpolation || 'LINEAR' });
      anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: map.get(c.target.node), path: c.target.path } });
    }
    out.animations.push(anim);
  }
  console.log(`${name}: ${n} verts, ${joints.length}/${skin.joints.length} bones, ${clips.join('+')}`);
}

out.buffers.push({ byteLength: bytes });
let js = Buffer.from(JSON.stringify(out)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
const head = Buffer.alloc(20), bh = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + bytes, 8); head.writeUInt32LE(js.length, 12); head.write('JSON', 16);
bh.writeUInt32LE(bytes, 0); bh.write('BIN\0', 4);
fs.writeFileSync(outFile, Buffer.concat([head, js, bh, ...chunks]));
console.log(`${outFile}: ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB`);
