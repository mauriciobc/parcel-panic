# Signature levels: build tasks

Sources: `BRIEF.md` (rules), `ART.md` (look, sizes, texts; not repeated here), `levels.cjs` / `combos.cjs` (tested behaviour). Line numbers are for `53b9bb0`.
Dev A edits only `src/game.js`; Dev B only `src/render3d.js`; QA only `tests/`. Do not ship either half alone: a `safe` without `PDIM.safe` crashes `crateGeom`.
The working tree already has an uncommitted `T4=4` to `FULL_TOP=2` change in `render3d.js` and `tests/harness.cjs`. Not part of this plan: build on it, do not revert.

## 1. Interface

### game.js (beside `TYPES`, l.117-124)

```js
TYPES.safe = { value: 25, w: 0, from: 99, name: 'SAFE' };   // last key, before TYPE_KEYS
const LEVELS = {  // mix keys in this order; shares are cumulative
  bridge:    { name:'LOW BRIDGE', hint:'12 CRATES MAX · PAYS ×2', col:'#ffb03a', ask:{kind:'maxCrates',n:12}, birds:[.6], ramps:[],
               mix:{standard:.42,balloon:.16,icecream:.16,fragile:.14,explosive:.12} },
  fireworks: { name:'FIREWORK QUAY', hint:'3 TNT INTACT · PAYS ×2', col:'#ff8fc0', ask:{kind:'tnt',n:3}, birds:[.35,.7], ramps:[],
               mix:{standard:.44,balloon:.08,icecream:.22,fragile:.06,explosive:.20} },
  bank:      { name:'BANK RUN', hint:'KEEP SAFES LOW', col:'#ffd447', ask:{kind:'crates'}, birds:[], ramps:[[70,70,4],[190,70,-4]],
               mix:{standard:.50,balloon:.10,icecream:.12,fragile:.10,safe:.18} },
  ice:       { name:'ICE CREAM RUSH', hint:'DELIVER 5 ICE CREAM', col:'#9fe8ff', ask:{kind:'icecream',n:5}, birds:[.4,.6,.8], ramps:[],
               mix:{standard:.50,balloon:.12,icecream:.38} },
};
const LEVEL_ORDER = ['bridge','fireworks','bank','ice'];
function levelAt(stop) // id string | null: stop>=4 && (stop-4)%3===0 ? LEVEL_ORDER[((stop-4)/3)%4] : null
const PORTRAITS = { 'ANA':['postwoman','#80c4ff'], ... }     // the 12 rows of ART.md §4
```

### What render3d reads (`SIM` is `G`)

| Name | Shape and meaning |
|---|---|
| `SIM.route.level` | `'bridge'│'fireworks'│'bank'│'ice'│null`. Set only in `newLeg`; all level code tests this, never `levelAt(stop)` |
| `SIM.route.request` | `{kind,n}`; on the bridge `n` is 12 (deck height: `SIM.stack.length > n`) |
| `SIM.route.bridge` | `null`, or `{t,n}` from the contact moment: `t` = `SIM.t`, `n` = crates knocked so far (0 = just fits). Reset in `newLeg` |
| `SIM.stack[i].airlift` | boolean; true = safe at index ≥8 touching a balloon |
| `SIM.debris[]` | knocked crates: `kind:'lost', tossed:true, bridged:true, vx:-260, vy:120`, plus the usual type/state fields |

- Bridge timing: the deck's left face reaches `topX−30` at `route.phase==='brake' && route.t===0.25`. The sim strikes at that moment.
- Sim owns (B must not duplicate): removing crates, `BONK!`/`JUST FITS!`, shake, dust. Render owns: deck motion, `DISP.STarget` hold, keeping the bridge alive into the next leg (where `level` is already null) until off screen.
- State band (ART §1) is computed in `syncStack` from index and `airlift`; stack only, not debris.

### render3d to HUD

`R3D.portrait(id)` returns a 128×128 `HTMLCanvasElement` (transparent background, the same object each call) or `null` (not loaded, load failed, no WebGL, unknown id). Never throws. game.js draws frame, background and clip, and guards `R3D.ok && R3D.portrait` (the test stub has no such method).

### `api.state()` additions (l.3542)

`route.level`, `route.bridge` (copy or null), `route.portraitId` (`PORTRAITS[customer][0]`), `stack[i].airlift`.

