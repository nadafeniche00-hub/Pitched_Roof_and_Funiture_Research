"""Grounding DINO base + SAM ViT-base on the drawn plans, in one batch, on the GX10 (no service, no download).

Same prompt, same room filter, same de-duplication and same tight box as plan_segment_service.py; only the models differ
(the base weights that already lie in /workspace/track1_dino_sam/models, SAM v1 instead of SAM 2.1 tiny).
It writes the answers in the format of the service, so  node server/eval/segment_eval.mjs  scores them with SEGMENT_FILE=<this output>.

    python segment_batch.py <cases_dir> <out.json> [models_dir]

The GPU is shared: one image at a time, models loaded once, memory freed at the end. Zero-shot: nothing is trained.
"""
import glob
import json
import os
import sys
import time

import numpy as np
import torch
from PIL import Image
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor, SamModel, SamProcessor

CASES = sys.argv[1]
OUT = sys.argv[2]
MODELS = sys.argv[3] if len(sys.argv) > 3 else "/workspace/track1_dino_sam/models"
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
PROMPT = "a room. a bedroom. a living room. a kitchen. a bathroom."
ROOM_WORDS = ("room", "kitchen", "bath")

det_proc = AutoProcessor.from_pretrained(f"{MODELS}/grounding-dino-base")
det = AutoModelForZeroShotObjectDetection.from_pretrained(f"{MODELS}/grounding-dino-base").to(DEVICE).eval()
sam_proc = SamProcessor.from_pretrained(f"{MODELS}/sam-vit-base")
sam = SamModel.from_pretrained(f"{MODELS}/sam-vit-base").to(DEVICE).eval()


def _iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    return i / (((a[2] - a[0]) * (a[3] - a[1])) + ((b[2] - b[0]) * (b[3] - b[1])) - i + 1e-9)


def _detect(im, threshold=0.30, text_threshold=0.25):
    inp = det_proc(images=im, text=PROMPT, return_tensors="pt").to(DEVICE)
    with torch.no_grad():
        out = det(**inp)
    kw = dict(threshold=threshold, text_threshold=text_threshold, target_sizes=[im.size[::-1]])
    try:
        r = det_proc.post_process_grounded_object_detection(out, inp.input_ids, **kw)[0]
    except TypeError:
        kw["box_threshold"] = kw.pop("threshold")
        r = det_proc.post_process_grounded_object_detection(out, inp.input_ids, **kw)[0]
    labels = r.get("text_labels", r.get("labels"))
    return [{"label": str(l), "score": float(s), "box": [float(v) for v in b]} for l, s, b in zip(labels, r["scores"], r["boxes"])]


def _tight_box(im, box):
    inp = sam_proc(im, input_boxes=[[box]], return_tensors="pt").to(DEVICE)
    with torch.no_grad():
        out = sam(**inp, multimask_output=False)
    m = sam_proc.image_processor.post_process_masks(out.pred_masks.cpu(), inp["original_sizes"].cpu(), inp["reshaped_input_sizes"].cpu())[0][0, 0].numpy() > 0
    ys, xs = np.where(m)
    return [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if len(xs) else [round(v) for v in box]


def segment(img):
    t0 = time.time()
    found = sorted((d for d in _detect(img) if any(w in d["label"] for w in ROOM_WORDS)), key=lambda d: -d["score"])
    area = lambda b: (b[2] - b[0]) * (b[3] - b[1])  # noqa: E731
    big = img.width * img.height
    kept = []
    for d in found:
        if area(d["box"]) > 0.85 * big or any(_iou(d["box"], k["box"]) > 0.6 for k in kept):
            continue
        kept.append(d)
    rooms = [{"label": d["label"], "score": round(d["score"], 2), "box": _tight_box(img, d["box"])} for d in kept[:12]]
    return {"image": {"w": img.width, "h": img.height}, "rooms": rooms, "raw_detections": len(found), "ms": int((time.time() - t0) * 1000)}


results = {"models": ["grounding-dino-base", "sam-vit-base"], "device": DEVICE, "cases": {}}
for f in sorted(glob.glob(os.path.join(CASES, "case_*.png"))):
    name = os.path.basename(f)[:-4]
    try:
        results["cases"][name] = segment(Image.open(f).convert("RGB"))
        c = results["cases"][name]
        print(name, "rooms", len(c["rooms"]), "raw", c["raw_detections"], c["ms"], "ms", flush=True)
    except Exception as e:  # noqa: BLE001
        results["cases"][name] = {"error": str(e)}
        print(name, "FAILED", e, flush=True)
json.dump(results, open(OUT, "w"), indent=1)
print("written", OUT, flush=True)
