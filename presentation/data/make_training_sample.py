"""The data of the two AI-training slides: what DINO saw in one plan drawing before and after its training (the same picture), and the learning curve. Real runs, nothing typed in.

    .venv\\Scripts\\python presentation\\data\\make_training_sample.py        (needs pipeline/data/pitchwise/dino from train_dino_plans.py and creative_sample.json)
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "server" / "training"), str(ROOT / "pipeline" / "services")]
from train_dino_plans import draw, find, load  # noqa: E402

home = ROOT / "pipeline" / "data" / "pitchwise" / "dino"
scene = json.loads((ROOT / "presentation/data/creative_sample.json").read_text(encoding="utf-8"))["scene"]
im, scale, off, truth = draw(scene)
out = {"scene": scene, "objects": len(truth)}
for name, folder in (("before", None), ("after", home)):
    proc, model = load(folder)
    model.eval()
    out[name] = [{"label": c, "score": round(s, 2), "box": [round((v - off) / scale, 2) for v in b]} for c, s, b in find(proc, model, im)]
    del model
rep = json.loads((home / "dino_report.json").read_text(encoding="utf-8"))
eyes = json.loads((home / "eyes_report.json").read_text(encoding="utf-8"))
out.update(curve=[[0, rep["before"]["recall"]]] + [[c[0], c[2]] for c in rep["curve"] if len(c) > 2], report={k: rep[k] for k in ("drawings", "steps", "seconds")}, test={k: v for k, v in rep["after"].items() if k != "per_class"}, test_before={k: v for k, v in rep["before"].items() if k != "per_class"}, eyes=eyes)
(ROOT / "presentation/data/training_sample.json").write_text(json.dumps(out), encoding="utf-8")
print(out["objects"], "objects; before:", [(b["label"], b["score"]) for b in out["before"]], "after:", len(out["after"]), out["curve"])
