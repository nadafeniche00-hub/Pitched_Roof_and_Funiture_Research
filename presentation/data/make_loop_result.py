"""The measured repair loop for the last slide, from the table the DAG stored.

    python pipeline/airflow_pitchwise/run_dag_locally.py pipeline/data/pitchwise/pitchwise_repair/pitchWise ; .venv\\Scripts\\python presentation\\data\\make_loop_result.py
"""
import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]


def table(folder):
    d = pd.read_parquet(sorted((ROOT / "pipeline/data/pitchwise" / folder).rglob("*.parquet"), key=lambda p: p.stat().st_mtime)[-1])
    return d[d["failed"].isna() | (d["failed"] == "")]


d = table("pitchwise_repair")
control = table("repair_without_qwen")  # the same requests with LLM_URL empty: the built-in search alone
rank = {"A": 3, "B": 2, "C": 1, "FAIL": 0}
out = {"plans": len(d), "better": int(d["changed"].sum()), "before": int(d["problems_before"].sum()), "after": int(d["problems_after"].sum()),
       "worse_grade": int((d["grade_after"].map(rank) < d["grade_before"].map(rank)).sum()), "score_down": int((d["score_after"] < d["score_before"]).sum())}
out["unavoidable"] = int(d["unavoidable"].sum())
out["without_qwen"] = {"better": int(control["changed"].sum()), "after": int(control["problems_after"].sum())}
(ROOT / "presentation/data/loop_result.json").write_text(json.dumps(out), encoding="utf-8")
print(out)
