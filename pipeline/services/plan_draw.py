"""Draw a pitchWise plan as a picture, with the true box of everything in it. Pure Pillow, no model.

The scene comes from sceneOf() in server/training/plan_scenes.mjs (metres). `style` is a random.Random for varied drawings (training), or None for the one fixed look the repair loop uses.
draw(scene, style) -> (image, scale px per m, offset px, [(label, [x0, y0, x1, y1] px)])
"""
import random

from PIL import Image, ImageDraw

CLASSES = ["bed", "cabinet", "desk", "sofa", "armchair", "toilet", "sink", "shower", "window", "door", "stairs", "eaves storage"]
PROMPT = ". ".join(CLASSES) + "."
NAMES = {"bed_double": "bed", "bed_single": "bed", "wardrobe": "cabinet", "chest": "cabinet", "shelf": "cabinet", "desk": "desk", "sofa": "sofa", "armchair": "armchair", "toilet": "toilet", "basin": "sink", "shower": "shower"}
OUTER = 0.365


def draw(scene, style=None, size=800):
    s = style or random.Random(0)
    vary = style is not None
    margin = 0.8
    scale = size / (max(scene["w"], scene["d"]) + 2 * margin)
    if vary:
        scale *= s.uniform(0.82, 1.0)
    W, H = round((scene["w"] + 2 * margin) * scale), round((scene["d"] + 2 * margin) * scale)
    paper = s.choice([(255, 255, 255), (250, 248, 240), (244, 246, 250)]) if vary else (255, 255, 255)
    ink = s.choice([(0, 0, 0), (40, 40, 40), (30, 40, 70)]) if vary else (20, 20, 20)
    fill = (lambda c: c) if not vary or s.random() < 0.6 else (lambda c: paper)
    lw = max(1, round(scale * (s.uniform(0.015, 0.035) if vary else 0.025)))
    im = Image.new("RGB", (W, H), paper)
    d = ImageDraw.Draw(im)
    ox = oy = margin * scale
    P = lambda r: [ox + r[0] * scale, oy + r[1] * scale, ox + r[2] * scale, oy + r[3] * scale]  # noqa: E731
    out = []
    tint = {"hall": (235, 235, 230), "bath": (225, 238, 245), "wc": (225, 238, 245), "storage": (238, 234, 226)}
    for r in scene["rooms"]:
        d.rectangle(P(r["rect"]), fill=fill(tint.get(r["type"], (250, 246, 238))))
    # eaves storage: low, so dashed diagonals
    for u in scene["storage"]:
        b = P(u)
        d.rectangle(b, outline=ink, width=lw, fill=fill((225, 205, 175)))
        step = max(6, 0.22 * scale)
        y = b[1]
        while y < b[3]:
            d.line([b[0], y, b[2], min(b[3], y + (b[2] - b[0]) * 0.5)], fill=ink, width=1)
            y += step
        out.append(("eaves storage", b))
    if scene.get("stair"):
        b = P(scene["stair"])
        d.rectangle(b, outline=ink, width=lw, fill=fill((245, 245, 245)))
        n = 9
        for k in range(1, n):
            y = b[1] + (b[3] - b[1]) * k / n
            d.line([b[0], y, b[2], y], fill=ink, width=lw)
        xm = (b[0] + b[2]) / 2
        d.line([xm, b[3], xm, b[1] + 4], fill=ink, width=lw)
        out.append(("stairs", b))
    for it in scene["items"]:
        piece(d, it, P(it["rect"]), ink, lw, fill, scale)
        out.append((NAMES[it["type"]], P(it["rect"])))
    # walls on top of the pieces, then the openings cut into them
    wall = ink if not vary or s.random() < 0.7 else (110, 110, 110)
    half = 0.0575
    for r in scene["rooms"]:
        x0, y0, x1, y1 = r["rect"]
        for a in ([x0 - half, y0, x0 + half, y1], [x1 - half, y0, x1 + half, y1], [x0, y0 - half, x1, y0 + half], [x0, y1 - half, x1, y1 + half]):
            d.rectangle(P(a), fill=wall)
    w, dd = scene["w"], scene["d"]
    if scene.get("outline"):
        outer_walls(im, d, scene["outline"], lambda p: (ox + p[0] * scale, oy + p[1] * scale), wall, paper)
    for a in () if scene.get("outline") else ([0, 0, w, OUTER], [0, dd - OUTER, w, dd], [0, 0, OUTER, dd], [w - OUTER, 0, w, dd]):
        d.rectangle(P(a), fill=wall)
    for o in scene["doors"]:
        x, y = o["mid"]
        h = o["width"] / 2
        gap = [x - 0.08, y - h, x + 0.08, y + h] if o["vertical"] else [x - h, y - 0.08, x + h, y + 0.08]
        d.rectangle(P(gap), fill=paper)
        b = o["swing"]
        # the open leaf lies towards the nearer side wall (hinge: 0 at the start of the opening, 1 at its end, shared/doors.js), the arc leads back to the wall
        into = (b[0] + b[2]) / 2 > x if o["vertical"] else (b[1] + b[3]) / 2 > y
        end = o.get("hinge", 0)
        hx, hy = (x, b[3] if end else b[1]) if o["vertical"] else (b[2] if end else b[0], y)
        R = o["width"]
        arc = [hx - R, hy - R, hx + R, hy + R]
        if o["vertical"]:
            a0, a1 = ((270, 360) if into else (180, 270)) if end else ((0, 90) if into else (90, 180))
            leaf = [hx, hy, hx + (R if into else -R), hy]
        else:
            a0, a1 = ((90, 180) if into else (180, 270)) if end else ((0, 90) if into else (270, 360))
            leaf = [hx, hy, hx, hy + (R if into else -R)]
        d.arc(P(arc), a0, a1, fill=ink, width=lw)
        d.line(P(leaf), fill=ink, width=lw + 1)
        out.append(("door", P(b)))
    for q in scene["windows"]:
        if q.get("quad"):  # in a recessed or angled wall of an outline: the four corners of the hole, the outer face first
            c = [(ox + x * scale, oy + y * scale) for x, y in q["quad"]]
            d.polygon(c, fill=(255, 255, 255), outline=ink, width=lw)
            mid = lambda m, n: ((m[0] + n[0]) / 2, (m[1] + n[1]) / 2)  # noqa: E731
            d.line([mid(c[0], c[3]), mid(c[1], c[2])], fill=(110, 170, 220) if not vary or s.random() < 0.6 else ink, width=lw + 1)
            out.append(("window", [min(x for x, _ in c), min(y for _, y in c), max(x for x, _ in c), max(y for _, y in c)]))
            continue
        a, b = q["pos"] - q["width"] / 2, q["pos"] + q["width"] / 2
        r = {"N": [a, 0, b, OUTER], "S": [a, dd - OUTER, b, dd], "W": [0, a, OUTER, b], "E": [w - OUTER, a, w, b]}[q["wall"]]
        b = P(r)
        d.rectangle(b, fill=(255, 255, 255), outline=ink, width=lw)
        glass = (110, 170, 220) if not vary or s.random() < 0.6 else ink
        if q["wall"] in "NS":
            d.line([b[0], (b[1] + b[3]) / 2, b[2], (b[1] + b[3]) / 2], fill=glass, width=lw + 1)
        else:
            d.line([(b[0] + b[2]) / 2, b[1], (b[0] + b[2]) / 2, b[3]], fill=glass, width=lw + 1)
        out.append(("window", b))
    for r in scene["roofWindows"]:
        b = P(r)
        d.rectangle(b, outline=(60, 120, 190), width=lw + 1)
        d.line([b[0], b[1], b[2], b[3]], fill=(60, 120, 190), width=lw)
        d.line([b[0], b[3], b[2], b[1]], fill=(60, 120, 190), width=lw)
        out.append(("window", b))
    return im, scale, ox, out


