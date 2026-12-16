"""How well does our DINO read plans it was not made for? Real CAD drawings from FloorPlanCAD (Fan et al., ICCV 2021), next to our own drawings as the control.

    python server/training/test_dino_real.py scoring          made-up cases with a known answer (seconds, no graphics card)
    python server/training/test_dino_real.py control          our own test plans written in the FloorPlanCAD format and read back (no download)
    python server/training/test_dino_real.py fetch [--yes]    the labels (60 MB) and 300 drawings (about 22 MB); without --yes it only says what it would fetch
    python server/training/test_dino_real.py look             the first 100 drawings: for looking at and for choosing settings
    python server/training/test_dino_real.py final            the other 200: run once, this is the number to quote

Made for the GX10 (pipeline/notebooks/31_test_dino_real_plans.ipynb runs these in order); it takes at most GPU_GB (4) of the shared memory. Nothing is trained. Files go to pipeline/data/pitchwise/real_plans, which git ignores: FloorPlanCAD is for non-commercial use only
(CC BY-NC 4.0; the copy we read says CC BY-SA, the stricter one counts), so no drawing, label or weight made from it goes into the repository or into a product.
"""
import base64
import hashlib
import io
import json
import os
import random
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("REAL_PLANS", ROOT / "pipeline" / "data" / "pitchwise" / "real_plans"))
DINO = Path(os.environ.get("DINO_PLANS", ROOT / "pipeline" / "data" / "pitchwise" / "dino"))
REPO = "Voxel51/FloorPlanCAD"  # the test part of FloorPlanCAD as single PNG files with boxes
HOMES, OTHERS, LOOK = 200, 100, 100

# Their labels -> our classes. What is not comparable is NEUTRAL: it need not be found, and the named classes of ours are not wrong on it.
SAME = {"single_door": "door", "double_door": "door", "sliding_door": "door", "window": "window", "bay_window": "window", "stair": "stairs", "bed": "bed", "sofa": "sofa", "toilet": "toilet", "sink": "sink",
        "wardrobe": "cabinet", "high_cabinet": "cabinet", "half_height_cabinet": "cabinet"}
NEUTRAL = {"table": {"desk"}, "chair": {"armchair"}, "bedside_cupboard": {"cabinet"}, "tv_cabinet": {"cabinet"}, "blind_window": {"window"}, "opening_symbol": {"window", "door"}, "squat_toilet": {"toilet"},
           "urinal": {"toilet"}, "bath": {"shower"}, "bath_tub": {"shower"}}
ALSO = {"armchair": "sofa"}  # they have no armchair: a single seat is a sofa there
TESTED = ["bed", "cabinet", "sofa", "toilet", "sink", "window", "door", "stairs"]  # ours without a counterpart: desk, armchair, shower, eaves storage


# ---------------------------------------------------------------- scoring
def iou(a, b):
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def same_spot(a, b):
    """The middle of each box lies in the other: the right thing at the right place, even when the box is cut differently."""
    mid = lambda r: ((r[0] + r[2]) / 2, (r[1] + r[3]) / 2)  # noqa: E731
    inside = lambda p, r: r[0] <= p[0] <= r[2] and r[1] <= p[1] <= r[3]  # noqa: E731
    return inside(mid(a), b) and inside(mid(b), a)


def match(truth, got, fits):
    """One to one, the surest box first. -> [(truth index, box index)]"""
    pairs, free = [], set(range(len(truth)))
    for g in sorted(range(len(got)), key=lambda k: -got[k][1]):
        best = max((t for t in free if truth[t][0] == got[g][0] and fits(truth[t][1], got[g][2])), key=lambda t: iou(truth[t][1], got[g][2]), default=None)
        if best is not None:
            free.discard(best)
            pairs.append((best, g))
    return pairs


