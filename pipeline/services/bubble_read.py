"""From what DINO found on a bubble diagram to a room program, and from the program to a brief the engine plans (shared/plans.js sanitizeBrief).

    prog = read(objects, width, height)     objects: [(class, score, [x0, y0, x1, y1])] from DINO, classes of bubble_words.CLASSES
    brief, notes = to_brief(prog)            {rooms: [{id, type, area}], links: [[a, b, 'must'|'near']]}, and what the engine cannot take as drawn
    score = compare(prog, truth_prog)        for the tests: rooms found with the right type, links found

A line belongs to the two bubbles whose facing edges it joins: of all pairs with a free line of sight, the one whose edge-to-edge segment best fits the line's box.
"""
import math
from itertools import combinations

from bubble_words import TYPE_OF_CLASS

# the engine's room sizes and smallest rooms (shared/plans.js ROOM_TYPES: area, minArea), m2
ENGINE_AREA = {"bedroom": 14, "child": 12, "living": 28, "kitchen": 8, "study": 10, "bath": 4, "wc": 1.5, "storage": 2.2}
ENGINE_MIN = {"bedroom": 7, "child": 6, "living": 12, "kitchen": 5, "study": 4, "bath": 2.5, "wc": 1.2, "storage": 1}
KEEP_FIRST = ["living", "kitchen", "bedroom", "child", "bath", "study", "wc", "storage"]  # when there are more rooms than the engine plans (8), these go first
MAX_ROOMS = 8


def iou(a, b):
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def _edge(c, u):
    t = 1 / math.sqrt((u[0] / c[2]) ** 2 + (u[1] / c[3]) ** 2)
    return c[0] + u[0] * t, c[1] + u[1] * t


def _ends(ci, cj):
    dx, dy = cj[0] - ci[0], cj[1] - ci[1]
    L = math.hypot(dx, dy) or 1
    u = (dx / L, dy / L)
    return _edge(ci, u), _edge(cj, (-u[0], -u[1]))


def _seg_dist(p, a, b):
    L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 or 1
    t = max(0, min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2))
    return math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1]))


def _box(p, q, pad=3, least=12):
    x0, x1, y0, y1 = min(p[0], q[0]) - pad, max(p[0], q[0]) + pad, min(p[1], q[1]) - pad, max(p[1], q[1]) + pad
    if x1 - x0 < least:
        x0, x1 = (x0 + x1) / 2 - least / 2, (x0 + x1) / 2 + least / 2
    if y1 - y0 < least:
        y0, y1 = (y0 + y1) / 2 - least / 2, (y0 + y1) / 2 + least / 2
    return [x0, y0, x1, y1]


def _inside(p, b, grow):
    gx, gy = (b[2] - b[0]) * grow + 6, (b[3] - b[1]) * grow + 6
    return b[0] - gx <= p[0] <= b[2] + gx and b[1] - gy <= p[1] <= b[3] + gy


def read(objects, W=None, H=None, bubble_min=0.3, link_min=0.3):
    """-> {rooms: [{type, score, box}], links: [[i, j, 'must'|'near', score]], loose: [boxes of lines that join no two bubbles]}"""
    rooms = []
    for c, s, b in sorted((o for o in objects if o[0] in TYPE_OF_CLASS and o[1] >= bubble_min), key=lambda o: -o[1]):
        # one bubble, one type: a second box on the same bubble (another type, lower score) is dropped
        if any(iou(b, r["box"]) > 0.5 or (_inside(((b[0] + b[2]) / 2, (b[1] + b[3]) / 2), r["box"], -0.25) and _inside(((r["box"][0] + r["box"][2]) / 2, (r["box"][1] + r["box"][3]) / 2), b, -0.25)) for r in rooms):
            continue
        rooms.append({"type": TYPE_OF_CLASS[c], "score": round(s, 3), "box": [round(v, 1) for v in b]})
    cs = [((r["box"][0] + r["box"][2]) / 2, (r["box"][1] + r["box"][3]) / 2, max(4, (r["box"][2] - r["box"][0]) / 2), max(4, (r["box"][3] - r["box"][1]) / 2)) for r in rooms]
    pairs = {}
    for i, j in combinations(range(len(rooms)), 2):
        p, q = _ends(cs[i], cs[j])
        if any(k not in (i, j) and _seg_dist(cs[k][:2], p, q) < min(cs[k][2], cs[k][3]) * 0.9 for k in range(len(rooms))):
            continue  # another bubble is in the way: nobody draws a line through it
        pairs[(i, j)] = (p, q, _box(p, q))
    links, loose = {}, []
    for c, s, b in sorted((o for o in objects if o[0] in ("link", "dotted link") and o[1] >= link_min), key=lambda o: -o[1]):
        best, fit = None, 0.0
        for (i, j), (p, q, sb) in pairs.items():
            v = iou(sb, b)
            if _inside(p, b, 0.2) and _inside(q, b, 0.2):
                v += 0.3  # both ends of the line are at these two bubbles
            if v > fit:
                best, fit = (i, j), v
        if best is None or fit < 0.35:
            loose.append([round(v, 1) for v in b])
            continue
        strength = "must" if c == "link" else "near"
        if best not in links or links[best][1] < s:
            links[best] = (strength, s)
    return {"rooms": rooms, "links": [[i, j, st, round(s, 3)] for (i, j), (st, s) in sorted(links.items())], "loose": loose}


