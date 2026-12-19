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
  window.TERRAIN = { PPM, XOFF, profH, roadH, relH, worldX };
})();
