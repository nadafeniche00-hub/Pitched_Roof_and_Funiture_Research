"""Numbers for the Qwen results slide (V3 slide a10, also in the 5-minute deck) and the whole stage-1 curve of formula film 1.

    python -I presentation/data/make_qwen_result.py pipeline/data/pitchwise/qwen_creative_result.zip

Reads only the zip that lab.pack() wrote on the GX10 (17 Dec 2026) and the team Qwen's files in server/training/out/creative/.
Writes presentation/data/qwen_stage1.json (whole loss curve, same keys as before) and presentation/data/qwen_result.json.
The team Qwen's numbers are computed as in server/training/make_qwen_bundle.py, so both sides use the same judge and the same 60 roofs.
"""
import json
import random
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA, OUT = ROOT / "server" / "training" / "out" / "creative", ROOT / "presentation" / "data"


def rows(text: str) -> list[dict]:
    return [json.loads(x) for x in text.splitlines() if x.strip()]


def short(m: dict) -> dict:
    """The four numbers the slide shows, under one set of names."""
    usable = m.get("usableMezzanineWhereWanted")
    return {"buildable": round(m["buildable"], 4), "allRules": round(m["allRules"], 4), "reward": round(m["reward"], 4), "usable": None if usable is None else round(usable, 4)}