def outer_walls(im, d, outline, at, wall, paper):
    """The outer walls along every edge of an outline (clockwise, y down), inside it; what was drawn outside goes."""
    n = len(outline)
    normal = []
    for k in range(n):
        (ax, ay), (bx, by) = outline[k], outline[(k + 1) % n]
        size = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5 or 1
        normal.append((-(by - ay) / size, (bx - ax) / size))
    for k in range(n):
        a, b, (nx, ny), (px, py) = outline[k], outline[(k + 1) % n], normal[k], normal[k - 1]
        d.polygon([at(a), at(b), at((b[0] + nx * OUTER, b[1] + ny * OUTER)), at((a[0] + nx * OUTER, a[1] + ny * OUTER))], fill=wall)
        if px * ny - py * nx < -1e-6:  # an inner corner of the outline: close the gap between the two walls
            m = OUTER / (1 + px * nx + py * ny)
            d.polygon([at(a), at((a[0] + px * OUTER, a[1] + py * OUTER)), at((a[0] + (px + nx) * m, a[1] + (py + ny) * m)), at((a[0] + nx * OUTER, a[1] + ny * OUTER))], fill=wall)
    outside = Image.new("L", im.size, 255)
    ImageDraw.Draw(outside).polygon([at(p) for p in outline], fill=0)
    im.paste(paper, (0, 0), outside)


