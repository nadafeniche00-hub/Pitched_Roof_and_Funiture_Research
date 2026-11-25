"""The data steps of the pitchWise pipeline, without Airflow, so they run and can be tested anywhere with pandas and pyarrow.

Input: the result files of the plan readers (server/eval/results.json: the language model; results_segment.json: Grounding DINO + SAM 2.1).
The models do NOT run here: sketch_eval.mjs and segment_eval.mjs run them; this pipeline collects, checks and stores what they measured.
Output: one Parquet table per evaluation run (one row per reader and case) and a summary table.

By hand:  python pitchwise_lib.py <folder with the result files> <output folder>
"""
import json
import sys
from pathlib import Path

import pandas as pd

# file -> {key of a row that holds a score: name of the reader}
SOURCES = {
    "results.json": {"one": "qwen_one_shot", "loop": "qwen_with_checker"},
    "results_segment.json": {"raw": "dino_sam_labels_only", "app": "dino_sam_app_types"},
}
COLUMNS = ["reader", "model", "run_at", "case", "rooms_true", "answered", "iou", "room_count_right", "type_accuracy", "passes_checker", "seconds", "error"]


def read_results(folder: Path) -> pd.DataFrame:
    rows = []
    for name, readers in SOURCES.items():
        path = Path(folder) / name
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        summary = data["summary"]
        for key, reader in readers.items():
            for r in data["rows"]:
                score = r.get(key) or {}
                rows.append({
                    "reader": reader, "model": summary["model"], "run_at": summary["at"], "case": r["case"], "rooms_true": r["rooms"],
                    "answered": "error" not in r, "iou": score.get("iou"), "room_count_right": score.get("count"),
                    "type_accuracy": score.get("type"), "passes_checker": score.get("pass"),
                    "seconds": r["ms"] / 1000 if "ms" in r else None, "error": r.get("error"),
                })
    if not rows:
        raise FileNotFoundError(f"no result file in {folder}: expected one of {', '.join(SOURCES)}")
    df = pd.DataFrame(rows, columns=COLUMNS)
    for c in ("iou", "type_accuracy", "seconds"):
        df[c] = df[c].astype("float64")
    for c in ("room_count_right", "passes_checker"):
        df[c] = df[c].astype("boolean")
    df["error"] = df["error"].astype("string")
    return df


def check(df: pd.DataFrame) -> list[str]:
    """What must be true before the table is stored. Returns the problems; empty means fine."""
    problems = []
    if df.duplicated(["reader", "case"]).any():
        problems.append("a reader has the same case twice")
    if not df["iou"].dropna().between(0, 1).all():
        problems.append("an IoU is outside 0..1")
    if (df["answered"] & df["iou"].isna()).any():
        problems.append("an answered case has no IoU")
    cases = df.groupby("reader")["case"].apply(frozenset)
    if cases.nunique() > 1:
        problems.append("the readers were not run on the same cases: do not compare their means")
    return problems


def summarise(df: pd.DataFrame) -> pd.DataFrame:
    """Per reader. Two means on purpose: over the answered cases only, and with every unanswered case counted as 0."""
    out = []
    for reader, g in df.groupby("reader", sort=True):
        a = g[g["answered"]]
        out.append({
            "reader": reader, "cases": len(g), "answered": len(a),
            "mean_iou_answered": a["iou"].mean() if len(a) else None,
            "mean_iou_all": g["iou"].fillna(0).mean(),
            "room_count_right": int(a["room_count_right"].sum()),
            "mean_type_accuracy_answered": a["type_accuracy"].mean() if len(a) else None,
            "mean_seconds_answered": a["seconds"].mean() if len(a) else None,
        })
    return pd.DataFrame(out)


def write_parquet(df: pd.DataFrame, summary: pd.DataFrame, out: Path, run_id: str) -> dict:
    """One folder per pipeline run, so an earlier run is never overwritten by a later one."""
    folder = Path(out) / f"run={run_id}"
    folder.mkdir(parents=True, exist_ok=True)
    df.to_parquet(folder / "reader_results.parquet", index=False)
    summary.to_parquet(folder / "reader_summary.parquet", index=False)
    return {"folder": str(folder), "rows": len(df), "readers": len(summary)}


if __name__ == "__main__":
    table = read_results(Path(sys.argv[1]))
    found = check(table)
    if found:
        sys.exit("; ".join(found))
    result = summarise(table)
    print(result.to_string(index=False))
    print(write_parquet(table, result, Path(sys.argv[2]), "manual"))
