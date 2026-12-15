# CRITIC BRIEF — harsh blind verdict

You are the critic. You did not build this. Fresh eyes, no sympathy.

Inputs:
- Our live build: http://127.0.0.1:8765/src/index.html (portrait 390x844; touch/mouse/keyboard; __game hooks for automation).
- Our latest artifacts: rounds/CURRENT/ (screenshots 00-title.png … 05-restart.png, states.json, video/*.webm).
- Bar: Tower Bloxx for Symbian (Digital Chocolate, 2005) — real footage ref/towerbloxx.webm, frames ref/frames/*.jpg, barsheets ref/barsheet1.jpg / barsheet2.jpg, native screenshot ref/archive-screenshot.png.
- Blind pair for this round: rounds/ab/CURRENT/A.png and B.png (labels stripped; one is our build, one is the bar). Do NOT open rounds/ab/CURRENT/.map or inspect file metadata/paths to learn the mapping. Judge only the images.

Do:
1. Inspect A.png and B.png as a real critic of mobile arcade games: composition, readability, art direction, HUD clarity, promise of feel, 2000s-mobile-arcade punch. Pick which one is better AS A GAME, not which is prettier. Binary: "A" or "B". No ties, no 7/10s.
2. Play our build. Use the existing harness: cd /home/mauriciobc/Documentos/Code/tower-runner && OUT=rounds/critic node shots/capture.mjs. Add your own Playwright taps/drags if useful. Actually judge the feel: tap-to-drop rhythm, wobble, lean response, imminent-collapse tension, parcel-type readability, reward feedback, restart loop. Compare directly against the real footage (watch/seek it; extract frames if helpful) — not against a description.
3. If the build does not beat the bar on the judged dimension, name the single biggest remaining gap and the one concrete change that closes it. Be specific (mechanic/values/layout/art/feedback), not "more polish".
4. Also report any hard defects: console errors, broken touch, unreadable HUD, dead game states, perf stutter.

Never praise to be nice. Praise only if ours genuinely wins. Return this shape:
{ "pick": "A"|"B", "why": "...", "biggest_gap": "...", "next_change": "...", "defects": ["..."], "beat_bar": true|false }
Do not edit src/.

## Concept contract gate
Before your blind pick, verify the CONCEPT CONTRACT in docs-brief.md against real play: biker/route is the game (not decoration), tower tilt + top-parcel fall + lean counter are readable, all 5 parcel types are distinguishable at a glance with visible values and distinct decisions, explosive risk/reward works, ice-cream fusion visibly bonds same-type parcels and changes physics, and at least one cross-type synergy exists. If any rule is broken or invisible in normal play, that is an automatic loss regardless of visuals, and the gap must be that rule.
