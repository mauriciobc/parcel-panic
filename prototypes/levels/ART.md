# Art and UI spec: "This build"

Companion to `BRIEF.md`. 3D sizes are world units, HUD sizes design px (`VW`/`VH`). Helpers are those in `src/render3d.js`: `piece box tube ball mat crateMat plane cachedTex decalMat batchParts`. No new assets.

## 1. Safe crate

Same `BOX_H`, lid, seam, tape, `+25` label, crack and frost layers as every crate.

| Part | 3D (`buildParcel`, type `safe`) |
|---|---|
| `PDIM.safe` | `value 25, w 60, d 34, front '#5d6b82', top '#93a3bd', side '#333e57'` |
| Corner caps | The 4 existing lid caps use `mat('#ffc93c')`, radius 3.4 (others: 2.4, `#3a2a1c`) |
| Body corners | 4 brass plates on the front: `box(7,7,1.2, mat('#ffc93c'))` at x ±(w/2−3.5), y top and bottom of body, z `k.front+0.6`. The label draws over its plate |
| Dial | Centre x `k.w/2−14`, y `k.bodyY`. Flat cylinders along z (`piece(cylGeo…)`, rotation.x PI/2): ring r 11 `#ffc93c`, face r 8 `#333e57`, hub r 2.8 `#fff3d6`. Two crossed `box(18,2.4,1.2,'#fff3d6')`. Protrudes 3.5 |
| Hinges | 2 `piece(cylGeo, mat('#c9880f'), 2.6,7,2.6)` on the left face, x −(w/2+1.5), y bodyY ±8. They break the box outline |
| No mark | No handling mark, sticker or band |

| 2D (`drawParcelBody`) | Value |
|---|---|
| `CRATE2D.safe` | `w 60, d 34`, same three colours |
| Plates | 7×7 `#ffc93c` in the 4 body-front corners, drawn before `label2D` |
| Dial | Centre `(x+W−14, y+lh+(H−lh)/2)`: ring r 10 `#ffc93c` with ink 1.6 stroke, face r 7 `#333e57`, cross 2px `#fff3d6`, hub r 2.5 |
| Hinges | 2 `#c9880f` 3×7 nubs on the left edge |

### Low = steady, high = drags

Lower levels are squashed on screen (at 12 crates the bottom 8 share about 60 units), so a safe alone cannot show its place. Use all of these:

| Cue | Spec |
|---|---|
| State band on each landed safe | `box(k.w+2, 5, k.d+2)` at `k.bandY`. Index 0–7: `#55edb0`, steady. Index 8+: `#ff6a5e`, opacity pulse 1 Hz (solid if motion off). Airlifted: `#7fe3ff` |
| High safe | Also two down chevrons on the band face, `#ffffff`, 8 wide, each two rotated `box(5,1.6,1)` |
| Route gauge | While NEXT or the held crate is a safe: line across the gauge at `yF(8)`, 2px `#55edb0`, green wash (alpha 0.25) below, red wash `rgba(255,106,94,0.25)` above |
| NEXT tile | No extra text |

## 2. Landmarks (one per level)

Built once in `buildWorld`, added to `cityG`, `visible` only on their level, `batchParts` each group, `castShadow` on. Bridge aside, all stand behind the road at **z −750**, 4 copies spaced 700 (`x = wrap(i*700 − d, 2800) − 800`), so one is nearly always in view. Depth keeps them behind tower, rider and drone. Hide `props`/`nearStrip` items on the far side within 90 of a copy.

