# Parcel Panic

An endless delivery run with a tower to balance. Ride, drop parcels onto the trailer stack, and counter-lean before the top parcel tips off. A new player gets a short one-time lean lesson at stop 1. Parcel types unlock as you deliver or carry: standard and balloon first, then fragile and ice cream, then explosives. Every parcel type changes the decision: fragile cracks, ice cream freezes same-type runs, balloons lift, explosives pay big but light a fuse when they tip or a bird hits them (drop a crate on it to put it out). Potholes stay on the road as scenery (suspension bob only); hazard birds, perching birds and road ramps arrive from stop 3 onward and need your lean.

**Play:** https://mauriciobc.github.io/parcel-panic/

## Controls

- **Tap / Space** — release the swinging parcel. Aim for the green zone; a red cross means the crate would miss the current stack. The tower can still move during the fall.
- **Drag left/right / Arrow keys** — lean toward the tilt to steady the stack. Use the ramp and bird icons (arrows) to counter their push.
- **TOSS / Swipe down / Down arrow** — discard the held crate (3 per leg; free when the customer forbids that type). NEXT shows the next handout after either a drop or a toss.
- **P / Esc** — pause, help and settings. Losing focus or rotating a touch device to landscape also pauses the ride.
- **H** — help and settings · **M** — mute
- **Deliver / Continue** — Space or Enter delivers, Arrow Up continues; tapping during the count/close-up skips after 0.35 s
- **Settings** — shake %, flashes, camera motion, haptics, and master/music/SFX volume (persisted)

## Tech

- Canvas HUD + WebGL 3D scene (Three.js r152, vendored locally); no network calls
- Mobile haptics via vendored `web-haptics` 0.0.6 (MIT): Vibration API on Android, `<input type="checkbox" switch>` fallback on iOS Safari, silent no-op on desktop
- Procedural art/audio plus the custom GLB rider and motorcycle in `src/assets/`
- The 12 pedestrians and the rival's 3-person crew are characters from the [Box Folks Pack](https://3d-asset.com/packs/box-folks/), licensed for use in this game and not for redistribution. To change the cast, unzip the pack into `assets/pack/` (git-ignored), then edit and run `node tools/build-pedestrians.mjs`
- Fixed 120 Hz balance simulation; shared terrain mapping in `src/terrain.js`
- Safe-area-aware HUD, landscape rotate prompt, pause/help overlay, ARIA live status
- Responsive scaling keeps the full 844-unit design floor visible on short and landscape viewports
- Canvas fills the dynamic viewport (`dvw`/`dvh`) so mobile browser chrome never crops the HUD
- Fullscreen toggle when the Fullscreen API is available; hidden on browsers that cannot fullscreen a page

## Development

```sh
python3 -m http.server 8765 --bind 127.0.0.1
# open http://127.0.0.1:8765/src/
```

## Tests

```sh
node tests/run.cjs
```

The Node suite runs the rules, balance bots, synergy/badge/route logic, renderer art invariants and regression tests in a VM with stubbed DOM/WebGL. It does not exercise a real browser, WebGL shaders or audio output.

`shots/capture.mjs` is an optional Playwright capture harness (Playwright is not installed by the Node suite and must be installed separately); it drives the `__game` automation hooks and records screenshots/state for visual review.
