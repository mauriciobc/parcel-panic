/* Loop 8a: crate art (spec "Art direction"). One toy-crate model for every
 * type: body + protruding lid, face contrast (light top, dark side; the PR #2
 * city pass replaced the ink outline hull with it), beige tape, "+N" label at
 * the bottom-left of the front; only width, depth and colour change. Ice
 * cream wears a cone sticker, the explosive "TNT" (blinking while live, no
 * fuse). States are layers: frozen ice block, crack, zebra band, blue band.
 * Run: node tests/loop8.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { loadR3D, meshBox } = require('./render3d-harness.cjs');
const { makeGame } = require('./harness.cjs');
let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name); console.log(e.stack); process.exitCode = 1; }
}
const R = loadR3D();
const TXT = () => R.texts.filter(x => x.s).map(x => x.s);
const THREE = R.THREE;
const TYPES = ['standard', 'fragile', 'icecream', 'balloon', 'explosive', 'safe'];
const SPEC = {            // spec table: width x depth, value
  standard: [64, 34, 10], fragile: [58, 34, 20], icecream: [50, 32, 15], balloon: [70, 38, 30], explosive: [52, 34, 50],
  safe: [60, 34, 25],
};
const item = (type, o) => Object.assign({ type, frozen: false, cracked: false, insulated: false, defused: false }, o || {});
const parts = g => g.children;
const hulls = g => parts(g).filter(m => m.material && m.material.side === THREE.BackSide);
const lum = hex => { const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2; };  // plain sRGB HSL lightness

test('every type is the same crate: body + lid, total height 50, only width and depth differ', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), b = meshBox(g.userData.body), l = meshBox(g.userData.lid);
    const [w, d] = SPEC[t];
    assert.strictEqual(+(b.x1 - b.x0).toFixed(3), w, t + ' body width');
    assert.strictEqual(+(b.z1 - b.z0).toFixed(3), d, t + ' body depth');
    assert.ok(Math.abs(b.y0 + R.BOX_H / 2) < 1e-6 && Math.abs(l.y1 - R.BOX_H / 2) < 1e-6, t + ' spans the 50 px level');
    assert.ok(Math.abs(b.y1 - l.y0) < 1e-6, t + ' lid sits on the body');
    assert.ok(l.x1 - b.x1 >= 2 && l.z1 - b.z1 >= 2, t + ' lid sticks out');
    assert.strictEqual(+(l.y1 - l.y0).toFixed(3), R.CRATE.lidH, t + ' same lid on every type');
  }
});

test('crate faces read through contrast and seams without overlapping ink hulls', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), P = R.PDIM[t];
    assert.strictEqual(hulls(g).length, 0, t + ' no inverted-hull outline');
    assert.ok(lum(P.top) - lum(P.front) >= 0.06, t + ' top is clearly lighter than the front');
    assert.ok(lum(P.front) - lum(P.side) >= 0.12, t + ' side is clearly darker than the front');
    assert.ok(g.userData.seam, t + ' keeps a lid separator');
  }
});

test('beige tape runs over the lid and down the front onto the body', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), k = R.crateGeom(t);
    const tape = parts(g).filter(m => m.material && m.material.color && m.material.color.getHexString() === 'ecdcb8');
    assert.strictEqual(tape.length, 3, t);
    const top = tape.map(meshBox).find(b => b.y0 >= k.top - 0.1);
    const low = tape.map(meshBox).find(b => b.y1 <= k.lidY - R.CRATE.lidH / 2 + 0.1);
    assert.ok(top && top.z1 - top.z0 >= k.lidD, t + ' tape crosses the whole lid');
    assert.ok(low && low.z1 > k.front && low.y0 < k.lidY - R.CRATE.lidH / 2 - 8, t + ' tape comes down onto the body front');
  }
});

test('"+N" label sits bottom-left of the front, same spot on every type, with the type value', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), L = g.userData.label, k = R.crateGeom(t);
    const x0 = L.position.x - L.scale.x / 2, y0 = L.position.y - L.scale.y / 2;
    assert.ok(Math.abs(x0 - (-k.w / 2 + R.CRATE.label.inset)) < 1e-6, t + ' left inset');
    assert.ok(Math.abs(y0 - (-R.BOX_H / 2 + R.CRATE.label.inset)) < 1e-6, t + ' bottom inset');
    assert.ok(L.position.z > k.front, t + ' on the front face');
    assert.ok(L.position.x + L.scale.x / 2 < k.w * 0.1, t + ' stays on the left');
  }
  for (const t of TYPES) assert.ok(TXT().includes('+' + SPEC[t][2]), 'label text +' + SPEC[t][2]);
  for (const x of R.texts.filter(x => /^\+\d+$/.test(x.s || ''))) assert.ok(/^#[0-3]/.test(x.fill), 'label digits are dark, got ' + x.fill);
});

test('ice cream has the cone sticker on the right, explosive the TNT on the right, the rest neither', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), u = g.userData, k = R.crateGeom(t), L = u.label;
    const mark = u.sticker || u.tnt;
    assert.strictEqual(!!u.sticker, t === 'icecream', t + ' sticker');
    assert.strictEqual(!!u.tnt, t === 'explosive', t + ' TNT');
    if (mark) {
      assert.ok(mark.position.x > 0, t + ' mark on the right');
      assert.ok(mark.position.x + mark.scale.x / 2 <= k.w / 2, t + ' mark inside the front');
      assert.ok(mark.position.x - mark.scale.x / 2 >= L.position.x + L.scale.x / 2, t + ' mark clear of the label');
      assert.ok(mark.position.y + mark.scale.y / 2 <= k.lidY - R.CRATE.lidH / 2, t + ' mark under the lid');
    }
  }
  assert.ok(TXT().includes('TNT'));
});

test('no old 3D extras: no cone, no fuse, no spark, no lone balloon', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t);
    g.traverse(o => { assert.ok(!(o.geometry && o.geometry.type === 'ConeGeometry'), t + ' has a cone'); });
    for (const k of ['spark', 'fuse', 'defuseCap', 'balloon', 'shell', 'frostSwap']) assert.ok(!(k in g.userData), t + ' still has ' + k);
  }
});

test('balloon crate: 7 balloons on strings above the lid, rope crossing the lid with a knot', () => {
  const g = R.buildParcel('balloon'), B = g.userData.bunch, k = R.crateGeom('balloon');
  assert.strictEqual(B.balls.length, 7);
  const cols = new Set(B.balls.map(b => b.material.color.getHexString()));
  assert.strictEqual(cols.size, 7, 'all different colours');
  R.poseBunch(g, 0, 0);
  for (const b of B.balls) assert.ok(B.group.position.y + b.position.y - b.scale.y > k.top + 8, 'balloon clear above the lid');
  const rope = parts(g).filter(m => m.material && m.material.color && m.material.color.getHexString() === 'd9b878');
  assert.ok(rope.length >= 6, 'rope pieces');
  assert.ok(rope.some(m => meshBox(m).y0 >= k.top - 0.1 && m.scale.x > k.lidW), 'side-to-side rope over the lid');
  assert.ok(rope.some(m => meshBox(m).y0 >= k.top - 0.1 && m.scale.z > k.lidD), 'front-to-back rope over the lid');
  // strings end at each balloon's neck
  for (let i = 0; i < 7; i++) {
    const s = B.strings[i], b = B.balls[i];
    const top = { x: s.position.x * 2, y: s.position.y * 2 };
    assert.ok(Math.hypot(top.x - b.position.x, top.y - (b.position.y - b.scale.y * 0.94)) < 1.5, 'string ' + i + ' reaches its balloon');
  }
});

test('a crate on top spreads the balloons sideways, clear of the tower', () => {
  const g = R.buildParcel('balloon'), B = g.userData.bunch, k = R.crateGeom('balloon');
  R.poseBunch(g, 1, 0);
  const half = Math.max(k.lidW, 70 + 2 * R.CRATE.lidOver) / 2;   // widest crate that can sit above
  for (const b of B.balls) {
    const x = B.group.position.x + b.position.x;
    assert.ok(Math.abs(x) - b.scale.x > half, 'balloon at x ' + x.toFixed(1) + ' is beside the tower');
  }
  const left = B.balls.filter(b => B.group.position.x + b.position.x < 0).length;
  assert.ok(left >= 3 && left <= 4, 'spread to both sides');
});

test('the stack eases a balloon bunch out when a crate lands on it, and back when it is the top', () => {
  const g = R.buildParcel('balloon'), B = g.userData.bunch;
  for (let i = 0; i < 60; i++) R.animBunch(g, true, 1 / 60, 0);
  assert.ok(B.spread > 0.95, 'covered: spread after a second, got ' + B.spread.toFixed(2));
  for (let i = 0; i < 60; i++) R.animBunch(g, false, 1 / 60, 0);
  assert.ok(B.spread < 0.05, 'on top again: back to the top pose');
  g.scale.y = 0.5; R.animBunch(g, false, 1 / 60, 0);
  assert.ok(Math.abs(B.group.scale.y * g.scale.y - 1) < 1e-6, 'balloons stay round on a compressed level');
  const r3 = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const sync = r3.slice(r3.indexOf('function syncStack('), r3.indexOf('function syncStack(') + 6000);
  assert.ok(/animBunch\(g, i < n - 1, dt,/.test(sync), 'syncStack drives every bunch: covered unless it is the top crate');
  assert.ok(/poseBunch\(droneCarry, 1,/.test(r3), 'a carried balloon crate holds its bunch out to the sides');
});

test('balloons are a real bunch: at least the spec radius, bigger than the label', () => {
  const B = R.buildParcel('balloon').userData.bunch;
  B.balls.forEach((b, i) => assert.ok(b.scale.x >= R.CRATE.balloonR[i] - 1e-6 && b.scale.x * 2 > R.CRATE.label.h, 'balloon ' + i + ' size'));
});

test('ice-cream sticker is drawn: white disc and pink scoop', () => {
  const R2 = loadR3D(); R2.buildParcel('icecream');     // fresh harness: the sticker texture is cached
  const fills = R2.texts.filter(x => x.arc).map(x => String(x.fill).toLowerCase());
  assert.ok(fills.includes('#fbf7ee'), 'white disc');
  assert.ok(fills.includes('#ff8fc0'), 'pink scoop');
});

test('states are layers: frozen, cracked, insulated zebra, defused blue band', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), u = g.userData;
    R.dress(g, item(t));
    assert.ok(!u.frost.visible && !u.crack.visible && !u.band.visible && !u.defuse.visible, t + ' plain');
    R.dress(g, item(t, { frozen: true }));
    assert.ok(u.frost.visible && !u.crack.visible, t + ' frozen');
    R.dress(g, item(t, { cracked: true }));
    assert.ok(u.crack.visible && !u.frost.visible, t + ' cracked');
    R.dress(g, item(t, { insulated: true }));
    assert.ok(u.band.visible && !u.defuse.visible, t + ' insulated');
    R.dress(g, item(t, { insulated: true, defused: true }));
    assert.ok(u.defuse.visible && !u.band.visible, t + ' defused band replaces the zebra');
    assert.ok(u.band.material.map.repeat.x >= 5, t + ' zebra stripes repeat along the crate');
    const blue = u.defuse.children.map(m => m.material.color.getHexString());
    assert.ok(blue.includes('2f7fe8'), t + ' defused band is blue');
    const bb = meshBox(u.defuse.children[0]);
    assert.ok(bb.y1 - bb.y0 >= 8 && bb.z1 - R.crateGeom(t).front >= 1.5, t + ' defused band is thick and raised');
  }
});

test('the band sits just under the lid, the crack is over the decals and crosses the lid', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), u = g.userData, k = R.crateGeom(t);
    const lidBottom = k.lidY - R.CRATE.lidH / 2;
    const bb = meshBox(u.band);
    assert.ok(bb.y1 <= lidBottom && bb.y1 > lidBottom - 3, t + ' band right under the lid');
    assert.ok(bb.x1 > k.w / 2 && bb.z1 > k.front, t + ' band wraps the body');
    const front = u.crack.children[0], lidT = u.crack.children[2];
    assert.ok(front.position.z > u.label.position.z, t + ' crack in front of the label');
    if (u.tnt) assert.ok(front.position.z > u.tnt.position.z, 'crack over TNT');
    if (u.sticker) assert.ok(front.position.z > u.sticker.position.z, 'crack over sticker');
    assert.ok(lidT.position.y > k.top, t + ' crack on the lid top');
  }
});

test('the crack is one connected line (each segment starts where the last ended)', () => {
  const g = R.buildParcel('standard'), front = g.userData.crack.children[0];
  const ends = front.children.map(s => {
    const h = s.scale.y / 2, a = s.rotation.z;
    const dx = -Math.sin(a) * h, dy = Math.cos(a) * h;
    return [[s.position.x - dx, s.position.y - dy], [s.position.x + dx, s.position.y + dy]];
  });
  for (let i = 1; i < ends.length; i++) {
    const gap = Math.min(...ends[i].map(p => Math.min(...ends[i - 1].map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))));
    assert.ok(gap < 1.5, 'gap ' + gap.toFixed(2) + ' at segment ' + i);
  }
});

test('frozen crate: translucent ice block with a glowing blue edge, bigger than the lid', () => {
  const g = R.buildParcel('fragile'), f = g.userData.frost, k = R.crateGeom('fragile');
  const [glow, ice] = f.children;
  assert.ok(ice.material.transparent && ice.material.opacity < 0.5, 'ice is see-through');
  assert.strictEqual(glow.material.blending, THREE.AdditiveBlending, 'glow adds light');
  assert.ok(glow.material.color.b > 0.9 && glow.material.color.r < 0.5, 'glow is blue');
  assert.ok(ice.scale.x > k.lidW && glow.scale.x > ice.scale.x, 'ice wraps the lid, glow wraps the ice');
});

test('ice stays fitted when leaning, leaves gaps between groups and clears on delivery', () => {
  const r = loadR3D();
  r.rig();
  const stack = [true, true, false, true, true].map(frozen => item('icecream', { frozen, offset: 0, squash: 0 }));
  const sim = { stack, angle: 0, t: 1, settings: { motion: false, flash: false } };
  r.setSim(sim);
  const blocks = r.iceStack();
  assert.strictEqual(blocks.length, 2);
  const { x: w, y: h } = blocks[0].scale;
  const opacity = blocks[0].userData.blk.material.opacity;
  assert.ok(h >= 100 && h < 110 && w > 50);
  sim.angle = 0.22; sim.t += 1;
  const leaned = r.iceStack(), probe0 = r.stackProbe();
  for (let bi = 0; bi < leaned.length; bi++) {
    const block = leaned[bi];
    const [lo, hi] = bi === 0 ? [0, 1] : [3, 4];
    const meanRot = (probe0[lo].rot + probe0[hi].rot) / 2;
    assert.ok(Math.abs(block.rotation.z - meanRot) < 1e-6, 'shell follows the crates it wraps');
  }
  const lower = leaned[0];
  assert.strictEqual(lower.rotation.z, -sim.angle);
  assert.ok(Math.abs(lower.scale.x - w) < 0.01 && Math.abs(lower.scale.y - h) < 0.01);
  assert.ok(Math.abs(lower.position.x - lower.position.y * Math.tan(sim.angle)) < 0.01);
  stack[2].frozen = true;
  assert.strictEqual(r.iceStack().length, 1);
  stack.length = 0;
  assert.strictEqual(r.iceStack().length, 0);
  sim.settings.motion = sim.settings.flash = true;
  stack.push(...[0, 1].map(() => item('icecream', { frozen: true, offset: 0, squash: 0 })));
  const [fresh] = r.iceStack();
  const poppedX = fresh.scale.x;
  assert.ok(poppedX > w && fresh.userData.blk.material.opacity > opacity);
  /* under lean the shell follows the shared bend of the crates it wraps */
  const probe = r.stackProbe();
  const meanRot = (probe[0].rot + probe[1].rot) / 2;
  assert.ok(Math.abs(fresh.rotation.z - meanRot) < 1e-6, 'shell bends with its crates');
  assert.ok(Math.abs(fresh.rotation.z + sim.angle) > 0.005, 'not rigid at lean: ' + fresh.rotation.z);
  sim.t += 0.5;
  r.iceStack();
  assert.ok(fresh.scale.x < poppedX, 'the freeze pop settles');
  assert.strictEqual(fresh.userData.blk.material.opacity, opacity);
});

