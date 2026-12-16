# pitchWise pipeline

Two DAGs in one Airflow: `pitchwise_self_repair` (plans that repair themselves) and `pitchwise_eval` (how well the readers read plans).

## The self-repair DAG

```
cases ─► make_plan ─► [ dino_look ─► qwen_propose ─► engine_apply ] x 3 ─► last_look ─► close ─► check ─► store (Parquet) ─► report
```

One mapped task per request. Nobody decides anything in between:

| Step | Who | What |
|---|---|---|
| `dino_look` | Grounding DINO, trained on our plan drawings (`plan_look_service.py`, port 5003) | what does the drawing show? No bed, no window, two pieces on each other. It looks twice, and only what it says twice counts |
| `qwen_propose` | Qwen on the team server | reads the problems and the results of the last round, proposes up to 5 changes |
| `engine_apply` | pitchWise engine (`server/repairServer.mjs`, port 5004) | carries them out, measures, keeps the best one only if the plan got better. If no idea of Qwen works, the built-in search looks on |

It ends when nothing is left to repair, after two rounds without a better plan, or after 3 rounds (`REPAIR_ROUNDS`). `check` stops the run if a plan ended with a worse grade.
Without DINO or without Qwen the DAG still runs, and the report says who was missing. An alarm of DINO that the plan itself disproves goes into the notes and steers nothing.
The app runs the same loop (`server/selfRepair.js`); the DAG is for many requests at once and for the record.

### Run it here without Airflow
Airflow does not run on Windows. `run_dag_locally.py` runs the same DAG file with stand-ins for Airflow's decorators:
```powershell
.venv\Scripts\python -m uvicorn plan_look_service:app --port 5003 --app-dir pipeline/services
node server/repairServer.mjs 5004
node pipeline/airflow_pitchwise/make_repair_bundle.mjs
.venv\Scripts\python pipeline\airflow_pitchwise\run_dag_locally.py pipeline\data\pitchwise\pitchwise_repair\pitchWise
```
(`LLM_URL`, `LLM_API_KEY` and `LLM_MODEL` in the environment, as in `server/.env`.)

### Results, 16 Dec 2026
The 16 requests of `repair/cases.json` (4 roofs, 4 households), run once each with the DAG's code on the laptop:

| | plans made better | problems, before > after | a grade got worse |
|---|---|---|---|
| Qwen, engine, DINO | **7 of 16** | **33 > 26** | 0 |
| the same without Qwen (built-in search) | 6 of 16 | 33 > 29 | 0 |

- 9 of the 26 problems left cannot be solved by any layout, for example a new window where the stair takes the gable window that is there.
- Qwen makes the difference where rooms are far too small: the office on the generous roof goes from 83 to 89 points with it and stays at 83 without.
- Qwen answers differently each time. An earlier run, before the rule about disproved alarms, brought 9 of 16 plans and 34 > 26.
- Most plans were good already: scores rise by 1 to 6 points, and only one plan reaches a better grade (C to B).

### Put it on the server (by the person who looks after the stack)
1. JupyterLab: upload `pipeline/data/pitchwise/pitchwise_repair.zip` (66.5 MB, made by `make_repair_bundle.mjs`, not committed) into `/workspace`, then in a terminal:
   `cd /workspace && python -m zipfile -e pitchwise_repair.zip . && chmod -R a+rwX pitchWise/dags pitchWise/engine pitchWise/look pitchWise/repair`
2. Portainer: Stacks > `nada-pitchwise` > Editor, paste the new `docker-compose.yml`. Under "Environment variables" add `LLM_URL`, `LLM_API_KEY`, `LLM_MODEL`. Update the stack.
   It now has a second container, `nada-pitchwise-engine` (plain Node, files read-only, no port to the outside). It loads the image `node:22-slim`.
3. DINO needs a GPU and Python with `torch`, `transformers`, `fastapi`, `uvicorn` and the base model Grounding DINO tiny. Start it from `/workspace/pitchWise/look` as above (`--host 0.0.0.0`) and set `LOOK_URL` to an address
   the Airflow container can reach. Which one that is depends on the lab's network: **not checked**. Until then the DAG runs without DINO.
4. In Airflow unpause `pitchwise_self_repair` and trigger it.

**Not tested:** the DAG inside a real Airflow, the engine container, and DINO on the server. Tested here: the DAG file with stand-ins, all steps, the engine, DINO on the laptop, Qwen on the team server.

## The evaluation DAG

```
drawn plans with known truth ─► readers (outside Airflow) ─► result JSON ─► Airflow: load ─► check ─► store (Parquet) ─► report
                                Qwen: server/eval/sketch_eval.mjs
                                DINO + SAM: server/eval/segment_eval.mjs
```

Airflow runs no model and uses no GPU. After a new evaluation run, upload the new result files and trigger the DAG again.

## Run locally without Airflow
    .venv\Scripts\python pipeline\airflow_pitchwise\dags\pitchwise_lib.py server\eval pipeline\data\pitchwise\parquet

## Deploy the evaluation DAG on the server
1. JupyterLab: upload `pitchwise_upload.zip` (in `pipeline/data/pitchwise/`, not committed) into `/workspace`, then in a terminal:
   `cd /workspace && python -m zipfile -e pitchwise_upload.zip . && chmod -R a+rwX pitchWise/dags pitchWise/eval pitchWise/parquet`
   (the Airflow container runs as another user and must be able to write the Parquet files).
2. Portainer: Stacks > Add stack > Web editor, name `nada-pitchwise`, paste `docker-compose.yml`, Deploy. Port 8087.
3. First login: user `admin`; the password is in the container (see the top of `docker-compose.yml`).
4. In Airflow, unpause `pitchwise_eval` and trigger it.

Status: files unpacked in `/workspace/pitchWise` on the server on 25 Nov 2026 (checksum checked); the stack `nada-pitchwise` was deployed on 9 Dec 2026, port 8087, with this DAG only.

## Reader comparison, 12 drawn plans (clean synthetic drawings: a best case, not real sketches)
| Reader | Answered | Mean IoU on answered | Run on |
|---|---|---|---|
| Qwen `qwen3.8-27b` | 11 of 12 (one timeout) | 0.94 | team server, 3 Nov |
| Grounding DINO tiny + SAM 2.1 tiny, as the service uses them | 0 of 12 | none | laptop GPU, 25 Nov |
| Grounding DINO base + SAM ViT-base, same prompt and filter (`pipeline/services/segment_batch.py`) | 0 of 12 | none | GX10, 9 Dec |

| OpenCV walls and free regions, no model (`pipeline/services/plan_opencv.py`) | **12 of 12** | **0.989** (rooms found 12 of 12 right; types 0.32 by room size only, the labels are not read) | CPU, 3 ms a plan, 9 Dec |

OpenCV row: clean synthetic drawings with thick black walls, so a best case again; 9 of 12 pass the checker. Real scans and sketches are the open test.

Second row, 9 Dec: in all 12 plans the base detector returned 2 to 3 boxes, and after the filter one box was left: the whole outline, labelled with the merged prompt ("a bedroom a kitchen a bathroom", score 0.30 to 0.32). No single room was detected, so fewer than two rooms were found in every case. Bigger weights do not fix this prompt on line drawings; the 0.5 s per plan is not the problem.

Diagnostic for the second row: among all DINO detections down to score 0.10, choosing for each true room the best box with knowledge of the truth, only 8 of 60 rooms reach IoU 0.5.
This holds for this model size, this text prompt and these drawings. It says nothing about photos or facades.