## 2. Task A: game.js

1. **Types and table** (l.117): above. Add `CRATE2D.safe` and the safe drawing in `drawParcelBody` (l.307, 320; ART §1). `TEACH.safe={txt:'SAFES: KEEP THEM LOW!',col:'#ffd447'}` (l.146). *Done:* NEXT draws a safe; `typeWeight('safe')===0` at every stop.
2. **`pickType`** (l.288): if `G.route?.level`, one `Math.random()` over its `mix` (ignores tier locks and `bombPerStop`); else unchanged. Leave `typeWeight` alone.
3. **`newLeg`** (l.1594). Keep `was=r.level`; after `r.stop++` set `r.level=levelAt(r.stop)`, `r.bridge=null`. On a level:
   - `r.prof` = `level.ramps` as `{a,b,g}` (degrees to radians), `[]` if none or `G.noSlopes`. Do not call or change `makeProfile`. Leg length is then timed as today.
   - `r.birds`: `level.birds.map(f=>({t:f*legRideTime(r.legLen,0),perch:false}))`, `[]` if `G.noHoles`; drop holes within 0.8 s of one. Do not change `planBirds`.
   - `r.request`: copy of `level.ask`; for bank `{kind:'crates',n:cratesAsk()}`. Factor `cratesAsk()` out of `makeRequest` (l.1373-1377), carry rules included. **Do not put the override inside `makeRequest`** (tests call it at stop 4+).
   - If `r.level||was`: re-draw `G.parcel`, `G.hold`, `G.preview` (those non-null) with `nextParcel()`. No re-draw otherwise (keeps seeded runs unchanged before stop 4).
4. **Asks** (l.1353-1420): `reqBonus` 2 for `maxCrates`, `tnt`. `freeToss` true for every type when the ask is `maxCrates`. `requestStatus`: `maxCrates` have=length, `none:true`, met `have<=n`; `tnt` have=explosives not cracked (defused and soaked count). `requestLabel`: `12 CRATES MAX`, `3 TNT INTACT`. `requestText`: ART §4 wide/narrow texts, **level asks only**; on the bridge over 12 show `✗ 14` (never "failed").
5. **Bridge** (`updateRoute` l.1750, brake branch): from `r.t>=0.25`, set `r.bridge={t:G.t,n:0}`; then pop the top crate with `G.stack.pop()` every `min(0.07, 0.7/excess)` s into `G.debris` (shape above), `r.bridge.n++`, `syncSynergy()`. Keep the brake open while `G.stack.length>n` (also catches a crate landing late). Popup, shake, dust per ART §2.
   - Never call `detachTop`, `failDelivery` or `blastTop`; never touch `towerBadge`, `perfRun`, `combo`, `omega`; never set `bomb`. `arrive` (l.1664) has already put out a lit fuse.
   - *Done:* 16 crates give 12 at the choice, no lost/cracked count, no blast even with TNT on top.
6. **Safe balance** (`stepBalance`, at the very end, after detach checks, l.2241-2308): only if `phase==='ride'`, `n=G.stack.length`. For each safe: index <8 adds −0.2; index ≥8 adds +0.35, or sets `airlift=true` and adds 0 if a neighbour is a balloon (else `airlift=false`). Clamp f to ±0.6; `G.omega += (1.5+min(n,10)*.07+INSTAB.torque*instability(n))*f*sin(G.angle)*h`. No balloon reduction on this term.
7. **Combos.**
   - Padded, `crackCrate` (l.699): fragile in the stack with a balloon directly above or below returns false. Popup once per crate.
   - Bunker, `blastTop` (l.2063): stop before removing a safe (`lost` not counted; the prototype over-counts). If `lost===0`, `groundBlast` shows `BUNKER!`, not `BOOM! -0`. `burnout` still destroys the TNT itself.
   - Airlift and Bunker popups: ART §5, once per pair.
