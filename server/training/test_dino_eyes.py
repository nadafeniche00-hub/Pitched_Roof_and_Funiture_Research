"""Does DINO see a fault in a drawing? Each test plan is looked at as it is (an alarm is then false or shows a real fault of the plan), and again with one fault put into the drawing.

    .venv\\Scripts\\python server\\training\\test_dino_eyes.py pipeline\\data\\pitchwise\\dino        (the service plan_look_service.py has to run)
"""
import copy
import json
import os
import sys
import urllib.request
from pathlib import Path

URL = os.environ.get("LOOK_URL", "http://127.0.0.1:5003")


def look(scene):
    req = urllib.request.Request(f"{URL}/look", json.dumps({"scene": scene}).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310
        return json.loads(r.read())


def overlap(a, b):
    return min(a[2], b[2]) - max(a[0], b[0]) > 0.02 and min(a[3], b[3]) - max(a[1], b[1]) > 0.02


def no_window(s):
    """Every window of one room disappears from the drawing."""
    w, d = s["w"], s["d"]
    for r in s["rooms"]:
        x0, y0, x1, y1 = r["rect"]
        mine = [q for q in s["windows"] if (q["wall"] in "NS" and (y0 < 0.01 if q["wall"] == "N" else y1 > d - 0.01) and x0 < q["pos"] < x1) or (q["wall"] in "WE" and (x0 < 0.01 if q["wall"] == "W" else x1 > w - 0.01) and y0 < q["pos"] < y1)]
        roof = [q for q in s["roofWindows"] if overlap(q, r["rect"])]
        if r["light"] and (mine or roof):
            s["windows"] = [q for q in s["windows"] if q not in mine]
            s["roofWindows"] = [q for q in s["roofWindows"] if q not in roof]
            return f"no window in {r['id']}"
    return None


def no_bed(s):
    it = next((q for q in s["items"] if q["type"].startswith("bed")), None)
    if not it:
        return None
    s["items"] = [q for q in s["items"] if not (q["room"] == it["room"] and q["type"].startswith("bed"))]
    return f"no bed in {it['room']}"


def storage_on_bed(s):
    it = next((q for q in s["items"] if q["type"].startswith("bed")), None)
    if not it:
        return None
    x0, y0, x1, y1 = it["rect"]
    s["storage"].append([x0 + 0.1, y0 + 0.3, x0 + 0.7, y1 + 0.2])
    return "stand on each other"


KIND = {"bed": ("bed_double", "bed_single"), "desk": ("desk",), "sofa": ("sofa",), "toilet": ("toilet",), "sink": ("basin",)}


def really(s, problem):
    """Is the alarm true of the scene that was drawn? True, False, or None when the scene cannot say."""
    if not problem.startswith("The drawing shows no "):
        return None
    what, room = problem[len("The drawing shows no "):].split(" in ")
    if what == "window":
        return no_window({**copy.deepcopy(s), "rooms": [r for r in s["rooms"] if r["id"] == room]}) is None
    return not any(q["room"] == room and q["type"] in KIND[what] for q in s["items"])


FAULTS = {"window missing": no_window, "bed missing": no_bed, "storage on the bed": storage_on_bed}

if __name__ == "__main__":
    home = Path(sys.argv[1])
    scenes = [json.loads(line) for line in open(home / "test.jsonl")]
    clean = [look(s) for s in scenes]
    verdict = [really(s, p) for s, c in zip(scenes, clean) for p in c["problems"]]
    out = {"plans": len(scenes), "plans_with_alarm": sum(bool(c["problems"]) for c in clean), "alarms": len(verdict), "alarms_true": verdict.count(True), "alarms_false": verdict.count(False), "alarms_not_decided": verdict.count(None), "ms_per_plan": round(sum(c["ms"] for c in clean) / len(clean)), "faults": {}}
    for name, spoil in FAULTS.items():
        hit = n = 0
        for s, c in zip(scenes, clean):
            bad = copy.deepcopy(s)
            want = spoil(bad)
            if want is None or any(want in p for p in c["problems"]):
                continue
            n += 1
            hit += any(want in p for p in look(bad)["problems"])
        out["faults"][name] = {"put_in": n, "seen": hit}
    (home / "eyes_report.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(out, indent=1))
    from collections import Counter
    print(Counter(" ".join(w for w in p.split() if not any(ch.isdigit() for ch in w)) for c in clean for p in c["problems"]).most_common(8))
