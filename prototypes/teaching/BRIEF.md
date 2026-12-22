# Teaching prototype

QUESTION:   Can a new player lean the right way and finish stop 1 unaided?
CORE VERB:  Drag toward the side the tower tips (balancing a broom).
THROWAWAY:  yes. Build in a copy of src/ inside this folder; src/ never imports it.
TIMEBOX:    4 h to build, then 5 players; stop when it ends.
KEEP IF:    (5 players who never played, portrait phone, no explanation)
            - 4 of 5 complete both halves of the lesson, and
            - at the first natural tilt past 0.5 of the fall angle after the lesson, 4 of 5 drag
              the right way first, and
            - 4 of 5 deliver stop 1, and 3 of 5 start a second run unasked.
KILL IF:    2 or fewer lean the right way after the lesson, or players need it explained.
RESULT:     2026-12-22 provisional (bots and scripted input only, no players yet). Built in src/
            on this branch. The first request is now 10+ crates (was 17+). Only real players can
            answer the question.

Read the two numbers separately. In bot runs ordinary balance never failed a delivery alone, so
removing TNT from stop 1 will raise the pass rate by itself. Passing stop 1 does not prove
that the lean was learned; the "first natural tilt" number does.

## Rule 1: layered crates

    tier = min(route.stop, route.delivered + route.carried + 1)     (1 when G.route is null)

A failed delivery does not advance the tier. A carry does.

| Tier | Crates rolled            | Request kinds that unlock   |
|------|--------------------------|-----------------------------|
| 1    | standard, balloon        | crates                      |
| 2    | + fragile, ice cream     | fragile, ice cream, no balloons |
| 3+   | + explosive (TNT)        | no TNT (3), max cracked (4, as today) |

- `TYPES`: add `from`: standard 1, balloon 1, fragile 2, icecream 2, explosive 3.
- `typeWeight(k)`: 0 if `from > tier`; standard takes all locked weight. TNT's `bombPerStop`
  extra applies only once TNT is unlocked, and still counts `route.stop`.
- Weights: tier 1 standard .86 / balloon .14. Tier 2 standard .53 / fragile .16 / ice .17 /
  balloon .14. Tier 3 as today.
- `REQUEST_KINDS.from`: fragile 1 -> 2. `makeRequest` filters on tier, not stop.
- `kind !== last` empties the pool when only one kind exists: apply it only if another remains.
- `G.hold` / `G.preview` rolled before a tier change stay as they are.

## Rule 2: one-time lean lesson

Start when all hold: `route.stop === 1`, phase `ride`, `SEEN` has neither `lean` nor `tall`, and
(`stack.length >= 3` or `route.t >= 8`). At most once per run.
`tall` in `SEEN` = the player has built 12 crates: a returning player, so skip.

States: `off -> right -> left -> done` (or `-> timeout`).

- `right`: pinned tilt, +0.18 rad (0.6 of the fall angle). Text `DRAG RIGHT TO LEAN`.
- `left`:  eases to -0.18 rad over 0.5 s, then the same. Text `NOW DRAG LEFT`.
- While pinned, `stepBalance` skips the pendulum: omega = 0, no detach, no tilt crack.
  - `s = G.leanIn * sign(angle target)`; positive = correct way.
  - `s > 0.25` (about 35 px of drag, or an arrow key): angle moves to 0 at `0.35 * s` rad/s.
  - `s < -0.25`: angle grows at `0.10 * |s|` rad/s, capped at 0.21 (below the 0.216 danger line).
  - otherwise the angle holds.
- A half is solved when |angle| <= 0.04. `left` solved: `markSeen('lean')`, text `YOU GOT IT!`.
- Timeout: 6 s in a half without solving it. Ease to 0 over 0.6 s, release, do not mark.
  It returns next run. One half alone does not mark it.
- On release: angle = 0, omega = 0, `G.legLeaned = false` (keeps NO HANDS honest).

Edge cases:
- Drops and tosses work as usual. A crate landing moves offsets but cannot move the pinned angle.
- A missed crate is lost as usual. Stop 1 has no TNT, fragile or birds, so nothing else can fire.
- The stop arrives mid-lesson: release at once, do not mark.
- Pause or hidden tab: the lesson timer stops with `update()`.
- Restart mid-lesson: `resetRun` clears `G.lesson`.
- A lean already held when the lesson starts counts. Holding one side cannot finish both
  halves: the same input is the wrong way in `left`.
- `teachTypes()` and the synergy hints wait while `G.lesson` is active.

Show a large arrow on the correct side from the first frame (reuse the HUD danger arrow,
about 2x, pulsing). Texts are at most 18 characters.

## Changes in the real code (after a keep)

- New constant `LESSON = { tilt: 0.18, cap: 0.21, input: 0.25, fix: 0.35, worsen: 0.10,
  solved: 0.04, timeout: 6, minStack: 3, latest: 8 }`; new state `G.lesson`.
- `TYPES`, `typeWeight`, `REQUEST_KINDS`, `makeRequest`, `stepBalance`, `teachTypes`, `resetRun`,
  `arrive`, `api.state()` (add `lesson`, `tier`).
- Automation: a fresh profile would now get the lesson. `tests/harness.cjs` and the bots must
  seed `lean` in `parcelpanic.seen` (or set a `G.noLesson` hook).
- Tests that assume all types at stop 1 (`tests/loop6.test.cjs` unlocks, anything relying on
  `pickType`) need updating; rerun `tests/balance-gate.cjs`.
- `docs-brief.md` loop 6 sentence on unlock stops.

## Debug trace (needed for the verdict)

Per player: lesson state and seconds per half; wrong-way seconds; time and drag direction at the
first tilt past 0.5 after the lesson; stop 1 result and reason; crates at arrival; runs started.

## Open

- Every run, veterans included, now has no TNT until tier 3. Score balance shifts.
