"""Measure a local Qwen, with or without an adapter, on creative space under the roof: the same prompt, judge and one correction round as creative_llm_check.mjs uses for the team's Qwen.

    python server/training/qwen_creative_eval.py --model Qwen/Qwen2.5-7B-Instruct --name before --set val
    python server/training/qwen_creative_eval.py --model ... --adapter /workspace/pitchWise/grpo-creative --name grpo --set test

val  for decisions on the way (is stage 1 good enough for stage 2?)
test once, at the end. The first 60 are the roofs the team's Qwen was asked about (llm.jsonl).
Writes <out>/eval_<set>_<name>.json and .jsonl (every answer).
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import torch

from grpo_qwen_creative import TextJudge, answer, chats, tasks_of
from lora import cap_memory, load_adapter, load_model, need_memory, peak_gb
from train_creative import OUT, summary


def main(a):
    dev, out = "cuda" if torch.cuda.is_available() else "cpu", Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    need_memory(a.need_gb)
    cap_memory(a.cap_gb)
    tasks = tasks_of(a.set, unseen=True)
    asked = list(dict.fromkeys(json.loads(x)["task"] for x in open(OUT / "llm.jsonl", encoding="utf-8"))) if a.set == "test" and (OUT / "llm.jsonl").exists() else []
    place = {t: i for i, t in enumerate(asked)}
    tasks = sorted(tasks_of("test") if asked else tasks, key=lambda t: place.get(t["task"], len(place)))[: a.n]
    model, tok = load_model(a.model, dev)
    if a.adapter:
        load_adapter(model, a.adapter)
    model.eval()
    judge, t0 = TextJudge(a.workers), time.time()
    talk = chats(tok, judge, tasks)
    first_r = first_m = None
    text, r, m = [""] * len(tasks), [0.0] * len(tasks), [None] * len(tasks)
    history = [[] for _ in tasks]
    todo = list(range(len(tasks)))
    for k in range(a.rounds + 1):
        for i in range(0, len(todo), a.batch):
            part = todo[i:i + a.batch]
            for j, x in zip(part, answer(model, tok, dev, [talk[j] for j in part], a.max_new, 0.0)[3]):
                text[j] = x
            print(f"round {k + 1}: {min(i + a.batch, len(todo))} of {len(todo)} answers, {time.time() - t0:.0f} s", flush=True)
        rr, mm = judge.texts([tasks[j] for j in todo], [text[j] for j in todo])
        for j, x, y in zip(todo, rr, mm):
            r[j], m[j] = x, y
            history[j].append({"text": text[j], "reward": x, **y})
        if k == 0:
            first_r, first_m = list(r), list(m)
        todo = [j for j in todo if not m[j]["ok"]]
        if not todo or k == a.rounds:
            break
        for j in todo:
            talk[j] = talk[j] + [{"role": "assistant", "content": text[j]}, {"role": "user", "content": "The engine measured these problems:\n- " + "\n- ".join(m[j]["reasons"]) + "\nAnswer again with the corrected JSON only."}]
    judge.close()
    n = min(len(asked), len(tasks))
    res = {"name": a.name, "model": a.model, "adapter": a.adapter, "set": a.set, "first": summary(tasks, first_r, first_m), "afterRepair": summary(tasks, r, m),
           "sameRoofsAsTeamQwen": summary(tasks[:n], r[:n], m[:n]) if n else None, "secondsPerRoof": round((time.time() - t0) / len(tasks), 1), "peakGiB": peak_gb()}
    (out / f"eval_{a.set}_{a.name}.json").write_text(json.dumps(res, indent=2), encoding="utf-8")
    with open(out / f"eval_{a.set}_{a.name}.jsonl", "w", encoding="utf-8") as fh:
        fh.writelines(json.dumps({"task": t["task"], "wish": t["wish"], "attempts": h}) + "\n" for t, h in zip(tasks, history))
    s = res["afterRepair"]
    print(f"DONE {a.name} on {s['tasks']} {a.set} roofs: can be built {s['buildable']:.0%}, every rule {s['allRules']:.0%}, score {s['reward']:.2f}, usable mezzanine {s['usableMezzanineWhereWanted']:.0%}, {res['secondsPerRoof']} s per roof", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    ap.add_argument("--adapter", default=None)
    ap.add_argument("--name", required=True)
    ap.add_argument("--set", choices=["val", "test"], default="val")
    ap.add_argument("--n", type=int, default=64)
    ap.add_argument("--rounds", type=int, default=1)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--max-new", type=int, default=900)
    ap.add_argument("--out", default=str(OUT / "qwen"))
    ap.add_argument("--cap-gb", type=float, default=0)
    ap.add_argument("--need-gb", type=float, default=0)
    ap.add_argument("--workers", type=int, default=4)
    main(ap.parse_args())
