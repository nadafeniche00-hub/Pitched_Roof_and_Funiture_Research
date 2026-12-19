"""Grounding DINO, trained on pitchWise drawings, as the second pair of eyes of the repair loop. It looks at the finished drawing only: it does not know what the engine thinks is in it.

Run from the project folder (needs a GPU with about 2 GB free, and dino_plans.safetensors from server/training/train_dino_plans.py):
    .venv\\Scripts\\python -m uvicorn plan_look_service:app --port 5003 --app-dir pipeline/services

POST /look   {scene}            -> {problems: [sentence], objects: [...], ms}    the repair loop and the Airflow DAG
POST /picture {scene}           -> PNG with the boxes DINO found                 for people
POST /find   {image: data URL}  -> {objects: [{label, score, box}]}              any drawn plan
POST /bubbles {image: data URL} -> {program, brief, notes, objects, ms}          a bubble diagram read by the second DINO (dino_bubbles.safetensors, server/training/train_dino_bubbles.py)
"""
import base64
import io
import os
import sys
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Response
from PIL import Image, ImageDraw, ImageOps
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "server" / "training"))
from train_dino_plans import WEIGHTS, find, iou, load  # noqa: E402
from plan_draw import draw  # noqa: E402

HOME = Path(os.environ.get("DINO_PLANS", ROOT / "pipeline" / "data" / "pitchwise" / "dino"))
if not (HOME / WEIGHTS).exists():
    raise SystemExit(f"{HOME / WEIGHTS} is missing: without the training DINO finds nothing on plan drawings. Run server/training/train_dino_plans.py first.")
proc, model = load(HOME)
model.eval()
app = FastAPI(title="plan-look-service")

NEEDS = {"bedroom": ["bed"], "child": ["bed"], "study": ["desk"], "living": ["sofa"], "bath": ["toilet", "sink"], "wc": ["toilet"]}
SOLID = {"bed", "desk", "sofa", "toilet", "sink", "shower"}


class Scene(BaseModel):
    scene: dict


class Picture(BaseModel):
    image: str


def overlap(a, b):
    return max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))


def area(a):
    return (a[2] - a[0]) * (a[3] - a[1])


def look(scene):
    """An alarm counts only when DINO raises it twice: on the drawing and on its mirror image in another size. On 120 unseen plans this took the false alarms from 19 to 3 and kept 19 of 20 true ones (server/training/test_dino_eyes.py)."""
    im, objects, problems = look_once(scene)
    if problems:
        again = look_once(scene, size=690, mirror=True)[2]
        problems = [p for p in problems if p in again]
    return im, objects, problems


def look_once(scene, size=800, mirror=False):
    """What the drawing shows, compared with what a plan needs. Only relations between the boxes DINO found and the rooms; nothing is read from the engine's verdict."""
    im, scale, off, _ = draw(scene, size=size)
    got = find(proc, model, ImageOps.mirror(im) if mirror else im)
    if mirror:
        got = [(c, s, [im.width - b[2], b[1], im.width - b[0], b[3]]) for c, s, b in got]
    objects = [{"label": c, "score": round(s, 2), "box": [round((v - off) / scale, 2) for v in b]} for c, s, b in got]
    bays, problems = [o for o in objects if o["label"] == "window"], []
    by_room = {}
    for o in objects:
        x, y = (o["box"][0] + o["box"][2]) / 2, (o["box"][1] + o["box"][3]) / 2
        r = next((r for r in scene["rooms"] if r["rect"][0] <= x <= r["rect"][2] and r["rect"][1] <= y <= r["rect"][3]), None)
        if r:
            by_room.setdefault(r["id"], []).append(o)
    for r in scene["rooms"]:
        have = [o["label"] for o in by_room.get(r["id"], [])]
        if r.get("light"):
            x0, y0, x1, y1 = r["rect"]
            # a window belongs to the room when at least 0.4 m of it opens into the room (0.5 m for the engine, less what a box can be off)
            if not any(min(b["box"][2], x1) - max(b["box"][0], x0) > (0.4 if b["box"][2] - b["box"][0] > 0.6 else 0.15) and min(b["box"][3], y1) - max(b["box"][1], y0) > (0.4 if b["box"][3] - b["box"][1] > 0.6 else 0.15) for b in bays):
                problems.append(f"The drawing shows no window in {r['id']}")
        for need in NEEDS.get(r["type"], []):
            if need not in have:
                problems.append(f"The drawing shows no {need} in {r['id']}")
    solid = [o for o in objects if o["label"] in SOLID or o["label"] in ("cabinet", "eaves storage")]
    for i, a in enumerate(solid):
        for b in solid[i + 1:]:
            if (a["label"] in SOLID or b["label"] in SOLID) and overlap(a["box"], b["box"]) > 0.15 * min(area(a["box"]), area(b["box"])):
                problems.append(f"In the drawing the {a['label']} and the {b['label']} stand on each other")
    for d in (o for o in objects if o["label"] == "door"):
        for s in solid:
            if overlap(d["box"], s["box"]) > 0.2 * min(area(d["box"]), area(s["box"])):
                problems.append(f"In the drawing a door opens against the {s['label']}")
    return im, objects, sorted(set(problems))


