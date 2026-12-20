/* Parcel Panic haptics. Thin wrapper around the vendored web-haptics library
 * (MIT, Lochie Axon). Game code calls HAPTICS.play(kind); this file owns
 * presets, throttling, the on/off switch, user-gesture unlock, and silent
 * fallbacks when the device or test harness cannot vibrate.
 *
 * Patterns are solid millisecond pulses. web-haptics PWM-chops any pulse
 * whose intensity is below 1 into ~20 ms fragments; Android linear motors
 * never spin up for those 2–14 ms slices, so every vibration is sent at
 * intensity 1 and navigator.vibrate receives the durations unchanged.
 */
'use strict';
(function (root) {
  const PATTERNS = {
    ui: [18],
    drop: [22],
    land: [28],
    perfect: [22, 40, 38],
    wobble: [30],
    miss: [40, 40, 40],
    hole: [28],
    holeBig: [45, 35, 35],
    bird: [30, 35, 25],
    perch: [18],
    checkpoint: [25],
    success: [35, 45, 60],
    error: [55, 40, 55, 40, 75],
    collapse: [70, 35, 70],
    gameover: [55, 40, 55, 40, 75],
    crack: [25],
    blast: [70, 35, 70],
    badge: [20, 50, 20],
    fuse: [18, 30, 18],
  };

  /* Minimum gap between pulses of the same kind, so a busy road never
   * turns into a continuous buzz. Other kinds never share this cooldown,
   * so a UI tap cannot swallow the drop or land that follows it. */
  const GAP_MS = {
    ui: 40, drop: 45, land: 50, perfect: 50, wobble: 50, miss: 70,
    hole: 90, holeBig: 90, bird: 80, perch: 80, checkpoint: 50,
    crack: 60, blast: 80, badge: 80, fuse: 80, default: 45,
  };

  const FALLBACK_MS = 18;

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
      if (typeof input === 'string') pattern = FALLBACK_MS;
      else if (typeof input === 'number') pattern = input;
      else if (Array.isArray(input) && input.length && typeof input[0] === 'object') {
        pattern = [];
        for (let i = 0; i < input.length; i++) {
          const v = input[i] || {};
          if (v.delay) pattern.push(v.delay);
          pattern.push(v.duration || FALLBACK_MS);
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
    lastAtByKind: Object.create(null),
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
        const gap = GAP_MS[kind] || GAP_MS.default;
        const lastSame = this.lastAtByKind[kind];
        if (lastSame != null && (t - lastSame) < gap) {
          this.skipped++;
          return false;
        }
        this.lastKind = kind;
        this.lastAt = t;
        this.lastAtByKind[kind] = t;
        this.lastInput = input;
        this.plays++;
        const h = engine();
        if (h && typeof h.trigger === 'function') {
          const p = h.trigger(input, { intensity: 1 });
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
