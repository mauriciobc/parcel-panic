/* Districts: the border between two looks scrolls with the road and never jumps while in view. */
const { test } = require('node:test');
const assert = require('node:assert');
const { loadR3D } = require('./render3d-harness.cjs');
const { makeGame } = require('./harness.cjs');

function world(level, nextLevel, legLeft) {
  const R = loadR3D();
  const S = { dist: 0, t: 0, view: { VW: 390, VH: 844 }, route: { stop: 3, level, nextLevel, legLeft, phase: 'ride' } };
  R.setSim(S); R.syncDistrict();
  const ride = m => { for (let i = 0; i < m; i++) { S.dist += 1; S.route.legLeft = Math.max(0, S.route.legLeft - 1); R.syncDistrict(); } };
  return { R, S, D: R.DIST, ride };
}

test('every level has a mood, and the next level is known a leg ahead', () => {
  const g = makeGame({ seed: 1 }); const { MOODS } = loadR3D();
  g.api.start();
  for (let stop = 1; stop <= 16; stop++) {
    assert.strictEqual(g.G.route.nextLevel, g.T.levelAt(g.G.route.stop + 1));
    if (g.G.route.level) assert.ok(MOODS[g.G.route.level], g.G.route.level);
    g.T.newLeg();
  }
});

test('the next district shows past the stop on arrival, then takes over as the rig rides in', () => {
  const { R, S, D, ride } = world(null, 'bridge', 300);
  assert.strictEqual(D.edge, null); assert.strictEqual(D.a, 'day');
  ride(300);
  assert.ok(D.edge > 200 && D.edge < 350, 'border just past the stop: ' + D.edge);
  assert.strictEqual(R.districtAt(0), 'day'); assert.strictEqual(R.districtAt(400), 'bridge');
  assert.ok(D.k < 0.1, 'the light has hardly changed at the stop');
  const before = D.edge;
  Object.assign(S.route, { stop: 4, level: 'bridge', nextLevel: null, legLeft: 360 });
  R.syncDistrict();
  assert.strictEqual(D.edge, before, 'no jump when the leg changes');
  let k = D.k;
  for (let i = 0; i < 130; i++) { ride(1); assert.ok(D.edge === null || D.k >= k && D.k - k < 0.1, 'light changes gradually'); k = D.k; }
  assert.strictEqual(D.a, 'bridge'); assert.strictEqual(D.edge, null);
});

test('a delivery failed mid-leg brings the next district in from off screen', () => {
  const { R, S, D } = world('bridge', null, 200);
  Object.assign(S.route, { stop: 4, level: null, nextLevel: null, legLeft: 360 });
  R.syncDistrict();
  assert.strictEqual(D.a, 'bridge'); assert.strictEqual(D.b, 'day');
  assert.ok(D.edge > 900, 'starts out of view');
});

test('a new run starts in the day look at once', () => {
  const { R, S, D } = world('ice', null, 200);
  assert.strictEqual(D.a, 'ice');
  S.dist = 0; S.route = { stop: 1, level: null, nextLevel: null, legLeft: 260, phase: 'ride' };
  R.syncDistrict();
  assert.strictEqual(D.a, 'day'); assert.strictEqual(D.edge, null); assert.strictEqual(D.k, 0);
});

test('the customer photo is clipped to its own frame, not to the last chip drawn', () => {
  const g = makeGame({ seed: 2 }), c = g.T.cx2;
  g.api.start();
  g.sandbox.R3D.ok = true; g.sandbox.R3D.portrait = () => ({});
  let path = [], clip = null, photo = null;
  const old = { beginPath: c.beginPath, arcTo: c.arcTo, clip: c.clip, drawImage: c.drawImage };
  c.beginPath = () => { path = []; };
  c.arcTo = (x1, y1, x2, y2) => { path.push([x1, y1], [x2, y2]); };
  c.clip = () => { clip = path; };
  c.drawImage = (img, x, y, w, h) => { if (w >= 46 && w <= 54 && w === h) photo = { x, y, w, h, clip }; };
  try { g.T.drawHUD(); } finally { Object.assign(c, old); }
  assert.ok(photo, 'photo drawn');
  const xs = photo.clip.map(p => p[0]), ys = photo.clip.map(p => p[1]);
  assert.deepStrictEqual([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    [photo.x, photo.y, photo.x + photo.w, photo.y + photo.h]);
});
