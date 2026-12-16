"""Pack what the GX10 needs for the Qwen training into one small zip: scripts, the engine's JavaScript, and the data. No keys, no models, no text of the Neufert book.

    .venv/Scripts/python.exe server/training/make_qwen_bundle.py        -> pipeline/data/pitchwise/pitchwise_qwen.zip

The zip keeps the folders of the repository, so the scripts run there unchanged. A list with checksums goes in: the notebook compares it after unpacking.
"""
from __future__ import annotations

import hashlib
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE, DATA = ROOT / "server" / "training", ROOT / "server" / "training" / "out" / "creative"
OUT = ROOT / "pipeline" / "data" / "pitchwise" / "pitchwise_qwen.zip"
TOP = "pitchWise_qwen"
SCRIPTS = ["lora.py", "finetune_qwen_lora.py", "grpo_qwen_creative.py", "qwen_creative_eval.py", "qwen_selftest.py", "qwen_lab.py", "train_creative.py"]
N_TRAIN, N_VAL, N_TEST = 4000, 200, 200


def imports(entry: Path, seen: set[Path]) -> set[Path]:
    """The JavaScript files a file needs, and theirs."""
    if entry in seen:
        return seen
    seen.add(entry)
    text = entry.read_text(encoding="utf-8")
    for q in re.findall(r"""(?:from|import)\s*['"](\.[^'"]+)['"]|new URL\(\s*['"](\.[^'"]+\.json)['"]""", text):
        p = (entry.parent / (q[0] or q[1])).resolve()
        if p.suffix in (".js", ".mjs"):
            imports(p, seen)
        else:
            seen.add(p)
    return seen


def rows(name: str) -> list[dict]:
    return [json.loads(x) for x in open(DATA / name, encoding="utf-8")]


def main() -> None:
    sft, tasks, asked = rows("sft.jsonl"), rows("tasks.jsonl"), list(dict.fromkeys(r["task"] for r in rows("llm.jsonl")))
    seen = {r["task"] for r in sft}
    by = {s: [t for t in tasks if t["set"] == s and t["ok"] and t["task"] not in seen] for s in ("train", "val")}
    test = [t for t in tasks if t["set"] == "test" and t["ok"]]
    first = [t for t in test if t["task"] in set(asked)]
    chosen = by["train"][:N_TRAIN] + by["val"][:N_VAL] + first + [t for t in test if t["task"] not in set(asked)][: N_TEST - len(first)]
    # test rows stay out of the training file altogether
    sft = [r for r in sft if r["set"] != "test"]
    res, team = json.loads((DATA / "results.json").read_text(encoding="utf-8"))["results"], json.loads((DATA / "llm_summary.json").read_text(encoding="utf-8"))
    need = {t["task"]: t for t in first}
    last = {r["task"]: r["attempts"][-1] for r in rows("llm.jsonl") if r["mode"] == "neufert"}
    lofts = [k for k, t in need.items() if t["targets"]["loft"]]
    qwen = {**team["neufert"]["afterRepair"], "usableMezzanineWhereWanted": sum(last[k]["gate"] and last[k]["mezzM2"] > 0 for k in lofts) / len(lofts)}
    dump = lambda xs: "".join(json.dumps(x, ensure_ascii=False) + "\n" for x in xs).encode()
    files = {"server/training/out/creative/tasks.jsonl": dump(chosen), "server/training/out/creative/sft.jsonl": dump(sft), "server/training/out/creative/llm.jsonl": dump([{"task": t} for t in asked]),
             "server/training/out/creative/team_qwen.json": json.dumps({"qwen": qwen, "compact": res["grpo_neufert"]["on the roofs Qwen was asked"]}, indent=2).encode()}
    for p in {*imports(HERE / "reward_server.mjs", set()), *(HERE / s for s in SCRIPTS), ROOT / "shared" / "package.json"}:
        files[p.relative_to(ROOT).as_posix()] = p.read_bytes().replace(b"\r\n", b"\n")
    files["CHECKSUMS.json"] = json.dumps({k: hashlib.sha256(v).hexdigest() for k, v in sorted(files.items())}, indent=1).encode()
    bad = [k for k, v in files.items() if re.search(rb"sk-[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{20,}|Bearer [A-Za-z0-9]{10,}", v)]
    assert not bad, f"this looks like a key: {bad}"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for k, v in sorted(files.items()):
            z.writestr(f"{TOP}/{k}", v)
    print(f"{OUT.relative_to(ROOT)}  {OUT.stat().st_size / 1e6:.1f} MB, {len(files)} files")
    print(f"roofs: {len(by['train'][:N_TRAIN])} for stage 2, {len(by['val'][:N_VAL])} val, {len(first)} + {N_TEST - len(first)} test; stage 1 rows {sum(r['set'] == 'train' for r in sft)} train, {sum(r['set'] == 'val' for r in sft)} val")


if __name__ == "__main__":
    main()
