"""Teach Grounding DINO (tiny) to read pitchWise plan drawings. Runs on a laptop GPU with about 4 GB free; downloads nothing (the base model must be in the Hugging Face cache).

Why: as it comes, DINO finds nothing on line drawings (measured: 0 of 12 plans on 25 Nov and 9 Dec 2026; 1 of 957 objects on 16 Dec). The engine knows what is in every plan it makes, so it can
draw and label as many as needed: plan_scenes.mjs makes the scenes, pipeline/services/plan_draw.py draws them in varied styles. No real building and no copied plan is in the data.

    .venv\\Scripts\\python server\\training\\train_dino_plans.py train pipeline\\data\\pitchwise\\dino [steps]
    .venv\\Scripts\\python server\\training\\train_dino_plans.py test  pipeline\\data\\pitchwise\\dino

The picture and text backbones stay frozen; the part that joins them and the decoder learn. Only these weights are saved (dino_plans.safetensors), on top of the base model.
"""
import json
import os
import random
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
import torch  # noqa: E402
from safetensors.torch import load_file, save_file  # noqa: E402
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "pipeline" / "services"))
from plan_draw import CLASSES, PROMPT, draw  # noqa: E402

BASE = "IDEA-Research/grounding-dino-tiny"
SIZE = {"shortest_edge": 560, "longest_edge": 800}
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
WEIGHTS = "dino_plans.safetensors"


def iou(a, b):
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def load(folder=None):
    proc = AutoProcessor.from_pretrained(BASE)
    model = AutoModelForZeroShotObjectDetection.from_pretrained(BASE)
    if folder and (Path(folder) / WEIGHTS).exists():
        missing = model.load_state_dict({k: v.float() for k, v in load_file(Path(folder) / WEIGHTS).items()}, strict=False)
        assert not missing.unexpected_keys, missing.unexpected_keys[:3]
    return proc, model.to(DEVICE)


@torch.no_grad()
def find(proc, model, im, threshold=0.35):
    """-> [(class, score, [x0, y0, x1, y1] px)], one box per object."""
    inp = proc(images=im, text=PROMPT, return_tensors="pt", size=SIZE).to(DEVICE)
    with torch.autocast(DEVICE, dtype=torch.bfloat16, enabled=DEVICE == "cuda"):
        out = model(**inp)
    logits, boxes = out.logits[0].float().sigmoid(), out.pred_boxes[0].float()
    spans = phrase_spans(inp.input_ids[0].tolist())
    scores = torch.stack([logits[:, a:b].amax(-1) for a, b in spans], -1)
    best, which = scores.max(-1)
    got = []
    for k in best.argsort(descending=True).tolist():
        if best[k] < threshold:
            break
        cx, cy, w, h = boxes[k].tolist()
        b = [(cx - w / 2) * im.width, (cy - h / 2) * im.height, (cx + w / 2) * im.width, (cy + h / 2) * im.height]
        c = CLASSES[which[k]]
        if not any(c == q[0] and iou(b, q[2]) > 0.6 for q in got):
            got.append((c, float(best[k]), b))
    return got


def phrase_spans(ids, dot=1012):
    """The token range of every class name in the prompt (the names are separated by dots)."""
    spans, a = [], 1
    for i, t in enumerate(ids):
        if t == dot:
            spans.append((a, i))
            a = i + 1
    return spans[: len(CLASSES)]


def measure(proc, model, scenes, threshold=0.35, style=None):
    hit, total, wrong, found, per = 0, 0, 0, 0, {c: [0, 0, 0] for c in CLASSES}
    model.eval()
    for k, s in enumerate(scenes):
        im, _, _, truth = draw(s, random.Random(k) if style else None)
        got = find(proc, model, im, threshold)
        found += len(got)
        for c, b in truth:
            ok = any(c == q and iou(b, r) > 0.5 for q, _, r in got)
            per[c][0] += ok
            per[c][1] += 1
        for q, _, r in got:
            if not any(c == q and iou(b, r) > 0.5 for c, b in truth):
                wrong += 1
                per[q][2] += 1
    hit, total = sum(p[0] for p in per.values()), sum(p[1] for p in per.values())
    return {"plans": len(scenes), "objects": total, "found_right": hit, "recall": round(hit / max(1, total), 4), "boxes": found, "wrong": wrong, "precision": round(1 - wrong / max(1, found), 4),
            "per_class": {c: {"right": p[0], "of": p[1], "wrong": p[2]} for c, p in per.items()}}


