Improve the gameplay of Parcel Panic, a portrait mobile arcade delivery game in this repo.

The bar is Tower Bloxx Deluxe (Xbox 360 XBLA, 2009): real footage and store screenshots in /home/mauriciobc/Documentos/Code/tower-runner/ref/deluxe/ (gameplay.mkv, shots/, sheet.jpg), with the Symbian original at /home/mauriciobc/Documentos/Code/tower-runner/ref/towerbloxx.jar and frames/ as the one-input stacking reference. Watch the real thing and compare against it directly, not against a description of it. The measurable half is `node tests/run.cjs` staying green plus `improvement_plan.md`'s targets: a first scare within 60 s, a typical first run of 3-5 minutes, and 4 of 5 testers noticing danger without the meter.

Break this into the smallest pieces that can be improved and judged on their own - danger feel, survival curve, hit feedback, choices and rewards. For each piece, fan out a builder and a separate harsh critic with fresh context. The critic inspects the actual output, puts it next to the bar blind with the labels stripped, says which one is better, and names the single biggest remaining gap. Then it goes back to the builder.

The critic should be a harsh critic. Praise is not useful. If ours does not win, it keeps going.

Keep looping until the critic picks ours. Run the builders and critics as parallel subagents.

Keep a live progress page updating as the work evolves so I can watch it.
