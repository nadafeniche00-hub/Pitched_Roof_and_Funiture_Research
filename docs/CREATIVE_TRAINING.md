# Creative space under the roof: Neufert dimensions in the checks, the data and the reward

The floor plan is the basis. What pitchWise adds is what happens **under the slope**: storage in the eaves and a mezzanine under the ridge that a person can really use.
This document says which dimensions come from Neufert, how they enter the training, and what was measured.

## 1. What comes from the book

*Architects' Data*, Ernst and Peter Neufert, 4th English edition, Wiley-Blackwell 2012. Only dimensions are used, each with page and figure, in our own words. No text, table or drawing of the
book is in the repository or in the training data. All numbers are in `shared/neufert.js`; the figures were looked at, because the text layer of the PDF misreads some of them.

| Question under the slope | Dimension | Page |
|---|---|---|
| Can I reach the cabinet? | up to 0.90 m high: sitting on the floor, 1.02 m at the head; up to 1.22 m: kneeling, 1.42 m; higher: standing, 1.93 m. The head is 0.46 m in front of the cabinet | 28 |
| Do clothes hang? | 1.60 m high over 0.60 m of depth; a second low row behind it: 1.00 m in all | 159 |
| Does a bed fit? | 0.90 x 2.00 m; 0.875 m above the mattress to sit up, 0.30 m to lie | 28, 158 |
| Does it block the dormer? | nothing above 0.90 m in front of it | 102 |
| What is the mezzanine good for? | crawling 0.75 m at its edges; under the ridge 1.00 m for storage, 1.07 m for sleeping, 1.45 m for work | 28 |
| How do I get up? | stair 21/21, alternating tread stair, steep stair (63°), loft ladder: each with its width, length and the height needed on arrival | 121, 122 |
| Is it safe? | guard rail 0.90 m from a drop of 1.0 m | 122 |

Our own limits, **not** from the book, stand apart in `PROJECT` (`shared/creativeNeufert.js`): deck 0.20 m thick, shortest cabinet 0.60 m, 0.65 m of floor before the first step, the mezzanine
centred on the ridge, and others. The state building code (LBO) can ask for more than Neufert, for guard rails and stairs above all: check it before building.

## 2. How it enters the training

```
LoD2 roofs + household wishes ──► engine solves (solveCreative) ──► tasks.jsonl, sft.jsonl, pairs.jsonl
                                                                        │
                              stage 1: imitate the engine's proposals ◄─┘
                                                │
                              stage 2 (GRPO): 4 proposals per roof ──► engine measures (rewardCreative) ──► push towards the better ones
```

- **Same code everywhere.** The app, the tests, the data and the reward all use `shared/creativeNeufert.js`. Python asks it through `server/training/reward_server.mjs`.
- **The reward** follows the floor plan paper (Lara et al. 2026, arXiv 2605.14117): an impossible proposal (through the roof, on the stair opening, overlapping) scores 0. Otherwise it is the average of five parts:
  usable storage volume, mezzanine area, the household's wishes, share of Neufert checks passed, and share of storage in the low zone.
- **The paper rewards connectivity and area.** Reach, headroom, dormers and ways up are the part this project adds.

| File | What |
|---|---|
| `shared/neufert.js` | the dimensions, with page and figure |
| `shared/creativeNeufert.js` | checker, solver, reward |
| `server/training/creative_task.mjs` | roofs, wishes, prompt, typical mistakes, questions on Neufert dimensions |
| `server/training/generate_creative.mjs` | writes the training data to `server/training/out/creative/` (git-ignored) |
| `server/training/train_creative.py` | the compact model: `sft`, `grpo`, `final` |
| `pipeline/notebooks/30_train_qwen_creative.ipynb` | **the notebook for the GX10**: runs everything below in order (run on Qwen on 16 and 17 Dec 2026) |
| `server/training/make_qwen_bundle.py` | packs scripts, engine and data for it: `pipeline/data/pitchwise/pitchwise_qwen.zip` (1 MB, git-ignored) |
| `server/training/finetune_qwen_lora.py --creative` | stage 1 for Qwen |
| `server/training/grpo_qwen_creative.py` | stage 2 for Qwen |
| `server/training/qwen_creative_eval.py` | measures a local Qwen, with or without the trained adapter |
| `server/training/lora.py` | the adapter, and the memory protection for the shared machine. Replaces `peft`: nothing to install |
| `server/training/qwen_selftest.py`, `qwen_lab.py` | 15 checks on a toy model; what the notebook's cells call |
| `server/training/creative_llm_check.mjs` | measures the team's Qwen with and without Neufert in the prompt |
| `server/training/creative_baseline.mjs` | the app's earlier rule, judged with Neufert |