8. **Safe cues:** `attach` (l.1848): first safe per run landing at index ≥8 says `TOO HIGH! IT DRAGS`. `drawRoute` (l.3041): line and washes at `yF(8)` while held or NEXT crate is a safe (ART §1).
9. **Name card** (ART §3): when `r.level && r.t>=0.6 && !G.feed` in ride, once per leg: `showFeed('★ '+name)` and `showHint(hint)` with `G.hint.card=true`. `hintFree` (l.184) false while a card is up (`teachTypes`/`birdHint` already wait on `G.hint`). Add `★` to `feedLoud` (l.3171). `syncSR` says the name and hint.
10. **Portrait HUD:** `hudLayout(vw,textW,reqTextW,withPortrait)` (l.2623) per ART §4; without the 4th argument, today's result exactly. Returns `portrait`. Draw in `drawHUD` (l.2832-2895), name-truncation loop included.
11. **CONTINUE** (`continueSub` l.2992): if `levelAt(stop+1)==='bridge'`, end with `· LOW BRIDGE: 12 MAX` instead of `· NEW REQ` (the previewed value counts crates the bridge will take).
12. **state()** additions.

## 3. Task B: render3d.js

1. `PDIM.safe` (l.419) and safe dressing in `buildParcel` (l.696) per ART §1; check `crateVGeo`, debris, drone carry, halo (l.2385). *Done:* `buildParcel('safe')` works in `render3d-harness`.
2. State band and chevrons in `syncStack` (l.2656).
3. Landmarks in `buildWorld` (l.1082); show by `SIM.route.level`, tolerating `SIM.route` undefined (harness `skyline()`). Call `ppScan` coverage as for other `cityG` parts so they bend with the road.
4. Stop bridge (ART §2), placed from `legLeft` like `syncCheckpoint` (l.2466), with the `DISP.STarget` hold in `updateDisp` (l.324). Add it to `slopeG` or the roots `ppScan` walks so it sits right on slopes. *Done:* 12, 13, 16, 20, 30 crates at 390×844; a restart or failed delivery mid-hold releases it.
5. Portraits in the `loadPedestrians` callback (l.1068-1080), **before** `makePed` (it rewrites head tracks): pose per ART §4 in a separate scene with its own unpatched material (shared ones are bent by `ppPatch`), render to a render target, `readRenderTargetPixels`, flip Y, copy into a canvas. Then stop and uncache the clip, remove from the portrait scene, and check the walker looks as before. No `SkeletonUtils` is vendored.
6. r152 writes render targets in linear colour: convert to sRGB and compare with `customers.png`. Restore render target, clear colour/alpha and shadow flags.
7. Export `portrait` (l.3645). A failure must leave the crowd loading (try/catch).

## 4. Task C: QA, `tests/levels.test.cjs`

Add to harness `EXPORTS`: `LEVELS, levelAt, hintFree, blastTop, burnout, pickType, PORTRAITS`. Set up a level with `route.stop=N-1; newLeg()`.

| # | Case | Expected |
|---|---|---|
| 1 | `levelAt` 1,2,3,5,6 / 4,7,10,13,16,19 | null / bridge, fireworks, bank, ice, bridge, fireworks |
| 2 | 20000 `pickType` per level | each share ±0.02; no type outside the mix |
| 3 | Random stops 1-30 | never `safe` |
| 4 | Leave bank (deliver, carry, fail) and leave/enter levels, 50 seeds | parcel/hold/preview never `safe` outside bank, never `explosive` on ice |
| 5 | Player with `delivered=0` at stop 4, then 5 | TNT drawn at 4; `typeWeight('explosive')===0` at 5 |
| 6 | Legs at 4,7,10,13 | birds 1,2,0,3 (no perch), none within .8 s of a hole; `prof` empty except bank `[70,140,+4°]`, `[190,260,−4°]` |
| 7 | `reqBonus` maxCrates, tnt, icecream, crates | 2, 2, 1.5, 1.5 |
| 8 | Bridge, 16 standard delivered | 12 left, `bridge.n` 4, total 408, `towerBadge.lost` 0, rep 3 |
| 9 | Bridge, 12 / 10 standard | `n` 0; 408 / 300 |
| 10 | Bridge, knocked TNT and lit fuse on top | no `bomb`, no BOOM, delivery succeeds |
| 11 | Bridge, carried 20 crates; late falling crate after contact | 12; still 12 |
| 12 | Bridge, toss with 0 tosses left | accepted, `refuseLeft` unchanged |
| 13 | Quay: std + 3 TNT | total 320; one cracked: 135, not met; defused/soaked count |
| 14 | Ice: std + 5 ice cream | total 140; a failed goal is not a failed delivery |
| 15 | Bank ask: lastTower 20; 0; carrying 20 with lastTower 10 | 25; 10; 32 |
| 16 | One `stepBalance(1/120)`, 10 crates, angle .1, safe vs standard at index 9 / index 0 | ω differs by +0.000837 / −0.000478 (±1e-5); two high safes clamp to .6; no effect in brake |
| 17 | Airlift: balloon next to high safe | ω as standard, `airlift` true; false once balloon leaves; low safe still steadies |
| 18 | Bunker: blast into a safe; safe on top; burnout above safe | stops at safe; 0 lost + `BUNKER!`; only TNT lost |
| 19 | Padded: balloon below / above / none | `crackCrate` false / false / true |
| 20 | Card at 0.6 s | feed and hint shown; `hintFree()` false; not before; once |
| 21 | `hudLayout` with portrait at 320, 360, 390, long and short texts | portrait 46/54/54; no overlap with sign, req, next, ring; `textMax>=116` |
| 22 | `drawHUD` without `R3D.portrait`, and returning null | no throw, no portrait space |
| 23 | `continueSub` at stop 3 / 4 | ends `LOW BRIDGE: 12 MAX` / `NEW REQ` |
| 24 | `state()` | the four additions, correct types |
| 25 | render3d harness | `buildParcel('safe')` shows `+25`; `PDIM.safe` matches `CRATE2D.safe` |

