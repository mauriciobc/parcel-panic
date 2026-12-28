/* Shared route-metres ↔ world-x mapping and terrain height helpers.
 * game.js plans/times legs with these; render3d.js bends the world with the
 * same mapping so the simulation, props and the rendered road cannot drift. */
(function () {
  const PPM = 14;    // world units per route metre
  const XOFF = 41;   // world x of the trailer wheels (x = 0 is the rig base)
  function profH(prof, m) {
    if (!prof || !prof.length) return 0;
    let h = 0;
    for (const q of prof) { const b = Math.min(q.b, m); if (b > q.a) h += (b - q.a) * Math.tan(q.g); }
    return h;
  }
  /* road height (metres) at m metres into a leg, flat at both ends */
  function roadH(m, len, prof, flat0, clear) {
    if (!prof || !prof.length) return 0;
    const lo = flat0 || 0, hi = len - (clear || 0);
    let h = 0; // height stays accumulated after a ramp; flat only before the first ramp
    for (const q of prof) {
      const a = Math.max(q.a, lo), b = Math.min(q.b, hi, m);
      if (b > a) h += (b - a) * Math.tan(q.g);
    }
    return h;
  }
  /* world height at x relative to the road under the rig (x = 0) */
  function relH(prof, pos, x) {
    return PPM * (profH(prof, pos + (x + XOFF) / PPM) - profH(prof, pos + XOFF / PPM));
  }
  function worldX(m, pos) { return (m - pos) * PPM - XOFF; }

  /* Progressive elastic bend of the parcel tower ("danger you can feel"):
   * a pure function of the physics state, the actual top crate's fall angle,
   * and the displayed height h above the bed, shared by game.js:levelX() and
   * render3d.js:syncStack()/tiltX() so the aim, landing check, telegraph and
   * drawn crates agree exactly. No extra state, no randomness, no physics
   * feedback — the pendulum stays untouched.
   * Begins at 0.30 of the fall angle and bows hard through the mid-brink (an
   * earlier onset moved the aim during a fall and cost honest drops):
   * local extra x is the height integral of the local extra rotation, so each
   * crate's tangent matches its tilt. The top-crate slipping cue is folded
   * into the same function (tip*) so the drawn top never drifts from aimX(). */
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const BEND = {
    from: 0.30, hScale: 190, angleK: 1.28, omegaK: 0.35, swayK: 0.12, cap: 0.62,
    tipFrom: 0.55, tipCap: 0.88, tipX: 20, tipRot: 0.22, tipBand: 100, tipRamp: 20,
  };
  /* every top crate falls at the same angle (a balloon on top used to fall at
   * 85% of it; the owner dropped that on Dec 28: balloons hold the tower up).
   * Kept as a function of the type so the sim and the renderer stay in step. */
  function fallAngle(type, base) { return base || 0.30; }
  function bend(angle, omega, swingPhase, h, motion, fall, topH) {
    if (h <= 0) return { x: 0, rot: 0, strain: 0, slipX: 0, slipRot: 0 };
    const danger = Math.abs(angle) / (fall || 0.30);
    let x = 0, rot = 0, strain = 0, slipX = 0, slipRot = 0;
    if (motion !== false && danger > BEND.from) {
      const e = clamp((danger - BEND.from) / (1 - BEND.from), 0, 1);
      strain = e * (2 - e);                    // smooth onset, strong mid-brink
      const hw = 1 - Math.exp(-h / BEND.hScale); // strictly increasing with height
      /* lean bows the top toward the fall, omega lags/leads the upper levels
       * against the angular swing, and the claw's rhythm adds a load sway */
      const drive = clamp(angle * BEND.angleK - omega * BEND.omegaK + Math.sin(swingPhase) * BEND.swayK, -BEND.cap, BEND.cap);
      rot = drive * strain * hw;
      x = drive * strain * (h - BEND.hScale * hw);
    }
    /* top crate slides toward the fall and lifts its trailing edge from 0.55
     * danger, ramping linearly and capped at 0.88 (before detaching at 1.0) —
     * in the shared curve, so drawn position equals aimX() and the slip is
     * reported for landing tolerance/support. This is a gameplay rule, so it
     * stays even with reduced motion (only the animated bend is suppressed). */
    if (topH && danger > BEND.tipFrom) {
      const t = clamp((danger - BEND.tipFrom) / (BEND.tipCap - BEND.tipFrom), 0, 1);
      const nearTop = clamp((h - (topH - BEND.tipBand)) / BEND.tipRamp, 0, 1);
      const dir = Math.sign(angle) || Math.sign(omega) || 1;
      slipX = dir * BEND.tipX * t * nearTop;
      slipRot = dir * BEND.tipRot * t * nearTop;
      x += slipX;
      rot += slipRot;
    }
    return { x, rot, strain, slipX, slipRot };
  }
  window.TERRAIN = { PPM, XOFF, profH, roadH, relH, worldX, BEND, fallAngle, bend };
})();