def judge(labels, found):
    """One drawing. labels: [(their label, box)], found: [(our class, score, box)] -> counts per class. A box that fits nothing is an error (the ArchCAD code leaves those out)."""
    truth = [(SAME[c], b) for c, b in labels if c in SAME]
    neutral = [(NEUTRAL[c], b) for c, b in labels if c in NEUTRAL]
    got = [(ALSO.get(c, c), s, b) for c, s, b in found]
    out = {c: {"of": 0, "right": 0, "overlap": 0.0, "spot": 0, "wrong": 0} for c in TESTED}
    pairs = match(truth, got, lambda a, b: iou(a, b) > 0.5)
    for c, _ in truth:
        out[c]["of"] += 1
    for t, g in pairs:
        out[truth[t][0]]["right"] += 1
        out[truth[t][0]]["overlap"] += iou(truth[t][1], got[g][2])
    for t, _ in match(truth, got, same_spot):
        out[truth[t][0]]["spot"] += 1
    used, invented, instead = {g for _, g in pairs}, {}, {}
    for g, (c, _, b) in enumerate(got):
        if g in used:
            continue
        if any((c in ok or found[g][0] in ok) and (iou(b, r) > 0.3 or same_spot(b, r)) for ok, r in neutral):
            continue
        if c in out:
            out[c]["wrong"] += 1
        else:
            invented[c] = invented.get(c, 0) + 1
        on = max(labels, key=lambda q: iou(q[1], b), default=None)
        what = on[0] if on and iou(on[1], b) > 0.3 else "nothing"
        instead[f"{c} on {what}"] = instead.get(f"{c} on {what}", 0) + 1
    return {"classes": out, "invented": invented, "instead": instead}


def total(rows):
    """Found = recall, right = precision, pq = the panoptic quality of the CAD papers, here on boxes (theirs is on lines: not the same number)."""
    sums = {c: {k: sum(r["classes"][c][k] for r in rows) for k in ("of", "right", "overlap", "spot", "wrong")} for c in TESTED}
    extra = sum(n for r in rows for n in r["invented"].values())

    def rates(s, more=0):
        wrong, missed = s["wrong"] + more, s["of"] - s["right"]
        return {"of": s["of"], "found": ratio(s["right"], s["of"]), "found_at_the_spot": ratio(s["spot"], s["of"]), "right": ratio(s["right"], s["right"] + wrong),
                "pq": ratio(s["overlap"], s["right"] + 0.5 * wrong + 0.5 * missed)}
    whole = rates({k: sum(s[k] for s in sums.values()) for k in ("of", "right", "overlap", "spot", "wrong")}, extra)
    return {**whole, "per_class": {c: rates(s) for c, s in sums.items()}}


def ratio(a, b):
    return round(a / b, 4) if b else None


def spread(rows, times=1000):
    """95 % range of the found share, drawing whole drawings again and again."""
    rng, got = random.Random(1), []
    pairs = [(sum(c["right"] for c in r["classes"].values()), sum(c["of"] for c in r["classes"].values())) for r in rows]
    for _ in range(times):
        pick = rng.choices(pairs, k=len(pairs))
        got.append(sum(p[0] for p in pick) / max(1, sum(p[1] for p in pick)))
    got.sort()
    return [round(got[int(0.025 * times)], 4), round(got[int(0.975 * times)], 4)]


# ---------------------------------------------------------------- the drawings
def paper(path, ink=False):
    """CAD pictures have a see-through ground: put them on white. ink=True makes every line dark grey, as a print would."""
    im = Image.open(path)
    if im.width * im.height > 20_000_000:
        raise ValueError(f"{path} is too large")
    im = im.convert("RGBA")
    white = Image.new("RGBA", im.size, (255, 255, 255, 255))
    im = Image.alpha_composite(white, im).convert("RGB")
    if ink:
        low = im.split()
        dark = ImageChops.darker(ImageChops.darker(low[0], low[1]), low[2])  # yellow or cyan lines are dark in one channel
        im = dark.point(lambda v: 255 if v > 235 else min(v, 60)).convert("RGB")
    return im


def read_labels(file):
    """-> {picture name: [(label, [x0, y0, x1, y1] as shares of the picture)]}. Masks are not read."""
    raw = json.loads(Path(file).read_text(encoding="utf-8"))
    plans = {}
    for s in raw["samples"]:
        rows = []
        for d in (s.get("ground_truth") or {}).get("detections", []):
            x, y, w, h = d["bounding_box"]
            rows.append((d["label"], [x, y, x + w, y + h]))
        plans[Path(s["filepath"].replace("\\", "/")).name] = rows
    unknown = {c for rows in plans.values() for c, _ in rows} - set(SAME) - set(NEUTRAL) - {"gas_stove", "refrigerator", "washing_machine", "elevator", "escalator", "wall", "parking"}
    if unknown:
        raise SystemExit(f"Labels this test does not know: {sorted(unknown)}. Sort them into SAME or NEUTRAL first.")
    return plans


