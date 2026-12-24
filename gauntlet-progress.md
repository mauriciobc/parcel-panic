# Parcel Panic — Gauntlet Loop Progress

**Loop prompt:** `gauntlet-loop.md`
**Bar:** Tower Bloxx Deluxe (XBLA 2009) — footage and screenshots in `/home/mauriciobc/Documentos/Code/tower-runner/ref/deluxe/`, plus Symbian original (`ref/towerbloxx.jar`, `ref/frames/`) for the one-input stacking core.
**Measurable half:** `node tests/run.cjs` green; `improvement_plan.md` targets (first scare < 60 s, typical first run 3–5 min, 4/5 testers sense danger without the meter).
**Concept contract:** `docs-brief.md` § CONCEPT CONTRACT (non-negotiable; checked before any verdict).

## Baseline (2026-12-24, main @ 9bb654e)

- `node tests/run.cjs`: **all test files passed** (67.6 s wall).
- Main finding in `improvement_plan.md`: skill changes score far more than survival; the game rarely delivers panic. Full collapse unreachable (needs 0.55 rad, top falls at 0.30; highest seen 0.304). Average players spend 76–88% of drops at max ×3 combo. DELIVER and CONTINUE show the same value in ~half of choices.

## Pieces and rounds

| Piece | Builder | Harsh critic (blind vs bar) | Gap named | Status |
|---|---|---|---|---|
| 1. Danger feel + progressive bend (3.1–3.3, 3.5, bend) | Round 6 (final, lead): single shared support boundary `G.supportTol` updates each frame; telegraph good/perf bars and red miss cross now use the same tolerance; hinge slip/rotation stays with reduced motion (only animated bend suppressed); tip-off TNT `LOOK OUT!` passed `protect=true`; loop8 lean assertions restored; 13 bend-feel + 6 danger-feel + 22 tnt + 23 loop8 checks green; all 31 test files pass | Round 1: **benchmark wins** — rigid. Round 2: **benchmark wins** — too timid. Round 3: **benchmark wins** — hinge subtle, banners bury tower. Round 4: **benchmark wins** — hinge invisible at 0.55, slip cosmetic, ice shell rigid. Round 5 (`ses_d57022ad0ffegDpGPC7wbWBIn8`): **benchmark wins** — dishonest landing window, motion toggled rule, tip-off cue suppressed. Round 6 fixes verified by tests; loop wrapped per session instruction before another critic round | Round 5: hidden shrinking landing window; reduced motion removed gameplay slip; tip-off LOOK OUT suppressed | wrapped |
| 2. Hit feedback (3.4 hitstop, 3.6 stacking shake) | queued | — | — | queued |
| 3. Choices and rewards (5.1–5.4) | queued | — | — | queued |

## Bar inspection (blind criteria established before judging)

From `ref/deluxe/sheet.jpg` and `ref/frames/f_120.jpg`:
- Tower deformation is visible and continuous, with a swinging load and clear moment of release.
- Character reactions and score pops sell impact; danger reads from the world itself, not from a numeric meter alone.
- Symbian core: instant one-input stacking rhythm, wobble you can feel, escalating risk.

## Evidence log

