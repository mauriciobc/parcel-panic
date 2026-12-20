/* Parcel Panic haptics. Thin wrapper around the vendored web-haptics library
 * (MIT, Lochie Axon). Game code calls HAPTICS.play(kind); this file owns
 * presets, throttling, the on/off switch, user-gesture unlock, and silent
 * fallbacks when the device or test harness cannot vibrate.
 */
'use strict';
(function (root) {
  const PATTERNS = {
    ui: 'selection',
    drop: 'light',
    land: 'medium',
    perfect: [
      { duration: 12, intensity: 0.45 },
      { delay: 36, duration: 20, intensity: 0.9 },
    ],
    wobble: 'soft',
    miss: 'warning',
    hole: 'rigid',
    holeBig: [
      { duration: 28, intensity: 1 },
      { delay: 28, duration: 18, intensity: 0.7 },
    ],
    bird: 'nudge',
    perch: 'light',
    checkpoint: 'selection',
    success: 'success',
    error: 'error',
    collapse: 'heavy',
    gameover: 'error',
    crack: 'medium',
    blast: 'heavy',
    badge: 'nudge',
    fuse: 'nudge',
  };

  /* Minimum gap between pulses of the same family, so a busy road never
   * turns into a continuous buzz. High-priority cues always cut through. */
  const GAP_MS = {
    ui: 40, drop: 45, land: 50, perfect: 50, wobble: 50, miss: 70,
    hole: 90, holeBig: 90, bird: 80, perch: 80, checkpoint: 50,
    crack: 60, blast: 80, badge: 80, fuse: 80, default: 45,
  };
  const PRIORITY = {
    ui: 0, drop: 1, perch: 1, checkpoint: 1, badge: 1, fuse: 1,
    land: 2, perfect: 2, wobble: 2, hole: 2,
    miss: 3, holeBig: 3, bird: 3, crack: 3,
    blast: 4, collapse: 4, success: 4,
    error: 5, gameover: 5,
  };

  const FALLBACK = {
    selection: 8, light: 12, medium: 20, heavy: 32, soft: 28, rigid: 10,
    success: [20, 40, 28], warning: [24, 50, 18], error: [28, 30, 28, 30, 36],
    nudge: [30, 40, 16],
  };

  function now() {
    try {
      if (root.performance && typeof root.performance.now === 'function') return root.performance.now();
    } catch (e) { /* ignore */ }
    return Date.now();
  }

  function gestureReady() {
    if (HAPTICS.unlocked) return true;
    try {
      const ua = root.navigator && root.navigator.userActivation;
      if (ua && (ua.hasBeenActive || ua.isActive)) { HAPTICS.unlocked = true; return true; }
      /* Chrome blocks navigator.vibrate until the first tap. If the browser
       * exposes userActivation, wait for a real gesture instead of probing. */
      if (ua) return false;
      /* Node harnesses and older browsers have no userActivation: allow play
       * so tests and desktop no-ops still exercise the module. */
      HAPTICS.unlocked = true;
      return true;
    } catch (e) { return false; }
  }

  function engine() {
    if (HAPTICS._engine) return HAPTICS._engine;
    try {
      if (typeof root.WebHaptics === 'function') {
        HAPTICS._engine = new root.WebHaptics({ debug: false, showSwitch: false });
      }
    } catch (e) { HAPTICS._engine = null; }
    return HAPTICS._engine;
  }

  function fallbackVibrate(input) {
    try {
      const nav = root.navigator;
      if (!nav || typeof nav.vibrate !== 'function') return false;
      let pattern = input;
      if (typeof input === 'string') pattern = FALLBACK[input] || 16;
      else if (Array.isArray(input) && input.length && typeof input[0] === 'object') {
        pattern = [];
        for (let i = 0; i < input.length; i++) {
          const v = input[i] || {};
          if (v.delay) pattern.push(v.delay);
          pattern.push(v.duration || 16);
        }
      }
      nav.vibrate(pattern);
      return true;
    } catch (e) { return false; }
  }

  const HAPTICS = {
    enabled: true,
    unlocked: false,
    lastKind: '',
    lastAt: -1e12,
    lastInput: null,
    plays: 0,
    skipped: 0,
    _engine: null,

    patterns: PATTERNS,

    supported() {
      try {
        if (root.WebHaptics && root.WebHaptics.isSupported) return true;
        if (root.navigator && typeof root.navigator.vibrate === 'function') return true;
        /* iOS Safari: Vibration API is missing, but the switch fallback may
         * still tick. Treat a real document as "maybe supported". */
        return typeof root.document !== 'undefined';
      } catch (e) { return false; }
    },

    unlock() { this.unlocked = true; },

    setEnabled(on) {
      this.enabled = !!on;
      if (!this.enabled) this.cancel();
    },

    cancel() {
      try { if (this._engine && this._engine.cancel) this._engine.cancel(); } catch (e) { /* ignore */ }
      if (!gestureReady()) return;
      try {
        if (root.navigator && typeof root.navigator.vibrate === 'function') root.navigator.vibrate(0);
      } catch (e) { /* ignore */ }
    },

    play(kind) {
      try {
        if (!this.enabled) { this.skipped++; return false; }
        if (!gestureReady()) { this.skipped++; return false; }
        const input = PATTERNS[kind] || PATTERNS.ui;
        const t = now();
        const pri = PRIORITY[kind] || 0;
        const lastPri = PRIORITY[this.lastKind] || 0;
        const gap = GAP_MS[kind] || GAP_MS.default;
        if (this.plays && (t - this.lastAt) < gap && pri <= lastPri) {
          this.skipped++;
          return false;
        }
        this.lastKind = kind;
        this.lastAt = t;
        this.lastInput = input;
        this.plays++;
        const h = engine();
        if (h && typeof h.trigger === 'function') {
          const p = h.trigger(input);
          if (p && typeof p.then === 'function') p.catch(function () {});
          return true;
        }
        return fallbackVibrate(input);
      } catch (e) {
        return false;
      }
    },
  };

  root.HAPTICS = HAPTICS;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
