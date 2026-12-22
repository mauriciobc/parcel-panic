# UX: guided lean, TNT fuse, toss button

Design only. Nothing in src/ changed, nothing committed. Names were read in src/game.js and src/haptics.js; line numbers are approximate.
Design px = VW x VH (390 x 844 reference).

## Shared rules
- Hint slot (`G.hint`, `showHint`) holds one line. Priority: TNT fuse > lean lesson > type lesson (`teachTypes`) > bird lesson (`birdHint`). The feed (`G.feed`) keeps its own slot.
- Flashes: at most 2 per second per element (2 Hz blink). `SETTINGS.flash` off means no flash: solid states only. `SETTINGS.motion` off means no pulse or scale: static drawing.
- Drop corridor (never draw here): x in `clawX() ± 120` from `droneBaseY()` down to the stack top (`RACK_Y + G.camOff - n*PARCEL_H`). The only exception is the TNT crate's own face.

## A) Guided lean lesson (stop 1)
- Trigger: `G.route.stop === 1`, at least one crate on the stack, `!SEEN.has('lean')`. New branch in `teachTypes()` before the `tall` check. `markSeen('lean')` only on success.
- Forced tilt: bias of 0.12 rad (about 0.4 of `fallAngle`, so no detach and no crack), side chosen per run, eased in over 1.2 s. Added to the `bias` term next to `slopeW`.
- Pill (hint slot, `#ffd447`, 3.2 s): `TIPS RIGHT: DRAG RIGHT` (22) or `TIPS LEFT: DRAG LEFT` (20).
- Gauge cue: the lean gauge in `drawHUD` (marker at `nx`, `tiltRatio()`). Chevron chip 26x26 at the tilt-side end (the spot of the danger chip, `mx ± (mw+23)`), fill `#ffd447`, edge `#142742`, pointing the drag direction (▶ or ◀).
- Input parity: keys set `keyLean = ±1`, drag sets `dragLean` with the same sign (`pointermove`). Both go to `G.leanIn`. Detection reads only `G.leanIn`, so touch and keyboard match.
- Success: `sign(G.leanIn)` equals the tilt sign and `|G.leanIn| >= 0.3` for 0.4 s. Then `markSeen('lean')`, popup `STEADY! NICE LEAN` (`#55edb0`, `popup`), `buzz('success')`, `AUDIO.land(0.7)`.
- Start: `AUDIO.pop()` and `buzz('wobble')`.
- No success after 6 s: pill becomes `DRAG RIGHT TO STEADY IT` (23), with the same side. The lesson stays until success or 20 s, then gives up and marks `lean` seen.
- Without colour: chevron shape plus words. Without sound: pill plus haptic. Without motion: chevron static, text unchanged.
- Wins over type lessons, which wait until the lean lesson ends. Fuse overrides it.
- syncSR: `syncSR(true)` at start: `Tipping right. Drag right, or press Arrow Right, to steady the tower.` (mirror for left).

## B) TNT lit fuse
- Trigger: a live TNT (`liveTNT(it)`) is the top crate and `|tiltRatio()| >= 0.72` (the existing danger value in `drawHUD` and `syncSR`). Sets `G.fuse = {i, t: 3}`.
- Outcomes: covered (a non-explosive crate lands on it) or ice cream next to it (existing DEFUSED path in the near-frozen loop) cancels with no blast. Steadied (`|tiltRatio| < 0.5` for 0.5 s) gives popup `STEADY!`. Timeout calls the existing `explode(x, y)`.
- Spark: inside the TNT crate's own rectangle, top-right corner, at `crateX(i) + 18`, top of row + 12. Dot `#fff1b0` (the yellow of the leg warning), stub `#142742`. The blink is 2 Hz on `Math.sin(G.t*4)`.
- Countdown ring: three arcs in `#ffd447`, one removed per second, so the time reads without motion.
- Pill (hint slot, `#ff9a7a` from `TEACH.explosive`, duration 3 s): `FUSE LIT: COVER IT NOW` (22). Set `G.hint` directly with `teach = null`, so it is not a lesson and does not count as seen. It overrides `birdHint`, which already checks `G.hint`.
- Without colour: spark shape plus arc count. Without sound: pill plus haptic. Without motion: spark static, arcs still step.
- Sound: `AUDIO.whoosh()` when lit, `AUDIO.click()` on each second, `AUDIO.insulate()` on steady or cover, `AUDIO.defuse()` on ice cream, `AUDIO.boom()` on blast (existing).
- Haptic: `buzz('fuse')` when lit (existing kind), `buzz('land')` on cover or steady, `buzz('blast')` on blast. No buzz per second.
- Wins: fuse > bird warn icon (the icon on the right edge is separate and stays) > lean lesson > type lessons.
- Drop corridor: nothing above the top crate. The pill sits in the bottom hint slot.
- syncSR: lit `TNT fuse lit. Cover it with a crate, steady the tower, or use ice cream. Three seconds.` Resolved `Fuse out.` Use `syncSR(true)` on each change.

## C) Toss button defect (fix)
- Cause: `tossRect()` returns null when `G.badgeToast` is set. `drawHUD` then skips the TOSS chip, and `pointerEnd` falls through to `drop()`.
- Also `drawBadgeToast` uses `badgeToastRect` at `y = VH - SAFE_B - 56`, which overlaps the toss rect (`y = VH - SAFE_B - 58`, h 44). The toast sits on the button even when it is drawn.
- Fix 1: `tossRect()`: remove the `G.badgeToast ||` term. Keep the `G.route.phase !== 'ride'` check.
- Fix 2: during ride, `badgeToastRect` moves above the toss row: `y = toss.y - 8 - h` (`VH - SAFE_B - 106`), right-aligned as now. Check the other caller at about line 2476 (`badgeToastRect(VW, 0).y - 30`).
- Fix 3: `bannerYs(hasHint)` raises the hint by 48 px while the toast is up in ride, so the pill clears the toast.
- Result: a tap on the TOSS chip calls `refuse()` (popup `NO TOSSES LEFT` when empty) and never `drop()`.
- Verify by reading only, not run: with `G.badgeToast` set in ride, `tossRect()` is non-null. A tap at its centre calls `refuse()` and not `drop()`. `drawHUD` draws the `↓ TOSS` text.