def train(folder, steps=2400, batch=1, lr=1e-4, gather=2, share=0.52):
    if DEVICE == "cuda":
        torch.cuda.set_per_process_memory_fraction(share)  # other programs use this card too: stop rather than push them out
    scenes = [json.loads(line) for line in open(folder / "train.jsonl")]
    test = [json.loads(line) for line in open(folder / "test.jsonl")]
    proc, model = load()
    before = measure(proc, model, test)
    print("before:", json.dumps({k: v for k, v in before.items() if k != "per_class"}), flush=True)
    for name, p in model.named_parameters():
        p.requires_grad_("backbone" not in name)  # model.backbone and model.text_backbone
    params = [p for p in model.parameters() if p.requires_grad]
    print(f"trains {sum(p.numel() for p in params) / 1e6:.1f} of {sum(p.numel() for p in model.parameters()) / 1e6:.1f} million weights on {len(scenes)} drawings, {steps} steps of {batch}", flush=True)
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, (s + 1) / 100) * (1 if s < 0.7 * steps else 0.2))
    rng, t0, mean, curve = random.Random(1), time.time(), None, []
    model.train()
    for m in (model.model.backbone, model.model.text_backbone):
        m.eval()
    for step in range(steps):
        ims, labels = [], []
        for s in rng.sample(scenes, batch):
            im, _, _, truth = draw(s, random.Random(rng.random()))
            ims.append(im)
            boxes = torch.tensor([[(b[0] + b[2]) / 2 / im.width, (b[1] + b[3]) / 2 / im.height, (b[2] - b[0]) / im.width, (b[3] - b[1]) / im.height] for _, b in truth]).clamp(0, 1)
            labels.append({"class_labels": torch.tensor([CLASSES.index(c) for c, _ in truth]).to(DEVICE), "boxes": boxes.to(DEVICE)})
        inp = proc(images=ims, text=[PROMPT] * batch, return_tensors="pt", padding=True, size=SIZE).to(DEVICE)
        with torch.autocast(DEVICE, dtype=torch.bfloat16, enabled=DEVICE == "cuda"):
            loss = model(**inp, labels=labels).loss
        if not torch.isfinite(loss):
            opt.zero_grad()
            continue
        (loss / gather).backward()
        if (step + 1) % gather == 0:
            torch.nn.utils.clip_grad_norm_(params, 0.5)
            opt.step()
            opt.zero_grad(set_to_none=True)
        sched.step()
        mean = loss.item() if mean is None else 0.98 * mean + 0.02 * loss.item()
        if (step + 1) % 100 == 0:
            curve.append([step + 1, round(mean, 3)])
            print(f"step {step + 1}  loss {mean:.2f}  {time.time() - t0:.0f} s  {torch.cuda.max_memory_allocated() / 2**30:.1f} GB", flush=True)
        if (step + 1) % 400 == 0:
            save(model, folder)
            m = measure(proc, model, test[:40])
            print(f"  on 40 unseen plans: finds {m['recall']:.1%}, right {m['precision']:.1%} of its boxes", flush=True)
            curve[-1] += [m["recall"], m["precision"]]
            model.train()
            for q in (model.model.backbone, model.model.text_backbone):
                q.eval()
    save(model, folder)
    report(folder, {"before": before, "curve": curve, "drawings": len(scenes), "steps": steps, "batch": batch, "seconds": round(time.time() - t0)}, proc, model, test)


def save(model, folder):
    save_file({k: v.detach().half().cpu().contiguous().clone() for k, v in model.named_parameters() if v.requires_grad}, folder / WEIGHTS)


def report(folder, extra, proc, model, test):
    after = measure(proc, model, test)
    varied = measure(proc, model, test, style=True)
    out = {**extra, "after": after, "after_varied_style": {k: v for k, v in varied.items() if k != "per_class"}}
    (folder / "dino_report.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(after, indent=1))
    print("varied drawing styles:", json.dumps(out["after_varied_style"]))


if __name__ == "__main__":
    home = Path(sys.argv[2])
    if sys.argv[1] == "train":
        train(home, int(sys.argv[3]) if len(sys.argv) > 3 else 2400)
    else:
        p, m = load(home)
        old = json.loads((home / "dino_report.json").read_text()) if (home / "dino_report.json").exists() else {}
        report(home, {k: v for k, v in old.items() if not k.startswith("after")}, p, m, [json.loads(line) for line in open(home / "test.jsonl")])