def piece(d, it, b, ink, lw, fill, scale):
    """A plain plan symbol per piece, as in a drawing."""
    x0, y0, x1, y1 = b
    w, h = x1 - x0, y1 - y0
    t, tall = NAMES[it["type"]], h >= w
    box = lambda a, **k: d.rectangle([x0 + a[0] * w, y0 + a[1] * h, x0 + a[2] * w, y0 + a[3] * h], outline=ink, width=lw, **k)  # noqa: E731
    oval = lambda a, **k: d.ellipse([x0 + a[0] * w, y0 + a[1] * h, x0 + a[2] * w, y0 + a[3] * h], outline=ink, width=lw, **k)  # noqa: E731
    back0 = it["rot"] in (0, 3)  # the back of the piece: rot 0 at the upper, 3 at the left end (1 right, 2 lower)
    turn = lambda a: a if back0 else [1 - a[2], 1 - a[3], 1 - a[0], 1 - a[1]]  # noqa: E731
    if t == "bed":
        d.rectangle(b, outline=ink, width=lw, fill=fill((205, 220, 235)))
        n = 2 if it["type"] == "bed_double" else 1
        for k in range(n):
            a, c = (k + 0.12) / n, (k + 0.88) / n
            lo, hi = (0.04, 0.2) if back0 else (0.8, 0.96)
            box([a, lo, c, hi] if tall else [lo, a, hi, c], fill=fill((255, 255, 255)))
        e = 0.32 if back0 else 0.68
        d.line([x0, y0 + e * h, x1, y0 + e * h] if tall else [x0 + e * w, y0, x0 + e * w, y1], fill=ink, width=lw)
    elif t == "cabinet":
        d.rectangle(b, outline=ink, width=lw, fill=fill((214, 188, 150)))
        if it["type"] == "wardrobe":
            d.line([x0, y0, x1, y1], fill=ink, width=lw)
            d.line([x0, y1, x1, y0], fill=ink, width=lw)
        else:
            d.line([x0, y0, x1, y1], fill=ink, width=lw)
    elif t == "desk":
        d.rectangle(b, outline=ink, width=lw, fill=fill((226, 206, 170)))
        box([0.3, 0.3, 0.7, 0.7])
    elif t in ("sofa", "armchair"):
        d.rectangle(b, outline=ink, width=lw, fill=fill((190, 208, 190)))
        seat = turn([0.1, 0.22, 0.9, 0.95] if it["rot"] % 2 == 0 else [0.22, 0.1, 0.95, 0.9])
        box(seat)
        if t == "sofa":
            d.line([(x0 + x1) / 2, y0 + seat[1] * h, (x0 + x1) / 2, y0 + seat[3] * h] if not tall else [x0 + seat[0] * w, (y0 + y1) / 2, x0 + seat[2] * w, (y0 + y1) / 2], fill=ink, width=lw)
    elif t == "toilet":
        box(turn([0.05, 0, 0.95, 0.3] if tall else [0, 0.05, 0.3, 0.95]), fill=fill((240, 248, 252)))
        oval(turn([0.12, 0.3, 0.88, 1] if tall else [0.3, 0.12, 1, 0.88]), fill=fill((240, 248, 252)))
    elif t == "sink":
        d.rectangle(b, outline=ink, width=lw, fill=fill((240, 248, 252)))
        oval([0.18, 0.18, 0.82, 0.82])
    elif t == "shower":
        d.rectangle(b, outline=ink, width=lw, fill=fill((214, 234, 244)))
        d.line([x0, y0, x1, y1], fill=ink, width=lw)
        d.line([x0, y1, x1, y0], fill=ink, width=lw)
        oval([0.42, 0.42, 0.58, 0.58], fill=fill((240, 248, 252)))
