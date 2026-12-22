/* The crowd asset and the cast in render3d.js must agree (the loader fails the
 * whole crowd if one character or clip is missing). */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const SRC = path.join(__dirname, '..', 'src');
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok   ' + name); };

const b = fs.readFileSync(path.join(SRC, 'assets', 'pedestrians.glb'));
const gltf = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
const src = fs.readFileSync(path.join(SRC, 'render3d.js'), 'utf8');
const list = n => new Function('return ' + src.match(new RegExp('const ' + n + ' = (\\[[\\s\\S]*?\\n  \\]);'))[1])();
const peds = list('PED_CAST'), crew = list('CREW_CAST'), cast = [...peds, ...crew];

test('every pedestrian and crew member has its mesh and clips in the asset', () => {
  assert.strictEqual(peds.length, 12);
  assert.strictEqual(crew.length, 3);
  const clips = new Set(gltf.animations.map(a => a.name));
  for (const c of cast) {
    assert(gltf.meshes.some(m => m.name === c.id), c.id + ' mesh');
    assert(clips.has(`${c.id}:${c.clip || 'Walk'}`), c.id + ' gait');
  }
});
test('the asset carries no unused characters and needs no decoder', () => {
  assert.strictEqual(gltf.meshes.length, cast.length);
  assert.deepStrictEqual(gltf.extensionsRequired, ['KHR_mesh_quantization']);
  assert(b.length < 1024 * 1024, 'under 1 MB');
});
console.log(passed + ' passed');
