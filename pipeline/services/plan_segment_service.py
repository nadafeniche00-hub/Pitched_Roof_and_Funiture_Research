"""Grounding DINO + SAM 2.1 as a small local service: the rooms of a floor-plan picture as boxes in pixels.

Run (from the project folder, on the GX10 or any machine with the Hugging Face models):
    .venv\\Scripts\\python -m uvicorn plan_segment_service:app --port 5002 --app-dir pipeline/services

The app server (server/ai.js) calls POST /segment {image: data URL} and gets {image: {w, h}, rooms: [{label, score, box: [x0, y0, x1, y1]}]}.
Same models and calls as pipeline/oracle/semantic/gx10_extract.py, but the models stay loaded between requests. Zero-shot: nothing is trained.
Set SEGMENT_URL (server/.env) if it does not run on http://127.0.0.1:5002.
"""
import base64
import io
import time

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from PIL import Image
from pydantic import BaseModel
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor, Sam2Model, Sam2Processor

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
PROMPT = "a room. a bedroom. a living room. a kitchen. a bathroom."
ROOM_WORDS = ("room", "kitchen", "bath")

det_proc = AutoProcessor.from_pretrained("IDEA-Research/grounding-dino-tiny")
det = AutoModelForZeroShotObjectDetection.from_pretrained("IDEA-Research/grounding-dino-tiny").to(DEVICE).eval()
sam_proc = Sam2Processor.from_pretrained("facebook/sam2.1-hiera-tiny")
sam = Sam2Model.from_pretrained("facebook/sam2.1-hiera-tiny").to(DEVICE).eval()
app = FastAPI(title="plan-segment-service")


class Request(BaseModel):
    image: str  # a data URL (data:image/...;base64,....)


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
    except TypeError:  # older transformers name the argument box_threshold
        kw["box_threshold"] = kw.pop("threshold")
        r = det_proc.post_process_grounded_object_detection(out, inp.input_ids, **kw)[0]
    labels = r.get("text_labels", r.get("labels"))
    return [{"label": str(l), "score": float(s), "box": [float(v) for v in b]} for l, s, b in zip(labels, r["scores"], r["boxes"])]


def _tight_box(im, box):
    """SAM cuts the room out of its box; the tight box of the mask leaves out the label text the detector's box can include."""
    inp = sam_proc(images=im, input_boxes=[[box]], return_tensors="pt").to(DEVICE)
    with torch.no_grad():
        out = sam(**inp, multimask_output=False)
    m = sam_proc.post_process_masks(out.pred_masks.cpu(), inp["original_sizes"])[0][0, 0].numpy() > 0
    ys, xs = np.where(m)
    return [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if len(xs) else [round(v) for v in box]


@app.get("/health")
def health():
    return {"ok": True, "models": ["grounding-dino-tiny", "sam2.1-hiera-tiny"], "device": DEVICE}


@app.post("/segment")
def segment(req: Request):
    try:
        img = Image.open(io.BytesIO(base64.b64decode(req.image.split(",", 1)[1]))).convert("RGB")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"not an image: {e}") from e
    t0 = time.time()
    found = sorted((d for d in _detect(img) if any(w in d["label"] for w in ROOM_WORDS)), key=lambda d: -d["score"])
    area = lambda b: (b[2] - b[0]) * (b[3] - b[1])  # noqa: E731
    big = img.width * img.height
    kept = []
    for d in found:  # one box per room: drop near-duplicates, and the box of the whole sheet
        if area(d["box"]) > 0.85 * big or any(_iou(d["box"], k["box"]) > 0.6 for k in kept):
            continue
        kept.append(d)
    rooms = [{"label": d["label"], "score": round(d["score"], 2), "box": _tight_box(img, d["box"])} for d in kept[:12]]
    return {"image": {"w": img.width, "h": img.height}, "rooms": rooms, "ms": int((time.time() - t0) * 1000)}
