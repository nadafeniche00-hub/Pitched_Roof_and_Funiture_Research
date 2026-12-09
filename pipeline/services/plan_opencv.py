"""The rooms of a drawn floor plan with OpenCV only: no model, no GPU, nothing trained.

A room is a white region that the dark wall lines close off. Steps:
  1. gray -> dark pixels = walls and text
  2. a morphological opening removes thin strokes (labels, dimension text); walls are thicker than the opening kernel
  3. the free space is labelled (connected components, 4-neighbourhood); the region that touches the picture border is the outside
  4. every other region of a sensible size is a room; its box is grown by half the wall thickness, so neighbours meet in the middle of the wall

Writes the same file as segment_batch.py (the format of plan_segment_service.py), so the same scorer reads it:
    python plan_opencv.py <cases_dir> <out.json>
    SEGMENT_FILE=<out.json> node server/eval/segment_eval.mjs
"""
import glob
import json
import os
import sys
import time

import cv2
import numpy as np


def rooms_of(gray, min_frac=0.01):
    h, w = gray.shape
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
    walls = cv2.morphologyEx(dark, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    free = (walls == 0).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    pad = int(round(wall / 2))
    rooms = []
    for i in range(1, n):
        x, y, bw, bh, a = stats[i]
        touches = x == 0 or y == 0 or x + bw >= w or y + bh >= h
        if touches or a < min_frac * w * h or a < 0.5 * bw * bh:  # outside, a speck, or not a box-like region
            continue
        rooms.append({"label": "room", "score": 1.0, "box": [int(x - pad), int(y - pad), int(x + bw + pad), int(y + bh + pad)]})
    return rooms, wall


if __name__ == "__main__":
    cases, out = sys.argv[1], sys.argv[2]
    res = {"models": ["opencv-walls"], "device": "cpu", "cases": {}}
    for f in sorted(glob.glob(os.path.join(cases, "case_*.png"))):
        name = os.path.basename(f)[:-4]
        g = cv2.imread(f, cv2.IMREAD_GRAYSCALE)
        t0 = time.time()
        rooms, wall = rooms_of(g)
        res["cases"][name] = {"image": {"w": int(g.shape[1]), "h": int(g.shape[0])}, "rooms": rooms, "wall_px": wall, "ms": int((time.time() - t0) * 1000)}
        print(name, "rooms", len(rooms), "wall", wall, flush=True)
    json.dump(res, open(out, "w"), indent=1)
    print("written", out)