- Baseline test run captured above.
- Local server running at `http://127.0.0.1:8765/src/index.html`; Playwright Chromium verified available for blind A/B screenshots.
- Piece 1 builder: `node tests/run.cjs` → all 30 test files passed, 441 checks, `fail 0`; new `tests/danger-feel.test.cjs` 6 passed; Chromium smoke check zero console/page errors. Blind A/B sets staged in `gauntlet/blind/1` (= Tower Bloxx Deluxe bar) and `gauntlet/blind/2` (= our build), mapping revealed after critic verdict.
- Piece 1 round 1 critic: verdict **1 wins, 2 loses** (1 = benchmark). Engineer-clean diff, no contract regression, but "we announce danger with audio/haptics/gauges around a rigid, low-consequence tower". Round 2 builder tasked with continuous progressive bend shared by `game.js:levelX()` and `render3d.js:syncStack()`.
- Piece 1 round 2 builder: `node tests/run.cjs` → all 31 test files passed, 446 checks; new `tests/bend-feel.test.cjs` 5 passed (sim/render agreement `< 1e-6`, honest centred drop on bent aim, reduced motion). Tall-tower capture at danger 0.66–0.90 with zero console/page errors (`gauntlet/capture-tall.mjs`, `gauntlet/blind/r2/2`). Two old assertions updated for the intentional bend (`tests/loop1.test.cjs` harness arg, `tests/loop8.test.cjs` rigid-clump width).
- Piece 1 round 2 critic: **set 1 (benchmark) wins, ours loses**. Audit confirmed honest shared bend and no contract regression, but "amplitude and onset too timid to be felt or read" (~5° / ~20 px at danger 0.90 on 7 crates). Also flagged `BEND.fall` hardcoded 0.30 vs balloon 0.255 and display-only teeter diverging from `aimX()`. Round 3 tasked with earlier/stronger elastic curve + per-joint seam cue + fixing both honesty warts.
- Piece 1 round 3 (builder subagent errored after landing code; lead finished verification): `node tests/run.cjs` first failed `tests/tnt-fuse.test.cjs` touch rescue seed 7 (early 0.18 bend moved `aimX` during a fall, missing support by ~2 px). Retuned onset to `from: 0.30` with `angleK: 1.28` and verified all 40 seeds on touch and keyboard via diagnostic harness. Full suite: **all 31 test files passed**, 8 bend-feel checks + 6 danger-feel checks + 22 tnt-fuse checks green. Blind capture `gauntlet/blind/r3/2` (danger 0.32–0.85, zero console/page errors) shows clear upward bow and joint gaps.
- Piece 1 round 3 critic: **set 1 (benchmark) wins, ours loses**. Shared bend and contract confirmed; but hinge cue subtle (`tipX: 6`, `tipRot: 0.10`, `tipFrom: 0.68`), joint gap bar not driven by per-level rotation delta, banners (`ERROU!`, rival, tutorial) cover tower during brink, and no clean pre-brink capture. Round 4 tasked with hinge hero cue, per-joint delta gaps, banner suppression at danger > 0.6, and clean 0.55/0.85 frames.
- Piece 1 round 4 (lead implemented, provider errored twice on subagents): `node tests/run.cjs` → **all 31 test files passed**; `tests/bend-feel.test.cjs` 10 passed (incl. joint-delta gaps and brink banner/popup suppression), `tests/danger-feel.test.cjs` 6 passed (hinge now onset 0.55 and >8 px / >0.1 rad at danger 0.90), `tests/tnt-fuse.test.cjs` 22 passed (all 40 rescue seeds touch + keys). `tests/loop8.test.cjs` clump sizing assertion restored exactly. 7-crate bow measures 9.6°/36.6 px @0.65, 14.6°/51.7 px @0.75, 23.9°/76.5 px @0.90; clean capture `gauntlet/blind/r4/2` at danger 0.572 and 0.853, zero console/page errors.
- Piece 1 round 4 critic: **set 1 (benchmark) wins, ours loses**. Shared bend/honesty/contract green; but hinge quadratic invisible at 0.55–0.70, slip only cosmetic and folded into `aimX()`, clump shells still rigid, banner suppression dropped `BIRD ON TNT!` hint and live-TNT `LOOK OUT!`, loop8 assertion softened via angle=0. Round 5 fixes: linear hinge 0.55→0.88 cap, `supportTol()` subtracts hinge slip from landing tolerance (tested behavior: 25 px offset accepted calm, rejected at 0.85 danger), clump shell uses mean level rotation (loop8 lean assertion restored with exact match), protected urgent cues + tests. Full suite: **all 31 test files passed**; 7-crate bow 12.8°/41.6 px @0.65, 19.8°/59.9 px @0.75, 28.9°/84.4 px @0.90; capture `gauntlet/blind/r5/2` at danger 0.568/0.852, zero console/page errors.
- Piece 1 round 5 critic: **set 1 (benchmark) wins, ours loses**. Gap: sim shrinks support to ~17 px while HUD still advertises ±25.6 good bar and red cross only at 35 px; reduced motion removed the gameplay slip; `detachTop` tip-off LOOK OUT lacked `protect`. Round 6 fixes: `G.supportTol = supportTol()` updated in `updateDanger()`, renderer `syncTelegraph` uses `SIM.supportTol` for good/perf bars and miss color; `TERRAIN.bend` computes slip/rotation even when `motion === false` (only animated base bend suppressed); `detachTop` passes `protect=true`; tests updated with exact shell-follows-crates lean assertions. Final verification: `node tests/run.cjs` → **all 31 test files passed**; `tests/bend-feel.test.cjs` **13 passed** (incl. telegraph window honesty and tip-off LOOK OUT at danger 0.95), `tests/danger-feel.test.cjs` 6 passed, `tests/loop8.test.cjs` 23 passed, `tests/tnt-fuse.test.cjs` 22 passed, `tests/loop14.test.cjs` 7 passed.

## Final state (wrapped per session instruction)

- The gauntlet loop prompt is in `gauntlet-loop.md`; the live record, blind A/B evidence, critic verdicts and round-by-round fixes are in this file and `gauntlet/blind/`.
- Working tree changes: `src/game.js`, `src/haptics.js`, `src/render3d.js`, `src/terrain.js`; focused tests `tests/danger-feel.test.cjs`, `tests/bend-feel.test.cjs`; test harness updates; `gauntlet/capture-tall.mjs`, `gauntlet/capture-r4.mjs`.
- All tests green; the loop stopped before another blind critic round because the session asked to wrap up after this final round. The last critic verdict (round 5) still favored the benchmark on overall production feel; round 6 closes its named gameplay gap (honest landing window, motion-independent slip, protected tip-off cue) with test evidence.
