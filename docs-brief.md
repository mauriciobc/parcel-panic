# BRIEF — Parcel Panic (was Tower Run, working title)

Goal: a portrait mobile arcade game: endless runner + tower balancing. You are a delivery biker; parcels stack on the bike's rear rack and the stack must stay balanced. Tilt too far and parcels fall off the top. Parcel types carry values and special rules (explosive = big points but clears the stack if dropped; ice cream = fuses same-type parcels; etc.). Touch-first, one thumb, in the polished arcade idiom of flagship 2000s mobile games.

Benchmark: Tower Bloxx for Symbian (Digital Chocolate, 2005). Real build + footage at:
- /home/mauriciobc/Documentos/Code/tower-runner/ref/towerbloxx.webm (real gameplay, 6.5 min)
- /home/mauriciobc/Documentos/Code/tower-runner/ref/frames/*.jpg
- /home/mauriciobc/Documentos/Code/tower-runner/ref/barsheet1.jpg, barsheet2.jpg
- /home/mauriciobc/Documentos/Code/tower-runner/ref/towerbloxx.jar (build 1.3.10)

Deliverable v1: entry point `src/index.html`, self-contained (canvas 2D, WebAudio, no network, no external assets). Portrait, fills viewport (390x844 target), works in Chromium, touch + mouse + keyboard.

## Required systems
- Endless road with parallax, biker, swinging parcel crane/hand above the stack.
- Drop: tap / Space releases the swinging parcel. Landing offset shifts the stack.
- Balance: inverted-pendulum tilt with gravity torque, damping, road bumps. Drag horizontally (mouse/touch) to lean/counterbalance. Tilt beyond threshold detaches the top parcel; it falls and is lost. Lean control must feel responsive.
- Parcel types (at least 5): standard; explosive (high value, falling from the tower = wipes the stack, a failed delivery); ice cream (fuses/locks same-type parcels, reduces wobble); fragile (cracks more easily; a cracked crate stays on and is worth half); balloon (light, adds lift). Distinct look and behavior, readable at a glance. Values scale with speed/combo.
- Scoring + combo for centered drops, distance score, HUD (score, combo, speed, balance/tilt meter with safe zone, next parcel preview, stack count).
- Route of stops (loop 4): first leg 300 m, +50 m per stop, capped at about 60 s of riding at that stop's speed (owner, Dec 17); a sign shows stop, customer and metres left. On arrival the bike brakes, crates are counted bottom to top (cracked = half), delivery = sum x height multiplier (+10% per crate above 5, max +100%), added to the score. Tosses reset per leg and are blocked at the stop. Only perfect drops score on landing (value x2 x combo); good/poor landings show the crate's value and bank nothing. Measured in loop 6b: with combos up to x6, perfect landings still make about 70% of a bot's score and deliveries about 30%; whether deliveries should weigh more is an open question for the owner (it is why the "no X" bonus had to be x2.5). The count takes at most 3.5 s. The rival race restarts with each new tower. Difficulty (speed, explosive share) rises per stop, not with distance.
- Deliver or continue (loop 5): on arrival with 3+ crates two buttons offer DELIVER or CONTINUE for 3 s (no tap = deliver; taps in the first 0.25 s are ignored; Space/Enter deliver, Arrow Up continues). The buttons show the stake: DELIVER +points now, CONTINUE x1.5 -> +points for the same crates one stop later. Continue keeps the whole tower and moves to the next stop; only the crates on the tower at that moment get x1.5 for each stop they are carried past (crates stacked later are worth face value). At most 2 carries (x2.25), then CONTINUE shows MAX CARRY. A chip shows "N CARRIED xM" during a carried leg, and the delivery shows CARRY BONUS (what carrying added after height). Losing a carried tower is one failed delivery and the carry is lost. Crates are rounded one by one when counted.
- Customer requests (loop 6, retuned in 6b): each stop asks one thing, shown in a chip under the sign with live progress ("25+ CRATES · 19/25", then a check when met): N+ crates, N fragile intact, N ice cream intact, no balloons, no TNT, max 2 cracked crates. The numbers follow the player: from the last delivered uncarried tower (10 before the first; the tower being carried if it is taller), crates = that + 2 (10 to 40), fragile = 13% of it (2 to 6), ice cream = 20% of it (3 to 8; ice cream rarely cracks). Kinds unlock by stop (crates and fragile from 1, balloons and ice cream from 2, TNT from 3, cracks from 4) and never repeat back to back. A NO BALLOONS or NO TNT customer lets you toss that type for free (no toss spent; the chip says FREE TOSS) and pays x2.5 when met, because giving up those crates costs points and balance; any other request met at delivery is x1.5 on that delivery (after height and carry), with a REQUEST MET x2.5/x1.5 or REQUEST MISSED line. MAX 2 CRACKED shows a check and the cracks so far (✓ 1), or ✗ and the count once broken. The chip pops when a new request comes in. DELIVER's second line says REQ ✓ when its number includes the bonus; CONTINUE's says NEW REQ (its number leaves the next request out). A carried tower is judged by the request of the stop where it is delivered and never draws a limit it already breaks. NO TNT means no TNT crate at all, dud or defused. Carrying past a stop neither adds to nor breaks the streak. The game counts requests met and the current streak (a miss or a failed delivery resets it) for badges. Balance gate (tests/balance-gate.cjs, 30 seeds x 300 s, prints PASS/FAIL): a request-blind human bot, pooled over its three skill levels, meets no single kind more than 70% of the time (a skilled player meets more), and a request-aware bot scores at least 98% of a blind one at every skill (in practice it breaks even within noise; a skilled player gains nothing from a "no X" ask, a weaker one gains a little).
- Taller tower, less stable (loop 6b, owner Dec 17): up to 6 crates nothing changes; from there to 25 crates the pull toward the lean grows, the self-righting spring weakens, off-centre placement tips the tower more and road bumps hit harder (INSTAB in game.js). The brink plateau of the self-righting spring is never stiffer than the centre, and the placement tilt is capped at a quarter turn; at full height a top-4 slip of about 4 px is enough to need active leaning. A one-time hint, TALLER = WOBBLIER: WAIT, shows the first time a tower reaches 12 crates. Skill now sets the tower height (bots: about 17 crates at low skill, 26 mid, 33 high, against about 45 for all before), and a player who waits for the tower to settle before dropping stays safe with a slightly smaller tower.
- Failed delivery: tower collapses, an explosive wipes it, or fewer than 3 crates on arrival. Costs 1 of 3 reputation; the route moves to the next stop with a new tower. Third failure = game over + instant restart.
- Audio: WebAudio-synthesized engine/tap/land/perfect/fall/explosion/freeze/gameover + mute toggle. Haptics via navigator.vibrate when available.
- Juice: screen shake, particles (pooled), squash/stretch, clouds/birds/parallax, crisp chunky arcade art, readable palette, no text soup.
- Performance: stable 60fps, pooled objects, no per-frame allocation churn, responsive layout.
- Determinism/automation hooks on `window.__game`: `ready`, `start()`, `reset()`, `drop()`, `lean(-1..1)` (set lean input), `setTilt(rad)`, `spawn(type)`, `setSpeed(v)`, `state()` returning {running, score, combo, speed, angle, stack:[{type,value,offset}], parcel:{type,value}, fps, gameOver}. This is used by the critic harness; keep it working.
- Title/controls overlay that unlocks audio on first interaction; run starts cleanly via `__game.start()`.

## Aesthetic direction
Flagship 2000s mobile arcade: bold saturated sky, chunky rounded shapes, strong silhouettes, thick-but-clean outlines, cartoon biker + parcels, big readable HUD, satisfying wobble and imminent-collapse tension. Tower Bloxx's strengths to match: instant readability, one-input stacking rhythm, wobble you can feel, escalating risk, punchy feedback. Do not copy its art; build our own delivery-world identity.

## Acceptance (self-check before returning)
- Serves at http://127.0.0.1:8765/src/index.html and runs without console errors.
- Playwright harness: `node shots/capture.mjs` produces screenshots and a state log; game reaches gameplay, score changes, tilt reacts, parcels can fall.
- 390x844 portrait and 1280x800 desktop both look intentional; touch drag leans, tap drops.
- No external requests besides the local files.
--- updated bar note appended ---

## BAR UPDATE (user, run in progress)
Primary benchmark is now Tower Bloxx Deluxe (Xbox 360 XBLA, 2009; 3D reimagining of the same game), not the Symbian original:
- Store page: https://www.xbox.com/pt-PT/games/store/tower-bloxx-deluxe/bzm8cbg9h4xs
- Real footage + store screenshots: ref/deluxe/ (gameplay.webm, shots/)
- Symbian build/footage remains a secondary reference for the one-input stacking core.

Deluxe's bar qualities: 3D-presented depth and lighting, rich saturated city, big animated characters, weighty tower deformation, strong hit feedback and score pops, smooth camera motion, premium audio. Our 2D canvas build must match that level of production feel and perceived depth — perspective, parallax scale, dynamic shadows/light, layered motion — not flat web-toy rendering. Do not restart the build; push v1's presentation toward this bar.

## CONCEPT CONTRACT (user's original spec — non-negotiable)
The benchmark sets production quality only; this contract is the product. Every pass must keep it green:
1. Endless delivery ride: biker is the protagonist on a moving route with escalating speed and visible road life/events; not a static pedestal.
2. One-thumb balance core: the parcel tower tilts as an inverted pendulum; the top parcel visibly detaches when tilt passes the limit; lean input must counter it; imminent collapse must be readable before loss.
3. Every parcel type is visually distinct, shows its value, and changes a decision. Current set: standard 10, fragile 20 (cracks more easily: on landing past 50% of half width or past 65% of the fall angle; standard/ice cream/balloon crack on an edge landing past 85% or as the top crate past 90% of their fall angle; explosive only on an edge landing; a cracked crate stays on the tower and counts half at delivery; a crate cracks once; insulated never cracks), ice cream 15 (fuses same-type parcels into a frozen clump with changed physics), balloon 30 (lift: -10% gravity torque each; floats away instead of ruining the run), explosive 50 (big value; falling/dropped detonates and wipes the stack -> failed delivery; a crack from an edge landing makes it a dud that falls without exploding).
4. Risk/reward is real: explosive is the greed pick; ice cream is the stabilizer; fragile punishes lean; balloon changes balance strategy.
5. At least one cross-type synergy or emergent combo beyond the single-parcel rules.
6. Score/value feedback is legible: landing points, combo chain, perfect drops, and HUD values in the user's terms.

A revision that looks more premium but weakens or hides these rules is a regression, not progress. The concept-fidelity pass runs after the current spectacle pass; critics must check this contract before any verdict.

## Automation hook note (v3)
- `__game.lean(v)` now HOLDS the given lean steadily until `lean(0)` clears it (deterministic tests can keep a fixed lean for seconds). Real pointer/keyboard lean is unchanged: keyboard and drag win while active, then lean decays as before. Priority: keyboard > drag > held hook value > decay. While the hook holds (and no key/drag is active), the pendulum spring/damping is firmed ~1.8x/2x so the angle settles quickly and stays put — automation-only; player physics is untouched.
- v3 synergy rules on top of the contract: explosive adjacent to a frozen ice-cream clump is DEFUSED (keeps its 50, falls inert if it detaches, re-arms when the protecting clump is lost); fragile adjacent to a frozen clump is INSULATED (never cracks); an ice cream landing on a contiguous same-type run (up to 3) freezes the run + itself into one clump (FUSED/FROZEN +30). All visible via popups, frost dress, and `state()` stack flags `defused` / `insulated` / `cracked`.