```powershell
node server/training/generate_creative.mjs --n 96000 --workers 26 --sft 4000
.venv/Scripts/python.exe server/training/train_creative.py sft --epochs 20 --every 2
.venv/Scripts/python.exe server/training/train_creative.py grpo --reward neufert
.venv/Scripts/python.exe server/training/train_creative.py grpo --reward sizes
.venv/Scripts/python.exe server/training/train_creative.py final
```

## 3. Results (15 and 17 Dec 2026)

### The compact model, 9,495 held-out roofs, one answer per roof

5.07 million parameters, trained from zero on this laptop (RTX 5070, 8 GB). 76,977 roofs for stage 1, 40,000 other roofs for stage 2, 600 steps.

| | passes every rule | score | usable mezzanine where one is possible |
|---|---|---|---|
| the app's earlier rule | 7.2 % | 0.577 | 0 % (it never planned a way up) |
| stage 1, imitation | 94.2 % | 0.976 | 95.0 % |
| stage 2, only sizes rewarded | 93.0 % | 0.976 | 93.2 % |
| **stage 2, Neufert reward** | **97.5 %** | **0.986** | **98.5 %** |
| the same, best of 10 answers | 98.9 % | 0.994 | 99.6 % |

- Roof by roof, the Neufert reward fixed 373 roofs and broke 59: from 552 failing roofs to 238. This is not chance (McNemar z = 15).
- Rewarding only sizes made it worse: 664 failing roofs. More mezzanines reach into roof too low to crawl (316 roofs instead of 261), and more storage has no free floor in front (116 instead of 56). **The Neufert part of the reward is what helps.**
- The earlier rule put a cabinet higher than the window sill in front of a dormer on 76 % of the roofs.

### The team's Qwen as it comes, 60 of these roofs, one correction round

`qwen3.8-27b`, not fine-tuned, temperature 0.2. "Plain" has the geometry rules the project used before.

| | can be built | passes every rule | score | usable mezzanine, of 45 possible |
|---|---|---|---|---|
| plain prompt | 58 % | 15 % | 0.37 | 0 |
| with the Neufert dimensions | 80 % | 22 % | 0.56 | 5 |
| the compact model on the same roofs | 100 % | 100 % | 0.999 | 45 |

- The gain from Neufert in the prompt is +0.18 (better on 35 roofs, worse on 16, p = 0.003).
- 18 more of the 45 mezzanines with Neufert fail only on the plan size of the way up, 16 on height. These are the mistakes training has to remove.
- A first wording of the ladder rule was unclear and is replaced; the table is the second measurement. The first gave 0 usable mezzanines and 0.60.

### Qwen2.5-7B, trained by us on the GX10 (16 and 17 Dec 2026)

Qwen2.5-7B-Instruct with a LoRA adapter (161.5 M of 7,777 M weights trained). Stage 1: 6,382 examples, 798 steps, 4.5 h, loss 1.11 to 0.08.
Stage 2: 800 roofs stage 1 never saw, 4 answers each, the Neufert reward, 200 steps, 4.7 h; the adapter kept is step 100, the best on 64 check roofs (0.80 to 0.90).
Then, once, the final test: 200 roofs no model saw, one correction round, the same judge as above. Result in `pipeline/data/pitchwise/qwen_creative_result.zip` (648 MB, git-ignored),
numbers for the slides from `presentation/data/make_qwen_result.py`.

The 60 roofs the team's Qwen was asked about:

| | can be built | passes every rule | score | usable mezzanine, of 45 possible |
|---|---|---|---|---|
| the team's Qwen 27B with Neufert, not trained (above) | 80 % | 22 % | 0.56 | 5 |
| our Qwen 7B as downloaded | 0 % | 0 % | 0.00 | 0 |
| after stage 1, imitation | 93 % | 77 % | 0.85 | 36 |
| **after stage 2, Neufert reward** | **97 %** | **83 %** | **0.88** | **34** |
| the compact model | 100 % | 100 % | 0.999 | 45 |

All 200 test roofs: stage 1 92.5 % / 79.5 % / 0.86, stage 2 96 % / 84 % / 0.89, eaves storage 4.6 to 5.2 m3, usable mezzanine 83 % to 80 %. 4.1 s a roof.

- Stage 2 against stage 1, roof by roof: better on 100 roofs, worse on 52, the same on 48. The mean gain is +0.027, 95 % bootstrap range -0.009 to +0.062: **the gain is small and not proven**.
  Can be built: 11 roofs better, 4 worse; every rule: 16 better, 7 worse.
