/* Parcel Panic on-screen debug panel. Turned on by DEBUG in Settings or by
 * ?debug in the address. Reads what the phone itself reports, so a player can
 * read it off the screen: frame times, renderer load, audio state, and every
 * vibration call with the browser's answer. A raw button calls
 * navigator.vibrate(500) straight from the tap, with nothing of the game's in
 * between: if that does not buzz, the phone or the browser is holding it back. */
'use strict';
(function (root) {
  const DEBUG = {
    on: false, el: null, body: null, timer: 0, raf: 0,
    frames: [], lastT: 0, rawLog: [],

    show(on) {
      this.on = !!on;
      if (this.on) this.mount(); else this.unmount();
    },

    mount() {
      if (this.el || typeof document === 'undefined' || !document.body) return;
      const el = document.createElement('div');
      el.id = 'debugPanel';
      el.setAttribute('aria-hidden', 'true');
      const body = document.createElement('pre');
      const row = document.createElement('div');
      row.className = 'dbgrow';
      const buzz = document.createElement('button');
      buzz.type = 'button'; buzz.textContent = 'VIBRATE 500 ms';
      buzz.addEventListener('click', () => this.rawBuzz());
      const copy = document.createElement('button');
      copy.type = 'button'; copy.textContent = 'COPY';
      copy.addEventListener('click', () => this.copy());
      row.appendChild(buzz); row.appendChild(copy);
      el.appendChild(row); el.appendChild(body);
      document.body.appendChild(el);
      this.el = el; this.body = body;
      this.frames = []; this.lastT = 0;
      const tick = t => {
        if (this.lastT) { this.frames.push(t - this.lastT); if (this.frames.length > 240) this.frames.shift(); }
        this.lastT = t;
        this.raf = root.requestAnimationFrame(tick);
      };
      this.raf = root.requestAnimationFrame(tick);
      this.timer = root.setInterval(() => this.render(), 500);
      this.render();
    },

    unmount() {
      if (this.raf) root.cancelAnimationFrame(this.raf);
      if (this.timer) root.clearInterval(this.timer);
      this.raf = 0; this.timer = 0;
      if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
      this.el = null; this.body = null;
    },

    rawBuzz() {
      let r;
      try {
        const nav = root.navigator;
        r = nav && typeof nav.vibrate === 'function' ? String(nav.vibrate(500)) : 'no navigator.vibrate';
      } catch (e) { r = 'error ' + (e && e.message); }
      this.rawLog.push(new Date().toTimeString().slice(0, 8) + ' raw vibrate(500) -> ' + r);
      if (this.rawLog.length > 4) this.rawLog.shift();
      this.render();
    },

    copy() {
      const text = this.text();
      try {
        if (root.navigator && root.navigator.clipboard) root.navigator.clipboard.writeText(text).catch(() => {});
      } catch (e) { /* ignore */ }
    },

    frameStats() {
      const f = this.frames.slice().sort((a, b) => a - b);
      if (!f.length) return 'frames: -';
      const avg = f.reduce((a, b) => a + b, 0) / f.length;
      const p95 = f[Math.floor(f.length * 0.95)] || f[f.length - 1];
      const long = f.filter(x => x > 50).length;
      return 'fps ' + Math.round(1000 / avg) + '  avg ' + avg.toFixed(1) + ' ms  p95 ' + p95.toFixed(1) +
        ' ms  worst ' + f[f.length - 1].toFixed(0) + ' ms  >50ms: ' + long + '/' + f.length;
    },

    text() {
      const L = [];
      const nav = root.navigator || {};
      L.push(this.frameStats());
      try {
        const i = root.R3D && root.R3D.info ? root.R3D.info() : null;
        if (i && i.ok) L.push('3D: calls ' + i.calls + '  tris ' + i.tris + '  dpr ' + i.dpr + '  shadows ' + (i.shadows ? 'on' : 'off') + '  low ' + i.lowMode + '  degraded ' + i.degraded);
        if (root.innerWidth) L.push('screen ' + root.innerWidth + 'x' + root.innerHeight + ' @' + (root.devicePixelRatio || 1));
      } catch (e) { L.push('3D: ' + e.message); }
      try {
        /* AUDIO and MUSIC are top-level consts of game.js: same global scope */
        const A = typeof AUDIO !== 'undefined' ? AUDIO : null, M = typeof MUSIC !== 'undefined' ? MUSIC : null;
        if (A && A.ctx) {
          const c = A.ctx;
          L.push('audio: ' + c.state + '  ' + c.sampleRate + ' Hz  base ' + ms(c.baseLatency) + '  out ' + ms(c.outputLatency) + '  voices ' + A.voices);
        } else L.push('audio: not started');
        if (M) L.push('music: late frames ' + M.stalls + '  notes dropped ' + M.dropped);
      } catch (e) { L.push('audio: ' + e.message); }
      L.push('');
      const ua = nav.userActivation;
      L.push('vibrate API: ' + (typeof nav.vibrate === 'function' ? 'yes' : 'NO') +
        '  activation: ' + (ua ? (ua.hasBeenActive ? 'had' : 'never') + (ua.isActive ? '+now' : '') : 'n/a') +
        '  visible: ' + (typeof document !== 'undefined' ? document.visibilityState : '?'));
      let framed = '?';
      try { framed = root.top === root ? 'no' : 'yes'; } catch (e) { framed = 'yes (cross-origin)'; }
      L.push('secure: ' + root.isSecureContext + '  in iframe: ' + framed +
        '  standalone: ' + !!(root.matchMedia && root.matchMedia('(display-mode: standalone)').matches));
      const H = root.HAPTICS;
      if (H) L.push('haptics: ' + (H.enabled ? 'on' : 'off') + '  plays ' + H.plays + '  skipped ' + H.skipped + '  last ' + (H.lastResult || '-'));
      for (const r of this.rawLog) L.push(r);
      if (H && H.log) {
        const t0 = root.performance ? root.performance.now() : 0;
        for (let i = H.log.length - 1; i >= 0 && i >= H.log.length - 8; i--) {
          const e = H.log[i];
          L.push('-' + ((t0 - e.t) / 1000).toFixed(1) + 's ' + e.kind + ': ' + e.result + ' [' + e.act + ']');
        }
      }
      L.push('');
      L.push((nav.userAgent || '').slice(0, 120));
      return L.join('\n');
    },

    render() {
      if (this.body) this.body.textContent = this.text();
    },
  };
  function ms(v) { return typeof v === 'number' ? Math.round(v * 1000) + ' ms' : '-'; }

  root.DEBUG = DEBUG;

  /* wiring: the DEBUG switch in Settings, and ?debug in the address */
  function wire() {
    const sw = document.getElementById('setDebug');
    let want = false;
    try { want = /[?&]debug\b/.test(root.location.search); } catch (e) { /* ignore */ }
    if (sw) {
      sw.checked = want;
      sw.addEventListener('change', ev => DEBUG.show(ev && ev.target ? ev.target.checked : sw.checked));
    }
    if (want) DEBUG.show(true);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
    else wire();
  }
})(typeof window !== 'undefined' ? window : globalThis);