def to_brief(prog):
    """The engine's brief from a read program, and notes on what changed on the way: the hall and the entrance are not rooms of the brief (the engine always plans one hall,
    where the stair arrives), sizes come from the bubble sizes unless all bubbles are about the same size, at most 8 rooms."""
    notes = []
    rooms = prog["rooms"]
    keep = [k for k, r in enumerate(rooms) if r["type"] in ENGINE_AREA]
    keep.sort(key=lambda k: KEEP_FIRST.index(rooms[k]["type"]))
    if len(keep) > MAX_ROOMS:
        notes.append(f"the engine plans at most {MAX_ROOMS} rooms; left out: " + ", ".join(rooms[k]["type"] for k in keep[MAX_ROOMS:]))
        keep = keep[:MAX_ROOMS]
    keep.sort()
    sizes = {k: (rooms[k]["box"][2] - rooms[k]["box"][0]) * (rooms[k]["box"][3] - rooms[k]["box"][1]) for k in keep}
    radii = [math.sqrt(v) for v in sizes.values()]
    spread = (max(radii) - min(radii)) / (sum(radii) / len(radii)) if radii else 0
    total = sum(ENGINE_AREA[rooms[k]["type"]] for k in keep)
    ids, out = {}, []
    for k in keep:
        t = rooms[k]["type"]
        ids[k] = f"{t}{sum(1 for v in ids.values() if v.startswith(t)) + 1}"
        area = ENGINE_AREA[t] if spread < 0.15 else total * sizes[k] / sum(sizes.values())
        b = rooms[k]["box"]
        out.append({"id": ids[k], "type": t, "area": round(min(40, max(ENGINE_MIN[t], area)), 1), "at": [round((b[0] + b[2]) / 2), round((b[1] + b[3]) / 2)]})  # where it was drawn
    if keep:
        notes.append("room sizes: the engine's usual sizes (all bubbles are about the same size)" if spread < 0.15 else
                     f"room sizes: from the bubble sizes, scaled to the engine's usual total of {total:g} m2")
    links, hall, entry = [], [], []
    for i, j, st, _ in prog["links"]:
        if i in ids and j in ids:
            links.append([ids[i], ids[j], st])
        else:
            for a, b in ((i, j), (j, i)):
                if rooms[a]["type"] == "hall" and b in ids:
                    hall.append(ids[b])
                if rooms[a]["type"] == "entrance" and b in ids:
                    entry.append(ids[b])
    if hall:
        notes.append("open off the hall, as the engine plans every room: " + ", ".join(sorted(set(hall))))
    if entry:
        notes.append("next to the entrance (in an attic: the stair in the hall): " + ", ".join(sorted(set(entry))))
    n_hall = sum(r["type"] == "hall" for r in rooms)
    if n_hall > 1:
        notes.append(f"{n_hall} hallways drawn; the engine plans one hall around the stair")
    return {"rooms": out, "links": links}, notes


def compare(got, truth):
    """Rooms: a truth bubble counts when a read bubble covers it (IoU > 0.5) with the right type. Links: between matched bubbles, by pair; and the strength."""
    match, used = {}, set()
    for t, tr in enumerate(truth["rooms"]):
        best, v = None, 0.5
        for g, gr in enumerate(got["rooms"]):
            if g not in used and iou(tr["box"], gr["box"]) > v:
                best, v = g, iou(tr["box"], gr["box"])
        if best is not None:
            match[t] = best
            used.add(best)
    typed = sum(1 for t, g in match.items() if got["rooms"][g]["type"] == truth["rooms"][t]["type"])
    back = {g: t for t, g in match.items()}
    tl = {tuple(sorted(l[:2])): l[2] for l in truth["links"]}
    gl = {tuple(sorted((back[l[0]], back[l[1]]))): l[2] for l in got["links"] if l[0] in back and l[1] in back}
    extra_links = sum(1 for l in got["links"] if not (l[0] in back and l[1] in back))
    right = [p for p in gl if p in tl]
    return {"rooms": len(truth["rooms"]), "found": len(match), "typed": typed, "extra_rooms": len(got["rooms"]) - len(match),
            "links": len(tl), "links_found": len(right), "links_wrong": len(gl) - len(right) + extra_links, "strength_right": sum(gl[p] == tl[p] for p in right),
            "all_rooms": typed == len(truth["rooms"]) and len(got["rooms"]) == len(truth["rooms"]),
            "all_links": len(right) == len(tl) and len(gl) == len(right) and not extra_links}