- The model as downloaded wrote no answer the engine could build (2 % on the val roofs before training): the format and the rules come from the training.
- Rectangular attics only: the irregular outlines of 16 Dec are not in this training.

## 4. How to read this

- **The engine's solver passes every rule by construction** and sets the targets. The compact model does not beat it. It shows that the reward teaches the rules, before the team's GPU is used for Qwen,
  which can also read a household's wishes in plain words.
- **Qwen 7B is fine-tuned now** (section 3). The paper dropped its 8B model for repeating itself and drawing broken shapes; our 7B did not: 89 % of its answers could be built after stage 1
  (the gate for stage 2 was 60 %). The compact model still scores higher on this one task; Qwen is the model that can also read a household's wishes in plain words.
- **Stage 2 needs roofs that stage 1 has not seen.** On its own training roofs the model already scored 0.994, and there was nothing left to learn.
- The roofs are drawn from measured roof statistics (LoD2, Detmold), not real attics one by one. Structure, fire safety and the stair's building permit are not checked.
- The mezzanine is checked against the floor plan only in the app (the way up stands in one room). The training roofs have no partitions.

## 5. Training Qwen on the GX10

1. Ask the team. The GPU memory is shared with the team's Qwen, and the training keeps the GPU busy for hours.
2. `.venv/Scripts/python.exe server/training/make_qwen_bundle.py`
3. In JupyterLab, upload `pipeline/data/pitchwise/pitchwise_qwen.zip` and `pipeline/notebooks/30_train_qwen_creative.ipynb` to `/workspace`.
4. Run the cells one after the other. The notebook says what each one does and what it loads.
5. Download `qwen_creative_result.zip` at the end and put it into `pipeline/data/pitchwise/`.

What it loads: Qwen2.5-7B-Instruct, 15.24 GB, Apache 2.0, one fixed version. If missing, Node.js (61 MB) and `accelerate` (0.4 MB), into a folder of the project and not into the lab.

How the others are protected: at most 26 GiB of GPU memory for the training; it does not start below 28 GiB free; it saves and stops when the machine has less than 4 GiB left. The inventory of 31 Oct
showed 33 GiB free.

**How long it took (16 and 17 Dec 2026):** stage 1 4.5 h (about 20 s a step, at most 18.2 GiB), stage 2 4.7 h (about 85 s a step, at most 21.5 GiB), the final tests (before, stage 1, stage 2, each on 200 roofs) about 1.1 h.
The machine never had less than 11 GiB free. Each stage starts with a pilot that measures it: ten steps for stage 1, three for stage 2.

Download the result through the JupyterLab file browser (right click, Download): the server refuses a direct `/files/...?download=1` link.

Tested: the whole notebook from the zip alone, on a random toy model (4 minutes), then on the real Qwen on the GX10 (ARM). **Not tested:** reading the adapter with other tools (it is saved in the `peft` format).
The learning rate of stage 2 (5e-6) is our choice for a 7B model; the paper used 1e-6 for 70B.

## 6. Grounding DINO, trained on our plan drawings (16 Dec 2026)

Grounding DINO knows photos. On our plan drawings it found 0 of 2,778 objects (120 plans), and took beds for doors. It is now trained on drawings the engine makes, with every label known.

| | |
|---|---|
| Training | 1,600 drawings, 2,000 steps, 12 minutes on the laptop (RTX 5070, at most 3.8 GB); 35.8 of 172.3 million weights, the picture and the text backbone stay as they are |
| 12 classes | bed, cabinet, desk, sofa, armchair, toilet, sink, shower, window, door, stairs, eaves storage |
| 120 unseen plans on roofs that are not in the training | **98.5 % of the objects found, 99.4 % of the boxes right** (other line styles: 98.3 % and 99.5 %) |
| Faults put into the drawing | a missing window: 112 of 119 seen; a missing bed: 113 of 113; storage drawn over a bed: only 5 of 113 |
| False alarms on the 120 plans | 3 (19 before it had to say everything twice) |

- **Weak point: pieces on top of each other.** The engine checks that itself, so nothing is lost in the loop, but DINO does not do it.
- **All drawings are our own.** Scans, hand sketches and other drawing styles are not tested.
- Again: `node server/training/plan_scenes.mjs`, then `server/training/train_dino_plans.py`, then `server/training/test_dino_eyes.py`. Its place in the loop: `pipeline/airflow_pitchwise/README.md`.