def choose(plans, seed=16):
    """The same 300 every time: 200 homes (a bed is drawn) and 100 others with at least three things we can test. The first 100, mixed, are for looking; the rest is kept for the final number."""
    rng = random.Random(seed)
    useful = sorted(n for n, rows in plans.items() if sum(c in SAME for c, _ in rows) >= 3)
    homes = [n for n in useful if any(c == "bed" for c, _ in plans[n])]
    others = [n for n in useful if n not in set(homes)]
    homes, others = rng.sample(homes, min(HOMES, len(homes))), rng.sample(others, min(OTHERS, len(others)))
    h, o = round(len(homes) * LOOK / (HOMES + OTHERS)), round(len(others) * LOOK / (HOMES + OTHERS))
    return {"look": homes[:h] + others[:o], "final": homes[h:] + others[o:], "homes": homes}


# ---------------------------------------------------------------- reading them
def in_tiles(find, im, share=0.6):
    """Four overlapping quarters, each as large as a plan of ours: small things get more pixels. A box cut by an inner edge is left to the neighbouring tile."""
    W, H = im.size
    w, h, got = round(W * share), round(H * share), []
    for x in (0, W - w):
        for y in (0, H - h):
            for c, s, b in find(im.crop((x, y, x + w, y + h))):
                m = 4
                if (x > 0 and b[0] < m) or (x == 0 and b[2] > w - m) or (y > 0 and b[1] < m) or (y == 0 and b[3] > h - m):
                    continue
                got.append((c, s, [b[0] + x, b[1] + y, b[2] + x, b[3] + y]))
    keep = []
    for c, s, b in sorted(got, key=lambda q: -q[1]):
        if not any(c == q[0] and (iou(b, q[2]) > 0.5 or same_spot(b, q[2])) for q in keep):
            keep.append((c, s, b))
    return keep


WAYS = {"as it is": (False, False), "dark lines": (True, False), "dark lines, in four parts": (True, True)}  # (ink, tiles); fixed before any real drawing was seen


def run(folder, names, plans, find, ways=WAYS):
    out = {}
    for way, (ink, tiles) in ways.items():
        rows, t0 = [], time.time()
        for n in names:
            im = paper(folder / "data" / n, ink)
            labels = [(c, [b[0] * im.width, b[1] * im.height, b[2] * im.width, b[3] * im.height]) for c, b in plans[n]]
            got = in_tiles(find, im) if tiles else find(im)
            rows.append({**judge(labels, got), "name": n, "got": got, "labels": labels})
        out[way] = {**total(rows), "range_95": spread(rows), "seconds_per_drawing": round((time.time() - t0) / max(1, len(names)), 2), "instead": top(rows), "rows": rows}
    return out


def top(rows, n=15):
    sums = {}
    for r in rows:
        for k, v in r["instead"].items():
            sums[k] = sums.get(k, 0) + v
    return dict(sorted(sums.items(), key=lambda q: -q[1])[:n])


