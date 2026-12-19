"""Bubble diagrams for training DINO to read them: a random room program like the ones the engine plans for, drawn as a diagram in a random style.

Every drawing comes with the truth: a box per bubble (its class is the room type, bubble_words.CLASSES) and per line between two bubbles ("link" for a solid line or an arrow,
"dotted link" for a dotted or dashed one), and the program itself (rooms and links) to measure the whole reading, not only the boxes.
The written names are pictures made by server/training/make_bubble_sprites.py (sprites_*.zip); on a machine with DejaVu fonts some names are also written at drawing time.
No real diagram and no copied drawing is in the data.

    im, truth, prog = draw(random.Random(seed), Sprites(folder), "train")
"""
import glob
import io
import json
import math
import random
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from bubble_words import CLASS_OF_TYPE, NAMES, OTHER, TYPES

AREA = {"bedroom": 14, "child": 11, "living": 28, "kitchen": 9, "study": 10, "bath": 5, "wc": 2.5, "storage": 3, "hall": 6, "entrance": 5}  # relative sizes of the bubbles
AFFINITY = {("hall", "bedroom"): 3, ("hall", "child"): 3, ("hall", "bath"): 3, ("hall", "wc"): 2, ("hall", "storage"): 2, ("hall", "study"): 2, ("hall", "living"): 3,
            ("hall", "kitchen"): 1.5, ("hall", "entrance"): 3, ("hall", "hall"): 2, ("kitchen", "living"): 3, ("entrance", "living"): 3, ("living", "study"): 2,
            ("bath", "bedroom"): 2, ("bath", "child"): 1, ("kitchen", "storage"): 1.5, ("entrance", "kitchen"): 1, ("bedroom", "living"): 0.7, ("bedroom", "storage"): 1}
PALETTE = {"bedroom": (240, 160, 96), "child": (242, 170, 110), "living": (245, 216, 96), "kitchen": (243, 211, 106), "study": (159, 211, 154), "bath": (127, 159, 224),
           "wc": (150, 180, 230), "storage": (217, 180, 140), "hall": (216, 216, 216), "entrance": (242, 242, 242)}
DEJAVU = sorted(glob.glob("/usr/share/fonts/**/DejaVu*.ttf", recursive=True))


class Sprites:
    """The written names, by split ("train" or "test") and font: {split: {font: {type or None: [(text, L picture)]}}}."""

    def __init__(self, folder):
        self.by = {"train": {}, "test": {}}
        for z in sorted(Path(folder).glob("sprites_*.zip")):
            with zipfile.ZipFile(z) as f:
                for m in json.loads(f.read("manifest.json")):
                    im = Image.open(io.BytesIO(f.read(m["file"])))
                    im.load()
                    self.by[m["split"]].setdefault(m["font"], {}).setdefault(m["type"], []).append((m["text"], im))
        if not any(self.by.values()):
            raise SystemExit(f"no sprites_*.zip in {folder}: run server/training/make_bubble_sprites.py first")

    def fonts(self, split):
        return sorted(self.by[split])


def program(rng):
    """A room program: the kinds of room and how many, as diagrams of flats and attics have them."""
    n = lambda *p: rng.choices(range(len(p)), weights=p)[0]  # noqa: E731  how many, with these chances for 0, 1, 2 ...
    rooms = ["hall"] * n(25, 50, 25) + ["entrance"] * n(50, 50) + ["bedroom"] * (1 + n(40, 40, 20)) + ["child"] * n(45, 40, 15) + ["living"] * (1 if rng.random() < 0.92 else n(30, 0, 70))
    rooms += ["kitchen"] * n(20, 80) + ["study"] * n(60, 35, 5) + ["bath"] * (1 + n(45, 40, 15)) + ["wc"] * n(70, 30) + ["storage"] * n(60, 30, 10)
    rng.shuffle(rooms)
    return rooms[: rng.randint(3, 13)] if len(rooms) > 13 or rng.random() < 0.15 else rooms


