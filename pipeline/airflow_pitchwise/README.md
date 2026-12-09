# pitchWise pipeline

```
drawn plans with known truth ─► readers (outside Airflow) ─► result JSON ─► Airflow: load ─► check ─► store (Parquet) ─► report
                                Qwen: server/eval/sketch_eval.mjs
                                DINO + SAM: server/eval/segment_eval.mjs
```

Airflow runs no model and uses no GPU. After a new evaluation run, upload the new result files and trigger the DAG again.

## Run locally without Airflow
    .venv\Scripts\python pipeline\airflow_pitchwise\dags\pitchwise_lib.py server\eval pipeline\data\pitchwise\parquet

## Deploy on the server
1. JupyterLab: upload `pitchwise_upload.zip` (in `pipeline/data/pitchwise/`, not committed) into `/workspace`, then in a terminal:
   `cd /workspace && python -m zipfile -e pitchwise_upload.zip . && chmod -R a+rwX pitchWise/dags pitchWise/eval pitchWise/parquet`
   (the Airflow container runs as another user and must be able to write the Parquet files).
2. Portainer: Stacks > Add stack > Web editor, name `nada-pitchwise`, paste `docker-compose.yml`, Deploy. Port 8087.
3. First login: user `admin`; the password is in the container (see the top of `docker-compose.yml`).
4. In Airflow, unpause `pitchwise_eval` and trigger it.

Status 25 Nov 2026: files unpacked in `/workspace/pitchWise` on the server (checksum checked); the data step ran there in the JupyterLab container (48 rows, written to /tmp).
The DAG file and the compose file are only syntax-checked. The Airflow stack is not deployed yet.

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
