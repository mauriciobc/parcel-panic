/* Mobile viewport: canvas fills dvw/dvh, checkpoint buttons stay on screen,
 * pointer hits follow the rendered canvas, fullscreen toggle is safe. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { makeGame } = require('./harness.cjs');

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const gameSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8');

const calm = g => () => { g.G.noHoles = true; g.G.noSlopes = true; g.G.angle = 0; g.G.omega = 0; };
function crate(type) { return { type, value: 10, offset: 0, frozen: false, squash: 0, bob: 0 }; }
function toChoice(g) {
  g.api.start();
  g.step(0.4, calm(g));
  g.G.stack = ['standard', 'standard', 'fragile', 'standard'].map(crate);
  g.G.angle = 0; g.G.omega = 0;
  g.G.route.legLeft = 0.01;
  let t = 0;
  while (g.G.route.phase !== 'choose' && t < 6) { g.step(1 / 30, calm(g)); t += 1 / 30; }
  assert.equal(g.G.route.phase, 'choose');
}

test('canvas and page fill the dynamic viewport with a vh fallback', () => {
  assert.match(css, /#gl,\s*#game\s*\{[^}]*width:\s*100vw/);
  assert.match(css, /#gl,\s*#game\s*\{[^}]*height:\s*100vh/);
  assert.match(css, /#gl,\s*#game\s*\{[^}]*width:\s*100dvw/);
  assert.match(css, /#gl,\s*#game\s*\{[^}]*height:\s*100dvh/);
  assert.match(css, /html,\s*body\s*\{[^}]*height:\s*100dvh/);
  assert.match(html, /id="fullBtn"/);
  assert.match(html, /id="fullMenuBtn"/);
  assert.match(css, /body\.fs-on:not\(\.playing\) #fullBtn/);
  assert.match(gameSrc, /visualViewport/);
  assert.match(gameSrc, /requestFullscreen/);
});

test('checkpoint buttons stay inside short and narrow phone viewports', () => {
  const g = makeGame({ seed: 1 });
  for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844], [360, 780], [412, 915]]) {
    g.resize(w, h);
    const v = g.api.state().view;
    const L = g.T.chooseLayout(v.VW, v.VH);
    for (const q of [L.deliver, L.cont]) {
      const top = q.y * v.S, bot = (q.y + q.h) * v.S;
      const left = q.x * v.S, right = (q.x + q.w) * v.S;
      assert.ok(left >= 0 && right <= w + 0.5, 'button x inside ' + w + 'x' + h);
      assert.ok(top >= 0 && bot <= h + 0.5, 'button y inside ' + w + 'x' + h + ' (bottom ' + bot.toFixed(1) + ')');
      assert.ok(q.w * v.S >= 44 && q.h * v.S >= 40, 'tap size at ' + w + 'x' + h);
    }
    assert.ok(L.deliver.x + L.deliver.w < L.cont.x, 'buttons stay apart at ' + w + 'x' + h);
  }
});

test('visual viewport shorter than innerHeight still keeps checkpoint buttons on screen', () => {
  const g = makeGame({ seed: 2, width: 390, height: 844 });
  g.sandbox.visualViewport = { width: 390, height: 700 };
  g.resize(390, 844);
  const v = g.api.state().view;
  assert.ok(Math.abs(v.VH * v.S - 700) < 1, 'layout height follows the visual viewport, got ' + (v.VH * v.S));
  const L = g.T.chooseLayout(v.VW, v.VH);
  assert.ok((L.deliver.y + L.deliver.h) * v.S <= 700.5, 'DELIVER stays above the visible bottom');
  assert.ok((L.cont.y + L.cont.h) * v.S <= 700.5, 'CONTINUE stays above the visible bottom');
});

test('tapping a checkpoint button uses the rendered canvas box, including after resize', () => {
  const g = makeGame({ seed: 5, width: 360, height: 640 });
  toChoice(g);
  g.step(0.3, calm(g));
  const L = g.T.chooseLayout(g.T.VW, g.T.VH);
  const S = g.T.S;
  const tap = q => {
    const x = (q.x + q.w / 2) * S, y = (q.y + q.h / 2) * S;
    g.pointer('pointerdown', x, y);
    g.pointer('pointerup', x, y);
  };
  tap(L.cont);
  assert.equal(g.G.route.carry, 1);
  assert.equal(g.G.route.phase, 'ride');
});

test('a stretched canvas still maps taps onto the drawn checkpoint buttons', () => {
  const g = makeGame({ seed: 5, width: 390, height: 700 });
  toChoice(g);
  g.step(0.3, calm(g));
  // Simulate the old mobile bug: CSS canvas taller than the layout size.
  const cv = g.els.game;
  cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 844 });
  const L = g.T.chooseLayout(g.T.VW, g.T.VH);
  const x = ((L.cont.x + L.cont.w / 2) / g.T.VW) * 390;
  const y = ((L.cont.y + L.cont.h / 2) / g.T.VH) * 844;
  g.pointer('pointerdown', x, y);
  g.pointer('pointerup', x, y);
  assert.equal(g.G.route.carry, 1, 'hit target follows the painted button on the stretched canvas');
});

test('fullscreen toggle is hidden and silent when the API is missing', () => {
  const g = makeGame({ seed: 1, fullscreenEnabled: false });
  assert.equal(g.sandbox.document.body.classList.contains('fs-on'), false);
  assert.doesNotThrow(() => g.els.fullBtn.dispatch('click', { stopPropagation() {} }));
  assert.equal(g.sandbox.document.fullscreenElement, null);
});

test('fullscreen toggle enters and exits, then updates the button state', () => {
  const g = makeGame({ seed: 1, fullscreenEnabled: true });
  assert.equal(g.sandbox.document.body.classList.contains('fs-on'), true);
  g.els.fullBtn.dispatch('click', { stopPropagation() {} });
  assert.equal(g.sandbox.document.fullscreenElement, g.sandbox.document.documentElement);
  assert.equal(g.els.fullBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(g.els.fullBtn.getAttribute('aria-label'), 'Exit fullscreen');
  assert.equal(g.els.fullMenuBtn.textContent, 'EXIT FULLSCREEN');
  g.els.fullMenuBtn.dispatch('click', { stopPropagation() {} });
  assert.equal(g.sandbox.document.fullscreenElement, null);
  assert.equal(g.els.fullBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(g.els.fullBtn.getAttribute('aria-label'), 'Enter fullscreen');
});

test('HUD type keeps a readable minimum in real px when a short screen shrinks the canvas', () => {
  for (const [w, h] of [[390, 844], [390, 664], [320, 568]]) {
    const g = makeGame({ seed: 5, width: w, height: h }), S = g.T.S;
    assert.ok(g.T.hudPx(11.5, 11) * S >= 10.9, 'labels at ' + h);
    assert.ok(g.T.hudPx(15, 13) * S >= 12.9, 'request row at ' + h);
    assert.ok(g.T.hudPx(11.5, 13) * S >= 12.9, 'auto-deliver countdown at ' + h);
  }
  const g = makeGame({ seed: 5, width: 667, height: 300 });
  assert.ok(g.T.hudPx(11, 11) <= 17, 'growth is capped where the boxes would burst');
  assert.match(g.T.hudFont(15, 13), /^italic 900 /);
  assert.match(g.T.labelFont(12.5, 11), /^800 /);
});

test('RIDE AGAIN stays in view while the run-over panel scrolls', () => {
  assert.match(css, /#retryCta \{\s*position: sticky;/);
});