def place(rng, rooms, W, H):
    """Circles (or ellipses) that do not overlap: [(cx, cy, a, b)]."""
    same = rng.random() < 0.2
    rel = [math.sqrt(1 if same else AREA[t]) * rng.uniform(0.85, 1.15) for t in rooms]
    fill = rng.uniform(0.22, 0.42)
    k = math.sqrt(fill * W * H / sum(math.pi * r * r for r in rel))
    gap = rng.uniform(0.06, 0.5)
    squash = rng.random() < 0.25
    for _ in range(12):
        out, order = [None] * len(rooms), sorted(range(len(rooms)), key=lambda i: -rel[i])
        ok = True
        for i in order:
            r = rel[i] * k
            a, b = (r * rng.uniform(0.85, 1.25), r * rng.uniform(0.8, 1.1)) if squash else (r, r)
            m = max(a, b) + 6
            for _ in range(300):
                x, y = rng.uniform(m, W - m), rng.uniform(m, H - m)
                if all(q is None or math.hypot(x - q[0], y - q[1]) > (max(a, b) + max(q[2], q[3])) * (1 + gap) for q in out):
                    out[i] = (x, y, a, b)
                    break
            else:
                ok = False
                break
        if ok:
            return out
        k *= 0.9
    return None


def edge(c, u):
    """Where the ray from the centre of ellipse c in direction u leaves it."""
    a, b = c[2], c[3]
    t = 1 / math.sqrt((u[0] / a) ** 2 + (u[1] / b) ** 2)
    return c[0] + u[0] * t, c[1] + u[1] * t


def ends(ci, cj, off=0.0):
    dx, dy = cj[0] - ci[0], cj[1] - ci[1]
    L = math.hypot(dx, dy) or 1
    u = (dx / L, dy / L)
    p, q = edge(ci, u), edge(cj, (-u[0], -u[1]))
    return (p[0] + u[0] * off, p[1] + u[1] * off), (q[0] - u[0] * off, q[1] - u[1] * off)


def seg_dist(p, a, b):
    ax, ay, bx, by = a[0], a[1], b[0], b[1]
    L2 = (bx - ax) ** 2 + (by - ay) ** 2 or 1
    t = max(0, min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / L2))
    return math.hypot(p[0] - ax - t * (bx - ax), p[1] - ay - t * (by - ay))


def choose_links(rng, rooms, cs, W, H):
    """Which bubbles a person would join: always a free line of sight, mostly short, mostly the pairs that belong together; the diagram is usually all one piece."""
    n = len(rooms)
    cand = []
    for i in range(n):
        for j in range(i + 1, n):
            p, q = ends(cs[i], cs[j])
            if math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5 * max(W, H):
                continue
            if any(k not in (i, j) and seg_dist(cs[k][:2], p, q) < max(cs[k][2], cs[k][3]) * 1.08 + 4 for k in range(n)):
                continue
            aff = AFFINITY.get(tuple(sorted((rooms[i], rooms[j]))), 0.3)
            cand.append((math.hypot(q[0] - p[0], q[1] - p[1]) / aff * rng.uniform(0.7, 1.3), i, j, aff))
    cand.sort()
    root = list(range(n))

    def top(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    links, rest = [], []
    for _, i, j, aff in cand:
        if top(i) != top(j):
            root[top(i)] = top(j)
            links.append((i, j))
        else:
            rest.append((i, j, aff))
    if rng.random() < 0.12 and links:
        links.pop(rng.randrange(len(links)))
    extra = rng.randint(0, max(1, n // 3))
    for i, j, aff in rest:
        if extra <= 0:
            break
        if rng.random() < 0.18 * aff:
            links.append((i, j))
            extra -= 1
    return links


def gradient_disc(size, a, b, col, style, rng):
    """An RGBA picture of a filled ellipse: flat or with a radial gradient."""
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx - w / 2 + 0.5) / a) ** 2 + ((yy - h / 2 + 0.5) / b) ** 2)
    alpha = np.clip((1 - d) * min(a, b), 0, 1)
    c = np.array(col, np.float32)
    if style == "gradient":
        t = np.clip(d, 0, 1)[..., None]
        hi = c + (255 - c) * rng.uniform(0.35, 0.7)
        lo = c * rng.uniform(0.78, 0.92)
        rgb = hi * (1 - t) + lo * t
    else:
        rgb = np.broadcast_to(c, (h, w, 3))
    return Image.fromarray(np.dstack([rgb, alpha[..., None] * 255]).astype(np.uint8), "RGBA")