def sheet(folder, rows, file, n=6):
    """Drawings with the truth in blue and what DINO says in orange, to look at."""
    cell, pics = 900, rows[:n]
    out = Image.new("RGB", (cell * 3, cell * ((len(pics) + 2) // 3)), (255, 255, 255))
    for k, r in enumerate(pics):
        im = paper(folder / "data" / r["name"])
        d = ImageDraw.Draw(im)
        for c, b in r["labels"]:
            if c in SAME:
                d.rectangle(b, outline=(63, 111, 181), width=3)
        for c, s, b in r["got"]:
            d.rectangle(b, outline=(221, 138, 75), width=3)
            d.text((b[0] + 4, b[1] + 3), f"{c} {s:.2f}", fill=(196, 80, 75))
        im.thumbnail((cell - 20, cell - 20))
        out.paste(im, (cell * (k % 3) + 10, cell * (k // 3) + 10))
    out.save(file)


def reader(trained=True):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from train_dino_plans import WEIGHTS, find, load
    if trained and not (DINO / WEIGHTS).exists():
        raise SystemExit(f"{DINO / WEIGHTS} is missing: run train_dino_plans.py first.")
    import torch
    if torch.cuda.is_available():
        free, whole = torch.cuda.mem_get_info()
        cap = float(os.environ.get("GPU_GB", 4)) * 2**30
        if free < cap:
            raise SystemExit(f"Only {free / 2**30:.1f} GB of graphics memory is free: the others need it now. Try again later.")
        torch.cuda.set_per_process_memory_fraction(min(1.0, cap / whole))  # the card is shared with the team's Qwen: stop rather than push it out
    proc, model = load(DINO if trained else None)
    model.eval()
    return lambda im: find(proc, model, im)


def say(title, res):
    print(f"\n{title}")
    for way, r in res.items():
        print(f"  {way:28} finds {r['found']:.1%} of {r['of']} (range {r['range_95'][0]:.1%} to {r['range_95'][1]:.1%}), at the spot {r['found_at_the_spot']:.1%}, right {(r['right'] or 0):.1%} of its boxes, "
              f"box quality {r['pq']:.3f}, {r['seconds_per_drawing']} s each")


# ---------------------------------------------------------------- commands
def test(part):
    plans = read_labels(DATA / "samples.json")
    picked = choose(plans)
    names = [n for n in picked[part] if (DATA / "data" / n).exists()]
    if len(names) < len(picked[part]):
        raise SystemExit(f"{len(picked[part]) - len(names)} drawings are missing: run fetch --yes.")
    if part == "final" and (DATA / "final_report.json").exists():
        raise SystemExit(f"The final test has been run ({DATA / 'final_report.json'}). Running it again after changes would make it a training set: choose new drawings instead.")
    homes, out = set(picked["homes"]), {"drawings": len(names), "with_a_bed": sum(n in set(picked["homes"]) for n in names), "source": f"{REPO}, test part of FloorPlanCAD, CC BY-NC 4.0"}
    for title, trained in (("DINO as it comes", False), ("DINO trained on our drawings", True)):
        res = run(DATA, names, plans, reader(trained))
        say(f"{title}, {len(names)} real drawings", res)
        if trained:
            sheet(DATA, res["dark lines, in four parts"]["rows"], DATA / f"{part}_sheet.png")
            for way, r in res.items():
                r["only_homes"] = {k: v for k, v in total([q for q in r["rows"] if q["name"] in homes]).items() if k != "per_class"}
        out[title] = {way: {k: v for k, v in r.items() if k != "rows"} for way, r in res.items()}
    (DATA / f"{part}_report.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(out["DINO trained on our drawings"]["dark lines, in four parts"]["per_class"], indent=1))
    print(f"-> {DATA / f'{part}_report.json'}, {DATA / f'{part}_sheet.png'}")


def fetch(yes):
    api = f"https://huggingface.co/api/datasets/{REPO}/tree/main"
    get = lambda url: urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "python"}), timeout=120)  # noqa: E731,S310
    info = next(x for x in json.load(get(api)) if x["path"] == "samples.json")
    if not yes:
        print(f"Would fetch from huggingface.co/datasets/{REPO}: samples.json ({info['size'] / 1e6:.0f} MB) and {HOMES + OTHERS} of 5,308 drawings (73 KB on average, about {(HOMES + OTHERS) * 0.073:.0f} MB).\n"
              f"To: {DATA}\nNothing was fetched. Again with --yes to do it.")
        return
    (DATA / "data").mkdir(parents=True, exist_ok=True)
    base, file = f"https://huggingface.co/datasets/{REPO}/resolve/main", DATA / "samples.json"
    if not file.exists():
        body = get(f"{base}/samples.json").read()
        if hashlib.sha256(body).hexdigest() != info["lfs"]["oid"]:
            raise SystemExit("samples.json does not match its checksum: not saved.")
        file.write_bytes(body)
    plans = read_labels(file)
    picked, size = choose(plans), 0
    for n in picked["look"] + picked["final"]:
        if Path(n).name != n or not n.endswith(".png"):
            raise SystemExit(f"Strange file name: {n!r}")
        if not (DATA / "data" / n).exists():
            body = get(f"{base}/data/{urllib.parse.quote(n)}").read()
            Image.open(io.BytesIO(body)).verify()
            (DATA / "data" / n).write_bytes(body)
        size += (DATA / "data" / n).stat().st_size
    print(f"{len(picked['look'])} drawings to look at, {len(picked['final'])} for the final test, {size / 1e6:.0f} MB in {DATA}")


def scoring():
    """Made-up cases with a known answer."""
    a, b, far = [0, 0, 100, 100], [0, 0, 100, 60], [500, 500, 600, 600]
    t = lambda labels, got: total([judge(labels, got)])  # noqa: E731
    every = [(c, [k * 100, 0, k * 100 + 90, 90]) for k, c in enumerate(SAME)]
    checks = {
        "everything found": (lambda r: r["found"] == r["right"] == 1 and r["pq"] > 0.999)(t(every, [(SAME[c], 0.9, q) for c, q in every])),
        "nothing found": (lambda r: r["found"] == 0 and r["right"] is None and r["pq"] == 0)(t(every, [])),
        "a box on nothing is an error": t([("bed", a)], [("bed", 0.9, a), ("bed", 0.8, far)])["right"] == 0.5,
        "a class they do not have is an error too": t([("bed", a)], [("bed", 0.9, a), ("eaves storage", 0.8, far)])["right"] == 0.5,
        "found twice counts once": (lambda r: r["found"] == 1 and r["right"] == 0.5)(t([("bed", a)], [("bed", 0.9, a), ("bed", 0.8, b)])),
        "wrong name": (lambda r: r["found"] == 0 and r["right"] == 0)(t([("bed", a)], [("sofa", 0.9, a)])),
        "desk on a table is neither right nor wrong": (lambda r: r["of"] == 0 and r["right"] is None)(t([("table", a)], [("desk", 0.9, a)])),
        "bed on a table is wrong": t([("table", a)], [("bed", 0.9, a)])["right"] == 0,
        "armchair on a small sofa is right": t([("sofa", a)], [("armchair", 0.9, a)])["found"] == 1,
        "a box cut too small: at the spot, not found": (lambda r: r["found"] == 0 and r["found_at_the_spot"] == 1)(t([("sink", a)], [("sink", 0.9, [20, 20, 80, 80])])),
        "tiles give a whole plan back": (lambda g: len(g) == 2 and iou(g[0][2], [100, 100, 200, 200]) > 0.99)(sorted(in_tiles(fake_find([("bed", [100, 100, 200, 200]), ("sofa", [450, 450, 560, 560])]), Image.new("RGB", (1000, 1000))), key=lambda q: q[2][0])),
    }
    for name, ok in checks.items():
        print("ok  " if ok else "FAIL", name)
    if not all(checks.values()):
        raise SystemExit(1)


def control():
    """Our own test plans, saved as FloorPlanCAD saves them (1000 px, see-through ground), read back and given to DINO: must come close to dino_report.json, or the test itself is wrong."""
    home = DATA.parent / "real_plans_selfcheck"
    count = write_like_theirs(home)
    plans = read_labels(home / "samples.json")
    res = run(home, sorted(plans), plans, reader())
    say(f"our own {count} test plans through the same door (known: {json.loads((DINO / 'dino_report.json').read_text())['after']['recall']:.1%} found)", res)
    sheet(home, res["as it is"]["rows"], home / "sheet.png")
    if res["as it is"]["found"] < 0.95:
        raise SystemExit("The test does not give back what is known of our own drawings: do not trust it yet.")
    print(f"-> {home / 'sheet.png'}")


def fake_find(objects):
    """A detector that sees the given things, cut off at the edge of the tile it is given. It finds out which tile it has by counting."""
    turn = iter([(0, 0), (0, 400), (400, 0), (400, 400)])

    def find(im):
        x, y = next(turn)
        cut = [(c, [max(b[0] - x, 0), max(b[1] - y, 0), min(b[2] - x, im.width), min(b[3] - y, im.height)]) for c, b in objects]
        return [(c, 0.9, b) for c, b in cut if b[2] > b[0] and b[3] > b[1]]
    return find


def write_like_theirs(home):
    sys.path.insert(0, str(ROOT / "pipeline" / "services"))
    from plan_draw import draw
    theirs = {"door": "single_door", "window": "window", "stairs": "stair", "bed": "bed", "sofa": "sofa", "armchair": "sofa", "toilet": "toilet", "sink": "sink", "cabinet": "wardrobe", "desk": "table", "shower": "bath"}
    (home / "data").mkdir(parents=True, exist_ok=True)
    samples = []
    for k, line in enumerate(open(DINO / "test.jsonl")):
        scene = json.loads(line)
        scene["storage"] = []  # they have no eaves storage: leave it out of the drawing as well
        im, _, _, truth = draw(scene)
        side = max(im.size)
        big = Image.new("RGB", (side, side), (255, 255, 255))
        big.paste(im, (0, 0))
        low = big.split()
        big.putalpha(ImageChops.darker(ImageChops.darker(low[0], low[1]), low[2]).point(lambda v: 0 if v > 250 else 255))
        name = f"own-{k:04d}.png"
        big.resize((1000, 1000)).save(home / "data" / name)
        samples.append({"filepath": f"data/{name}", "ground_truth": {"_cls": "Detections", "detections": [
            {"_cls": "Detection", "label": theirs[c], "bounding_box": [b[0] / side, b[1] / side, (b[2] - b[0]) / side, (b[3] - b[1]) / side], "mask": {"$binary": {"base64": base64.b64encode(b"x").decode(), "subType": "00"}}}
            for c, b in truth]}})
    (home / "samples.json").write_text(json.dumps({"samples": samples}), encoding="utf-8")
    return len(samples)


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "scoring":
        scoring()
    elif what == "control":
        control()
    elif what == "fetch":
        fetch("--yes" in sys.argv)
    elif what in ("look", "final"):
        test(what)
    else:
        raise SystemExit(__doc__)