| Level | Landmark | Size (w×h) | Parts and hex |
|---|---|---|---|
| Low Bridge | Height-limit sign (copies) plus the stop bridge below | 120×190 | Post `tube` r 5 `#516980`; board `box(120,56,10,'#ffd447')`; inner `box(108,44,1,'#142742')`; canvas decal "▼ MAX 12" `#ffd447`; 6 alternating `#1d1a16` blocks along the top |
| Firework Quay | Red and white lighthouse with 3 giant rockets | 150×300 | 5 stacked `cylGeo` bands r 34→22, h 46, `#e95443`/`#fff1bc`; lamp `ball` r 18 `mat('#ffe9a3','e')`; `coneGeo` roof `#a93736`; rockets: `cylGeo` r 8 h 60 `#45a8f0 #a65ee8 #ff8a2a` + `coneGeo` `#ffd23a`; water slab `box(300,3,60,'#3a9ec8')` at the base |
| Bank Run | Columned bank front | 260×240 | Steps 2 boxes `#c9bfa8`; 4 `cylGeo` columns r 14 h 130 `#f4ead2`; lintel `box(260,26,60,'#e8e0d0')`; pediment 4-sided cone (as the post-office hip) `#346282`; gold coin `cylGeo` r 30 `#ffc93c`, inner r 21 `#c9880f`, facing +z |
| Ice Cream Rush | Giant soft-serve on a kiosk | 130×310 | Kiosk `box(130,80,70,'#8bd7f7')`; 6 awning stripes `#ff6fae`/`#fbf7ee`; inverted `coneGeo` `#e39a4c` h 90; 3 `ball` r 44/34/23 `#fbf7ee #ff8fc0 #b9ecff`; cherry r 9 `#e0244a` |

### Stop bridge

The displayed tower stops growing at about 260 units, so 12 and 16 crates look the same height. A fixed-height bridge cannot mean "12". The **sign and chip carry the number; the bridge height is set from the displayed top at the stop.**

| Item | Spec |
|---|---|
| Deck | `box(64, 36, 640)` `#b85c45`, running across the road from z −616 to z +24 |
| Deck face (−x side and near end) | Hazard stripes (`zebraTexture` look), 14 tall on the lower edge, `#ffd23a`/`#1d1a16`; top rail `#d9c9a4` 6 tall |
| Pier | Far side only: `box(80, H, 50, '#9a4a3a')` at z −615, 3 mortar lines `#d9c9a4`. Nothing on the camera side |
| Underside y | `STACK_BASE + DISP.S − 25` if over 12; `STACK_BASE + DISP.S + 14` if 12 or fewer. Latch at `legLeft ≤ 25 m` |
| Approach | Deck's left face at `x = topX + 40 + legLeft*PPM`. It stays right of the drop corridor until arrival |
| Hit (over 12) | In the first 0.35 s of `brake`, ease left face to `topX − 30`. At first contact pop the excess crates top-down, 0.07 s apart, as debris with vx −260, vy +120, spin; `shake`, 12 brick-dust particles `#d9a080`, popup `BONK! -N` `#ff8a6a` 22 |
| Pass (12 or fewer) | Same motion, no contact; popup `JUST FITS!` `#55edb0` 20 |
| Hold | From the hit, hold `DISP.STarget = DISP.S − 25` (the underside) so the 12 survivors never grow into the deck. Release when the deck has scrolled past `topX − 200` on the next leg |
| Test | 13, 16 and 20 crates: the top crate visibly meets the deck; claw and carried crate stay above deck top |

## 3. Level name card

Reuse the two banner slots (`showFeed`, `showHint`): on the road under the rig, clear of the drop corridor. Fire 0.6 s after the leg starts (close-up gone), both 3.2 s, existing pop-in and fade. Feed 900 16px with a 2px colour border (add the level names to the `feedLoud` regex); hint 900 14px. Teaching hints queue until the card ends.

| Level | Feed | Hint | Colour |
|---|---|---|---|
| Low Bridge | `★ LOW BRIDGE` | `12 CRATES MAX · PAYS ×2` | `#ffb03a` |
| Firework Quay | `★ FIREWORK QUAY` | `3 TNT INTACT · PAYS ×2` | `#ff8fc0` |
| Bank Run | `★ BANK RUN` | `KEEP SAFES LOW` | `#ffd447` |
| Ice Cream Rush | `★ ICE CREAM RUSH` | `DELIVER 5 ICE CREAM` | `#9fe8ff` |

