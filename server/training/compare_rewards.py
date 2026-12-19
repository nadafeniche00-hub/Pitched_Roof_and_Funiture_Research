"""The four stage-2 rewards side by side on the 9,495 held-out roofs, from the answers `final` saved (answers_<model>.jsonl): no model is run again.

    .venv/Scripts/python.exe server/training/compare_rewards.py      -> server/training/out/creative/compare_rewards.json

Every model is judged three ways: our Neufert checks (every rule passed, our score), the RLVR paper's reward (lara, carried over in reward_server.mjs),
and the new window rule (one dormer kept free; the solver does not know it). Roof by roof: which model fixes and which breaks a roof, McNemar z on the discordant roofs.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import train_creative as tc  # noqa: E402

MODELS = ["sft", "grpo_sizes", "grpo_lara", "grpo_neufert", "grpo_window"]


def main():
    test = tc.load({"test"})
    judge, res, ok = tc.Judge(6), {}, {}
    sets = {"engine (solver)": [t["solution"] for t in test]}
    for name in MODELS:
        f = tc.OUT / f"answers_{name}.jsonl"
        if f.exists():
            a = {r["task"]: r["one"] for r in map(json.loads, open(f, encoding="utf-8"))}
            sets[name] = [a.get(t["task"]) for t in test]
    dorm = [bool(t["room"]["dormers"]) for t in test]
    for name, props in sets.items():
        r, m = judge(test, props, detail=True)
        paper, _ = judge(test, props, mode="lara")
        ok[name] = [bool(x["ok"]) for x in m]
        n = len(test)
        res[name] = {"every rule": round(sum(ok[name]) / n, 4), "our score": round(sum(r) / n, 4), "paper reward": round(sum(paper) / n, 4),
                     "dormer kept free (roofs with dormers)": round(sum(x["window"] for x, d in zip(m, dorm) if d) / sum(dorm), 4),
                     "every rule + window": round(sum(x["ok"] and x["window"] for x in m) / n, 4)}
    judge.close()
    pairs = {}
    names = list(ok)
    for i, x in enumerate(names):
        for y in names[i + 1:]:
            b = sum(1 for u, v in zip(ok[x], ok[y]) if not u and v)
            c = sum(1 for u, v in zip(ok[x], ok[y]) if u and not v)
            pairs[f"{x} -> {y}"] = {"fixed": b, "broken": c, "mcnemar_z": round((b - c) / (b + c) ** 0.5, 2) if b + c else 0.0}
    out = {"roofs": len(test), "results": res, "roof by roof, every rule": pairs}
    (tc.OUT / "compare_rewards.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    for k, v in res.items():
        print(f"{k:16s}", " | ".join(f"{a} {b}" for a, b in v.items()))
    for k, v in pairs.items():
        print(f"{k:34s} fixed {v['fixed']:4d} broken {v['broken']:4d} z {v['mcnemar_z']}")


if __name__ == "__main__":
    main()