def wobble(c, rng, n=90):
    amp, f, ph = rng.uniform(0.01, 0.035), rng.randint(2, 5), rng.uniform(0, 6.3)
    return [(c[0] + c[2] * (1 + amp * math.sin(f * t + ph)) * math.cos(t), c[1] + c[3] * (1 + amp * math.sin(f * t + ph)) * math.sin(t)) for t in (2 * math.pi * k / n for k in range(n + 1))]


def stroke(d, pts, col, w, kind, rng):
    """A line through pts: solid, dotted or dashed."""
    if kind == "solid":
        d.line(pts, fill=col, width=w, joint="curve")
        return
    step = (rng.uniform(2.2, 3.4) if kind == "dotted" else rng.uniform(1.6, 2.4)) * max(w, 2)
    dash = rng.uniform(3, 5) * max(w, 2)
    walked, on_from = 0.0, 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        s = 0.0
        while s < L:
            x, y = x0 + (x1 - x0) * s / L, y0 + (y1 - y0) * s / L
            if kind == "dotted":
                if walked + s >= on_from:
                    r = max(1.0, w / 2 + 0.6)
                    d.ellipse([x - r, y - r, x + r, y + r], fill=col)
                    on_from = walked + s + step
                s += 1
            else:
                phase = (walked + s) % (dash + step)
                if phase < dash - 0.5:
                    e = min(L, s + dash - phase)
                    d.line([x, y, x0 + (x1 - x0) * e / L, y0 + (y1 - y0) * e / L], fill=col, width=w)
                    s = e + 0.5
                else:
                    s += max(0.5, dash + step - phase)
        walked += L


def curve(p, q, bend, n=24):
    mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
    dx, dy = q[0] - p[0], q[1] - p[1]
    cx, cy = mx - dy * bend, my + dx * bend
    return [((1 - t) ** 2 * p[0] + 2 * (1 - t) * t * cx + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * (1 - t) * t * cy + t * t * q[1]) for t in (k / n for k in range(n + 1))]


def arrow(d, pts, col, w, rng):
    """A thick arrow along pts with its head at the end; returns every point it covers."""
    head = w * rng.uniform(2.2, 3.2)
    (x0, y0), (x1, y1) = pts[-2], pts[-1]
    L = math.hypot(x1 - x0, y1 - y0) or 1
    ux, uy = (x1 - x0) / L, (y1 - y0) / L
    body = pts[:-1] + [(x1 - ux * head * 0.8, y1 - uy * head * 0.8)]
    d.line(body, fill=col, width=w, joint="curve")
    tri = [(x1, y1), (x1 - ux * head - uy * head * 0.7, y1 - uy * head + ux * head * 0.7), (x1 - ux * head + uy * head * 0.7, y1 - uy * head - ux * head * 0.7)]
    d.polygon(tri, fill=col)
    return pts + tri


def box_of(pts, W, H, pad=3, least=12):
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs) - pad, max(xs) + pad, min(ys) - pad, max(ys) + pad
    if x1 - x0 < least:
        x0, x1 = (x0 + x1) / 2 - least / 2, (x0 + x1) / 2 + least / 2
    if y1 - y0 < least:
        y0, y1 = (y0 + y1) / 2 - least / 2, (y0 + y1) / 2 + least / 2
    return [max(0, x0), max(0, y0), min(W, x1), min(H, y1)]


def label(rng, sprites, split, font, t):
    """(text, L picture) of a name of room type t (None: text that is in no bubble)."""
    if font == "dejavu":
        text = rng.choice(NAMES[t] if t else OTHER)
        text = text.upper() if rng.random() < 0.5 else text
        f = ImageFont.truetype(rng.choice(DEJAVU), 34)
        probe = ImageDraw.Draw(Image.new("L", (1, 1)))
        bb = [round(v) for v in probe.multiline_textbbox((0, 0), text, font=f, align="center", spacing=4)]
        im = Image.new("L", (bb[2] - bb[0] + 6, bb[3] - bb[1] + 6), 0)
        ImageDraw.Draw(im).multiline_text((3 - bb[0], 3 - bb[1]), text, font=f, fill=255, align="center", spacing=4)
        return text, im.crop(im.getbbox())
    pool = sprites.by[split].get(font, {}).get(t)
    if not pool:
        fonts = [f for f in sprites.fonts(split) if sprites.by[split][f].get(t)]
        pool = sprites.by[split][rng.choice(fonts)][t]
    return rng.choice(pool)


