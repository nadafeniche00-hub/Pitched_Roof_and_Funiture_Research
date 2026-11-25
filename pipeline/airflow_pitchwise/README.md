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

Diagnostic for the second row: among all DINO detections down to score 0.10, choosing for each true room the best box with knowledge of the truth, only 8 of 60 rooms reach IoU 0.5.
This holds for this model size, this text prompt and these drawings. It says nothing about photos or facades.
