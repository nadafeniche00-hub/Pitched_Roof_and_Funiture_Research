"""Run the DAG file pitchwise_self_repair.py itself, without Airflow: a small stand-in for the decorators carries out every task in order, mapped tasks one by one. It shows that the tasks fit together and
do their work; it does not show scheduling, retries or XCom. The engine has to run (node server/repairServer.mjs), Qwen and DINO are used when they can be reached.

    python run_dag_locally.py <PITCHWISE_HOME with repair/cases.json>
"""
import inspect
import os
import sys
import types
from pathlib import Path

HERE = Path(__file__).resolve().parent
TS, LOG = "local", []


class Task:
    def __init__(self, fn, task_id=None):
        self.fn, self.task_id = fn, task_id or fn.__name__

    def override(self, task_id=None, **_):
        return Task(self.fn, task_id)

    def _run(self, *a, **k):
        if "ts_nodash" in inspect.signature(self.fn).parameters:
            k["ts_nodash"] = TS
        LOG.append(self.task_id)
        return self.fn(*a, **k)

    def __call__(self, *a, **k):
        return self._run(*a, **k)

    def expand(self, **k):
        (name, values), = k.items()
        return [self._run(**{name: v}) for v in values]


def task(fn=None, **_):
    return Task(fn) if callable(fn) else (lambda f: Task(f))


def plain(fn=None, **_):
    return fn if callable(fn) else (lambda f: f)


if __name__ == "__main__":
    os.environ["PITCHWISE_HOME"] = sys.argv[1]
    fake = types.ModuleType("airflow")
    fake.decorators = types.ModuleType("airflow.decorators")
    fake.decorators.dag, fake.decorators.task, fake.decorators.task_group = plain, task, plain
    sys.modules.update({"airflow": fake, "airflow.decorators": fake.decorators})
    sys.path.insert(0, str(HERE / "dags"))
    source = (HERE / "dags" / "pitchwise_self_repair.py").read_text(encoding="utf-8")
    exec(compile(source, "pitchwise_self_repair.py", "exec"), {"__name__": "dag"})  # noqa: S102
    print(f"{len(LOG)} task runs:", {t: LOG.count(t) for t in dict.fromkeys(LOG)})