def paste_text(im, sp, box, col, rng, line_px):
    """Write the picture sp centred in box (x0, y0, x1, y1), at most line_px per line."""
    lines = sp.height / 40 if sp.height > 40 else 1
    s = min((box[2] - box[0]) * 0.82 / sp.width, (box[3] - box[1]) * 0.5 / sp.height, line_px * max(1, round(lines)) / sp.height)
    w, h = max(1, round(sp.width * s)), max(1, round(sp.height * s))
    m = sp.resize((w, h), Image.LANCZOS)
    if rng.random() < 0.15:
        m = m.rotate(rng.uniform(-6, 6), expand=True, resample=Image.BICUBIC)
    cx, cy = (box[0] + box[2]) / 2 + rng.uniform(-0.04, 0.04) * (box[2] - box[0]), (box[1] + box[3]) / 2 + rng.uniform(-0.05, 0.05) * (box[3] - box[1])
    im.paste(Image.new("RGB", m.size, col), (round(cx - m.width / 2), round(cy - m.height / 2)), m)


def clutter(im, d, rng, W, H, busy):
    """What screenshots and sheets have besides the diagram: a camera button, a size chip, a frame, legend lines, a north arrow. None of it is a room or a link."""
    if rng.random() < 0.15:  # the round button of a picture search
        r = rng.uniform(16, 28)
        x, y = rng.choice([(r + 10, H - r - 10), (W - r - 10, H - r - 10), (r + 10, r + 10)])
        d.ellipse([x - r, y - r, x + r, y + r], fill=(70, 70, 72))
        d.rounded_rectangle([x - r * 0.5, y - r * 0.42, x + r * 0.5, y + r * 0.42], radius=r * 0.15, outline=(255, 255, 255), width=max(2, round(r / 9)))
        d.ellipse([x - r * 0.18, y - r * 0.18, x + r * 0.18, y + r * 0.18], outline=(255, 255, 255), width=max(2, round(r / 9)))
    if rng.random() < 0.15:  # a size chip
        t = rng.choice(["800 × 453", "1024 × 768", "640 × 480", "1280 × 720"])
        f = ImageFont.truetype(rng.choice(DEJAVU), 13) if DEJAVU else ImageFont.load_default()
        tw = d.textlength(t, font=f)
        d.rounded_rectangle([W - tw - 22, H - 32, W - 6, H - 8], radius=5, fill=(40, 40, 44))
        d.text((W - tw - 14, H - 29), t, fill=(240, 240, 240), font=f)
    if rng.random() < 0.1:  # legend lines that join nothing
        x, y = rng.uniform(10, W * 0.3), rng.uniform(H * 0.75, H - 20)
        for k, kind in enumerate(["solid", rng.choice(["dotted", "dashed"])]):
            stroke(d, [(x, y + 14 * k), (x + 40, y + 14 * k)], (30, 30, 30), 2, kind, rng)
    if rng.random() < 0.05:  # north arrow
        x, y = W - 30, 34
        d.polygon([(x, y - 18), (x - 8, y + 10), (x, y + 4), (x + 8, y + 10)], fill=(30, 30, 30))


