"""Watch layout files and verify every layout again in 3D.

    python watch.py                  watch data/runs/ and check new or changed *.json files
    python watch.py --once           check what is there, then stop (exit code 1 if something fails)
    python watch.py PATH [--obj]     watch another folder or file; --obj also exports 3D models

A file holds either {"attic": {...}, "layout": {"items": [...]}} or a run with {"results": [...]}
whose entries have "attic" and "layout". Reports go to data/watch/. Standard library only.

This is a second implementation on purpose: it does not use the JavaScript checker. Roofs are planes,
furniture and free zones are 3D boxes. It does NOT repeat the walking-access test, and it checks the
simplified attic model, not a Revit, IFC or Unreal model. All sizes are design assumptions.
"""
import argparse
import json
import math
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
EPS = 1e-6
# w, d: footprint. h: height of the object itself. clear: height needed above the footprint.
# use, use_h: depth and height of the free volume in front. Keep in step with layout.mjs.
SIZES = {
    "bed_double":   dict(w=2.0, d=1.4, h=0.60, clear=1.0, use=0.6, use_h=1.5),
    "bed_single":   dict(w=2.0, d=0.9, h=0.60, clear=1.0, use=0.6, use_h=1.5),
    "desk":         dict(w=1.4, d=0.7, h=0.75, clear=1.3, use=0.8, use_h=1.9),
    "wardrobe":     dict(w=1.2, d=0.6, h=2.00, clear=2.0, use=0.7, use_h=1.9),
    "sofa":         dict(w=1.8, d=0.9, h=0.85, clear=1.3, use=0.6, use_h=1.7),
    "low_shelf":    dict(w=1.2, d=0.4, h=0.90, clear=0.9, use=0.5, use_h=1.0),
    "knee_drawers": dict(w=1.2, d=0.5, h=0.60, clear=0.6, use=0.6, use_h=0.9),
}
BRIEFS = {
    "bedroom": ["bed_double", "wardrobe", "knee_drawers"],
    "study": ["desk", "low_shelf", "sofa"],
    "guest": ["bed_single", "desk", "knee_drawers"],
    "kids": ["bed_single", "desk", "low_shelf"],
}


def box(x0, y0, x1, y1, height):
    """An axis-aligned 3D box standing on the floor: (min corner, max corner)."""
    return ((x0, y0, 0.0), (x1, y1, height))


def solids(item):
    """The footprint rectangle and the free rectangle in front of one item."""
    s = SIZES[item["type"]]
    x, y, rot = item["x"], item["y"], item["rot"]
    wx, wy = (s["d"], s["w"]) if rot in (90, 270) else (s["w"], s["d"])
    foot = (x, y, x + wx, y + wy)
    u = s["use"]
    front = {0: (x, y + wy, x + wx, y + wy + u), 180: (x, y - u, x + wx, y),
             90: (x + wx, y, x + wx + u, y + wy), 270: (x - u, y, x, y + wy)}[rot]
    return foot, front


def roof_planes(attic):
    """Each roof face as (unit normal pointing out, offset): a point is inside if n.p <= offset."""
    slope = math.radians(attic["pitch"])
    s, c = math.sin(slope), math.cos(slope)
    return [
        ((-s, 0.0, c), c * attic["knee"]),                          # left face
        ((s, 0.0, c), c * attic["knee"] + s * attic["width"]),      # right face
    ]


def corners(b):
    return [(x, y, z) for x in (b[0][0], b[1][0]) for y in (b[0][1], b[1][1]) for z in (b[0][2], b[1][2])]


def through_roof(attic, b):
    """How far (m, measured square to the roof) the worst corner sticks out. The room is convex,
    so a box is inside exactly when all its corners are."""
    return max(sum(n[i] * p[i] for i in range(3)) - offset for n, offset in roof_planes(attic) for p in corners(b))


def intersect(a, b):
    return all(a[0][i] < b[1][i] - EPS and b[0][i] < a[1][i] - EPS for i in range(3))


def leaves_room(attic, rect):
    x0, y0, x1, y1 = rect
    return x0 < -EPS or y0 < -EPS or x1 > attic["width"] + EPS or y1 > attic["length"] + EPS


def number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def verify(attic, layout):
    """Returns a list of problems; an empty list means the 3D geometry is fine."""
    items = layout.get("items") if isinstance(layout, dict) else None
    if not isinstance(items, list):
        return ["format: no items list"]
    for it in items:
        if not (isinstance(it, dict) and it.get("type") in SIZES and number(it.get("x")) and number(it.get("y"))
                and it.get("rot") in (0, 90, 180, 270)):
            return [f"format: bad item {it}"]

    problems = []
    wanted = list(BRIEFS[attic["brief"]])
    for it in items:
        if it["type"] in wanted:
            wanted.remove(it["type"])
    problems += [f"missing: {t}" for t in wanted]

    tall = 100.0  # stair openings, chimneys and the landing are kept free over the full height
    blocked = [box(o["x0"], o["y0"], o["x1"], o["y1"], tall) for o in attic["obstacles"]]
    landing = attic["landing"]
    landing = box(landing["x0"], landing["y0"], landing["x1"], landing["y1"], tall)

    shapes = [solids(it) for it in items]
    for i, (it, (foot, front)) in enumerate(zip(items, shapes)):
        s, name = SIZES[it["type"]], f'{it["type"]}#{i}'
        body = box(*foot, s["h"])
        for label, volume, rect in (("object", body, foot), ("clearance", box(*foot, s["clear"]), foot),
                                    ("free zone", box(*front, s["use_h"]), front)):
            if leaves_room(attic, rect):
                problems.append(f"outside: {name} {label} leaves the room")
            elif through_roof(attic, volume) > EPS:
                problems.append(f"roof: {name} {label} cuts the roof by {through_roof(attic, volume):.2f} m")
        if any(intersect(body, o) for o in blocked):
            problems.append(f"obstacle: {name} overlaps the stair or chimney")
        if intersect(body, landing):
            problems.append(f"landing: {name} covers the stair landing")
        if any(intersect(box(*front, s["use_h"]), o) for o in blocked):
            problems.append(f"free zone: {name} meets the stair or chimney")
        for j, (other, (other_foot, _)) in enumerate(zip(items, shapes)):
            if i == j:
                continue
            other_body = box(*other_foot, SIZES[other["type"]]["h"])
            if j > i and intersect(body, other_body):
                problems.append(f'collision: {name} with {other["type"]}#{j}')
            if intersect(box(*front, s["use_h"]), other_body):
                problems.append(f'free zone: {name} is blocked by {other["type"]}#{j}')
    return problems


