"""pitchWise: collect the results of the plan readers, check them, store them as Parquet.

load -> check -> store -> report. Trigger it by hand in the Airflow web UI. It runs no model and uses no GPU.
Input:  $PITCHWISE_HOME/eval/results.json and results_segment.json (made by server/eval/*.mjs)
Output: $PITCHWISE_HOME/parquet/run=<run>/reader_results.parquet and reader_summary.parquet
"""
import os
from datetime import datetime
from pathlib import Path

from airflow.decorators import dag, task

HOME = Path(os.environ.get("PITCHWISE_HOME", "/workspace/pitchWise"))


@dag(
    dag_id="pitchwise_eval",
    schedule=None,  # manual: it follows an evaluation run, not the clock
    start_date=datetime(2026, 11, 25),
    catchup=False,
    tags=["pitchwise", "evaluation", "parquet"],
    doc_md=__doc__,
)
def pitchwise_eval():
    # pandas is imported inside the tasks, so reading this file stays quick for the scheduler
    @task
    def load() -> int:
        from pitchwise_lib import read_results
        return len(read_results(HOME / "eval"))

    @task
    def check_table(rows: int) -> int:
        from pitchwise_lib import check, read_results
        problems = check(read_results(HOME / "eval"))
        if problems:
            raise ValueError("; ".join(problems))
        return rows

    @task
    def store(rows: int, ds_nodash: str = None, ts_nodash: str = None) -> dict:
        from pitchwise_lib import read_results, summarise, write_parquet
        df = read_results(HOME / "eval")
        if len(df) != rows:
            raise ValueError("the result files changed during the run: trigger it again")
        return write_parquet(df, summarise(df), HOME / "parquet", ts_nodash)

    @task
    def report(stored: dict) -> None:
        import pandas as pd
        print(stored)
        print(pd.read_parquet(Path(stored["folder"]) / "reader_summary.parquet").to_string(index=False))

    report(store(check_table(load())))


pitchwise_eval()
