"""First learned model for pitchWise: PyTorch pairwise neural layout ranker (+ LightGBM baseline) trained on server/training/out/.

Strict task-level split (zero roof or brief leakage between train, val, and test):
  - train: 2,409 tasks
  - val:     289 tasks
  - test:    267 tasks (evaluated once after model selection on val)

Leak-free features: every input feature is computed strictly from the raw roof geometry, the raw brief, and the candidate
room rectangles (never from candidate.score, candidate.parts, warnings, or engine findings).

Run:
    .venv\\Scripts\\python server\\training\\train_ranker.py

Outputs:
    server/training/out/ranker_pytorch.pt     (trained PyTorch weights + feature scaler + metadata)
    server/training/out/ranker_results.json   (held-out test metrics: PyTorch vs LightGBM vs Random vs Oracle)
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import time
from collections import deque
from pathlib import Path

import lightgbm as lgb
import numpy as np
import torch
import torch.nn as nn
from scipy.stats import spearmanr

OUT_DIR = Path(__file__).resolve().parent / "out"
VARIANTS_PATH = OUT_DIR / "variants.jsonl"
PAIRS_PATH = OUT_DIR / "pairs.jsonl"
MODEL_OUT = OUT_DIR / "ranker_pytorch.pt"
RESULTS_OUT = OUT_DIR / "ranker_results.json"

SEED = 42
HABITABLE = {"bedroom", "child", "living", "kitchen", "study"}
SLEEP = {"bedroom", "child"}
NO_PASS = {"bedroom", "child", "bath", "wc", "storage"}
MIN_WIDTH = {"bedroom": 2.4, "child": 2.4, "living": 3.0, "kitchen": 1.8, "study": 2.0, "bath": 1.5, "wc": 0.9, "storage": 0.8, "hall": 1.2}
MAX_ASPECT = {"bedroom": 2.0, "child": 2.0, "living": 2.5, "kitchen": 2.5, "study": 2.2, "bath": 2.2, "wc": 2.5, "storage": 2.8, "hall": 4.0}


def seed_everything(seed: int = SEED) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def roof_height_grid(room: dict, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    """Vectorized pitched-roof ceiling height h(x,y) including dormers (mirrors shared/engine.js)."""
    w = float(room["width"])
    knee = float(room["kneeWall"])
    slope = math.tan(math.radians(float(room["pitch"])))
    max_h = float(room.get("maxHeight", 6.0))
    dist_eave = np.minimum(xs, w - xs)
    h = np.minimum(max_h, knee + slope * np.maximum(0.0, dist_eave))
    H = np.broadcast_to(h[None, :], (len(ys), len(xs))).copy()
    for dm in room.get("dormers") or []:
        dw = float(dm.get("width", 2.0))
        dd = float(dm.get("depth", 1.4))
        dh = float(dm.get("height", 2.4))
        cy = float(dm.get("center", room["depth"] / 2.0))
        y0, y1 = cy - dw / 2.0, cy + dw / 2.0
        if dm.get("side") == "left":
            x0, x1 = 0.0, dd
        else:
            x0, x1 = w - dd, w
        mask_x = (xs >= x0) & (xs <= x1)
        mask_y = (ys >= y0) & (ys <= y1)
        if mask_x.any() and mask_y.any():
            H[np.ix_(mask_y, mask_x)] = np.maximum(H[np.ix_(mask_y, mask_x)], dh)
    return H


def shared_edge_len(a: dict, b: dict, tol: float = 0.05) -> float:
    ax0, ay0, ax1, ay1 = a["x"], a["y"], a["x"] + a["w"], a["y"] + a["d"]
    bx0, by0, bx1, by1 = b["x"], b["y"], b["x"] + b["w"], b["y"] + b["d"]
    if abs(ax1 - bx0) < tol or abs(bx1 - ax0) < tol:
        return max(0.0, min(ay1, by1) - max(ay0, by0))
    if abs(ay1 - by0) < tol or abs(by1 - ay0) < tol:
        return max(0.0, min(ax1, bx1) - max(ax0, bx0))
    return 0.0


def rect_overlap_area(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ox = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    oy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    return ox * oy


FEATURE_NAMES = [
    # Roof geometry (8)
    "roof_w", "roof_d", "roof_area", "roof_pitch", "roof_knee", "roof_ridge", "roof_dormers", "roof_usable_share",
    # Brief vs plan counts & areas (7)
    "brief_n", "plan_n", "non_hall_n", "missing_n", "brief_area_sum", "brief_to_usable_ratio", "hall_area_share",
    # Room area fit & proportions (9)
    "area_rel_err_mean", "area_rel_err_max", "area_rel_err_l1", "aspect_mean", "aspect_max",
    "aspect_over_limit_frac", "narrow_room_frac", "min_side_min", "min_side_mean",
    # Headroom & WoFlV under slope (9)
    "room_usable_share_mean", "room_usable_share_min", "hab_lbo22_pass_frac",
    "sleep_center_h_mean", "bath_center_h_mean", "living_center_h_mean", "low_eave_hab_frac",
    "bath_tall_zone_frac", "sleep_tall_zone_frac",
    # Daylight & circulation graph (11)
    "hab_daylight_frac", "direct_hall_frac", "bfs_depth_mean", "bfs_depth_max",
    "unreachable_frac", "walkthrough_sleep_frac", "walkthrough_any_frac", "hall_center_offset",
    "bath_adj_sleep", "kitchen_adj_living", "stair_in_hall",
]


def extract_features(room: dict, brief: dict, plan: dict, roof_cache: dict) -> np.ndarray:
    """Compute 40 leak-free geometric/architectural features strictly from raw roof, brief, and room boxes."""
    W = float(room["width"])
    D = float(room["depth"])
    pitch = float(room["pitch"])
    knee = float(room["kneeWall"])
    ridge = knee + (W / 2.0) * math.tan(math.radians(pitch))
    dormers = room.get("dormers") or []
    n_dorm = float(len(dormers))
    floor_area = W * D

    # Reuse 20 cm height grid per roof task (fast & exact enough for WoFlV shares)
    if "H" not in roof_cache:
        nx = max(12, int(round(W / 0.2)))
        ny = max(12, int(round(D / 0.2)))
        xs = np.linspace(0.1, max(0.1, W - 0.1), nx)
        ys = np.linspace(0.1, max(0.1, D - 0.1), ny)
        H = roof_height_grid(room, xs, ys)
        roof_cache["xs"] = xs
        roof_cache["ys"] = ys
        roof_cache["H"] = H
        w_cells = np.where(H >= 2.0, 1.0, np.where(H >= 1.0, 0.5, 0.0))
        roof_cache["w_cells"] = w_cells
        roof_cache["roof_usable_share"] = float(w_cells.mean())
    xs, ys, H, w_cells = roof_cache["xs"], roof_cache["ys"], roof_cache["H"], roof_cache["w_cells"]
    roof_usable_share = roof_cache["roof_usable_share"]

    brief_rooms = brief.get("rooms") or []
    wanted_by_id = {r["id"]: float(r["area"]) for r in brief_rooms}
    wanted_sum = sum(wanted_by_id.values())
    usable_floor = floor_area * roof_usable_share

    prooms = plan.get("rooms") or []
    non_hall = [r for r in prooms if r.get("type") != "hall"]
    halls = [r for r in prooms if r.get("type") == "hall"]

    # Missing rooms count
    want_counts: dict[str, int] = {}
    for r in brief_rooms:
        want_counts[r["type"]] = want_counts.get(r["type"], 0) + 1
    have_counts: dict[str, int] = {}
    for r in non_hall:
        have_counts[r["type"]] = have_counts.get(r["type"], 0) + 1
    missing_n = sum(max(0, cnt - have_counts.get(t, 0)) for t, cnt in want_counts.items())

    hall_area = sum(float(r["w"]) * float(r["d"]) for r in halls)
    hall_area_share = hall_area / max(floor_area, 1e-6)

    rel_errs = []
    aspects = []
    over_aspect = 0
    narrow_cnt = 0
    min_sides = []
    usable_shares = []
    lbo_pass = 0
    hab_cnt = 0
    daylight_ok = 0
    low_eave_hab = 0
    sleep_hs, bath_hs, living_hs = [], [], []
    bath_tall_fracs, sleep_tall_fracs = [], []

    for r in non_hall:
        rx0, ry0 = float(r["x"]), float(r["y"])
        rw, rd = max(0.05, float(r["w"])), max(0.05, float(r["d"]))
        rx1, ry1 = rx0 + rw, ry0 + rd
        rtype = r.get("type", "storage")
        gross = rw * rd

        # Clear interior approx (subtract wall half-thicknesses)
        net_w = max(0.1, rw - (0.365 if rx0 < 0.05 else 0.0575) - (0.365 if abs(rx1 - W) < 0.05 else 0.0575))
        net_d = max(0.1, rd - (0.365 if ry0 < 0.05 else 0.0575) - (0.365 if abs(ry1 - D) < 0.05 else 0.0575))
        ms = min(net_w, net_d)
        asp = max(net_w, net_d) / max(ms, 0.05)
        min_sides.append(ms)
        aspects.append(asp)
        if ms < MIN_WIDTH.get(rtype, 1.0):
            narrow_cnt += 1
        if asp > MAX_ASPECT.get(rtype, 2.5):
            over_aspect += 1

        mx = (xs >= rx0) & (xs <= rx1)
        my = (ys >= ry0) & (ys <= ry1)
        if mx.any() and my.any():
            sub_h = H[np.ix_(my, mx)]
            sub_w = w_cells[np.ix_(my, mx)]
            ushare = float(sub_w.mean())
            above22 = float((sub_h >= 2.2).mean())
            above20 = float((sub_h >= 2.0).mean())
            mean_h = float(sub_h.mean())
        else:
            cx = rx0 + rw / 2.0
            ch = min(float(room.get("maxHeight", 6.0)), knee + math.tan(math.radians(pitch)) * min(cx, W - cx))
            ushare = 1.0 if ch >= 2.0 else (0.5 if ch >= 1.0 else 0.0)
            above22 = 1.0 if ch >= 2.2 else 0.0
            above20 = 1.0 if ch >= 2.0 else 0.0
            mean_h = ch

        counted = (net_w * net_d) * ushare
        usable_shares.append(ushare)
        wanted = wanted_by_id.get(r["id"])
        if wanted is not None:
            rel_errs.append(abs(counted - wanted) / max(wanted, 1.0))

        if rtype in SLEEP:
            sleep_hs.append(mean_h)
            sleep_tall_fracs.append(above20)
        elif rtype == "bath":
            bath_hs.append(mean_h)
            bath_tall_fracs.append(above20)
        elif rtype == "living":
            living_hs.append(mean_h)

        if rtype in HABITABLE:
            hab_cnt += 1
            if above22 >= 0.5:
                lbo_pass += 1
            if ushare < 0.6:
                low_eave_hab += 1
            # Daylight: touches gable wall (y=0 or y=D) or overlaps a dormer
            touches_gable = ry0 < 0.1 or abs(ry1 - D) < 0.1
            touches_dormer = False
            for dm in dormers:
                dw = float(dm.get("width", 2.0))
                dd = float(dm.get("depth", 1.4))
                cy = float(dm.get("center", D / 2.0))
                drect = (0.0, cy - dw / 2.0, dd, cy + dw / 2.0) if dm.get("side") == "left" else (W - dd, cy - dw / 2.0, W, cy + dw / 2.0)
                if rect_overlap_area((rx0, ry0, rx1, ry1), drect) > 0.2:
                    touches_dormer = True
                    break
            if touches_gable or touches_dormer:
                daylight_ok += 1

    # Adjacency graph among all plan rooms (door-capable shared edges >= 0.85 m)
    n_all = len(prooms)
    adj = [[] for _ in range(n_all)]
    hall_idxs = [i for i, r in enumerate(prooms) if r.get("type") == "hall"]
    for i in range(n_all):
        for j in range(i + 1, n_all):
            if shared_edge_len(prooms[i], prooms[j]) >= 0.85:
                adj[i].append(j)
                adj[j].append(i)

    # BFS from hall
    dist = [-1] * n_all
    q = deque()
    for hi in hall_idxs:
        dist[hi] = 0
        q.append(hi)
    while q:
        u = q.popleft()
        for v in adj[u]:
            if dist[v] < 0:
                dist[v] = dist[u] + 1
                q.append(v)

    non_hall_idxs = [i for i, r in enumerate(prooms) if r.get("type") != "hall"]
    reach_dists = [dist[i] for i in non_hall_idxs if dist[i] >= 0]
    direct_hall = sum(1 for i in non_hall_idxs if dist[i] == 1)
    unreachable = sum(1 for i in non_hall_idxs if dist[i] < 0)

    # Walk-through check: bedrooms only AND any private/wet/service room (bedroom/child/bath/wc/storage)
    def count_walkthroughs(target_idxs: list[int]) -> int:
        cnt = 0
        for si in target_idxs:
            seen = set(hall_idxs)
            qq = deque(hall_idxs)
            while qq:
                u = qq.popleft()
                for v in adj[u]:
                    if v != si and v not in seen:
                        seen.add(v)
                        qq.append(v)
            if any(i != si and dist[i] >= 0 and i not in seen for i in non_hall_idxs):
                cnt += 1
        return cnt

    sleep_idxs = [i for i in non_hall_idxs if prooms[i].get("type") in SLEEP]
    nopass_idxs = [i for i in non_hall_idxs if prooms[i].get("type") in NO_PASS]
    walkthrough = count_walkthroughs(sleep_idxs)
    walkthrough_any = count_walkthroughs(nopass_idxs)

    # Ridge-spine centrality of the hall (0 = centered under ridge, 1 = pushed to eave)
    if hall_idxs:
        h0 = prooms[hall_idxs[0]]
        hall_cx = float(h0["x"]) + float(h0["w"]) / 2.0
        hall_center_offset = abs(hall_cx - W / 2.0) / max(W / 2.0, 0.5)
    else:
        hall_center_offset = 1.0

    # Key architectural neighbour relations
    bath_adj_sleep = 0.0
    kitchen_adj_living = 0.0
    for i in range(n_all):
        ti = prooms[i].get("type")
        for j in adj[i]:
            tj = prooms[j].get("type")
            if ti == "bath" and tj in SLEEP:
                bath_adj_sleep = 1.0
            if ti == "kitchen" and tj == "living":
                kitchen_adj_living = 1.0

    # Stair inside hall check
    st = room.get("stair") or {"x": W / 2 - 0.45, "y": 0, "w": 0.9, "d": 2.2}
    st_rect = (float(st["x"]), float(st["y"]), float(st["x"]) + float(st["w"]), float(st["y"]) + float(st["d"]))
    st_area = max(1e-6, float(st["w"]) * float(st["d"]))
    stair_in_hall = 0.0
    for hi in hall_idxs:
        r = prooms[hi]
        ov = rect_overlap_area((float(r["x"]), float(r["y"]), float(r["x"]) + float(r["w"]), float(r["y"]) + float(r["d"])), st_rect)
        stair_in_hall = max(stair_in_hall, ov / st_area)

    nh = max(len(non_hall), 1)
    hc = max(hab_cnt, 1)
    feats = [
        W, D, floor_area, pitch, knee, ridge, n_dorm, roof_usable_share,
        float(len(brief_rooms)), float(n_all), float(len(non_hall)), float(missing_n),
        wanted_sum, wanted_sum / max(usable_floor, 1.0), hall_area_share,
        float(np.mean(rel_errs)) if rel_errs else 0.0,
        float(np.max(rel_errs)) if rel_errs else 0.0,
        float(np.sum(rel_errs)) if rel_errs else 0.0,
        float(np.mean(aspects)) if aspects else 1.0,
        float(np.max(aspects)) if aspects else 1.0,
        over_aspect / nh, narrow_cnt / nh,
        float(np.min(min_sides)) if min_sides else 0.0,
        float(np.mean(min_sides)) if min_sides else 0.0,
        float(np.mean(usable_shares)) if usable_shares else 0.0,
        float(np.min(usable_shares)) if usable_shares else 0.0,
        lbo_pass / hc,
        float(np.mean(sleep_hs)) if sleep_hs else 0.0,
        float(np.mean(bath_hs)) if bath_hs else 0.0,
        float(np.mean(living_hs)) if living_hs else 0.0,
        low_eave_hab / hc,
        float(np.mean(bath_tall_fracs)) if bath_tall_fracs else 0.0,
        float(np.mean(sleep_tall_fracs)) if sleep_tall_fracs else 0.0,
        daylight_ok / hc, direct_hall / nh,
        float(np.mean(reach_dists)) if reach_dists else 4.0,
        float(np.max(reach_dists)) if reach_dists else 4.0,
        unreachable / nh,
        walkthrough / max(len(sleep_idxs), 1),
        walkthrough_any / max(len(nopass_idxs), 1),
        hall_center_offset,
        bath_adj_sleep, kitchen_adj_living, stair_in_hall,
    ]
    return np.asarray(feats, dtype=np.float32)


class PairwiseLayoutRanker(nn.Module):
    """Residual MLP scoring (roof, brief, layout) -> scalar quality score, trained with pairwise Bradley-Terry + SmoothL1."""
    def __init__(self, in_dim: int, hidden: int = 128, dropout: float = 0.15):
        super().__init__()
        self.in_proj = nn.Sequential(nn.Linear(in_dim, hidden), nn.LayerNorm(hidden), nn.GELU())
        self.block1 = nn.Sequential(nn.Linear(hidden, hidden), nn.LayerNorm(hidden), nn.GELU(), nn.Dropout(dropout), nn.Linear(hidden, hidden), nn.LayerNorm(hidden))
        self.block2 = nn.Sequential(nn.Linear(hidden, hidden), nn.LayerNorm(hidden), nn.GELU(), nn.Dropout(dropout), nn.Linear(hidden, hidden), nn.LayerNorm(hidden))
        self.act = nn.GELU()
        self.head = nn.Linear(hidden, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = self.in_proj(x)
        h = self.act(h + self.block1(h))
        h = self.act(h + self.block2(h))
        return self.head(h).squeeze(-1)


def ndcg_at_k(true_scores: np.ndarray, pred_scores: np.ndarray, k: int = 3) -> float:
    order = np.argsort(-pred_scores)[:k]
    ideal = np.argsort(-true_scores)[:k]
    gains = np.maximum(0.0, true_scores[order])
    igains = np.maximum(0.0, true_scores[ideal])
    discounts = 1.0 / np.log2(np.arange(2, len(gains) + 2))
    idcg = float(np.sum(igains * discounts))
    return float(np.sum(gains * discounts) / idcg) if idcg > 1e-9 else 1.0


def evaluate_predictions(tasks_data: list[dict], pred_by_task: dict[str, np.ndarray], pairs_rows: list[dict]) -> dict:
    top1_scores = []
    oracle_scores = []
    exact_top1 = 0
    ndcgs = []
    spearmans = []
    all_pair_ok = 0
    all_pair_tot = 0

    for t in tasks_data:
        tid = t["task"]
        y = t["y"]
        p = pred_by_task[tid]
        best_pred_idx = int(np.argmax(p))
        best_true_idx = int(np.argmax(y))
        top1_scores.append(float(y[best_pred_idx]))
        oracle_scores.append(float(y[best_true_idx]))
        if abs(y[best_pred_idx] - y[best_true_idx]) < 1e-6:
            exact_top1 += 1
        ndcgs.append(ndcg_at_k(y, p, k=min(3, len(y))))
        if len(y) >= 3 and np.std(y) > 1e-6 and np.std(p) > 1e-6:
            r = spearmanr(y, p).statistic
            if not math.isnan(r):
                spearmans.append(float(r))
        # All within-task pairs with real score difference >= 0.01
        for i in range(len(y)):
            for j in range(i + 1, len(y)):
                if abs(y[i] - y[j]) >= 0.01:
                    all_pair_tot += 1
                    if (y[i] > y[j] and p[i] > p[j]) or (y[j] > y[i] and p[j] > p[i]):
                        all_pair_ok += 1

    # Held-out pairs.jsonl accuracy (gap >= 0.08)
    pair_ok = 0
    pair_tot = 0
    by_tid = {t["task"]: t for t in tasks_data}
    for pr in pairs_rows:
        t = by_tid.get(pr["task"])
        if not t:
            continue
        p = pred_by_task[t["task"]]
        # Best is index 0 in variants.jsonl; find chosen/rejected by score match
        ci = int(np.argmin(np.abs(t["y"] - float(pr["chosen_score"]))))
        ri = int(np.argmin(np.abs(t["y"] - float(pr["rejected_score"]))))
        if ci == ri:
            continue
        pair_tot += 1
        if p[ci] > p[ri]:
            pair_ok += 1

    mean_top1 = float(np.mean(top1_scores))
    mean_oracle = float(np.mean(oracle_scores))
    return {
        "tasks": len(tasks_data),
        "meanTop1Score": round(mean_top1, 4),
        "meanOracleScore": round(mean_oracle, 4),
        "meanRegret": round(mean_oracle - mean_top1, 4),
        "top1ExactAcc": round(exact_top1 / max(len(tasks_data), 1), 4),
        "ndcg3": round(float(np.mean(ndcgs)), 4),
        "spearman": round(float(np.mean(spearmans)) if spearmans else 0.0, 4),
        "allPairsAcc": round(all_pair_ok / max(all_pair_tot, 1), 4),
        "allPairsTotal": all_pair_tot,
        "heldOutPairsAcc": round(pair_ok / max(pair_tot, 1), 4),
        "heldOutPairsTotal": pair_tot,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train PyTorch pairwise layout ranker + LightGBM baseline.")
    parser.add_argument("--data-dir", type=Path, default=OUT_DIR, help="Directory with variants.jsonl and pairs.jsonl")
    parser.add_argument("--epochs", type=int, default=60)
    args = parser.parse_args()

    data_dir = args.data_dir.resolve()
    variants_path = data_dir / "variants.jsonl"
    pairs_path = data_dir / "pairs.jsonl"
    model_out = data_dir / "ranker_pytorch.pt"
    results_out = data_dir / "ranker_results.json"

    seed_everything(SEED)
    t_start = time.time()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu"
    print(f"Device: {device} ({gpu_name}) | data: {data_dir}")

    # 1. Load variants.jsonl & extract leak-free features
    print("Extracting leak-free geometric features from variants.jsonl...")
    t_feat = time.time()
    splits: dict[str, list[dict]] = {"train": [], "val": [], "test": []}
    with open(variants_path, encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            cands = row["candidates"]
            if len(cands) < 2:
                continue
            rcache: dict = {}
            X = np.stack([extract_features(row["room"], row["brief"], c["plan"], rcache) for c in cands], axis=0)
            y = np.asarray([float(c["score"]) for c in cands], dtype=np.float32)
            splits[row["set"]].append({"task": row["task"], "X": X, "y": y})
    feat_s = time.time() - t_feat
    print(f"Features extracted in {feat_s:.1f}s | tasks: train={len(splits['train'])}, val={len(splits['val'])}, test={len(splits['test'])}")

    pairs_by_split: dict[str, list[dict]] = {"train": [], "val": [], "test": []}
    if pairs_path.exists():
        with open(pairs_path, encoding="utf-8") as fh:
            for line in fh:
                if not line.strip():
                    continue
                pr = json.loads(line)
                pairs_by_split[pr["set"]].append(pr)

    # Fit standardizer strictly on train split
    X_train_all = np.concatenate([t["X"] for t in splits["train"]], axis=0)
    y_train_all = np.concatenate([t["y"] for t in splits["train"]], axis=0)
    mu = X_train_all.mean(axis=0, keepdims=True)
    sd = np.where(X_train_all.std(axis=0, keepdims=True) < 1e-6, 1.0, X_train_all.std(axis=0, keepdims=True))

    def norm(x: np.ndarray) -> np.ndarray:
        return ((x - mu) / sd).astype(np.float32)

    # Build within-task training pairs (better, worse) with score diff >= 0.015
    pair_hi, pair_lo, pair_w = [], [], []
    for t in splits["train"]:
        Xn = norm(t["X"])
        y = t["y"]
        n = len(y)
        for i in range(n):
            for j in range(i + 1, n):
                diff = float(y[i] - y[j])
                if abs(diff) >= 0.015:
                    hi, lo = (i, j) if diff > 0 else (j, i)
                    pair_hi.append(Xn[hi])
                    pair_lo.append(Xn[lo])
                    pair_w.append(min(1.0, abs(diff) * 5.0))
    P_hi = torch.from_numpy(np.stack(pair_hi)).to(device)
    P_lo = torch.from_numpy(np.stack(pair_lo)).to(device)
    P_w = torch.from_numpy(np.asarray(pair_w, dtype=np.float32)).to(device)
    X_tr_t = torch.from_numpy(norm(X_train_all)).to(device)
    y_tr_t = torch.from_numpy(y_train_all).to(device)
    print(f"Training pairs built from train split: {len(pair_hi):,} pairs across {len(splits['train']):,} tasks")

    # 2. Train PyTorch Pairwise Neural Ranker on CUDA
    t_pt = time.time()
    model = PairwiseLayoutRanker(in_dim=len(FEATURE_NAMES), hidden=160, dropout=0.15).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-3)
    epochs = args.epochs
    batch_pairs = min(2048, max(64, len(pair_hi) // 4))
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs)
    bce = nn.BCEWithLogitsLoss(reduction="none")
    huber = nn.SmoothL1Loss(beta=0.05)

    best_val_ndcg = -1.0
    best_state = None
    best_epoch = 0

    for ep in range(1, epochs + 1):
        model.train()
        perm = torch.randperm(len(P_hi), device=device)
        for start in range(0, len(P_hi), batch_pairs):
            idx = perm[start : start + batch_pairs]
            s_hi = model(P_hi[idx])
            s_lo = model(P_lo[idx])
            # Bradley-Terry pairwise ranking loss (scaled logits)
            loss_pair = (bce((s_hi - s_lo) * 8.0, torch.ones_like(s_hi)) * P_w[idx]).mean()
            # Auxiliary regression on a mini-batch of layouts so scores remain calibrated in [0, 1]
            r_idx = torch.randint(0, len(X_tr_t), (min(512, len(X_tr_t)),), device=device)
            loss_reg = huber(model(X_tr_t[r_idx]), y_tr_t[r_idx])
            loss = loss_pair + 2.0 * loss_reg
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            opt.step()
        sched.step()

        if ep % 5 == 0 or ep == epochs:
            model.eval()
            with torch.no_grad():
                val_preds = {t["task"]: model(torch.from_numpy(norm(t["X"])).to(device)).cpu().numpy() for t in splits["val"]}
            val_m = evaluate_predictions(splits["val"], val_preds, pairs_by_split["val"])
            if val_m["meanTop1Score"] > best_val_ndcg:
                best_val_ndcg = val_m["meanTop1Score"]
                best_epoch = ep
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            if ep % 15 == 0 or ep == epochs:
                print(f"  epoch {ep:02d} | val top1={val_m['meanTop1Score']:.4f} pairs={val_m['heldOutPairsAcc']:.4f} exact={val_m['top1ExactAcc']:.4f}")

    pt_train_s = time.time() - t_pt
    model.load_state_dict(best_state)
    model.eval()

    # Measure PyTorch inference on held-out test set
    t_inf = time.time()
    with torch.no_grad():
        pt_test_preds = {t["task"]: model(torch.from_numpy(norm(t["X"])).to(device)).cpu().numpy() for t in splits["test"]}
        pt_inf_ms = ((time.time() - t_inf) / max(len(splits["test"]), 1)) * 1000.0
        pt_val_preds = {t["task"]: model(torch.from_numpy(norm(t["X"])).to(device)).cpu().numpy() for t in splits["val"]}
    pt_test = evaluate_predictions(splits["test"], pt_test_preds, pairs_by_split["test"])
    pt_val = evaluate_predictions(splits["val"], pt_val_preds, pairs_by_split["val"])

    torch.save(
        {
            "state_dict": best_state,
            "feature_names": FEATURE_NAMES,
            "mu": mu.squeeze(0).tolist(),
            "sd": sd.squeeze(0).tolist(),
            "hidden": 160,
            "best_epoch": best_epoch,
            "test_metrics": pt_test,
        },
        model_out,
    )

    # 3. LightGBM LambdaRank / Regressor baseline on the exact same features & split
    t_lgb = time.time()
    X_val_all = np.concatenate([t["X"] for t in splits["val"]], axis=0)
    y_val_all = np.concatenate([t["y"] for t in splits["val"]], axis=0)
    reg = lgb.LGBMRegressor(
        n_estimators=500,
        learning_rate=0.05,
        num_leaves=31,
        subsample_for_bin=50000,
        colsample_bytree=0.85,
        subsample=0.85,
        random_state=SEED,
        verbose=-1,
    )
    reg.fit(X_train_all, y_train_all, eval_set=[(X_val_all, y_val_all)], callbacks=[lgb.early_stopping(40, verbose=False)])
    lgb_train_s = time.time() - t_lgb
    lgb_test_preds = {t["task"]: reg.predict(t["X"]) for t in splits["test"]}
    lgb_test = evaluate_predictions(splits["test"], lgb_test_preds, pairs_by_split["test"])

    # Feature importance (top 10)
    imp = sorted(zip(FEATURE_NAMES, reg.feature_importances_.tolist()), key=lambda kv: -kv[1])[:10]

    # 4. Random selection baseline (averaged over 50 seeds on the 267 test tasks)
    rng = np.random.default_rng(SEED)
    rand_top1, rand_exact, rand_ndcg = [], [], []
    for _ in range(50):
        rp = {t["task"]: rng.random(len(t["y"])) for t in splits["test"]}
        rm = evaluate_predictions(splits["test"], rp, pairs_by_split["test"])
        rand_top1.append(rm["meanTop1Score"])
        rand_exact.append(rm["top1ExactAcc"])
        rand_ndcg.append(rm["ndcg3"])
    random_test = {
        "tasks": len(splits["test"]),
        "meanTop1Score": round(float(np.mean(rand_top1)), 4),
        "meanOracleScore": pt_test["meanOracleScore"],
        "meanRegret": round(pt_test["meanOracleScore"] - float(np.mean(rand_top1)), 4),
        "top1ExactAcc": round(float(np.mean(rand_exact)), 4),
        "ndcg3": round(float(np.mean(rand_ndcg)), 4),
        "heldOutPairsAcc": 0.5,
    }

    report = {
        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "device": gpu_name,
        "features": len(FEATURE_NAMES),
        "featureExtractSec": round(feat_s, 1),
        "split": {k: len(v) for k, v in splits.items()},
        "trainPairs": len(pair_hi),
        "pytorch": {
            "arch": "PairwiseLayoutRanker (Residual MLP, 160 hidden, Bradley-Terry + SmoothL1)",
            "bestEpoch": best_epoch,
            "trainSec": round(pt_train_s, 1),
            "testInferMsPerTask": round(pt_inf_ms, 2),
            "val": pt_val,
            "test": pt_test,
        },
        "lightgbm": {
            "trainSec": round(lgb_train_s, 1),
            "bestIteration": int(reg.best_iteration_ or 500),
            "test": lgb_test,
            "topFeatures": [{"name": k, "importance": v} for k, v in imp],
        },
        "random": {"test": random_test},
        "notes": "Zero target leakage: features use only raw roof parameters, brief, and candidate room boxes; split strictly by task so no test roof or brief is seen during training.",
        "totalSec": round(time.time() - t_start, 1),
    }

    with open(results_out, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2)
    print(f"\n=== HELD-OUT TEST RESULTS ({len(splits['test'])} unseen roofs & briefs) ===")
    print(f"Random baseline : top1={random_test['meanTop1Score']:.4f}  regret={random_test['meanRegret']:.4f}  exact={random_test['top1ExactAcc']:.1%}  pairs={random_test['heldOutPairsAcc']:.1%}")
    print(f"PyTorch Ranker  : top1={pt_test['meanTop1Score']:.4f}  regret={pt_test['meanRegret']:.4f}  exact={pt_test['top1ExactAcc']:.1%}  pairs={pt_test['heldOutPairsAcc']:.1%}  allPairs={pt_test['allPairsAcc']:.1%}  ({pt_train_s:.1f}s on {gpu_name})")
    print(f"LightGBM Base   : top1={lgb_test['meanTop1Score']:.4f}  regret={lgb_test['meanRegret']:.4f}  exact={lgb_test['top1ExactAcc']:.1%}  pairs={lgb_test['heldOutPairsAcc']:.1%}  allPairs={lgb_test['allPairsAcc']:.1%}  ({lgb_train_s:.1f}s)")
    print(f"Oracle ceiling  : top1={pt_test['meanOracleScore']:.4f}")
    print("Saved:", model_out, "and", results_out)


if __name__ == "__main__":
    main()
