# Signature levels: plan, version 2

Written 2026-12-22 against commit `53b9bb0`. Replaces version 1 (five districts, 15 stops), which failed its own review.

**Idea:** most stops keep today's random generator. From stop 4, every third stop is a **signature level**: a named place with its own cargo and a goal that changes how you should play.

## Why version 1 was dropped

| Version 1 claimed | What testing showed |
|---|---|
| Birds, ramps and wind make levels different | Removing all of them barely changed how far anyone got |
| 15 distinct levels | Stacking as fast as possible paid best on 11 of 15, against 2 of 15 stops today. The plan made stops *more* alike |
| Each leg ends calm | Danger rises through the leg as the tower grows. The pacing check only checked numbers typed in by hand |
| Softer TNT blasts are fairer | They removed the threat: average players then failed 0.2 deliveries a run, against 2.3 today |
| Crosswind is a new mechanic | It is the same sideways push as a ramp |

**Limits of the review itself.** Bots measure points and survival, not fun. Birds and ramps may still create panic, so they stay; they just don't count as level design. Early version 2 tests also had a bot bug (it threw away every crate at Low Bridge); the numbers below come after the fix.

**Main lesson:** cargo and goals change decisions. Hazards alone don't.

## The levels

| Stop | Level | Goal | The decision | Evidence |
|---|---|---|---|---|
| 4 | **Low Bridge** | At most 12 crates, pays ×2, every toss free. The bridge knocks off anything above 12 | Quality over quantity: toss cheap crates | **Strong.** Choosing the best crates paid 1186, against 772 for stacking fast (average player) |
| 7 | **Firework Quay** | Deliver 3 TNT intact, pays ×2 | Keep the crates you normally fear | **Fair.** Keeping TNT paid 1808, tossing it 1323. No difference for clumsy players |
| 10 | **Bank Run** | N+ crates, with safes in the mix | Safes low, never high | **Strong.** Right use paid 1141, against 892 taking all and 753 tossing all |
| 13 | **Ice Cream Rush** | Deliver 5 ice cream intact | Build frozen clumps | **Weak.** No strategy clearly won; a change of scene more than of play |

Evidence: the built game, 40 deliveries per case, with today's minimum of 3 crates.

After stop 13 the four repeat, still every third stop. "N+ crates" uses today's formula. A failed delivery still moves the route on, and today's unlock rule still applies elsewhere.

## New crates

A crate passes only if smart use beats both always taking it and always tossing it by more than 2 standard errors for average players, without hurting clumsy ones. Each got one retune at most, then a check on new seeds (80 per case).

| Crate | Rule | Smart vs take all | Smart vs toss all | Verdict |
|---|---|---|---|---|
| **Safe** | Worth 25. In the bottom 8 places it steadies the tower; higher up it drags it over | +303 ± 35 | +294 ± 45 | **Passed, build now** |
| **Beehive + honey** | Hive 15. Honey is worth 5, or 90 touching a hive. Nothing at or below honey can tip or blast off | +117 ± 49 | +233 ± 45 | **Passed, build next** |
| **Crown** | Worth 60, triple if it is the top crate on arrival | +63 ± 30 | +364 ± 56 | **Passed narrowly, build next.** Clumsy players gain nothing from smart use |
| Pizza (alone, and with ice cream) | Loses value as it cools; melts ice cream | | | Rejected: no better than tossing it |
| Honey alone | An anchor | | | Rejected: only works with a hive |
| Magnet | Centres the next crate, slams safes | | | Rejected: always worth taking |
| Egg crate | Hatches into a wiggly chick | | | Rejected: no smart use found |
| Fireworks | Bonus when TNT sets it off | | | Rejected: bonus never repaid the lost crates |
| Golden crate (`improvement_plan.md` 5.5) | High value, cracks easily | | | Untested |

Rejected means "not with these rules". A different rule would be a new idea and need a new test.

## Crate combos

Today every combo depends on ice cream. These three give balloons and safes a role:

