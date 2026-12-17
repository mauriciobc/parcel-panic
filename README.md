# Parcel Panic

An endless delivery run with a tower to balance. Ride, drop parcels onto the trailer stack, and counter-lean before the top parcel tips off. Every parcel type changes the decision: fragile cracks, ice cream freezes same-type runs, balloons lift, explosives pay big until one falls.

**Play:** https://mauriciobc.github.io/parcel-panic/

## Controls

- **Tap / Space** — release the swinging parcel
- **Drag left/right** — lean and counterbalance (mouse drag, arrow keys)
- **Swipe down / Down arrow** — toss the crate on the claw (3 per run)
- **M** — mute

Portrait mobile first (390×844); works on desktop. Three.js is vendored locally; no network calls, no external assets.

## Tech

- Canvas HUD + WebGL 3D scene (Three.js r152, vendored)
- Procedural art/audio; single static page
- Verified with Playwright: rules, synergies, camera fit up to 60 stacked parcels, touch input

## Development

```sh
python3 -m http.server 8765 --bind 127.0.0.1
# open http://127.0.0.1:8765/src/
```

Tests/harnesses live in `shots/` (playwright).
