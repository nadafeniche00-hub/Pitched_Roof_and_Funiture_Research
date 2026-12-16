"""pitchWise repairs its own plans, with nobody in the loop.

make_plan -> [ dino_look -> qwen_propose -> engine_apply ] x rounds -> last look -> close -> check -> store -> report

Watcher and Grounding DINO say what is wrong, Qwen says what to change, the engine carries it out, measures and keeps only what is better. A DAG has no loops, so the rounds are laid out one after the
other; a case that is finished early passes through the remaining rounds untouched. Every request is its own mapped task, at most two at a time, because the model server is shared.

Input:  $PITCHWISE_HOME/repair/cases.json   [{"id", "text", "room"}]   (or "cases" in the run configuration)
Output: $PITCHWISE_HOME/repair/run=<run>/   one JSON per case, rows.json, repair_rows.parquet
Needs the engine container of this stack, LLM_URL / LLM_API_KEY / LLM_MODEL in the environment, and (optional) the DINO service at LOOK_URL.
"""
import os
from datetime import datetime, timedelta
from pathlib import Path

from airflow.decorators import dag, task, task_group

HOME = Path(os.environ.get("PITCHWISE_HOME", "/workspace/pitchWise"))
ROUNDS = int(os.environ.get("REPAIR_ROUNDS", "3"))
RETRY = {"retries": 2, "retry_delay": timedelta(seconds=30)}


@dag(
    dag_id="pitchwise_self_repair",
    schedule=None,  # by hand, or triggered by another DAG or the API
    start_date=datetime(2026, 12, 16),
    catchup=False,
    max_active_runs=1,
    default_args={"execution_timeout": timedelta(minutes=10)},
    tags=["pitchwise", "qwen", "grounding-dino", "self-repair"],
    doc_md=__doc__,
)
def pitchwise_self_repair():
    @task
    def cases(dag_run=None) -> list:
        from repair_lib import read
        given = (dag_run.conf or {}).get("cases") if dag_run else None
        return [{"k": k, "case": c} for k, c in enumerate(given or read(HOME / "repair" / "cases.json"))]

    @task(max_active_tis_per_dagrun=2, **RETRY)
    def make_plan(one: dict, ts_nodash: str = None) -> str:
        from repair_lib import make_plan as step
        return step(one["case"], HOME / "repair" / f"run={ts_nodash}", one["k"])

    @task(max_active_tis_per_dagrun=2, **RETRY)
    def dino_look(path: str) -> str:
        from repair_lib import dino_look as step
        return step(path)

    @task(max_active_tis_per_dagrun=1, **RETRY)  # one question at a time: the model server is shared
    def qwen_propose(path: str) -> str:
        from repair_lib import qwen_propose as step
        return step(path)

    @task(max_active_tis_per_dagrun=2, **RETRY)
    def engine_apply(path: str) -> str:
        from repair_lib import engine_apply as step
        return step(path)

    @task(**RETRY)
    def close(path: str) -> dict:
        from repair_lib import close as step
        return step(path)

    @task
    def check(rows) -> list:
        from repair_lib import check as step
        rows = list(rows)
        problems = step(rows)
        if problems:
            raise ValueError("; ".join(problems))
        return rows

    @task
    def store(rows: list, ts_nodash: str = None) -> str:
        import pandas as pd
        from repair_lib import write
        folder = HOME / "repair" / f"run={ts_nodash}"
        pd.DataFrame(rows).to_parquet(folder / "repair_rows.parquet", index=False)
        return write(folder / "rows.json", rows)

    @task
    def report(path: str) -> None:
        from repair_lib import read, table
        print(table(read(path)))

    paths = make_plan.expand(one=cases())
    for n in range(ROUNDS):
        @task_group(group_id=f"round_{n + 1}")
        def one_round(p):
            return engine_apply.expand(path=qwen_propose.expand(path=dino_look.expand(path=p)))

        paths = one_round(paths)
    report(store(check(close.expand(path=dino_look.override(task_id="last_look").expand(path=paths)))))


pitchwise_self_repair()