- **Bunker:** a TNT blast stops at a safe.
- **Airlift:** a balloon touching a high safe cancels its drag.
- **Padded:** a fragile crate touching a balloon cannot crack.

Together they raised delivery value about 6% for average and 22% for clumsy players (100 runs each). That is close to the noise, so treat it as promising, not proven. Swapping the held crate with NEXT was also tested and **dropped**: no reliable gain without the new combos for average players, for an extra control.

## Customers

Each customer gets a portrait beside the delivery sign, so an order comes from a person. `customers.png` shows all 12 at real size, with a mock of the sign.

- Use the 12 street characters already in `pedestrians.glb`, one per customer name, always the same face.
- Render them once when the models load. No new art files. The sign must work without a portrait until then.
- The portrait sits left of the sign and request chips and must not cover the drone, the tower or the tilt meter at 390 px wide.

## Artwork rules

New art must look like the same game. The current standard:

- Chunky, rounded low-poly shapes; saturated but slightly muted paint on anything behind the road; warm sunlight and soft shadows.
- The tower, rider and drone always read first. Tall things stay behind the rig, and only low props go in front.
- Reuse the existing helpers, materials and batching in `render3d.js`. No downloaded assets, no network.
- A crate is recognised by shape and colour before text. It keeps the same size, lid, tape and "+N" label as the others.
- Each level needs one landmark visible at a glance. Compare before and after screenshots at 390 × 844 and on desktop.

## Fit with `improvement_plan.md`

| Item | Result |
|---|---|
| 4.1 Rising minimum | Its values are too gentle. Never-leaning players reached stop 7 with 3, 3, 4, 6, 7, 8, 9, 10, 12. **Change the numbers** |
| 4.2 Real collapse | 3 losses in 1.5 s almost never happens (0 to 0.5 per run). **Use 4 s**: never-leaning players collapse about 5 times a run, average ones about once |
| 4.3 Earlier bird | Works at stop 2. Keep |
| 4.5 Harder late game | Signature levels replace it. Drop crosswind; rough road contradicts the brief |
| 5.5 Golden crate | Test it first, like the others |
| 6.1, 6.3 HUD space | The portrait uses the same area. Do them together |
| 7.1, 7.2 Time of day, destinations | The four levels are the first destinations |
| 7.3 Daily route | Easier with authored levels, but still needs its own random source |

**Order matters.** That plan puts warning signs (area 3) before harder balance, and that still holds. So 4.1, 4.2 and 4.3 are **not** part of this build, although the whole-run numbers below include them.

Whole runs to stop 15, 16 per player, same seeds. Median last stop, with finished runs in brackets:

| Player | Before | This build |
|---|---|---|
| Never leans | 10 (0) | 11 (0) |
| Clumsy | 11 (0) | 11 (0) |
| Average | 15 (4) | 15 (10) |

So the levels alone make the game somewhat easier for average players. In the prototype, 4.1, 4.2 and 4.3 on top brought never-leaning players down to stop 7 and average players to 6 finished runs of 12. Measure again when those are built.

A 3–5 minute first run is **still not reached**: clumsy bots last about 10 minutes. Only real newcomers can tell how far off that is.

## This build

1. Level table and the four signature levels.
2. The safe, plus the three combos.
3. Customer portraits.
4. One landmark per level, the safe's artwork, a level name card.
5. Tests, help text and `docs-brief.md` updated.

Later: beehive and honey, crown, then the `improvement_plan.md` balance items after its warning signs.

## Rerun the tests

```sh
node prototypes/levels/strategy.cjs                  # best way to play each level, in the built game
node prototypes/levels/full-run.cjs                  # whole runs of the built game
node prototypes/levels/full-run.cjs /path/to/older   # the same, against an older copy of the repo
```

`levels.cjs`, `combos.cjs` and `boxes.cjs` are the prototypes. They patch the game as it was at `53b9bb0`, so run them on a copy of that commit: on the built game their rules would apply twice.