def draw(rng, sprites, split="train"):
    """-> (RGB picture, [(class, box)], {rooms: [{type, text, box}], links: [[i, j, 'must'|'near']]}); None when no layout was found (rare: draw again)."""
    W = rng.randint(600, 1100)
    H = round(W * rng.uniform(0.5, 0.95))
    rooms = program(rng)
    cs = place(rng, rooms, W, H)
    if cs is None:
        return None
    links = choose_links(rng, rooms, cs, W, H)
    paper = rng.choice([(255, 255, 255)] * 6 + [(250, 248, 242), (245, 246, 250), (238, 238, 238)])
    im = Image.new("RGB", (W, H), paper)
    d = ImageDraw.Draw(im)
    if rng.random() < 0.08:
        step = rng.choice([20, 25, 32])
        for x in range(0, W, step):
            d.line([x, 0, x, H], fill=(225, 230, 238))
        for y in range(0, H, step):
            d.line([0, y, W, y], fill=(225, 230, 238))
    truth, plinks = [], []

    # the lines first, so that the bubbles cover their ends; arrows last, over the bubbles, as people draw them
    base = rng.choices(["solid", "dotted", "dashed", "mixed"], weights=[55, 15, 10, 20])[0]
    ink = rng.choice([(20, 20, 20), (60, 60, 60), (90, 90, 90), (40, 40, 40), (60, 90, 140)])
    lw = rng.choice([1, 2, 2, 3, 3, 4])
    arrows = set(rng.sample(range(len(links)), min(len(links), rng.randint(1, 3)))) if links and rng.random() < 0.25 else set()
    acol = rng.choice([(196, 40, 30), (180, 30, 30), (210, 70, 40), (30, 30, 30), (40, 90, 170), (230, 140, 40)])
    aw = rng.randint(4, 9)
    later = []
    for k, (i, j) in enumerate(links):
        kind = base if base != "mixed" else rng.choice(["solid", "solid", "dotted", "dashed"])
        if k in arrows:
            later.append((i, j))
            plinks.append([i, j, "must"])
            continue
        p, q = ends(cs[i], cs[j], rng.uniform(-3, 4))
        stroke(d, [p, q], ink, lw, kind, rng)
        truth.append(("link" if kind == "solid" else "dotted link", box_of([p, q], W, H)))
        plinks.append([i, j, "must" if kind == "solid" else "near"])

    style = rng.choices(["palette", "pastel", "outline", "mono"], weights=[35, 25, 25, 15])[0]
    pal = dict(PALETTE)
    if style == "palette" and rng.random() < 0.5:  # the colours do not always mean the same room: DINO has to read
        cols = list(pal.values())
        rng.shuffle(cols)
        pal = dict(zip(pal, cols))
    mono = rng.choice(list(PALETTE.values()) + [(235, 235, 235), (255, 255, 255)])
    shade = rng.random() < 0.5
    outline = rng.choice([None, (30, 30, 30), (60, 60, 60), (90, 90, 90)]) if style != "outline" else rng.choice([(20, 20, 20), (50, 50, 50)])
    ow = rng.choice([1, 1, 2, 2, 3])
    hand = style == "outline" and rng.random() < 0.4
    shadow = rng.random() < 0.2 and style != "outline"
    font = rng.choice(sprites.fonts(split) + (["dejavu"] * 6 if DEJAVU and split == "train" else []))
    line_px = max(7, W * rng.uniform(0.011, 0.026))  # one text size for the whole diagram, as people write them
    text_col = rng.choice([(20, 20, 20)] * 4 + [(60, 60, 60), (80, 60, 50), (255, 255, 255)])
    prooms = []
    for (cx, cy, a, b), t in zip(cs, rooms):
        bx = [cx - a, cy - b, cx + a, cy + b]
        if shadow:
            sh = gradient_disc((round(2 * a) + 2, round(2 * b) + 2), a, b, (120, 120, 120), "flat", rng).filter(ImageFilter.GaussianBlur(3))
            im.paste(sh, (round(cx - a) + 4, round(cy - b) + 5), sh)
        if style != "outline":
            col = pal[t] if style == "palette" else mono if style == "mono" else tuple(rng.randint(170, 250) for _ in range(3))
            col = tuple(max(0, min(255, round(c + rng.uniform(-14, 14)))) for c in col)
            disc = gradient_disc((round(2 * a) + 2, round(2 * b) + 2), a, b, col, "gradient" if shade else "flat", rng)
            im.paste(disc, (round(cx - a) - 1, round(cy - b) - 1), disc)
        else:
            col = paper
            d.ellipse(bx, fill=paper)
        if outline:
            if hand:
                d.line(wobble((cx, cy, a, b), rng), fill=outline, width=ow, joint="curve")
            else:
                d.ellipse(bx, outline=outline, width=ow)
        text, sp = label(rng, sprites, split, font, t)
        dark = sum(col) < 330
        paste_text(im, sp, bx, (255, 255, 255) if dark else text_col if text_col != (255, 255, 255) else (20, 20, 20), rng, line_px)
        truth.append((CLASS_OF_TYPE[t], [max(0, bx[0]), max(0, bx[1]), min(W, bx[2]), min(H, bx[3])]))
        prooms.append({"type": t, "text": text, "box": [round(v, 1) for v in bx]})

    for i, j in later:
        a_, b_ = (i, j) if rng.random() < 0.5 else (j, i)
        p, q = ends(cs[a_], cs[b_], rng.uniform(-aw, 2))
        pts = curve(p, q, rng.uniform(-0.35, 0.35) if rng.random() < 0.6 else 0)
        truth.append(("link", box_of(arrow(d, pts, acol, aw, rng), W, H)))

    if "entrance" in rooms and rng.random() < 0.5:  # the way in: an arrow or a chevron from outside, joins no two rooms
        cx, cy, a, b = cs[rooms.index("entrance")]
        ang = rng.uniform(0, 2 * math.pi)
        ux, uy = math.cos(ang), math.sin(ang)
        x, y = cx + ux * (a + 14), cy + uy * (b + 14)
        col = rng.choice([(180, 30, 30), (30, 30, 30)])
        for k in range(3):
            o = 9 * k
            d.line([(x + ux * o - uy * 10, y + uy * o + ux * 10), (x + ux * (o - 7), y + uy * (o - 7)), (x + ux * o + uy * 10, y + uy * o - ux * 10)], fill=col, width=4)

    for _ in range(rng.choice([0, 0, 1, 1, 2, 3])):  # words outside the bubbles
        text, sp = label(rng, sprites, split, font, None)
        h = rng.uniform(10, 26)
        s = h / sp.height
        w = sp.width * s
        for _ in range(40):
            x, y = rng.uniform(4, max(5, W - w - 4)), rng.uniform(4, max(5, H - h - 4))
            if all(x + w < c[0] - c[2] - 4 or x > c[0] + c[2] + 4 or y + h < c[1] - c[3] - 4 or y > c[1] + c[3] + 4 for c in cs):
                m = sp.resize((max(1, round(w)), max(1, round(h))), Image.LANCZOS)
                im.paste(Image.new("RGB", m.size, (40, 40, 40)), (round(x), round(y)), m)
                break
    clutter(im, d, rng, W, H, cs)

    if rng.random() < 0.15:  # the dark frame of a screenshot
        f = rng.randint(8, 24)
        frame = Image.new("RGB", (W + 2 * f, H + 2 * f), rng.choice([(34, 34, 36), (60, 60, 64), (230, 230, 230)]))
        frame.paste(im, (f, f))
        im = frame.resize((W, H), Image.LANCZOS)
        sx, sy = W / (W + 2 * f), H / (H + 2 * f)
        truth = [(c, [(b[0] + f) * sx, (b[1] + f) * sy, (b[2] + f) * sx, (b[3] + f) * sy]) for c, b in truth]
        for r in prooms:
            b = r["box"]
            r["box"] = [round((b[0] + f) * sx, 1), round((b[1] + f) * sy, 1), round((b[2] + f) * sx, 1), round((b[3] + f) * sy, 1)]
    if rng.random() < 0.2:
        im = im.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 0.9)))
    if rng.random() < 0.2:
        k = rng.uniform(0.55, 0.85)
        im = im.resize((round(W * k), round(H * k)), Image.BILINEAR).resize((W, H), Image.BICUBIC)
    if rng.random() < 0.5:
        b = io.BytesIO()
        im.save(b, "JPEG", quality=rng.randint(35, 92))
        im = Image.open(b).convert("RGB")
    return im, truth, {"rooms": prooms, "links": plinks}


def draw_ok(rng, sprites, split="train"):
    while True:
        got = draw(rng, sprites, split)
        if got is not None:
            return got