def obj_text(attic, layout):
    """A simple 3D model (Wavefront OBJ, Y up) of the roof, floor, obstacles and furniture."""
    lines, count = [], 0

    def mesh(name, points, faces):
        nonlocal count
        lines.append(f"o {name}")
        lines.extend(f"v {x:.3f} {z:.3f} {-y:.3f}" for x, y, z in points)
        lines.extend("f " + " ".join(str(count + k + 1) for k in face) for face in faces)
        count += len(points)

    w, length, knee = attic["width"], attic["length"], attic["knee"]
    ridge = knee + w / 2 * math.tan(math.radians(attic["pitch"]))
    mesh("floor", [(0, 0, 0), (w, 0, 0), (w, length, 0), (0, length, 0)], [(0, 1, 2, 3)])
    mesh("roof_left", [(0, 0, knee), (w / 2, 0, ridge), (w / 2, length, ridge), (0, length, knee)], [(0, 1, 2, 3)])
    mesh("roof_right", [(w, 0, knee), (w / 2, 0, ridge), (w / 2, length, ridge), (w, length, knee)], [(0, 1, 2, 3)])
    sides = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    for i, o in enumerate(attic["obstacles"]):
        height = 0.05 if o["type"] == "stair" else knee + min(o["x0"], w - o["x1"]) * math.tan(math.radians(attic["pitch"]))
        mesh(f'{o["type"]}_{i}', corners(box(o["x0"], o["y0"], o["x1"], o["y1"], max(0.05, height))), sides)
    for i, it in enumerate(layout["items"]):
        foot, _ = solids(it)
        mesh(f'{it["type"]}_{i}', corners(box(*foot, SIZES[it["type"]]["h"])), sides)
    return "\n".join(lines) + "\n"


def layouts_in(data):
    """(name, attic, layout, verdict claimed by the file or None) for every layout in a file."""
    entries = data.get("results", [data]) if isinstance(data, dict) else []
    for k, e in enumerate(entries):
        if isinstance(e, dict) and e.get("attic") and e.get("layout"):
            yield e.get("id") or e["attic"].get("id") or f"layout-{k}", e["attic"], e["layout"], e.get("valid")


def check_file(path, out, export):
    data = json.loads(path.read_text(encoding="utf-8"))
    report = []
    for name, attic, layout, claimed in layouts_in(data):
        try:
            problems = verify(attic, layout)
        except (KeyError, TypeError) as e:
            problems = [f"format: attic or layout is incomplete ({e})"]
        report.append({"id": name, "passes3d": not problems, "claimedValid": claimed, "problems": problems})
        if export and not any(p.startswith("format") for p in problems):
            out.mkdir(parents=True, exist_ok=True)
            safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in str(name))
            (out / f"{path.stem}-{safe}.obj").write_text(obj_text(attic, layout), encoding="utf-8")
    if not report:
        print(f"{path.name}: no layouts to check")
        return 0
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{path.stem}.report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    failed = [r for r in report if not r["passes3d"]]
    print(f"{path.name}: {len(report) - len(failed)} of {len(report)} layouts pass in 3D")
    for r in failed:
        note = "  ** DISAGREES with the file, which says valid **" if r["claimedValid"] else ""
        print(f"  FAIL {r['id']}{note}")
        for p in r["problems"]:
            print(f"    {p}")
    return len(failed)


def main():
    parser = argparse.ArgumentParser(description="Watch layout files and verify them in 3D.")
    parser.add_argument("path", nargs="?", default=str(HERE / "data" / "runs"))
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--obj", action="store_true", help="export an OBJ model for each layout")
    parser.add_argument("--interval", type=float, default=2.0)
    args = parser.parse_args()
    target, out = Path(args.path), HERE / "data" / "watch"
    if args.once and not target.exists():
        print(f"not found: {target}")
        return 2
    seen, failures, broken = {}, 0, 0
    if not args.once:
        print(f"watching {target} (Ctrl+C to stop)", flush=True)
    while True:
        files = [target] if target.is_file() else sorted(target.glob("*.json"))
        for path in files:
            try:
                stat = path.stat()
                stamp = (stat.st_mtime_ns, stat.st_size)
                if seen.get(path) == stamp:
                    continue
                seen[path] = stamp  # an unreadable file is tried again once it changes
                failures += check_file(path, out, args.obj)
            except (OSError, ValueError) as e:
                broken += 1
                print(f"{path.name}: cannot read yet ({e})")
        sys.stdout.flush()
        if args.once:
            return 1 if failures or broken or not seen else 0
        time.sleep(args.interval)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
