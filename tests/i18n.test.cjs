/* i18n: key parity, referenced keys, live pt-BR switch, HUD word-length budgets. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { makeGame } = require('./harness.cjs');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadI18n(lang) {
  const sandbox = { console, Intl, navigator: { language: 'en-US', languages: ['en-US'] }, localStorage: { getItem: () => null } };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.document = {
    title: '',
    documentElement: { lang: 'en', setAttribute(k, v) { this[k] = v; } },
    querySelectorAll: () => [],
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('src/i18n.js'), ctx);
  vm.runInContext(read('src/locales/en.js'), ctx);
  vm.runInContext(read('src/locales/pt-BR.js'), ctx);
  if (lang) sandbox.I18N.setLang(lang);
  return sandbox.I18N;
}

function placeholders(s) {
  return [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
}

function forms(v) {
  if (v && typeof v === 'object') return { one: v.one, other: v.other };
  return { one: v, other: v };
}

function collectReferencedKeys() {
  const keys = new Set(['doc.title']);
  const files = ['src/game.js', 'src/render3d.js', 'src/i18n.js', 'src/index.html'];
  const callRe = /(?:I18N\.(?:t|plural)|(?:^|[^\w])tr|(?:^|[^\w])trn)\(\s*['"]([^'"]+)['"]/g;
  const htmlRe = /data-i18n(?:-html|-aria|-alt)?="([^"]+)"/g;
  for (const f of files) {
    const src = read(f);
    let m;
    while ((m = callRe.exec(src))) if (!m[1].endsWith('.')) keys.add(m[1]);
    while ((m = htmlRe.exec(src))) keys.add(m[1]);
  }
  for (const t of ['fragile', 'icecream', 'balloon', 'explosive', 'safe', 'tall']) keys.add('teach.' + t);
  for (const id of ['bridge', 'fireworks', 'bank', 'ice']) { keys.add('level.' + id + '.name'); keys.add('level.' + id + '.hint'); }
  for (const id of ['steady', 'flawless', 'happy', 'bomb', 'fuse', 'glass', 'feather', 'double', 'sky', 'route', 'nohands']) {
    keys.add('badge.' + id + '.name');
    keys.add('badge.' + id + '.rule');
  }
  for (const k of ['holdRight', 'holdLeft', 'dragRight', 'dragLeft', 'say', 'sideRight', 'sideLeft', 'actHoldRight', 'actHoldLeft', 'actDragRight', 'actDragLeft']) {
    keys.add('lesson.' + k);
  }
  keys.add('tier.bronze'); keys.add('tier.silver'); keys.add('tier.gold');
  keys.add('fail.few'); keys.add('fail.collapse'); keys.add('fail.generic');
  keys.add('sign.delivery'); keys.add('sign.stop');
  return keys;
}

function crate(type) {
  return { type: type || 'standard', value: 10, offset: 0, frozen: false, squash: 0, bob: 0 };
}

test('en and pt-BR expose the same keys, placeholders and plural forms', () => {
  const I18N = loadI18n('en');
  const en = I18N.dicts.en, pt = I18N.dicts['pt-BR'];
  const ek = Object.keys(en).sort(), pk = Object.keys(pt).sort();
  assert.deepStrictEqual(pk, ek, 'key sets must match');
  assert.ok(ek.length >= 170, 'expected a full extract, got ' + ek.length);
  for (const k of ek) {
    const a = forms(en[k]), b = forms(pt[k]);
    assert.equal(typeof en[k], typeof pt[k], k + ' type');
    if (en[k] && typeof en[k] === 'object') {
      assert.ok(en[k].one && en[k].other && pt[k].one && pt[k].other, k + ' needs one/other');
    }
    assert.equal(placeholders(a.one), placeholders(b.one), k + ' one placeholders');
    assert.equal(placeholders(a.other), placeholders(b.other), k + ' other placeholders');
  }
});

test('every referenced i18n key exists in both locales', () => {
  const I18N = loadI18n('en');
  const missing = [];
  for (const k of collectReferencedKeys()) {
    if (!(k in I18N.dicts.en) || !(k in I18N.dicts['pt-BR'])) missing.push(k);
  }
  assert.deepStrictEqual(missing, [], 'missing keys: ' + missing.join(', '));
});

test('t() never returns undefined and falls back to English then the key', () => {
  const I18N = loadI18n('en');
  I18N.register('pt-BR', Object.assign({}, I18N.dicts['pt-BR'], { 'hud.pass': undefined }));
  delete I18N.dicts['pt-BR']['hud.pass'];
  I18N.setLang('pt-BR');
  assert.equal(I18N.t('hud.pass'), 'PASS!');
  assert.equal(I18N.t('no.such.key'), 'no.such.key');
  assert.notEqual(I18N.t('hud.pass'), undefined);
});

test('detect prefers SETTINGS.lang, then pt* navigator, else en', () => {
  const I18N = loadI18n();
  const root = I18N; // detect reads window via closure; use a fresh sandbox
  const sandbox = { console, Intl, navigator: { language: 'pt-PT', languages: ['pt-PT', 'en'] }, localStorage: { getItem: () => null } };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('src/i18n.js'), ctx);
  vm.runInContext(read('src/locales/en.js'), ctx);
  vm.runInContext(read('src/locales/pt-BR.js'), ctx);
  assert.equal(sandbox.I18N.detect(), 'pt-BR');
  sandbox.SETTINGS = { lang: 'en' };
  assert.equal(sandbox.I18N.detect(), 'en');
  sandbox.SETTINGS = {};
  sandbox.navigator = { language: 'en-GB', languages: ['en-GB'] };
  assert.equal(sandbox.I18N.detect(), 'en');
  void root;
});

test('pt-BR formats comma decimals and plurals', () => {
  const I18N = loadI18n('pt-BR');
  assert.equal(I18N.mult(1.5), '×1,5');
  assert.equal(I18N.mult(2.25), '×2,25');
  assert.equal(I18N.plural('pop.boomN', 1, { n: 1 }), 'BUM! -1 CAIXA');
  assert.equal(I18N.plural('pop.boomN', 2, { n: 2 }), 'BUM! -2 CAIXAS');
  const en = loadI18n('en');
  assert.equal(en.mult(1.5), '×1.5');
  assert.equal(en.plural('pop.boomN', 1, { n: 1 }), 'BOOM! -1 CRATE');
});

test('rich() escapes HTML and turns {b} into bold', () => {
  const I18N = loadI18n('en');
  assert.equal(I18N.rich('Deliver {b}3+ crates{/b}!'), 'Deliver <b>3+ crates</b>!');
  assert.equal(I18N.rich('<x>{b}ok{/b}'), '&lt;x&gt;<b>ok</b>');
});

test('switching to pt-BR updates DOM, html lang, and HUD without a reload', () => {
  const g = makeGame({ seed: 1 });
  g.api.start();
  g.step(0.4);
  const running = g.G.running;
  const stack = g.G.stack.length;
  g.I18N.setLang('pt-BR');
  assert.equal(g.I18N.lang, 'pt-BR');
  assert.equal(g.sandbox.document.documentElement.lang, 'pt-BR');
  assert.equal(g.els.titleMenuBtn.textContent, 'AJUDA E AJUSTES');
  assert.equal(g.els.startCta && g.sandbox.document.title, 'Parcel Panic');
  assert.equal(g.els.setLangLabel.textContent, 'IDIOMA');
  assert.equal(g.els.setLangPt.getAttribute('aria-pressed'), 'true');
  assert.equal(g.G.running, running);
  assert.equal(g.G.stack.length, stack);
  const drawn = g.drawn();
  assert.ok(drawn.includes('PILHA') || drawn.includes('PRÓX') || drawn.some(s => /CARGA|JOGAR|GRÁTIS/.test(s)), drawn.join('|'));
  g.I18N.setLang('en');
  assert.equal(g.els.titleMenuBtn.textContent, 'HELP & SETTINGS');
  assert.equal(g.sandbox.document.documentElement.lang, 'en');
});

test('pt-BR feeds and milestone popups use semantic tags, not English regexes', () => {
  const src = read('src/game.js');
  assert.doesNotMatch(src, /PASS\|FAIL\|ARRIV\|CARRY\|CHECKPOINT/);
  assert.doesNotMatch(src, /\^PERFECT \\\+\(\\d\+\)\$/);
  assert.match(src, /feed\.highlight/);
  assert.match(src, /p\.tag === 'perfect'/);

  const g = makeGame({ seed: 3, lang: 'pt-BR' });
  g.api.start();
  g.step(1.2);
  g.G.noHoles = true;
  if (g.G.rival) g.G.rival.passed = true;
  g.G.stack = [crate(), crate(), crate(), crate()];
  g.G.route.legLeft = 60;
  g.G.route.aheadWarn = false;
  g.G.feed = null;
  g.G.speed = 6;
  g.step(0.1, () => { g.G.angle = 0; g.G.omega = 0; });
  assert.ok(g.G.feed, 'checkpoint feed shown');
  assert.equal(g.G.feed.kind, 'checkpoint');
  assert.equal(g.G.feed.highlight, true);
  assert.match(g.G.feed.txt, /PARADA À FRENTE/);
  assert.doesNotMatch(g.G.feed.txt, /CHECKPOINT/);

  g.T.POPS.forEach(p => { p.on = false; });
  g.G.scoreF = 0; g.G.bonus = 499; g.G.milestone = 500;
  g.T.attach({ x: g.T.aimX(), type: 'standard', value: 10 });
  const perfect = g.T.POPS.find(p => p.on && p.tag === 'perfect');
  assert.ok(perfect, 'perfect popup tagged');
  assert.match(perfect.txt, /^PERFEITO \+\d+ · MARCO$/);
  assert.ok(!g.popups().includes('MILESTONE!'));
  assert.ok(!g.popups().some(s => /^PERFECT /.test(s)));
});

test('tight pt-BR HUD labels stay inside their character and pixel budgets', () => {
  const I18N = loadI18n('pt-BR');
  const labels = [
    { id: 'toss', text: I18N.t('hud.toss', { n: 3 }), maxChars: 12, budgetPx: 96, font: 15 },
    { id: 'tossFree', text: I18N.t('hud.tossFree'), maxChars: 10, budgetPx: 96, font: 15 },
    { id: 'carried', text: I18N.t('hud.carried', { n: 12, m: I18N.mult(1.5) }), maxChars: 16, budgetPx: 98, font: 11 },
    { id: 'pass', text: I18N.t('hud.pass'), maxChars: 5, budgetPx: 40, font: 11 },
    { id: 'route', text: I18N.t('hud.route'), maxChars: 5, budgetPx: 40, font: 10 },
    { id: 'stop', text: I18N.t('hud.stop', { n: 12 }), maxChars: 10, budgetPx: 64, font: 11 },
    { id: 'next', text: I18N.t('hud.next'), maxChars: 6, budgetPx: 54, font: 10 },
    { id: 'maxCarry', text: I18N.t('choice.maxCarry'), maxChars: 12, budgetPx: 158, font: 17 },
    { id: 'continueSub', text: I18N.t('choice.continueSub', { m: I18N.mult(1.5), n: 140 }), maxChars: 22, budgetPx: 158, font: 12 },
    { id: 'deliver', text: I18N.t('choice.deliver', { n: 140 }), maxChars: 14, budgetPx: 158, font: 17 },
    { id: 'auto', text: I18N.t('choice.auto', { n: 3 }), maxChars: 16, budgetPx: 120, font: 10 },
    { id: 'tabRules', text: I18N.t('menu.tabRules'), maxChars: 8, budgetPx: 90, font: 13 },
    { id: 'tabSettings', text: I18N.t('menu.tabSettings'), maxChars: 8, budgetPx: 90, font: 13 },
    { id: 'newBest', text: I18N.t('over.newBest'), maxChars: 10, budgetPx: 120, font: 14 },
    { id: 'deliverKey', text: I18N.t('rules.deliverKey'), maxChars: 8, budgetPx: 76, font: 11 },
    { id: 'controlsKey', text: I18N.t('rules.controlsKey'), maxChars: 8, budgetPx: 76, font: 11 },
    { id: 'cargoKey', text: I18N.t('rules.cargoKey'), maxChars: 8, budgetPx: 76, font: 11 },
    { id: 'hazardsKey', text: I18N.t('rules.hazardsKey'), maxChars: 8, budgetPx: 76, font: 11 },
    { id: 'keysKey', text: I18N.t('rules.keysKey'), maxChars: 8, budgetPx: 76, font: 11 },
  ];
  const over = [];
  for (const L of labels) {
    const approx = L.text.length * L.font * 0.62;
    if (L.text.length > L.maxChars || approx > L.budgetPx) {
      over.push(L.id + ' "' + L.text + '" chars=' + L.text.length + ' ~' + approx.toFixed(0) + 'px / ' + L.budgetPx);
    }
  }
  for (const k of ['teach.fragile', 'teach.icecream', 'teach.balloon', 'teach.explosive', 'teach.safe', 'teach.tall', 'level.bridge.hint', 'level.fireworks.hint', 'level.bank.hint', 'level.ice.hint', 'lesson.holdRight', 'lesson.dragRight', 'pop.fuseLit']) {
    const s = I18N.t(k);
    if (s.length > 25) over.push(k + ' "' + s + '" length ' + s.length);
  }
  assert.deepStrictEqual(over, [], over.join('\n'));
});

test('language choice persists in SETTINGS.lang', () => {
  const g = makeGame({ seed: 1, lang: 'pt-BR' });
  g.els.setLangPt.dispatch('click', { stopPropagation() {} });
  assert.equal(g.T.SETTINGS.lang, 'pt-BR');
  const saved = JSON.parse(g.store.get('parcelpanic.settings') || '{}');
  assert.equal(saved.lang, 'pt-BR');
  const g2 = makeGame({ seed: 1, storage: { 'parcelpanic.settings': g.store.get('parcelpanic.settings') }, lang: 'pt-BR' });
  assert.equal(g2.T.SETTINGS.lang, 'pt-BR');
  assert.equal(g2.I18N.lang, 'pt-BR');
});

test('loss popups dedupe by a semantic tag, not English words, in pt-BR', () => {
  const src = read('src/game.js');
  assert.doesNotMatch(src, /MISSED!\|LOST!\|LOOK OUT!/);
  assert.match(src, /p\.tag === 'fail'/);

  const g = makeGame({ seed: 2, lang: 'pt-BR' });
  g.api.start();
  g.step(0.4);
  g.T.POPS.forEach(p => { p.on = false; });
  g.T.failPopup(80, 200, g.I18N.t('pop.missed'), '#ffb3ac', 18);
  g.T.failPopup(90, 210, g.I18N.t('pop.lost'), '#ffb3ac', 18);
  const live = g.T.POPS.filter(p => p.on && p.tag === 'fail');
  assert.equal(live.length, 1, 'only one loss cue stays up');
  assert.equal(live[0].txt, 'CAIU!');
  assert.ok(!g.popups().includes('ERROU!'));
  assert.ok(!g.popups().some(s => /MISSED!|LOST!|LOOK OUT!/.test(s)));
});

test('PR22 arcade strings exist in both locales and the language switcher lives in SETTINGS', () => {
  const I18N = loadI18n('en');
  const keys = [
    'hud.stop', 'over.newBest', 'menu.tabRules', 'menu.tabSettings', 'aria.tabs',
    'set.feel', 'set.audio', 'app.title', 'app.nextOrder', 'app.pick',
    'rules.deliverKey', 'rules.controlsKey', 'rules.cargoKey', 'rules.hazardsKey', 'rules.keysKey',
    'rules.deliver', 'rules.controls', 'rules.cargo', 'rules.hazards', 'rules.keys',
  ];
  for (const k of keys) {
    assert.ok(I18N.dicts.en[k], 'en ' + k);
    assert.ok(I18N.dicts['pt-BR'][k], 'pt-BR ' + k);
  }
  assert.equal(I18N.t('hud.stop', { n: 3 }), 'STOP 3');
  assert.equal(I18N.t('app.title'), 'DELIVERY APP');
  I18N.setLang('pt-BR');
  assert.equal(I18N.t('hud.stop', { n: 3 }), 'PARADA 3');
  assert.equal(I18N.t('over.newBest'), 'RECORDE!');
  assert.equal(I18N.t('menu.tabRules'), 'REGRAS');
  assert.equal(I18N.t('menu.tabSettings'), 'AJUSTES');
  assert.equal(I18N.t('app.title'), 'APP DE ENTREGAS');
  assert.equal(I18N.t('set.feel'), 'JOGO');
  assert.equal(I18N.t('set.audio'), 'ÁUDIO');

  const html = read('src/index.html');
  const settings = html.slice(html.indexOf('id="settingsSec"'), html.indexOf('id="resumeBtn"'));
  assert.match(settings, /id="setLangEn"/);
  assert.match(settings, /id="setLangPt"/);
  assert.match(settings, /data-i18n="set.feel"/);
  assert.ok(html.indexOf('id="setLangEn"') > html.indexOf('id="settingsSec"'));
  assert.ok(html.indexOf('id="setLangEn"') < html.indexOf('id="setMaster"'));
});

test('proper names and TNT stay unchanged across locales', () => {
  const I18N = loadI18n('pt-BR');
  const src = read('src/game.js');
  for (const name of ['DONA LIA', 'SR. JOÃO', 'TIO BETO', 'LU', 'MAYA', 'KOSTEY', 'ANA', 'RUI', 'BIA', 'THEO', 'NINA', 'CAIO', 'LOLA', 'DUDA', 'MEL', 'BRUNO', 'ZAZA', 'OTTO']) {
    assert.ok(src.includes("'" + name + "'"), name);
  }
  assert.equal(I18N.t('req.noTNT').includes('TNT'), true);
  assert.match(read('src/locales/pt-BR.js'), /TNT/);
});

test('the first supported browser language wins, and inherited names are not languages', () => {
  const I18N = loadI18n();
  const detect = languages => {
    const sandbox = { console, Intl, navigator: { languages }, localStorage: { getItem: () => null } };
    sandbox.window = sandbox;
    vm.runInContext(read('src/i18n.js'), vm.createContext(sandbox));
    return sandbox.I18N.detect();
  };
  assert.equal(detect(['en-US', 'pt-BR']), 'en');
  assert.equal(detect(['fr-FR', 'pt-BR', 'en']), 'pt-BR');
  assert.equal(I18N.setLang('constructor'), 'en');
});

test('clicking PT-BR saves the choice, and it translates a finished run', () => {
  const g = makeGame({ seed: 1 });
  g.api.start();
  g.G.route.rep = 1;
  g.T.failDelivery(g.I18N.t('fail.few'));
  assert.equal(g.els.overReason.textContent, 'TOO FEW CRATES');
  g.els.setLangPt.dispatch('click', { stopPropagation() {} });
  assert.equal(g.I18N.lang, 'pt-BR');
  assert.equal(JSON.parse(g.store.get('parcelpanic.settings')).lang, 'pt-BR');
  assert.equal(g.els.overReason.textContent, 'POUCAS CAIXAS');
});

test('signature levels speak Portuguese: card, request and continue text', () => {
  const g = makeGame({ seed: 4, lang: 'pt-BR' });
  g.api.start();
  g.G.route.stop = 3; g.T.newLeg();
  const words = { bridge: /^MÁX 12 CAIXAS/, fireworks: /^3 TNT OK/, bank: /CAIXAS/, ice: /^5 SORVETES/ };
  for (const stop of [4, 7, 10, 13]) {
    g.G.route.stop = stop - 1; g.T.newLeg();
    assert.match(g.T.requestText(), words[g.G.route.level], g.G.route.level);
  }
  g.G.route.stop = 3; g.G.stack = [crate(), crate(), crate()];
  assert.equal(g.T.continueSub(), '×1,5 · PONTE: MÁX 12');
});
