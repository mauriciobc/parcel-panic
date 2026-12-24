/* Parcel Panic haptics. Thin wrapper around the vendored web-haptics library
 * (MIT, Lochie Axon). Game code calls HAPTICS.play(kind); this file owns
 * presets, throttling, the on/off switch, user-gesture unlock, and silent
 * fallbacks when the device or test harness cannot vibrate.
 *
 * Patterns are solid millisecond pulses. Where the Vibration API exists
 * (Android) they go straight to navigator.vibrate, unchopped; web-haptics is
 * only the iOS path, through its hidden switch. Chrome on Android plays
 * nothing while the phone's ringer is on silent, and nothing before the
 * page's first real tap; the settings hint tells the player which.
 */
'use strict';
(function (root) {
  /* Lengths: many Android motors need 30 ms or more to be felt at all in a
   * hand that is busy playing, so only a UI tap goes below that. */
  const PATTERNS = {
    ui: [25],
    drop: [35],
    land: [50],
    perfect: [35, 45, 70],
    wobble: [45],
    danger: [45],     // one crisp tick at the brink; the game re-arms below 0.6
    miss: [50, 50, 50],
    hole: [45],
    holeBig: [65, 40, 50],
    bird: [45, 40, 40],
    perch: [30],
    checkpoint: [40],
    success: [50, 50, 90],
    error: [80, 50, 80, 50, 110],
    collapse: [100, 40, 100],
    gameover: [80, 50, 80, 50, 110],
    crack: [40],
    blast: [120, 40, 100],
    badge: [35, 50, 35],
    fuse: [30, 35, 30],
    test: [80, 60, 120],
  };
  /* A new vibration replaces the one still playing. The big moments keep
   * playing through the small ones (a bump, a crack, a tap). */
  const STRONG = { perfect: 1, holeBig: 1, success: 1, error: 1, collapse: 1, gameover: 1, blast: 1, badge: 1, test: 1 };

  /* Minimum gap between pulses of the same kind, so a busy road never
   * turns into a continuous buzz. Other kinds never share this cooldown,
   * so a UI tap cannot swallow the drop or land that follows it. */
  const GAP_MS = {
    ui: 40, drop: 45, land: 50, perfect: 50, wobble: 50, danger: 120, miss: 70,
    hole: 90, holeBig: 90, bird: 80, perch: 80, checkpoint: 50,
    crack: 60, blast: 80, badge: 80, fuse: 80, default: 45,
  };

  function now() {
    try {
      if (root.performance && typeof root.performance.now === 'function') return root.performance.now();
    } catch (e) { /* ignore */ }
    return Date.now();
  }

  /* Chrome ignores navigator.vibrate (and returns false) until the page has
   * had a real activation: a tap released, a click or a key. A touch
   * pointerdown is not one, so our own unlock flag cannot stand in for it:
   * when the browser reports userActivation, that report decides. */
  function gestureReady() {
    try {
      const ua = root.navigator && root.navigator.userActivation;
      if (ua) {
        const ok = !!(ua.hasBeenActive || ua.isActive);
        if (ok) HAPTICS.unlocked = true;
        return ok;
      }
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

  function vibrateNow(input) {
    const nav = root.navigator;
    if (!nav || typeof nav.vibrate !== 'function') return null;
    /* false means the browser refused (no activation yet, bad pattern).
     * true only means it was accepted: Chrome on Android still drops it
     * when the phone's ringer is on silent. */
    return nav.vibrate(input.slice()) !== false;
  }

  const HAPTICS = {
    enabled: true,
    unlocked: false,
    lastKind: '',
    lastAt: -1e12,
    lastAtByKind: Object.create(null),
    lastInput: null,
    /* 'sent' | 'blocked' | 'locked' | 'unsupported' | 'off' | '' — read by the
     * settings hint after the test buzz */
    lastResult: '',
    /* the last calls, for the on-screen debug panel */
    log: [],
    note(kind, result) {
      let act = 'n/a';
      try {
        const ua = root.navigator && root.navigator.userActivation;
        if (ua) act = (ua.hasBeenActive ? 'had' : 'never') + (ua.isActive ? '+now' : '');
      } catch (e) { /* ignore */ }
      this.log.push({ t: now(), kind: kind, result: result, act: act });
      if (this.log.length > 12) this.log.shift();
    },
    strongUntil: -1e12,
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
      this.strongUntil = -1e12;
      try { if (this._engine && this._engine.cancel) this._engine.cancel(); } catch (e) { /* ignore */ }
      if (!gestureReady()) return;
      try {
        if (root.navigator && typeof root.navigator.vibrate === 'function') root.navigator.vibrate(0);
      } catch (e) { /* ignore */ }
    },

    play(kind) {
      try {
        if (!this.enabled) { this.skipped++; this.lastResult = 'off'; this.note(kind, 'off'); return false; }
        if (!gestureReady()) { this.skipped++; this.lastResult = 'locked'; this.note(kind, 'locked'); return false; }
        const input = PATTERNS[kind] || PATTERNS.ui;
        const t = now();
        const gap = GAP_MS[kind] || GAP_MS.default;
        const lastSame = this.lastAtByKind[kind];
        if (lastSame != null && (t - lastSame) < gap) {
          this.skipped++;
          this.note(kind, 'skipped: too soon');
          return false;
        }
        if (!STRONG[kind] && t < this.strongUntil) { this.skipped++; this.note(kind, 'skipped: big one playing'); return false; }
        if (STRONG[kind]) this.strongUntil = t + input.reduce((a, b) => a + b, 0);
        this.lastKind = kind;
        this.lastAt = t;
        this.lastAtByKind[kind] = t;
        this.lastInput = input;
        this.plays++;
        /* Android and any browser with the Vibration API: call it directly,
         * so its answer is ours to read. Every pulse is solid, so the
         * library's intensity chopping has nothing to add here. */
        const sent = vibrateNow(input);
        if (sent !== null) {
          this.lastResult = sent ? 'sent' : 'blocked';
          this.note(kind, this.lastResult + ' ' + JSON.stringify(input));
          return sent;
        }
        /* iOS Safari has no Vibration API: web-haptics ticks a hidden switch. */
        const h = engine();
        if (h && typeof h.trigger === 'function') {
          const p = h.trigger(input, { intensity: 1 });
          if (p && typeof p.then === 'function') p.catch(function () {});
          this.lastResult = 'sent';
          this.note(kind, 'sent (ios switch)');
          return true;
        }
        this.lastResult = 'unsupported';
        this.note(kind, 'unsupported');
        return false;
      } catch (e) {
        this.lastResult = 'blocked';
        this.note(kind, 'error ' + (e && e.message));
        return false;
      }
    },
  };

  root.HAPTICS = HAPTICS;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
