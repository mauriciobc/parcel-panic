# Parcel Panic

An endless delivery run with a tower to balance. Ride, drop parcels onto the trailer stack, and counter-lean before the top parcel tips off. Every parcel type changes the decision: fragile cracks, ice cream freezes same-type runs, balloons lift, explosives pay big until one falls. Potholes, hazard birds, perching birds and road ramps arrive from stop 3 onward.

**Play:** https://mauriciobc.github.io/parcel-panic/

## Controls

- **Tap / Space** — release the swinging parcel (early presses are buffered briefly)
- **Drag left/right** — lean and counterbalance (mouse drag, arrow keys); a quick short tap with finger jitter still drops
- **Swipe down / Down arrow** — toss the crate on the claw (3 per leg; free when the customer forbids that type)
- **P / Esc** — pause, help and settings
- **H** — help and settings · **M** — mute
- **Deliver / Continue** — Space or Enter delivers, Arrow Up continues; tapping during the count/close-up skips after 0.35 s
- **Settings** — shake %, flashes, camera motion, haptics, and master/music/SFX volume (persisted)

## Tech

- Canvas HUD + WebGL 3D scene (Three.js r152, vendored locally); no network calls
- Procedural art/audio plus the custom GLB rider and motorcycle in `src/assets/`
- Fixed 120 Hz balance simulation; shared terrain mapping in `src/terrain.js`
- Safe-area-aware HUD, landscape rotate prompt, pause/help overlay, ARIA live status
- Responsive scaling keeps the full 844-unit design floor visible on short and landscape viewports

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
