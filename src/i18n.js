/* Parcel Panic i18n. Classic script, no bundler.
 * Locales call I18N.register(lang, dict). Game code uses I18N.t / plural / num / mult.
 */
'use strict';
(function (root) {
  const dicts = Object.create(null);
  let activeLang = 'en';
  const LANGS = Object.assign(Object.create(null), { en: true, 'pt-BR': true });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
  }

  function interpolate(str, vars) {
    if (!vars) return String(str);
    return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
  }

  function lookup(lang, key) {
    const d = dicts[lang];
    if (!d || !(key in d)) return undefined;
    return d[key];
  }

  function resolve(key) {
    let v = lookup(activeLang, key);
    if (v === undefined && activeLang !== 'en') v = lookup('en', key);
    return v;
  }

  function asText(v, vars) {
    if (v === undefined || v === null) return undefined;
    if (typeof v === 'object') {
      const form = v.other || v.one;
      if (form === undefined) return undefined;
      return interpolate(form, vars);
    }
    return interpolate(v, vars);
  }

  function register(lang, dict) {
    if (!lang || !dict || typeof dict !== 'object') return;
    dicts[lang] = dict;
  }

  function t(key, vars) {
    const text = asText(resolve(key), vars);
    return text === undefined ? String(key) : text;
  }

  function plural(key, n, vars) {
    const v = resolve(key);
    const merged = Object.assign({ n: n }, vars || {});
    if (v && typeof v === 'object') {
      let cat = 'other';
      try {
        cat = new Intl.PluralRules(activeLang === 'pt-BR' ? 'pt-BR' : 'en').select(Number(n) || 0);
      } catch (e) { cat = Number(n) === 1 ? 'one' : 'other'; }
      const form = v[cat] || v.other || v.one;
      if (form !== undefined) return interpolate(form, merged);
    }
    const text = asText(v, merged);
    return text === undefined ? String(key) : text;
  }

  function localeTag() {
    return activeLang === 'pt-BR' ? 'pt-BR' : 'en';
  }

  function num(n, opts) {
    const x = Number(n);
    if (!isFinite(x)) return String(n);
    try {
      return new Intl.NumberFormat(localeTag(), opts || { maximumFractionDigits: 2 }).format(x);
    } catch (e) {
      return String(x);
    }
  }

  function mult(n) {
    return '×' + num(n, { maximumFractionDigits: 2 });
  }

  /* {b}...{/b} -> <b>...</b> after HTML-escaping the source string */
  function rich(s) {
    return escapeHtml(s).replace(/\{b\}/g, '<b>').replace(/\{\/b\}/g, '</b>');
  }

  function each(sel, fn) {
    const doc = root.document;
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    const list = doc.querySelectorAll(sel);
    if (!list) return;
    for (let i = 0; i < list.length; i++) fn(list[i]);
  }

  /* a missing catalogue leaves the page's own English text in place */
  function has(key) { return !!key && resolve(key) !== undefined; }

  function applyDom() {
    try {
      if (root.document) root.document.title = has('doc.title') ? t('doc.title') : root.document.title;
    } catch (e) { /* harness */ }
    each('[data-i18n]', el => {
      const key = el.getAttribute('data-i18n');
      if (has(key)) el.textContent = t(key);
    });
    each('[data-i18n-html]', el => {
      const key = el.getAttribute('data-i18n-html');
      if (has(key)) el.innerHTML = rich(t(key));
    });
    each('[data-i18n-aria]', el => {
      const key = el.getAttribute('data-i18n-aria');
      if (has(key)) el.setAttribute('aria-label', t(key));
    });
    each('[data-i18n-alt]', el => {
      const key = el.getAttribute('data-i18n-alt');
      if (has(key)) el.setAttribute('alt', t(key));
    });
  }

  function readSavedLang() {
    try {
      const S = root.SETTINGS;
      if (S && LANGS[S.lang]) return S.lang;
    } catch (e) { /* no SETTINGS yet */ }
    try {
      const raw = root.localStorage && localStorage.getItem('parcelpanic.settings');
      const o = JSON.parse(raw || '{}');
      if (o && LANGS[o.lang]) return o.lang;
    } catch (e) { /* private mode / bad json */ }
    return null;
  }

  function detect() {
    const saved = readSavedLang();
    if (saved) return saved;
    const nav = root.navigator || {};
    const list = [];
    if (nav.languages && nav.languages.length) {
      for (let i = 0; i < nav.languages.length; i++) list.push(nav.languages[i]);
    }
    if (nav.language) list.push(nav.language);
    for (let i = 0; i < list.length; i++) {
      const l = String(list[i] || '').toLowerCase();
      if (l === 'pt' || l.indexOf('pt-') === 0 || l.indexOf('pt_') === 0) return 'pt-BR';
      if (/^en([-_]|$)/.test(l)) return 'en'; // the browser's own order decides
    }
    return 'en';
  }

  function setLang(lang) {
    activeLang = LANGS[lang] ? lang : 'en';
    try {
      if (root.document && root.document.documentElement) {
        root.document.documentElement.lang = activeLang;
        if (typeof root.document.documentElement.setAttribute === 'function') {
          root.document.documentElement.setAttribute('lang', activeLang);
        }
      }
    } catch (e) { /* harness */ }
    applyDom();
    try {
      if (typeof root.__invalidateHudLang === 'function') root.__invalidateHudLang();
    } catch (e) { /* game not ready */ }
    try {
      if (root.R3D && typeof root.R3D.refreshCheckpointSign === 'function') root.R3D.refreshCheckpointSign();
    } catch (e) { /* no 3D */ }
    try {
      if (typeof root.__onLangChange === 'function') root.__onLangChange(activeLang);
    } catch (e) { /* game not ready */ }
    return activeLang;
  }

  const I18N = {
    register, t, plural, num, mult, rich, applyDom, detect, setLang,
    escapeHtml,
    get lang() { return activeLang; },
    dicts,
    keys(lang) { return Object.keys(dicts[lang] || {}); },
  };
  root.I18N = I18N;
})(typeof window !== 'undefined' ? window : globalThis);