BUBBLES = Path(os.environ.get("DINO_BUBBLES", ROOT / "pipeline" / "data" / "pitchwise" / "bubbles"))
_bubbles = {}


def bubble_reader():
    """The second DINO, loaded on first use: it reads bubble diagrams (a box per bubble with its room type, a box per line between two bubbles)."""
    if "model" not in _bubbles:
        import train_dino_bubbles as tb

        if not (BUBBLES / tb.WEIGHTS).exists():
            raise HTTPException(503, f"{BUBBLES / tb.WEIGHTS} is missing: the bubble reader is not trained yet (server/training/train_dino_bubbles.py)")
        p, m = tb.load(BUBBLES)
        m.eval()
        _bubbles.update(tb=tb, proc=p, model=m)
    return _bubbles


@app.get("/health")
def health():
    return {"ok": True, "model": "grounding-dino-tiny trained on pitchWise drawings", "bubbles": (BUBBLES / "dino_bubbles.safetensors").exists()}


@app.post("/look")
def look_at(req: Scene):
    t0 = time.time()
    _, objects, problems = look(req.scene)
    return {"problems": problems, "objects": objects, "ms": int((time.time() - t0) * 1000)}


@app.post("/picture")
def picture(req: Scene):
    im, objects, _ = look(req.scene)
    _, scale, off, _ = draw(req.scene)
    d = ImageDraw.Draw(im)
    for o in objects:
        b = [off + v * scale for v in o["box"]]
        d.rectangle(b, outline=(196, 80, 75), width=3)
        d.text((b[0] + 4, b[1] + 3), f"{o['label']} {o['score']:.2f}", fill=(196, 80, 75))
    out = io.BytesIO()
    im.save(out, "PNG")
    return Response(out.getvalue(), media_type="image/png")


@app.post("/find")
def find_in(req: Picture):
    try:
        im = Image.open(io.BytesIO(base64.b64decode(req.image.split(",", 1)[1]))).convert("RGB")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"not an image: {e}") from e
    return {"image": {"w": im.width, "h": im.height}, "objects": [{"label": c, "score": round(s, 2), "box": [round(v) for v in b]} for c, s, b in find(proc, model, im)]}


@app.post("/bubbles")
def bubbles(req: Picture):
    from bubble_read import read, to_brief

    r = bubble_reader()
    try:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(base64.b64decode(req.image.split(",", 1)[1])))).convert("RGB")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"not an image: {e}") from e
    t0 = time.time()
    got = r["tb"].find(r["proc"], r["model"], im)
    prog = read(got, im.width, im.height)
    brief, notes = to_brief(prog)
    return {"image": {"w": im.width, "h": im.height}, "program": prog, "brief": brief, "notes": notes, "ms": int((time.time() - t0) * 1000),
            "objects": [{"label": c, "score": round(s, 2), "box": [round(v) for v in b]} for c, s, b in got]}