def main(zip_path: str) -> None:
    z = zipfile.ZipFile(zip_path)
    read = lambda n: z.read(n).decode("utf-8")

    # stage 1: imitation, every step
    sft = rows(read("stage1/sft_log.jsonl"))
    loss = [round(r["loss"], 4) for r in sft if "loss" in r]
    val = [[r["step"], round(r["valLoss"], 4)] for r in sft if r.get("valLoss") is not None]
    of = sft[-1]["of"]
    assert len(loss) == of, f"{len(loss)} loss rows for {of} steps"
    stage1 = {"model": "Qwen2.5-7B-Instruct, LoRA, stage 1 (copy the engine)", "read": "16 Dec 2026, the whole run from stage1/sft_log.jsonl (GX10)", "of": of, "loss": loss, "val": val}
    (OUT / "qwen_stage1.json").write_text(json.dumps(stage1), encoding="utf-8")

    # stage 2: rewarded by the engine; the adapter kept is the best one on the val roofs
    grpo = rows(read("stage2/grpo_log.jsonl"))
    checks = [[r["step"], r["valReward"], r["valBuildable"], r["valAllRules"], r["valUsableMezzanine"]] for r in grpo if "valReward" in r]
    sampled = [r["sampledReward"] for r in grpo if "sampledReward" in r]
    kept = json.loads(read("adapter/training.json"))
    log1 = read("stage1.log")
    split = re.search(r"Loaded SFT split: train=(\d+), val=(\d+)", log1)
    weights = re.search(r"([\d.]+) M trained of (\d+) M parameters", log1)
    per = int(kept["settings"]["tasks"]), int(kept["settings"]["group"])

    # the final test: 200 roofs no model saw, the first 60 are the roofs the team's Qwen was asked about
    test = {k: json.loads(read(f"eval_test_{k}.json")) for k in ("before", "stage1", "stage2")}

    # the team's Qwen on the same 60 roofs, as in make_qwen_bundle.py
    team = json.loads((DATA / "llm_summary.json").read_text(encoding="utf-8"))
    llm = rows((DATA / "llm.jsonl").read_text(encoding="utf-8"))
    asked = set(r["task"] for r in llm)
    tasks = {}
    with open(DATA / "tasks.jsonl", encoding="utf-8") as fh:
        for line in fh:
            t = json.loads(line)
            if t["task"] in asked:
                tasks[t["task"]] = t
    last = {r["task"]: r["attempts"][-1] for r in llm if r["mode"] == "neufert"}
    lofts = [k for k, t in tasks.items() if t["targets"]["loft"]]
    qwen_team = {**team["neufert"]["afterRepair"], "usableMezzanineWhereWanted": sum(bool(last[k]["gate"] and last[k]["mezzM2"] > 0) for k in lofts) / len(lofts)}
    small = json.loads((DATA / "results.json").read_text(encoding="utf-8"))["results"]["grpo_neufert"]["on the roofs Qwen was asked"]

    # stage 2 against stage 1, roof by roof: the answer after the correction round
    def answers(k):
        return {r["task"]: r["attempts"][-1] for r in rows(read(f"eval_test_{k}.jsonl"))}

    a1, a2 = answers("stage1"), answers("stage2")
    same_tasks = sorted(set(a1) & set(a2))
    d = [a2[t]["reward"] - a1[t]["reward"] for t in same_tasks]
    rng, n = random.Random(7), len(d)
    boot = sorted(sum(d[rng.randrange(n)] for _ in range(n)) / n for _ in range(5000))
    count = lambda key: {"better": sum(bool(a2[t][key]) > bool(a1[t][key]) for t in same_tasks), "worse": sum(bool(a2[t][key]) < bool(a1[t][key]) for t in same_tasks)}
    paired = {
        "roofs": n, "better": sum(x > 0.001 for x in d), "worse": sum(x < -0.001 for x in d), "same": sum(abs(x) <= 0.001 for x in d),
        "mean": round(sum(d) / n, 4), "range95": [round(boot[124], 4), round(boot[4874], 4)],
        "buildable": count("gate"), "allRules": count("ok"),
        # each roof's score change, for the 200 dots
        "diff": [round(x, 3) for x in d],
    }

    result = {
        "read": "17 Dec 2026, from qwen_creative_result.zip (lab.pack on the GX10)",
        "model": "Qwen2.5-7B-Instruct + LoRA (rank 64), trained on the GX10, 16-17 Dec 2026",
        "stage1": {"steps": of, "hours": round(sft[-1]["secPerStep"] * of / 3600, 1), "first": loss[0], "last": loss[-1], "valLast": val[-1][1] if val else None,
                   "examples": int(split[1]), "valExamples": int(split[2]), "trainedM": float(weights[1]), "allM": int(weights[2])},
        "stage2": {"steps": grpo[-1].get("of", 200), "kept": kept["step"], "keptVal": kept["valReward"], "hours": round(grpo[-1]["secPerStep"] * grpo[-1].get("of", 200) / 3600, 1),
                   "roofs": per[0] * grpo[-1].get("of", 200), "answersPerRoof": per[1], "checks": checks, "sampled": sampled},
        "same60": {
            "roofs": test["stage2"]["sameRoofsAsTeamQwen"]["tasks"],
            "team": short(qwen_team), "before": short(test["before"]["sameRoofsAsTeamQwen"]), "stage1": short(test["stage1"]["sameRoofsAsTeamQwen"]),
            "stage2": short(test["stage2"]["sameRoofsAsTeamQwen"]), "small": short(small),
        },
        "all200": {k: {**short(v["afterRepair"]), "roofs": v["afterRepair"]["tasks"], "storage_m3": round(v["afterRepair"]["storage_m3"], 2), "secondsPerRoof": v["secondsPerRoof"]} for k, v in test.items()},
        "teamSecondsPerRoof": round(team["neufert"]["afterRepair"]["seconds"], 1),
        "paired": paired,
    }
    (OUT / "qwen_result.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
    s = result["same60"]
    print(f"stage 1: {of} steps, loss {loss[0]} -> {loss[-1]}; stage 2: kept step {kept['step']} (val {kept['valReward']})")
    for k in ("team", "before", "stage1", "stage2", "small"):
        print(f"  60 roofs {k:7} built {s[k]['buildable']:.0%}  every rule {s[k]['allRules']:.0%}  score {s[k]['reward']:.2f}  usable mezzanine {s[k]['usable']:.0%}")
    p = paired
    print(f"stage 2 vs 1 on {p['roofs']} roofs: better {p['better']}, worse {p['worse']}, same {p['same']}, mean {p['mean']:+.4f}, 95 % {p['range95']}, buildable {p['buildable']}, every rule {p['allRules']}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(ROOT / "pipeline" / "data" / "pitchwise" / "qwen_creative_result.zip"))
