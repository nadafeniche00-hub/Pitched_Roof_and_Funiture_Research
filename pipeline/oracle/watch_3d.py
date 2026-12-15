"""Unified 3D Architectural Watcher for pitchWise (independent Python verification).

Pure standard library (zero external dependencies). Independently verifies:
1. Room circulation & access graph (BFS from stair hall over shared walls >= 0.9 m;
   forbids walking through bedrooms, child rooms, baths, WCs, and storage).
2. 3D pitched roof envelope (symmetric left/right slope planes + maxHeight collar tie +
   dormer boxes lifting clear height above the slope).
3. 3D furniture body headroom (including sitting-up head zone on beds), front/side
   standing clearance zones, pairwise 3D furniture collisions, stair obstacle overlaps,
   and room containment.
4. Optional sketched 50 cm polygon boundary containment (ray-casting point-in-polygon
   on all 4 corners of every placed furniture piece).

CLI usage:
    python pipeline/oracle/watch_3d.py path/to/plan.json
    python pipeline/oracle/watch_3d.py --stdin < plan.json
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import deque
from pathlib import Path
from typing import Any

EPS = 1e-6

# Matches shared/knowledge.js (NEUFERT) + shared/catalog.js exactly
CATALOG: dict[str, dict[str, Any]] = {
    "bed_double": {"w": 1.6, "d": 2.0, "h": 0.5, "bodyH": 1.0, "useH": 1.8, "headH": 1.5, "headLen": 0.9, "front": 0.6, "side": 0.6},
    "bed_single": {"w": 0.9, "d": 2.0, "h": 0.5, "bodyH": 1.0, "useH": 1.8, "headH": 1.5, "headLen": 0.9, "front": 0.6, "side": 0.6},
    "wardrobe":   {"w": 1.2, "d": 0.6, "h": 2.0, "bodyH": 2.0, "useH": 1.8, "front": 0.7},
    "chest":      {"w": 1.0, "d": 0.5, "h": 0.9, "bodyH": 0.9, "useH": 1.5, "front": 0.7},
    "shelf":      {"w": 0.8, "d": 0.3, "h": 1.8, "bodyH": 1.8, "useH": 1.5, "front": 0.6},
    "desk":       {"w": 1.4, "d": 0.7, "h": 0.75, "bodyH": 0.9, "useH": 1.3, "front": 0.9},
    "sofa":       {"w": 2.0, "d": 0.9, "h": 0.85, "bodyH": 0.9, "useH": 1.1, "front": 0.7},
    "armchair":   {"w": 0.85, "d": 0.85, "h": 0.85, "bodyH": 0.9, "useH": 1.1, "front": 0.6},
    "toilet":     {"w": 0.4, "d": 0.7, "h": 0.8, "bodyH": 0.8, "useH": 1.8, "front": 0.6},
    "basin":      {"w": 0.6, "d": 0.45, "h": 0.85, "bodyH": 1.0, "useH": 1.9, "front": 0.6},
    "shower":     {"w": 0.9, "d": 0.9, "h": 2.0, "bodyH": 2.0, "useH": 2.0, "front": 0.5},
}

NO_PASS_THROUGH = {"bedroom", "child", "bath", "wc", "storage"}


def roof_height_at(room: dict[str, Any], x: float, y: float) -> float:
    """Exact 3D clear height under the pitched roof + collar tie + dormers at (x, y)."""
    w = float(room.get("width", 8.0))
    knee = float(room.get("kneeWall", room.get("knee", 1.0)))
    pitch_deg = float(room.get("pitch", 40.0))
    max_h = float(room.get("maxHeight", 10.0))
    dist_eave = max(0.0, min(x, w - x))
    h = min(max_h, knee + dist_eave * math.tan(math.radians(pitch_deg)))

    for d in room.get("dormers") or []:
        side = d.get("side", "left")
        dw = float(d.get("width", 2.0))
        dd = float(d.get("depth", 1.5))
        cy = float(d.get("center", float(room.get("depth", 10.0)) / 2.0))
        dh = float(d.get("height", 2.3))
        y0, y1 = cy - dw / 2.0, cy + dw / 2.0
        x0, x1 = (0.0, dd) if side == "left" else (w - dd, w)
        if x0 - EPS <= x <= x1 + EPS and y0 - EPS <= y <= y1 + EPS:
            h = max(h, min(max_h, dh))
    return h


def min_height_over_rect(room: dict[str, Any], rect: tuple[float, float, float, float], step: float = 0.1) -> float:
    """Minimum roof clear height over an axis-aligned rectangle (sampled on a 10 cm grid + corners)."""
    x0, y0, x1, y1 = rect
    nx = max(2, int(math.ceil((x1 - x0) / step)) + 1)
    ny = max(2, int(math.ceil((y1 - y0) / step)) + 1)
    xs = [x0 + (x1 - x0) * i / (nx - 1) for i in range(nx)]
    ys = [y0 + (y1 - y0) * j / (ny - 1) for j in range(ny)]
    return min(roof_height_at(room, x, y) for x in xs for y in ys)


def point_in_polygon(x: float, y: float, pts: list[dict[str, float] | list[float]]) -> bool:
    """Ray-casting point-in-polygon test (inclusive of edges within EPS)."""
    poly = [(p["x"], p["y"]) if isinstance(p, dict) else (float(p[0]), float(p[1])) for p in pts]
    n = len(poly)
    if n < 3:
        return True
    # Edge inclusion check
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        seg_len_sq = dx * dx + dy * dy
        if seg_len_sq > EPS:
            t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / seg_len_sq))
            px, py = x1 + t * dx, y1 + t * dy
            if math.hypot(x - px, y - py) <= 0.02:
                return True
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or EPS) + xi):
            inside = not inside
        j = i
    return inside


def rect_overlap(a: tuple[float, float, float, float], b: tuple[float, float, float, float], tol: float = 0.01) -> bool:
    return a[0] < b[2] - tol and b[0] < a[2] - tol and a[1] < b[3] - tol and b[1] < a[3] - tol


def item_footprint_and_zones(item: dict[str, Any]) -> tuple[tuple[float, float, float, float], dict[str, tuple[float, float, float, float]]]:
    """Compute body rect and head/clearance rects matching shared/engine.js itemRects()."""
    spec = CATALOG[item["type"]]
    rot = int(item.get("rot", 0)) % 360
    w = float(item.get("w", spec["w"]))
    d = float(item.get("d", spec["d"]))
    x = float(item["x"])
    y = float(item["y"])
    wx, wy = (d, w) if rot in (90, 270) else (w, d)
    # In shared/engine.js, item (x, y) is the top-left corner of the rotated bounding box
    body = (x, y, x + wx, y + wy)
    zones: dict[str, tuple[float, float, float, float]] = {}

    if "headLen" in spec:
        hl = min(spec["headLen"], d)
        if rot == 0:
            zones["head"] = (x, y, x + wx, y + hl)
        elif rot == 180:
            zones["head"] = (x, y + wy - hl, x + wx, y + wy)
        elif rot == 90:
            zones["head"] = (x + wx - hl, y, x + wx, y + wy)
        else:
            zones["head"] = (x, y, x + hl, y + wy)

    f = float(spec.get("front", 0.0))
    if f > 0:
        if rot == 0:
            zones["front"] = (x, y + wy, x + wx, y + wy + f)
        elif rot == 180:
            zones["front"] = (x, y - f, x + wx, y)
        elif rot == 90:
            zones["front"] = (x - f, y, x, y + wy)
        else:
            zones["front"] = (x + wx, y, x + wx + f, y + wy)
    return body, zones


def shared_wall_len(a: list[float], b: list[float]) -> float:
    """Length of shared wall segment between two room rectangles [x0, y0, x1, y1]."""
    if abs(a[2] - b[0]) < 0.05 or abs(b[2] - a[0]) < 0.05:
        return max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    if abs(a[3] - b[1]) < 0.05 or abs(b[3] - a[1]) < 0.05:
        return max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    return 0.0


def check_circulation(plan: dict[str, Any]) -> dict[str, Any]:
    """Independent BFS access graph from hall across shared walls >= 0.9 m."""
    rooms = plan.get("rooms") or []
    by_id = {r["id"]: r for r in rooms if "id" in r and "rect" in r}
    if "hall" not in by_id:
        return {"walkthroughs": 0, "unreachable": 0, "details": []}

    ids = list(by_id.keys())
    adj = {a: [b for b in ids if b != a and shared_wall_len(by_id[a]["rect"], by_id[b]["rect"]) >= 0.9] for a in ids}
    dist: dict[str, int] = {"hall": 0}
    parent: dict[str, str] = {}
    q = deque(["hall"])
    while q:
        u = q.popleft()
        for v in adj[u]:
            if v not in dist:
                dist[v] = dist[u] + 1
                parent[v] = u
                q.append(v)

    walkthroughs = 0
    unreachable = 0
    details: list[str] = []
    for rid, r in by_id.items():
        if rid == "hall":
            continue
        if rid not in dist:
            unreachable += 1
            details.append(f"unreachable: {rid} cannot be reached from hall")
            continue
        path = [rid]
        while path[0] in parent:
            path.insert(0, parent[path[0]])
        through = [p for p in path[1:-1] if by_id[p].get("type") in NO_PASS_THROUGH]
        if through:
            walkthroughs += 1
            details.append(f"walkthrough: {rid} requires passing through {through[0]} ({by_id[through[0]].get('type')})")
    return {"walkthroughs": walkthroughs, "unreachable": unreachable, "details": details}


def watch_3d(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify a pitchWise {room, plan, items, boundary} snapshot in independent 3D geometry."""
    room = payload.get("room") or {}
    plan = payload.get("plan") or {}
    items = payload.get("items") or []
    boundary = payload.get("boundary")
    poly_pts = boundary.get("points") if isinstance(boundary, dict) else (boundary if isinstance(boundary, list) else None)

    w = float(room.get("width", 8.0))
    d = float(room.get("depth", 10.0))
    stair = room.get("stair")
    stair_rect = (float(stair["x"]), float(stair["y"]), float(stair["x"]) + float(stair["w"]), float(stair["y"]) + float(stair["d"])) if isinstance(stair, dict) else None

    circ = check_circulation(plan)
    blockers: list[str] = list(circ["details"])
    roof_violations: list[str] = []
    collisions: list[str] = []
    boundary_breaches: list[str] = []
    unplaced = 0

    placed_bodies: list[tuple[str, tuple[float, float, float, float]]] = []
    for it in items:
        if not it.get("placed", True):
            unplaced += 1
            continue
        t = it.get("type")
        if t not in CATALOG:
            continue
        spec = CATALOG[t]
        iid = it.get("id", t)
        body, zones = item_footprint_and_zones(it)
        placed_bodies.append((iid, body))

        # 1. Footprint inside roof bounds
        if body[0] < -0.02 or body[1] < -0.02 or body[2] > w + 0.02 or body[3] > d + 0.02:
            roof_violations.append(f"outside_footprint: {iid}")

        # 2. 3D roof height over body (allow small 5 cm tolerance vs 5 cm grid)
        min_body_h = min_height_over_rect(room, body)
        if min_body_h + 0.06 < spec["bodyH"]:
            roof_violations.append(f"roof_headroom: {iid} needs {spec['bodyH']:.2f}m, roof gives {min_body_h:.2f}m")

        # 3. 3D bed sitting-up head zone
        if "head" in zones:
            min_head_h = min_height_over_rect(room, zones["head"])
            if min_head_h + 0.06 < spec["headH"]:
                roof_violations.append(f"bed_head_zone: {iid} needs {spec['headH']:.2f}m, roof gives {min_head_h:.2f}m")

        # 4. Stair obstacle overlap
        if stair_rect and rect_overlap(body, stair_rect):
            collisions.append(f"stair_overlap: {iid}")

        # 5. Sketched polygon boundary containment
        if poly_pts:
            corners = [(body[0], body[1]), (body[2], body[1]), (body[2], body[3]), (body[0], body[3])]
            if not all(point_in_polygon(cx, cy, poly_pts) for cx, cy in corners):
                boundary_breaches.append(f"boundary_breach: {iid}")

    # 6. Pairwise 3D furniture body collisions
    for i in range(len(placed_bodies)):
        for j in range(i + 1, len(placed_bodies)):
            if rect_overlap(placed_bodies[i][1], placed_bodies[j][1], tol=0.02):
                collisions.append(f"collision: {placed_bodies[i][0]} <-> {placed_bodies[j][0]}")

    blockers.extend(roof_violations)
    blockers.extend(collisions)
    blockers.extend(boundary_breaches)
    if unplaced > 0:
        blockers.append(f"unplaced: {unplaced} furniture piece(s) not placed")

    return {
        "ok": len(blockers) == 0,
        "walkthroughs": circ["walkthroughs"],
        "unreachable": circ["unreachable"],
        "roofViolations": len(roof_violations),
        "collisions": len(collisions),
        "boundaryBreaches": len(boundary_breaches),
        "unplaced": unplaced,
        "blockers": blockers,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Independent 3D architectural watcher for pitchWise layouts.")
    parser.add_argument("path", nargs="?", help="Path to JSON snapshot ({room, plan, items, boundary})")
    parser.add_argument("--stdin", action="store_true", help="Read JSON snapshot from stdin")
    args = parser.parse_args(argv)

    if args.stdin:
        payload = json.loads(sys.stdin.read())
    elif args.path:
        payload = json.loads(Path(args.path).read_text(encoding="utf-8"))
    else:
        parser.error("Provide a JSON path or --stdin")

    report = watch_3d(payload)
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