test('live TNT blinks gently; a defused or cracked TNT does not', () => {
  const g = R.buildParcel('explosive'), u = g.userData;
  R.dress(g, item('explosive'));
  const live = u.tnt.material;
  const seen = [];
  for (let t = 0; t < 1.3; t += 0.05) { R.blinkTNT(t); seen.push(live.color.getHex()); }
  assert.ok(new Set(seen).size > 5, 'live TNT colour changes over time');
  const darkest = Math.min(...seen.map(c => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255)));
  assert.ok(darkest < 60, 'TNT reads black between pulses');
  R.dress(g, item('explosive', { defused: true }));
  const dead = u.tnt.material;
  assert.notStrictEqual(dead, live);
  const before = dead.color.getHex(); R.blinkTNT(0.3); assert.strictEqual(dead.color.getHex(), before, 'defused does not blink');
  R.dress(g, item('explosive', { cracked: true }));
  assert.strictEqual(u.tnt.material, dead, 'a cracked dud does not blink');
  const r3 = fs.readFileSync(path.join(__dirname, '..', 'src', 'render3d.js'), 'utf8');
  const fr = r3.slice(r3.indexOf('function frame('), r3.indexOf('function frame(') + 1500);
  assert.ok(/\n\s*blinkTNT\(SIM\.t\);/.test(fr), 'the frame loop drives the blink every frame');
});

