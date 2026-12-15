# R4 BRIEF — TRUE 3D PRESENTATION OVERHAUL

User verdict on v2/v3-era visuals: "Graphics are still very far, specially the motorcycle (it doesn't feature a driver, and the packs are just there over the bike, that doesn't make sense) also, not 3D."

This is binding. R4 replaces the 2D canvas presentation with a real WebGL 3D scene while keeping the v3 gameplay/logic, rules, HUD, audio, touch and __game hooks.

## Stack
- Three.js r152 UMD vendored at src/vendor/three.min.js (local, no network). WebGL verified working headlessly in this environment with chromium flags: --enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader.
- Keep the existing simulation/state machine. Render the simulation in 3D: stack offsets/tilt/angles, parcel falls, camera, particles, environment.
- HUD/overlays stay DOM (or a 2D overlay canvas); do not regress readability.

## Visual direction (Deluxe bar)
Low-poly cartoon 3D, saturated, soft shadows, rim light, fog/atmosphere, real perspective and parallax. Camera: 3/4 side view of the bike + rig, looking slightly forward down the delivery route; dynamic zoom/shake with stack height and impacts. 390x844 portrait, 60fps target (quality scaling allowed).

## The motorcycle must be a real vehicle with a visible rider
- Model from 3D primitives: two torus/cylinder wheels with rims/spokes, frame tubes, fork, handlebars, seat, pegs, fender, headlight; suspension bob; wheels spin; subtle front-wheel steer.
- Rider: helmet, head, torso, arms reaching the bars, legs on pegs, backpack; visibly leaning/counterbalancing; must be clearly visible in frame at all times (not hidden behind cargo).
- Do NOT leave the stack perched on the bike rack. The biker TOWS A TWO-WHEEL CARGO TRAILER: chassis, hitch/coupling, flatbed, side rails, bungee straps, mudguards. Parcels sit physically on the trailer bed, strapped, with contact and weight; the trailer leans/tilts with the stack and the bike counter-leans. Trailer wheels touch the road; suspension compresses under tall stacks. The top parcel detaches and tumbles in 3D physics.
- Cargo parcels: rounded 3D boxes with the existing type identities/faces/value labels (canvas textures), varied sizes per type; stacked with slight yaw/offset variation; explosive fuse, ice-cream cone/frost, balloon, fragile markings readable in 3D.

## World
- 3D city: road with lane markings receding, sidewalks, layered buildings (lit windows, signs, water tanks), streetlights, traffic (cars/motors) and pedestrians, blimp/plane/birds; depth fog and sunlight. Biome escalation city -> cloud sea -> aurora/space with visible environment swaps (floating platforms, stars, planet, comets, space station) and the rival tower/race persistent and visible in all biomes.
- Rival: 3D parcel tower on a floating platform built by a crane with tenants; pass beats.
- Particles/score pops as 3D sprites or DOM overlay; keep the multiplier/reward punch.

## Non-negotiables
- All five parcel rules + R3 synergies (defused explosive, insulated fragile, broadened ice-cream freeze) stay intact and visible; concept contract green.
- __game API stays (state includes stack/type/value/frozen/defused flags); shots/capture.mjs must produce real gameplay screenshots and a state log.
- 0 console/page errors; touch tap=drop, drag=lean; keyboard/mouse; mute; restart.
- No network requests except local files.
- Keep the 2D implementation in git/snapshot for fallback; do not delete until 3D passes.

## Acceptance
- WebGL renders in headless chromium with the flags; capture shows the bike + visible rider + cargo trailer + strapped 3D parcel stack + 3D city; a tall-stack shot shows the bike/rider still readable and the rival visible.
- 60fps (or >=50 headless) at 390x844; no errors; all rules/synergy tests green; desktop still works.
