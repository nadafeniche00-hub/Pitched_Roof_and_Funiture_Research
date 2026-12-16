"""The steps of the pitchWise repair loop without Airflow, so they run and can be tested anywhere with plain Python (standard library only).

  engine  server/repairServer.mjs            ENGINE_URL  (default http://engine:5004)     carries out, measures, keeps only what is better
  Qwen    any OpenAI-compatible server       LLM_URL, LLM_API_KEY, LLM_MODEL              says what to change
  DINO    pipeline/services/plan_look_service.py   LOOK_URL (default http://127.0.0.1:5003)  looks at the drawing

Every step reads and writes one JSON file per case, so Airflow passes only its path. A step that cannot reach Qwen or DINO says so in the file; the loop then goes on with what is left.

By hand, one case after the other:  python repair_lib.py cases.json out_folder
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROUNDS = int(os.environ.get("REPAIR_ROUNDS", "3"))


def _url(name, default):
    return (os.environ.get(name) or default).rstrip("/")


def post(url, body, timeout=120, headers=None):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{url.rsplit('/', 1)[-1]} answered {e.code}: {e.read(300).decode('utf-8', 'replace')}") from None


def engine(step, body):
    return post(f"{_url('ENGINE_URL', 'http://engine:5004')}/{step}", body)


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write(path, data):
    tmp = Path(str(path) + ".tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    tmp.replace(path)
    return str(path)


def case_name(case, k):
    return re.sub(r"[^A-Za-z0-9_-]+", "_", str(case.get("id") or f"case{k + 1}"))[:60]


# ---- the steps of one case

def make_plan(case, folder, k=0):
    """Engine: the first plan for the request, checked by the watcher."""
    Path(folder).mkdir(parents=True, exist_ok=True)
    path = Path(folder) / f"{case_name(case, k)}.json"
    try:
        got = engine("start", {"text": case["text"], "room": case.get("room") or {}, "seed": case.get("seed", 1)})
        return write(path, {"case": case, "t0": time.time(), "notes": [], "looked": 0, **got})
    except RuntimeError as e:  # no layout fits this roof: a result too, not a broken run
        return write(path, {"case": case, "t0": time.time(), "notes": [str(e)], "looked": 0, "failed": str(e)})


def dino_look(path):
    """Grounding DINO: what does the drawing of the current plan show? Only a new drawing is looked at."""
    d = read(path)
    if d.get("failed") or d.get("over") or d.get("seen_scene") == json.dumps(d["scene"], sort_keys=True):
        return path
    try:
        seen = post(f"{_url('LOOK_URL', 'http://127.0.0.1:5003')}/look", {"scene": d["scene"]}, timeout=60)["problems"]
        d["looked"] += 1
    except (OSError, RuntimeError, KeyError) as e:
        seen = []
        d["notes"].append(f"DINO did not look: {e}")
    got = engine("seen", {"state": d["state"], "seen": seen})
    d["state"] = got["state"]
    d["notes"] += [f"DINO said '{q}', but the plan has it: look at the drawing" for q in got.get("doubts", [])]
    d["seen_scene"] = json.dumps(d["scene"], sort_keys=True)
    return write(path, d)


def qwen_propose(path, ask=None):
    """Qwen: which changes solve the problems? Writes its reply; no reply means the built-in search takes this round."""
    d = read(path)
    if d.get("failed") or d.get("over"):
        return path
    got = engine("question", {"state": d["state"], "rounds": ROUNDS})
    d["state"], d["reply"], d["why"] = got["state"], None, None
    if not got["messages"]:
        d["over"] = True
        return write(path, d)
    try:
        d["reply"] = (ask or ask_qwen)(got["messages"])
    except (OSError, RuntimeError, KeyError, IndexError) as e:
        d["why"] = f"the model did not answer ({type(e).__name__})"
        d["notes"].append(d["why"])
    return write(path, d)


def ask_qwen(messages):
    url, key, model = _url("LLM_URL", ""), os.environ.get("LLM_API_KEY", ""), os.environ.get("LLM_MODEL", "")
    if not (url and key and model):
        raise RuntimeError("LLM_URL, LLM_API_KEY or LLM_MODEL is not set")
    out = post(f"{url}/chat/completions", {"model": model, "messages": messages, "temperature": 0.3, "stream": False, "chat_template_kwargs": {"enable_thinking": False}}, timeout=90, headers={"Authorization": f"Bearer {key}"})
    return out["choices"][0]["message"]["content"]


def engine_apply(path):
    """Engine: carry out the tries, furnish, measure, keep the best one if it is better than the plan before."""
    d = read(path)
    if d.get("failed") or d.get("over"):
        return path
    d.update(engine("take", {"state": d["state"], "reply": d.pop("reply", None), "note": d.pop("why", None)}))
    return write(path, d)


def close(path):
    """One row per case: before, after, what was solved, what no layout can solve."""
    d = read(path)
    row = {"case": case_name(d["case"], 0), "request": d["case"]["text"], "failed": d.get("failed")}
    if not d.get("failed"):
        log = engine("close", {"state": d["state"]})
        d["log"] = log
        write(path, d)
        b, a = log["before"], log["after"]
        row.update(grade_before=b["grade"], grade_after=a["grade"], score_before=b["score"], score_after=a["score"], problems_before=len(b["problems"]) + len(b["seen"]), problems_after=len(a["problems"]) + len(a["seen"]),
                   left=len(log["left"]), unavoidable=len(log["unavoidable"]), changed=log["changed"], rounds=len(log["rounds"]), kept_qwen=sum(q.get("kept", False) and q.get("by") == "model" for r in log["rounds"] for q in r["report"]),
                   kept_search=sum(q.get("kept", False) and q.get("by") == "rules" for r in log["rounds"] for q in r["report"]), dino_looked=d["looked"], stopped=log["stopped"])
    row.update(notes="; ".join(sorted(set(d["notes"]))) or None, seconds=round(time.time() - d["t0"], 1))
    return row


def check(rows):
    """What must be true before the table is stored."""
    done = [r for r in rows if not r["failed"]]
    problems = []
    if not done:
        problems.append("no case got a plan")
    rank = {"A": 3, "B": 2, "C": 1, "FAIL": 0}
    worse = [r["case"] for r in done if rank[r["grade_after"]] < rank[r["grade_before"]]]
    if worse:
        problems.append(f"the loop made a plan worse: {', '.join(worse)}")
    return problems


def table(rows):
    done = [r for r in rows if not r["failed"]]
    lines = [f"{'case':<26}{'grade':>12}{'score':>11}{'problems':>10}{'rounds':>8}{'Qwen':>6}{'search':>8}{'DINO':>6}  stopped"]
    for r in rows:
        lines.append(f"{r['case'][:25]:<26}" + (f"{'no plan':>12}  {r['failed'][:70]}" if r["failed"] else f"{r['grade_before'] + ' > ' + r['grade_after']:>12}{str(r['score_before']) + ' > ' + str(r['score_after']):>11}{str(r['problems_before']) + ' > ' + str(r['problems_after']):>10}{r['rounds']:>8}{r['kept_qwen']:>6}{r['kept_search']:>8}{r['dino_looked']:>6}  {r['stopped']}"))
    if done:
        lines.append(f"{len(done)} plans, {sum(r['changed'] for r in done)} made better; problems {sum(r['problems_before'] for r in done)} > {sum(r['problems_after'] for r in done)}, of these {sum(r['unavoidable'] for r in done)} no layout can solve")
    return "\n".join(lines)


def run(cases, folder, ask=None):
    """The whole DAG in one process, case by case."""
    rows = []
    for k, case in enumerate(cases):
        p = make_plan(case, folder, k)
        for _ in range(ROUNDS):
            p = engine_apply(qwen_propose(dino_look(p), ask))
        rows.append(close(dino_look(p)))
    return rows


if __name__ == "__main__":
    result = run(read(sys.argv[1]), sys.argv[2])
    print(table(result))
    write(Path(sys.argv[2]) / "rows.json", result)
    bad = check(result)
    if bad:
        sys.exit("; ".join(bad))
