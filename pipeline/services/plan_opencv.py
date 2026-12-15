"""The rooms of a drawn floor plan from wall pixels only: no model, no GPU, nothing trained.

Uses OpenCV (cv2) when installed, and falls back to Pillow + SciPy (scipy.ndimage) with the exact same algorithm so it runs
both on the GX10 server and in a lightweight local .venv.

A room is a white region that the dark wall lines close off. Steps:
  1. gray -> dark pixels = walls and text
  2. a morphological opening removes thin strokes (labels, dimension text); walls are thicker than the opening kernel
  3. the free space is labelled (connected components, 4-neighbourhood); the region that touches the picture border is the outside
  4. every other region of a sensible size is a room; its box is grown by half the wall thickness, so neighbours meet in the middle of the wall

Batch mode (writes the same format as segment_batch.py / plan_segment_service.py):
    python plan_opencv.py <cases_dir> <out.json>
    SEGMENT_FILE=<out.json> node server/eval/segment_eval.mjs

Single-image stdin mode (used by server/ai.js planFromWalls):
    python plan_opencv.py --stdin     (reads a data URL or base64 image from stdin, writes JSON to stdout)
"""
import base64
import glob
import io
import json
import os
import sys
import time

import numpy as np

try:
    import cv2
    BACKEND = "opencv-walls"
except ImportError:
    cv2 = None
    from PIL import Image
    from scipy import ndimage
    BACKEND = "scipy-walls"


def _load_gray_path(path):
    if cv2 is not None:
        g = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
        if g is None:
            raise ValueError(f"cannot read image: {path}")
        return g
    return np.asarray(Image.open(path).convert("L"), dtype=np.uint8)


def _load_gray_bytes(raw):
    if cv2 is not None:
        arr = np.frombuffer(raw, dtype=np.uint8)
        g = cv2.imdecode(arr, cv2.IMREAD_GRAYSCALE)
        if g is None:
            raise ValueError("cannot decode image bytes")
        return g
    return np.asarray(Image.open(io.BytesIO(raw)).convert("L"), dtype=np.uint8)


def rooms_of(gray, min_frac=0.01):
    h, w = gray.shape
    if h < 16 or w < 16:
        return [], 0.0
    dark = (gray < 140).astype(np.uint8)
    # wall thickness: the median length of the dark runs along rows and columns that are longer than 3 px
    runs = []
    for arr in (dark, dark.T):
        for row in arr[:: max(h // 60, 1)]:
            d = np.diff(np.concatenate(([0], row, [0])))
            s, e = np.where(d == 1)[0], np.where(d == -1)[0]
            runs += [int(b - a) for a, b in zip(s, e) if b - a > 3]
    wall = float(np.median(runs)) if runs else 6.0
    k = max(int(round(wall * 0.6)) | 1, 3)  # odd kernel, a little thinner than the wall, thicker than the text strokes

    pad = int(round(wall / 2))
    rooms = []
    if cv2 is not None:
        walls = cv2.morphologyEx(dark, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
        free = (walls == 0).astype(np.uint8)
        n, _, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
        for i in range(1, n):
            x, y, bw, bh, a = stats[i]
            touches = x == 0 or y == 0 or x + bw >= w or y + bh >= h
            if touches or a < min_frac * w * h or a < 0.5 * bw * bh:
                continue
            rooms.append({"label": "room", "score": 1.0, "box": [int(x - pad), int(y - pad), int(x + bw + pad), int(y + bh + pad)]})
    else:
        walls = ndimage.binary_opening(dark.astype(bool), structure=np.ones((k, k), dtype=bool))
        free = ~walls
        lab, n = ndimage.label(free)  # default 4-connectivity in 2D
        slices = ndimage.find_objects(lab)
        for i, sl in enumerate(slices, 1):
            if sl is None:
                continue
            ys, xs = sl
            x, y = int(xs.start), int(ys.start)
            bw, bh = int(xs.stop - xs.start), int(ys.stop - ys.start)
            a = int(np.count_nonzero(lab[sl] == i))
            touches = x == 0 or y == 0 or x + bw >= w or y + bh >= h
            if touches or a < min_frac * w * h or a < 0.5 * bw * bh:
                continue
            rooms.append({"label": "room", "score": 1.0, "box": [int(x - pad), int(y - pad), int(x + bw + pad), int(y + bh + pad)]})
    return rooms, wall


def analyze_gray(g):
    t0 = time.time()
    rooms, wall = rooms_of(g)
    return {
        "image": {"w": int(g.shape[1]), "h": int(g.shape[0])},
        "rooms": rooms,
        "wall_px": wall,
        "backend": BACKEND,
        "ms": int((time.time() - t0) * 1000),
    }


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--stdin":
        raw_text = sys.stdin.read().strip()
        b64 = raw_text.split(",", 1)[1] if "," in raw_text else raw_text
        g = _load_gray_bytes(base64.b64decode(b64))
        print(json.dumps(analyze_gray(g)))
        sys.exit(0)

    cases, out = sys.argv[1], sys.argv[2]
    res = {"models": [BACKEND], "device": "cpu", "cases": {}}
    for f in sorted(glob.glob(os.path.join(cases, "case_*.png"))):
        name = os.path.basename(f)[:-4]
        g = _load_gray_path(f)
        res["cases"][name] = analyze_gray(g)
        c = res["cases"][name]
        print(name, "rooms", len(c["rooms"]), "wall", c["wall_px"], c["ms"], "ms", flush=True)
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(res, fh, indent=1)
    print("written", out)