test('2D NEXT preview draws the same crate: "+N" label on all, TNT only on the explosive, no faces', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8');
  assert.ok(!/dotEye/.test(src), 'no eyes left');
  const g = makeGame({ seed: 1 });
  for (const t of TYPES) {
    const txt = g.drawnAt(() => g.T.drawParcelBody(g.T.cx2, t, false)).map(p => p.s);
    assert.ok(txt.includes('+' + SPEC[t][2]), t + ' label');
    assert.strictEqual(txt.includes('TNT'), t === 'explosive', t + ' TNT');
  }
  for (const t of TYPES) assert.strictEqual(g.T.CRATE2D[t].w, SPEC[t][0], t + ' 2D width matches the 3D crate');
});

/* recording 2D context: every fill and stroke with its style, every text with its spot */
function rec() {
  const ops = []; let st = {};
  const c = new Proxy(st, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'fill') return () => ops.push({ op: 'fill', style: String(t.fillStyle).toLowerCase() });
      if (k === 'stroke' || k === 'strokeRect') return () => ops.push({ op: 'stroke', style: String(t.strokeStyle).toLowerCase(), lw: t.lineWidth });
      if (k === 'ellipse') return (x, y, rx, ry) => ops.push({ op: 'ellipse', style: String(t.fillStyle).toLowerCase(), x, y, rx, ry });
      if (k === 'fillRect') return (x, y, w, h) => ops.push({ op: 'fill', style: String(t.fillStyle).toLowerCase(), x, y, w, h });
      if (k === 'fillText') return (s, x, y) => ops.push({ op: 'text', s, x, y });
      if (k === 'measureText') return s => ({ width: String(s).length * 6 });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { c, ops };
}
test('2D preview: outline, tape, label on the left, balloons only on the balloon crate, state layers', () => {
  const g = makeGame({ seed: 1 }), K = g.T.CRATE2D;
  for (const t of TYPES) {
    const { c, ops } = rec(); g.T.drawParcelBody(c, t, false);
    assert.ok(ops.some(o => o.op === 'stroke' && o.style === K.ink && o.lw >= 2.5), t + ' thick ink outline');
    assert.ok(ops.filter(o => o.op === 'fill' && o.style === K.tape).length >= 2, t + ' tape over the lid top and down the front');
    const lab = ops.find(o => o.op === 'text' && /^\+\d+$/.test(o.s));
    assert.ok(lab.x < 0, t + ' label on the left half');
    const balls = ops.filter(o => o.op === 'ellipse' && K.balloons.includes(o.style));
    assert.strictEqual(balls.length >= 5, t === 'balloon', t + ' balloons');
    const lay = (fl, fr) => { const r = rec(); g.T.drawParcelBody(r.c, t, !!fr, fl); return r.ops; };
    assert.ok(lay({ insulated: true }).some(o => o.op === 'fill' && o.style === '#ffd23a'), t + ' zebra');
    assert.ok(lay({ defused: true }).some(o => o.op === 'fill' && o.style === '#2f7fe8' && o.h >= 7), t + ' thick blue band');
    assert.ok(lay({ cracked: true }).some(o => o.op === 'stroke' && o.style === '#120b07'), t + ' crack');
    assert.ok(lay({}, true).some(o => o.op === 'stroke' && o.style === '#4fc8ff'), t + ' frozen edge');
  }
});

