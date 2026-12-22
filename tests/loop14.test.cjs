const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeGame } = require('./harness.cjs');
const { loadR3D } = require('./render3d-harness.cjs');

function ride() {
  const g = makeGame({ seed: 31 });
  g.api.start();
  g.step(0.4);
  return g;
}

test('NEXT is the next handout after either a toss or a drop', () => {
  const g = ride();
  g.G.route.stop = 3; g.G.route.delivered = 2; // every type unlocked (tier 3)
  const seen = new Set();
  for (const action of ['refuse', 'drop', 'refuse', 'drop', 'refuse']) {
    const next = g.api.state().next;
    seen.add(next);
    g.api[action]();
    g.step(1);
    assert.equal(g.G.parcel.type, next);
  }
  assert.ok(seen.size > 1);
});

test('the sight tracks the release point and stays smaller than a crate', () => {
  const g = ride(), R = loadR3D();
  R.rig();
  g.G.angle = 0;
  R.setSim(g.G);
  for (const speed of [6, 16]) {
    g.G.speed = speed;
    for (const offset of [0, 25, -55]) {
      const { aimMarker, droneBeam, telePerf } = R.sight(offset);
      assert.equal(aimMarker.visible, true);
      assert.equal(aimMarker.position.x, offset);
      assert.equal(droneBeam.position.x, offset);
      assert.equal(telePerf.scale.x, 2 * g.G.perfectRadius(speed));
      const size = new R.THREE.Box3().setFromObject(aimMarker).getSize(new R.THREE.Vector3());
      assert.ok(size.x < 32 && size.y < 24, `marker ${size.x} × ${size.y}`);
      const [a, b] = aimMarker.children;
      assert.equal(a.position.x === b.position.x, Math.abs(offset) > g.G.supportRadius);
    }
  }
  g.api.drop();
  assert.equal(R.sight(0).aimMarker.visible, false);
});

test('tapping TOSS discards exactly one crate; an empty button never drops it', () => {
  const g = ride();
  g.G.route.request = { kind: 'crates', n: 14 };
  for (const left of [2, 1, 0]) {
    const next = g.G.preview;
    g.pointer('pointerdown', 322, 808);
    g.pointer('pointerup', 322, 808);
    assert.equal(g.G.refuseLeft, left);
    g.step(1);
    assert.equal(g.G.stack.length, 1);
    assert.equal(g.G.debris.some(d => d.kind === 'falling'), false);
    assert.equal(g.G.parcel, next);
  }
  const held = g.G.parcel;
  g.pointer('pointerdown', 322, 808);
  g.pointer('pointerup', 322, 808);
  assert.ok(g.popups().includes('NO TOSSES LEFT'));
  assert.equal(g.G.parcel, held);
});

test('only exposed ice can promise to defuse the current TNT', () => {
  const g = ride();
  g.api.spawn('explosive');
  g.G.stack[0].frozen = true;
  assert.equal(g.api.state().defuseReady, true);
  g.G.stack.push({ ...g.G.stack[0], frozen: false });
  assert.equal(g.api.state().defuseReady, false);
  g.G.hint = null;
  g.T.SEEN.add('explosive');
  g.step(0.1);
  assert.equal(g.G.hintDefuse, false);
});

test('range inputs also have a checked property in the browser', () => {
  const g = ride();
  for (const id of ['setMaster', 'setMusic', 'setSfx', 'setShake']) {
    g.els[id].dispatch('input', { target: { checked: false, value: '40' } });
  }
  const saved = JSON.parse(g.store.get('parcelpanic.settings'));
  for (const key of ['master', 'music', 'sfx', 'shake']) assert.equal(saved[key], 0.4);
});

test('focus loss pauses, clears held inputs and never releases a stale drop', () => {
  const g = ride();
  g.key('keydown', 'ArrowRight');
  g.pointer('pointerdown', 190, 420);
  g.step(0.1);
  g.win('blur', {});
  const before = g.G.dist;
  g.step(1);
  assert.equal(g.G.dist, before);
  g.pointer('pointerup', 190, 420);
  g.T.closeMenu();
  g.step(0.1);
  assert.equal(g.G.leanIn, 0);
  assert.ok(g.G.parcel);
  assert.ok(g.G.dist > before);
});

test('rotating touch devices pauses the route until the player resumes', () => {
  const g = ride();
  g.sandbox.matchMedia = () => ({ matches: true });
  g.resize(844, 390);
  assert.ok(g.G.paused);
  g.key('keydown', 'Escape');
  assert.ok(g.G.paused);
  g.sandbox.matchMedia = () => ({ matches: false });
  g.resize(390, 844);
  assert.ok(g.G.paused);
  g.key('keydown', 'Escape');
  assert.equal(g.G.paused, false);
});
