"""Pack what the GX10 needs for stage 2 of the compact creative model (train_creative.py grpo / final): scripts, the engine's JavaScript, the roofs and the stage-1 model.
No keys, no text of the Neufert book.

    .venv/Scripts/python.exe server/training/make_creative_bundle.py        -> pipeline/data/pitchwise/pitchwise_creative.zip

Used for the reward baselines (--reward lara: the RLVR paper's own reward) and repeated seeds. The zip keeps the folders of the repository, so the scripts run there unchanged.
Only the val and test roofs of tasks.jsonl go in (stage 1 is not trained again), all roofs of creative_rl (stage 2 trains on them), and model/sft.pt (stage 2 starts from it).
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from make_qwen_bundle import imports  # noqa: E402  the JavaScript files reward_server.mjs needs

ROOT, DATA = HERE.parents[1], HERE / "out" / "creative"
OUT = ROOT / "pipeline" / "data" / "pitchwise" / "pitchwise_creative.zip"
TOP = "pitchWise_creative"


def main() -> None:
    keep = [x for x in open(DATA / "tasks.jsonl", encoding="utf-8") if json.loads(x)["set"] in ("val", "test")]
    files = {
        "server/training/out/creative/tasks.jsonl": "".join(keep).encode(),
        "server/training/out/creative/llm.jsonl": (DATA / "llm.jsonl").read_bytes(),
        "server/training/out/creative_rl/tasks.jsonl": (HERE / "out" / "creative_rl" / "tasks.jsonl").read_bytes(),
        "server/training/out/creative/model/sft.pt": (DATA / "model" / "sft.pt").read_bytes(),
    }
    for p in {*imports(HERE / "reward_server.mjs", set()), HERE / "train_creative.py", HERE / "lora.py", ROOT / "shared" / "package.json"}:
        files[p.relative_to(ROOT).as_posix()] = p.read_bytes().replace(b"\r\n", b"\n")
    files["CHECKSUMS.json"] = json.dumps({k: hashlib.sha256(v).hexdigest() for k, v in sorted(files.items())}, indent=1).encode()
    bad = [k for k, v in files.items() if not k.endswith(".pt") and re.search(rb"sk-[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{20,}|Bearer [A-Za-z0-9]{10,}", v)]
    assert not bad, f"this looks like a key: {bad}"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for k, v in sorted(files.items()):
            z.writestr(f"{TOP}/{k}", v)
    print(f"{OUT.relative_to(ROOT)}  {OUT.stat().st_size / 1e6:.1f} MB, {len(files)} files, {len(keep)} val and test roofs")
    print("sha256", hashlib.sha256(OUT.read_bytes()).hexdigest()[:16])


if __name__ == "__main__":
    main()
