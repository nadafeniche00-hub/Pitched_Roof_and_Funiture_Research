"""Draw each synthetic attic as a clean plan picture and write the true pixel boxes.

    python render_vision.py            (after: node generate.mjs)

Output: data/vision/<split>/<id>.png and data/vision/<split>.labels.jsonl.
These are tidy computer drawings, a best case. They say nothing about photos or hand sketches.
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent / "data"
SCALE, MARGIN = 80, 110 # pixels per metre, border in pixels


def px(v):
    return round(MARGIN + v * SCALE)


def draw(attic):
    w, h = px(attic["width"]) + MARGIN, px(attic["length"]) + MARGIN
    img = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=22)
    room = [px(0), px(0), px(attic["width"]), px(attic["length"])]
    d.rectangle(room, outline="black", width=6)
    mid = px(attic["width"] / 2)
    for y in range(room[1], room[3], 24):  # dashed ridge line
        d.line([mid, y, mid, min(y + 12, room[3])], fill="gray", width=2)
    d.text((w / 2, MARGIN / 2), f'{attic["width"]:.2f} m', fill="black", font=font, anchor="mm")
    d.text((MARGIN / 2, h / 2), f'{attic["length"]:.2f} m', fill="black", font=font, anchor="mm")

    boxes = []
    for o in attic["obstacles"]:
        box = [px(o["x0"]), px(o["y0"]), px(o["x1"]), px(o["y1"])]
        d.rectangle(box, outline="black", width=3)
        if o["type"] == "stair":  # treads
            for y in range(box[1] + 20, box[3], 20):
                d.line([box[0], y, box[2], y], fill="black", width=2)
        else:  # crossed square, the usual chimney symbol
            d.line([box[0], box[1], box[2], box[3]], fill="black", width=2)
            d.line([box[0], box[3], box[2], box[1]], fill="black", width=2)
        boxes.append({"label": o["type"], "box": box})
    return img, {"id": attic["id"], "image": f'{attic["id"]}.png', "size": [w, h],
                 "room": room, "pixels_per_metre": SCALE, "boxes": boxes}


def main():
    total = 0
    for split in ("train", "val", "test", "test_shallow"):
        out = ROOT / "vision" / split
        out.mkdir(parents=True, exist_ok=True)
        rows = []
        for line in (ROOT / f"{split}.jsonl").read_text(encoding="utf-8").split("\n"):
            if not line.strip():
                continue
            img, label = draw(json.loads(line))
            w, h = label["size"]
            for b in label["boxes"]:
                x0, y0, x1, y1 = b["box"]
                assert 0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h, (label["id"], b)
            img.save(out / label["image"])
            rows.append(json.dumps(label))
        (ROOT / "vision" / f"{split}.labels.jsonl").write_text("\n".join(rows) + "\n", encoding="utf-8")
        print(split, len(rows))
        total += len(rows)
    print("pictures:", total)


if __name__ == "__main__":
    main()
