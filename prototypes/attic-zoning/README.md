# Attic zoning prototype

    node --test attic.test.mjs generate.test.mjs
    node generate.mjs 400 1          # data/*.jsonl (same seed, same data)
    python render_vision.py          # data/vision/: plan pictures + true boxes (needs Pillow)

| File | What it does |
|---|---|
| `attic.js`, `index.html` | Headroom bands and mezzanine pre-check, with a visual page |
| `layout.mjs` | Layout format and checks: brief, headroom, collisions, front clearance, walking access |
| `generate.mjs` | Synthetic attics, splits, random-search baseline |
| `render_vision.py` | Pictures and labels for testing vision models |

**Splits.** `train`, `val`, `test` are random. `test_shallow` holds every roof below 35 degrees, kept out of training.
Baseline layouts are in `data/baseline.jsonl`, separate from the attic files.

**Limits.** Symmetrical gables only; no dormers, windows, doors in knee walls, or mezzanine in the layouts. Stairs are
a rectangle with a landing. Furniture sizes and clearances are assumptions. A valid layout is not necessarily a good one.
Not a building code, fire or structural check. In the first run (400 attics, seed 1) the random baseline solved every
brief, so validity alone is too easy a measure to show that a model is better.

## Vision models with Qwen (design, not built or measured)

| Step | Who | Output |
|---|---|---|
| Read a drawn plan | Qwen (vision input) | room, stair, chimney as JSON |
| Find things in a photo | Grounding DINO (boxes from words), SAM 2.1 (masks) | beams, windows, chimney |
| Relative depth from a photo | Depth Anything V2 | a hint only, never a measurement |
| Dimensions and roof pitch | the user or a survey | trusted numbers |
| Propose layouts | Qwen | several different layouts |
| Accept or reject | `layout.mjs` | error codes sent back to Qwen for repair |
| Rank the survivors | Qwen on a rendered picture, then people | preference |
| Compare styles or spot near-duplicates | CLIP | similarity score |

Earlier result (see `pipeline/airflow_pitchwise/README.md`): on 12 clean drawn plans, `qwen3.8-27b` reached mean IoU
0.94 on the 11 it answered; Grounding DINO tiny + SAM 2.1 tiny matched 0 of 12. So DINO + SAM are planned here for
photos only, where they still have to be measured.

## Qwen layout loop (`loop.mjs`)

    node --env-file=../../server/.env loop.mjs --split val --limit 10 --repairs 3 --no-think --timeout 120

The model proposes, `layout.mjs` checks, the errors with measured numbers go back. Runs are saved in `data/runs/`
(not committed; `data/` can be rebuilt, saved model runs cannot).

First run, 26 Nov 2026: `qwen3.8-27b`, reasoning off, temperature 0.7, 10 `val` attics, one run each.

| Valid on first reply | Valid within 3 repairs | Random-search baseline |
|---|---|---|
| 0 of 10 | 5 of 10 | solved all of them |

Most reported errors were free zones: too little headroom (29) or blocked / outside the room (27); counts include
repeats across rounds. With reasoning on, the 2 attics tried got no answer within 180 s each. Ten attics and one run
are too few for a firm rate. The repairs were not compared with simply asking again.

## Design choices by the model, coordinates by code (`intent.mjs`)

    node --env-file=../../server/.env intent.mjs --split val --limit 44 --no-think
    node intent.mjs --random --limit 44 --seed 1      # control: random choices, same solver

For each item the model only says which side it stands against, where along it, and what it is near.
The code searches a position grid (with backtracking) and runs `layout.mjs`.

26 Nov 2026, all 44 `val` attics, one run each (`qwen3.8-27b`, reasoning off, temperature 0.7):

| Choices by | Valid on first plan | Wishes kept |
|---|---|---|
| Qwen | 44 of 44 | 262 of 304 (86 %) |
| Random, seed 1 / 2 / 3 | 44 of 44 each | 237/297 (80 %), 231/309 (75 %), 244/305 (80 %) |

**Validity comes from the solver:** random choices reach it too. Wish rates compare different sets of wishes, so they
are not a quality score. Qwen asked for knee drawers against a roof slope 22 of 23 times (random seeds: 7, 6, 6) and
for the low shelf 20 of 21 times (random: 10, 9, 5). Whether people prefer these layouts is not tested.
A layout can be valid while ignoring some wishes.

## 3D watcher (`watch.py`)

    python watch.py            # watches data/runs/ until Ctrl+C
    python watch.py --once     # one pass; exit code 1 if something fails
    python watch.py --obj      # also writes OBJ models to data/watch/
    python test_watch.py       # needs node

Separate Python geometry (roof planes, 3D boxes); standard library only. On 26 Nov 2026 it agreed with the JavaScript
geometry checks (pass or fail) on 1800 sampled layouts, 591 valid and 1209 invalid. It does not repeat the walking-access
test and does not read the Revit, IFC, Unreal or app 3D models. Its size table is a copy of the one in `layout.mjs`.
Object heights are assumptions. `loop.mjs` runs saved before this change lack the attic and are skipped.

## Blind rating (`rating.mjs`)

    node rating.mjs make --pairs 20 --seed 1    # data/rating/sheet.html + key.json (from the saved 44-attic runs)
    node rating.mjs score                       # after copying downloads into data/rating/responses/

Give raters only `sheet.html` (works offline), never `key.json` or `data/runs/`. Each pair shows Qwen's and the random
plan (seed 1) for one attic, placed by the same solver. Qwen is on side A in half of the pairs. Questions: which works
better, which is more original. The score counts each pair once, by the majority of its raters, with a two-sided sign
test; the two questions are not corrected for testing twice. 20 pairs only detect a large preference.
This compares Qwen's choices *plus the solver* with random choices plus the solver. Raters should not be told the
purpose in a way that lets them guess sources. `data/` is not committed: back up the runs, key and answers.
Ask your professor whether the study needs consent or ethics approval.