## 4. Customer portraits

| Name | `PED_CAST` id | Background |
|---|---|---|
| ANA | postwoman | `#80c4ff` |
| RUI | baker | `#80c4ff` |
| DONA LIA | granny | `#80c4ff` |
| SR. JOÃO | hipster | `#ffd447` |
| BIA | kid-balloon | `#ff9c68` |
| THEO | student | `#8fd17e` |
| NINA | gardener | `#8fd17e` |
| CAIO | office-worker | `#ffd447` |
| LOLA | cat-lady | `#ff9c68` |
| DUDA | jogger | `#ffd447` |
| TIO BETO | tourist | `#ff9c68` |
| MEL | sundress-girl | `#8fd17e` |

Render: once on load, 128×128 per id to an offscreen canvas. Head bone world position `p`; `PerspectiveCamera` fov 24 at `(p.x, p.y+0.18, p.z+2.0)` looking at `(p.x, p.y+0.13, p.z)`; model `rotation.y = PI − 0.38`. Use a clone in the first frame of its Idle/Walk clip, **not** the street instance (`makePed` turns its head track). Expose as `R3D.portrait(id)`.

Frame: rounded 10, background fill, image clipped, 2.5px `#142742` stroke, 1.5px `#ffd447` outer line.

### Placement in `hudLayout`

`hudLayout` returns a new `portrait` rect. Portrait left, sign and request left-aligned beside it, 2px gap, no overlap (so the loop4 rect test still applies).

| | VW ≥ 360 (at 390) | VW < 360 (at 320) |
|---|---|---|
| Size P | 54 (= sign 26 + 4 + request 24) | 46 |
| Portrait y | `SIGN_Y` | `SIGN_Y + 4` |
| Column | 12 … `ring.x − 6` = 310 | 12 … 240 |
| Max chip width | `column − P − 2` = 242 | 180 |
| Sign text max | chip − 64 = 178 | 116 |
| Request text max | chip − 62 = 180 | 118 |

```
chipW  = min(wanted, ring.x - 6 - SAFE_L - P - 2)     // sign and request each
groupW = P + 2 + max(signW, reqW)
gx     = clamp(vw/2 - groupW/2, SAFE_L, ring.x - 6 - groupW)
portrait.x = gx;  sign.x = req.x = gx + P + 2
```

- No portrait yet (or no WebGL): `P = 0`, gap 0, today's centred layout.
- Narrow sign text: drop the `#N ` prefix first, then use the existing name ellipsis.
- Narrow chip text: `ICE CREAM · 2/5`, `TNT · 1/3`, `MAX 12 · ✓ 9`. Wide: `5 ICE CREAM · 2/5`, `3 TNT INTACT · 1/3`, `12 CRATES MAX · ✓ 9`.
- The group spans `SIGN_Y` to `SIGN_Y + 54`: below the tilt meter, above the drone.

## 5. Popups

All use `popup()` at the pair that triggered, below the carried crate. Combos show once per new pair.

| Event | Text | Colour | Size |
|---|---|---|---|
| Blast stops at a safe | `BUNKER!` | `#c5d4f0` | 21 |
| Balloon frees a high safe | `AIRLIFT!` | `#7fe3ff` | 21 |
| Balloon saves a fragile | `PADDED!` | `#e3b7ff` | 19 |
| First safe, one-time lesson (`showHint`) | `SAFES: KEEP THEM LOW!` (21 chars) | `#ffd447` | 14 |
| First safe landing above 8 | `TOO HIGH! IT DRAGS` | `#ff8a6a` | 18 |

## Check before calling it done

- Screenshots at 390×844, 320-wide and desktop: each landmark, NEXT with a safe, a safe at places 2 and 10 in a 14-crate tower, sign with the longest name and request.
- Nothing new covers tower, rider or drone, except the bridge meeting the crates it knocks off.