test('NEXT tile: the preview fits the tile and the balloon bunch stays under the NEXT title', () => {
  const g = makeGame({ seed: 1 }), N = g.T.NEXT_PV;
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8');
  assert.ok(/NEXT_PV\.balloon : NEXT_PV\.crate/.test(src) && /translate\(nxr \+ \(two \? P\.x - 5 : P\.x\), nyr \+ \(two \? P\.y - 3 : P\.y\)\)/.test(src), 'HUD draws the preview at NEXT_PV');
  // loop M4: with the crate after it in the corner, the next one is drawn 0.78x, 5 px left and 3 px up
  const two = P => ({ x: P.x - 5, y: P.y - 3, s: P.s * 0.78 });
  const then = () => N.then;
  for (const t of TYPES) for (const P of [t === 'balloon' ? N.balloon : N.crate, two(t === 'balloon' ? N.balloon : N.crate), then(t)]) {
    const { c, ops } = rec();
    g.T.drawParcelBody(c, t, false);
    const K = g.T.CRATE2D, H = 50, half = K[t].w / 2 + K.lidOver, dx = K[t].d * K.skew;   // oblique depth goes right
    assert.ok(P.y + P.s * H / 2 <= N.tile - 3, t + ' crate bottom inside the tile');
    assert.ok(P.x - P.s * half >= 2 && P.x + P.s * (half + dx) <= N.tile - 2, t + ' crate inside the tile sideways');
    for (const b of ops.filter(o => o.op === 'ellipse' && g.T.CRATE2D.balloons.includes(o.style))) {
      assert.ok(P.y + P.s * (b.y - b.ry) >= N.titleY + 6, 'balloon top at ' + (P.y + P.s * (b.y - b.ry)).toFixed(1) + ' clears the title');
      assert.ok(P.x + P.s * (b.x - b.rx) >= 2 && P.x + P.s * (b.x + b.rx) <= N.tile - 2, 'balloon inside the tile');
    }
  }
});