**Existing tests:** a throwaway copy with table, mix, legs, birds, asks, re-draw, free toss, padded and a crude bridge trim passed all of `tests/run.cjs`. So treat any failure there as a bug first (likely causes: override inside `makeRequest`/`planBirds`/`makeProfile`/`typeWeight`; `hudLayout` default changed; re-draw before stop 4).

Legitimate changes, only these:
- `harness.cjs` `bot` with `aware`: skip the toss when the ask is `maxCrates`, else it throws away every crate and fails (the bug `BRIEF.md` mentions).
- `balance-gate.cjs` (not in `run.cjs`): leave level legs out of the "blind met" rates (bridge is 100% met by design). Keep both thresholds; compare 30 seeds before and after. A 10-seed trial of the throwaway copy showed skill .95 aware/blind 0.977 (limit .98) and fragile 71% (limit 70%): report a real failure, do not relax.
- `loop8` type list: add `safe` (stronger, not weaker).

## 5. Task D: after merge (Tech Lead)

Help rows in `src/index.html` (keep `3 per stop` and `DELIVER`; the menu must still fit at 320 wide): every third stop from 4 is a level; safe `25`, low steadies, high drags; bunker, airlift, padded; bridge tosses free. Update `docs-brief.md`. Play stops 4-13 on a phone-size screen.

## 6. Risks and rulings

| Risk | Ruling |
|---|---|
| Bridge: prototype pops at `arrive`, so a late crate could make 13 and lose ×2 | Strike in the brake and hold it open: always ≤12, always ×2 |
| Bridge auto-meets the ask | Kept (tested): it also feeds HAPPY CUSTOMER and `requestsMet`. SKYSCRAPER cannot be earned there |
| Carried tower >12 into the bridge | Trimmed from the top; carried crates underneath survive; warned by CONTINUE text and chip |
| Carried tower already meets 3 TNT or 5 ice cream | Counts (as tested); carrying is the risk paid. Watch in playtests |
| Carried tower at Bank Run: prototype ignored it | Use today's carry formula (`BRIEF.md`: today's formula) |
| Safes outside Bank Run | Never drawn (re-draw at `newLeg`). Carried ones stay, with their physics |
| Failed players meet locked types on levels | Intended: levels need them; locks resume after. Carried ones stay. Lessons still fire |
| Failed delivery on a level | Today's rule: route moves on, the level is skipped until its next turn |
| Fireworks at stop 19+ / blasts from stop 11 take the tower | Unchanged. A safe now stops them |
| Evidence was measured at stop 7 with the rising minimum (bridge minimum 6) | Minimum stays 3; margins not re-measured. Run `strategy.cjs`-style check on the native build (the `.cjs` patches will not apply on top of it) |
| Re-draw changes NEXT at a level boundary | Accepted; happens at a stop or a failure |
| Portraits cost a frame at load | One-off, 12 small renders |

**Out of scope:** rising minimum, collapse rule, earlier bird, crown, hive, honey, swap, crosswind, blast-size changes.
