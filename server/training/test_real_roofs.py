"""The trained compact models on REAL roofs (tasks from real_roofs.mjs: 1,379 Detmold gable dwellings from LoD2), against the engine.

    node server/training/real_roofs.mjs
    .venv/Scripts/python.exe server/training/test_real_roofs.py            -> server/training/out/creative_real/results.json

Only answers are asked for (no training): a short run. Every model is judged by the Neufert checks (our yardstick) and by the reward of the RLVR paper (theirs),
on all roofs, on the roofs inside the training range and on those outside it (pitch, width or depth never seen in training).
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import train_creative as tc  # noqa: E402

REAL = tc.HERE / "out" / "creative_real"


def per_task(model, tasks, judge, dev, best_of=1, temp=0.0, top_p=1.0):
    """One kept answer per task, and its measures (the engine's verdict on it)."""
    _, props = tc.measure(model, tasks, judge, dev, best_of=best_of, temp=temp, top_p=top_p)
    r, m = judge(tasks, props, detail=True)
    return props, r, m


def groups(tasks, r, m, paper):
    out = {}
    for name, keep in (("all", lambda t: True), ("inside training range", lambda t: t["inRange"]), ("outside training range", lambda t: not t["inRange"]),
                       ("pitch under 24", lambda t: t["room"]["pitch"] < 24), ("centre", lambda t: t["real"]["zone"] == "centre"), ("outskirts", lambda t: t["real"]["zone"] == "outskirts")):
        ix = [i for i, t in enumerate(tasks) if keep(t)]
        if ix:
            out[name] = {**tc.summary([tasks[i] for i in ix], [r[i] for i in ix], [m[i] for i in ix]), "paperReward": round(sum(paper[i] for i in ix) / len(ix), 4)}
    return out


def main(a):
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    tasks = [json.loads(x) for x in open(REAL / "tasks.jsonl", encoding="utf-8")]
    tasks = [t for t in tasks if t["ok"]]
    judge, res, t0 = tc.Judge(a.workers), {}, time.time()
    sol = [t["solution"] for t in tasks]
    r, m = judge(tasks, sol, detail=True)
    res["engine"] = groups(tasks, r, m, judge(tasks, sol, mode="lara")[0])
    oks = {}
    for name in a.models.split(","):
        if not (tc.MODEL / f"{name}.pt").exists():
            print("missing", name)
            continue
        model, _ = tc.restore(name, dev)
        torch.manual_seed(a.seed)
        props, r, m = per_task(model, tasks, judge, dev)
        res[name] = {"one answer": groups(tasks, r, m, judge(tasks, props, mode="lara")[0])}
        oks[name] = [bool(x["ok"]) for x in m]
        p10, r10, m10 = per_task(model, tasks, judge, dev, best_of=10, temp=0.7, top_p=0.9)
        res[name]["best of 10"] = groups(tasks, r10, m10, judge(tasks, p10, mode="lara")[0])
        with open(REAL / f"answers_{name}.jsonl", "w", encoding="utf-8") as fh:
            fh.writelines(json.dumps({"task": t["task"], "one": p, "ok": o}) + "\n" for t, p, o in zip(tasks, props, oks[name]))
    judge.close()
    # roof by roof, every pair of models: fixed and broken (McNemar on the discordant roofs)
    names, pairs = list(oks), {}
    for i, x in enumerate(names):
        for y in names[i + 1:]:
            b = sum(1 for u, v in zip(oks[x], oks[y]) if not u and v)
            c = sum(1 for u, v in zip(oks[x], oks[y]) if u and not v)
            pairs[f"{x} -> {y}"] = {"fixed": b, "broken": c, "mcnemar_z": round((b - c) / (b + c) ** 0.5, 2) if b + c else 0.0}
    out = {"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "roofs": len(tasks), "seconds": round(time.time() - t0), "results": res, "roof by roof, every rule": pairs,
           "note": "real pitch, span and length (NRW LoD2, Detmold); knee wall, dormers, stair and wishes drawn as in training"}
    (REAL / "results.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    for name, v in res.items():
        g = v.get("one answer", v)
        print(f"{name:14s}", " | ".join(f"{k}: {g[k]['allRules']:.3f} rules, {g[k]['reward']:.3f} ours, {g[k]['paperReward']:.3f} paper, {g[k]['allRulesAndWindow']:.3f} rules + window ({g[k]['tasks']})" for k in ("all", "inside training range", "outside training range", "pitch under 24") if k in g))
    print(json.dumps(pairs, indent=1), f"\n{out['seconds']} s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--models", default="sft,grpo_sizes,grpo_lara,grpo_neufert,grpo_window")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--cap", type=float, default=0)  # on the shared server: GiB of GPU memory at most, as in train_creative.py
    ap.add_argument("--need", type=float, default=0)  # GiB of free memory needed to start
    ns = ap.parse_args()
    if ns.need:
        from lora import need_memory
        need_memory(ns.need)
    if ns.cap:
        from lora import cap_memory
        cap_memory(ns.cap)
    main(ns)