test('a solid ink seam marks the lid front on every crate', () => {
  for (const t of TYPES) {
    const g = R.buildParcel(t), k = R.crateGeom(t), m = g.userData.seam, b = meshBox(m);
    assert.strictEqual('#' + m.material.color.getHexString(), R.CRATE.ink, t + ' seam is ink');
    assert.ok(b.x1 - b.x0 >= k.lidW && b.z1 > k.lidFront, t + ' seam spans the lid front');
    assert.ok(Math.abs(b.y0 - (k.lidY - R.CRATE.lidH / 2)) < 1, t + ' seam at the lid bottom');
  }
});

test('each type keeps its spec colour family: orange, purple, light blue, green, red, and steel grey for the safe', () => {
  const hue = hex => { const c = new THREE.Color(hex), o = {}; c.getHSL(o); return o; };
  const want = { standard: [20, 45], fragile: [255, 285], icecream: [190, 210], balloon: [85, 115], explosive: [-10, 10], safe: [205, 225] };
  for (const t of TYPES) {
    const h = hue(R.PDIM[t].front), deg = h.h * 360 > 300 ? h.h * 360 - 360 : h.h * 360;
    assert.ok(deg >= want[t][0] && deg <= want[t][1] && (t === 'safe' ? h.s < 0.5 : h.s > 0.5), t + ' front hue ' + deg.toFixed(0));
  }
  /* plain sRGB hue (THREE.Color works in linear space, which bends hues) */
  const hueDeg = hex => { const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (!d) return 0;
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
  const hd = (a, b) => { const d = Math.abs(hueDeg(R.PDIM[a].front) - hueDeg(R.PDIM[b].front)); return Math.min(d, 360 - d); };
  assert.ok(hd('icecream', 'fragile') >= 60, 'ice cream (blue) and fragile (purple) stay far apart in hue');
});

test('2D and 3D crates share the colours of each type', () => {
  const g = makeGame({ seed: 1 });
  for (const t of TYPES) {
    for (const k of ['front', 'top', 'side']) assert.strictEqual(g.T.CRATE2D[t][k], R.PDIM[t][k], t + ' ' + k);
    assert.strictEqual(g.T.CRATE2D[t].d, R.PDIM[t].d, t + ' depth');
  }
});

console.log(pass + ' passed');
