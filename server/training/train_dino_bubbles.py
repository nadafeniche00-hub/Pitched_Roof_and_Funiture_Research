"""Teach Grounding DINO (tiny) to read bubble diagrams: a box per bubble with its room type (it has to read the name written in it) and a box per line between two bubbles.

Why: our plan DINO knows 12 kinds of furniture and nothing else; on a bubble diagram (18 Dec 2026) it found 11 things, none of them a room, and no link.
The drawings are made while training (pipeline/services/bubble_draw.py) from random room programs, with names written in 62 fonts; 6 more fonts are kept for the test.
Runs on the lab server (GX10): the GPU is shared, so it starts only with 28 GiB free, takes at most 26, and saves and stops when less than 4 GiB is left.

    python train_dino_bubbles.py train <folder with sprites_*.zip> [--steps 8000] [--batch 4] [--frozen]
    python train_dino_bubbles.py test  <folder>
    python train_dino_bubbles.py read  <folder> <picture> [out.png]      the program, the brief and a picture with the boxes

Only the weights that learn are saved (dino_bubbles.safetensors), on top of the base model from the Hugging Face cache (nothing is downloaded).
"""
import argparse
import json
import os
import random
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")  # less waste between steps on the shared GPU
import torch  # noqa: E402
from safetensors.torch import load_file, save_file  # noqa: E402
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor  # noqa: E402

HERE = Path(__file__).resolve().parent
for p in (HERE, HERE.parents[1] / "pipeline" / "services"):
    if p.exists():
        sys.path.insert(0, str(p))
from bubble_draw import Sprites, draw_ok  # noqa: E402
from bubble_read import compare, iou, read, to_brief  # noqa: E402
from bubble_words import CLASSES, PROMPT  # noqa: E402

BASE = "IDEA-Research/grounding-dino-tiny"
SIZE = {"shortest_edge": 640, "longest_edge": 1000}  # names in small bubbles are 7 to 10 pixels high: do not shrink the picture much
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
WEIGHTS = "dino_bubbles.safetensors"
GiB = 2**30


def load(folder=None):
    proc = AutoProcessor.from_pretrained(BASE)
    model = AutoModelForZeroShotObjectDetection.from_pretrained(BASE)
    if folder and (Path(folder) / WEIGHTS).exists():
        got = model.load_state_dict({k: v.float() for k, v in load_file(Path(folder) / WEIGHTS).items()}, strict=False)
        assert not got.unexpected_keys, got.unexpected_keys[:3]
    return proc, model.to(DEVICE)


def spans(ids, dot=1012):
    out, a = [], 1
    for i, t in enumerate(ids):
        if t == dot:
            out.append((a, i))
            a = i + 1
    return out[: len(CLASSES)]


@torch.no_grad()
def find(proc, model, im, threshold=0.3):
    """-> [(class, score, [x0, y0, x1, y1] px)]"""
    inp = proc(images=im, text=PROMPT, return_tensors="pt", size=SIZE).to(DEVICE)
    with torch.autocast(DEVICE, dtype=torch.bfloat16, enabled=DEVICE == "cuda"):
        out = model(**inp)
    logits, boxes = out.logits[0].float().sigmoid(), out.pred_boxes[0].float()
    scores = torch.stack([logits[:, a:b].amax(-1) for a, b in spans(inp.input_ids[0].tolist())], -1)
    best, which = scores.max(-1)
    got = []
    for k in best.argsort(descending=True).tolist():
        if best[k] < threshold:
            break
        cx, cy, w, h = boxes[k].tolist()
        b = [(cx - w / 2) * im.width, (cy - h / 2) * im.height, (cx + w / 2) * im.width, (cy + h / 2) * im.height]
        c = CLASSES[which[k]]
        if not any(c == q[0] and iou(b, q[2]) > 0.6 for q in got):
            got.append((c, float(best[k]), b))
    return got


def measure(proc, model, sprites, n, split, seed0, threshold=0.3):
    """Boxes per class (right: same class, IoU > 0.5) and the whole reading (bubble_read.compare), on n new drawings."""
    model.eval()
    per = {c: [0, 0, 0] for c in CLASSES}
    tot = {}
    for k in range(n):
        im, truth, prog = draw_ok(random.Random(seed0 + k), sprites, split)
        got = find(proc, model, im, threshold)
        for c, b in truth:
            per[c][0] += any(c == q and iou(b, r) > 0.5 for q, _, r in got)
            per[c][1] += 1
        for q, _, r in got:
            if not any(c == q and iou(b, r) > 0.5 for c, b in truth):
                per[q][2] += 1
        for key, v in compare(read(got, im.width, im.height), prog).items():
            tot[key] = tot.get(key, 0) + v
    rooms, links = max(1, tot.get("rooms", 0)), max(1, tot.get("links", 0))
    return {"diagrams": n, "split": split,
            "rooms_typed": round(tot["typed"] / rooms, 4), "rooms_found": round(tot["found"] / rooms, 4), "extra_rooms": tot["extra_rooms"],
            "links_found": round(tot["links_found"] / links, 4), "links_wrong": tot["links_wrong"], "strength_right": round(tot["strength_right"] / max(1, tot["links_found"]), 4),
            "every_room_right": round(tot["all_rooms"] / n, 4), "every_link_right": round(tot["all_links"] / n, 4),
            "boxes": {c: {"right": p[0], "of": p[1], "wrong": p[2]} for c, p in per.items()}}


def short(m):
    return {k: v for k, v in m.items() if k != "boxes"}


class Drawings(torch.utils.data.IterableDataset):
    def __init__(self, folder, seed):
        self.folder, self.seed = folder, seed

    def __iter__(self):
        w = torch.utils.data.get_worker_info()
        rng = random.Random(self.seed * 1000 + (w.id if w else 0))
        sprites = Sprites(self.folder)
        while True:
            im, truth, _ = draw_ok(rng, sprites, "train")
            yield im, truth


def memory_ok(need):
    """Free memory as the Qwen scripts measure it (lora.available_gb): on the GX10 the GPU shares the system memory, and MemAvailable counts what the system can give back;
    the GPU's own number (cudaMemGetInfo) leaves that out and reads far lower."""
    total = torch.cuda.get_device_properties(0).total_memory / GiB
    try:
        free = next(int(line.split()[1]) / 2**20 for line in open("/proc/meminfo", encoding="ascii") if line.startswith("MemAvailable"))
    except (OSError, StopIteration):
        free = torch.cuda.mem_get_info()[0] / GiB
    return free >= need, free, total


def save(model, folder):
    save_file({k: v.detach().half().cpu().contiguous().clone() for k, v in model.named_parameters() if v.requires_grad}, Path(folder) / WEIGHTS)


def train(folder, steps, batch, lr, frozen, cap, need, stop, workers, micro=2):
    folder = Path(folder)
    if DEVICE == "cuda":
        ok, free, total = memory_ok(need)
        if not ok:
            raise SystemExit(f"only {free:.0f} GiB of GPU memory free, {need} needed to start: the GPU is shared, try later")
        torch.cuda.set_per_process_memory_fraction(min(1.0, cap / total))
        print(f"GPU memory: {free:.0f} of {total:.0f} GiB free; this run takes at most {cap} GiB", flush=True)
    sprites = Sprites(folder)
    proc, model = load(folder if (folder / WEIGHTS).exists() and "--resume" in sys.argv else None)
    before = measure(proc, model, sprites, 40, "test", 900000)
    print("before:", json.dumps(short(before)), flush=True)
    groups = {"backbone": [], "rest": []}
    for name, p in model.named_parameters():
        if "text_backbone" in name:
            p.requires_grad_(False)
        elif "backbone" in name:
            p.requires_grad_(not frozen)
            if not frozen:
                groups["backbone"].append(p)
        else:
            p.requires_grad_(True)
            groups["rest"].append(p)
    params = groups["backbone"] + groups["rest"]
    print(f"trains {sum(p.numel() for p in params) / 1e6:.1f} of {sum(p.numel() for p in model.parameters()) / 1e6:.1f} million weights "
          f"({'picture backbone frozen' if frozen else 'picture backbone too, at a tenth of the rate'}), {steps} steps of {batch} drawings, {micro} at a time", flush=True)
    opt = torch.optim.AdamW([{"params": groups["rest"], "lr": lr}, {"params": groups["backbone"], "lr": lr / 10}], weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, (s + 1) / 200) * (1 if s < 0.75 * steps else 0.15))
    data = iter(torch.utils.data.DataLoader(Drawings(folder, 1), batch_size=batch, num_workers=workers, collate_fn=lambda b: b, prefetch_factor=4 if workers else None))
    t0, mean, curve = time.time(), None, []
    model.train()
    model.model.text_backbone.eval()
    if frozen:
        model.model.backbone.eval()
    for step in range(steps):
        got = next(data)
        total, finite = 0.0, True
        for k in range(0, len(got), max(1, micro)):  # a few drawings at a time, their gradients add up: the same step in less GPU memory
            part = got[k:k + max(1, micro)]
            ims = [im for im, _ in part]
            labels = []
            for im, truth in part:
                boxes = torch.tensor([[(b[0] + b[2]) / 2 / im.width, (b[1] + b[3]) / 2 / im.height, (b[2] - b[0]) / im.width, (b[3] - b[1]) / im.height] for _, b in truth]).clamp(0, 1)
                labels.append({"class_labels": torch.tensor([CLASSES.index(c) for c, _ in truth]).to(DEVICE), "boxes": boxes.to(DEVICE)})
            inp = proc(images=ims, text=[PROMPT] * len(ims), return_tensors="pt", padding=True, size=SIZE).to(DEVICE)
            with torch.autocast(DEVICE, dtype=torch.bfloat16, enabled=DEVICE == "cuda"):
                loss = model(**inp, labels=labels).loss
            if not torch.isfinite(loss):
                finite = False
                break
            (loss * len(part) / len(got)).backward()
            total += loss.item() * len(part) / len(got)
        if not finite:
            opt.zero_grad(set_to_none=True)
            continue
        torch.nn.utils.clip_grad_norm_(params, 0.5)
        opt.step()
        opt.zero_grad(set_to_none=True)
        sched.step()
        mean = total if mean is None else 0.98 * mean + 0.02 * total
        if (step + 1) % 50 == 0:
            curve.append([step + 1, round(mean, 3)])
            ok, free, _ = memory_ok(stop) if DEVICE == "cuda" else (True, 0, 0)
            print(f"step {step + 1}  loss {mean:.2f}  {time.time() - t0:.0f} s  {torch.cuda.max_memory_allocated() / GiB:.1f} GiB at most, {free:.0f} GiB free", flush=True)
            if not ok:
                save(model, folder)
                raise SystemExit(f"less than {stop} GiB of GPU memory left for the others: saved at step {step + 1} and stopped (go on with --resume)")
        if (step + 1) % 1000 == 0 or step + 1 == steps:
            save(model, folder)
            m = measure(proc, model, sprites, 60, "test", 800000)
            print(f"  on 60 unseen diagrams (fonts never seen): rooms with the right type {m['rooms_typed']:.1%}, links {m['links_found']:.1%} ({m['links_wrong']} wrong), "
                  f"every room right {m['every_room_right']:.0%}, every link right {m['every_link_right']:.0%}", flush=True)
            curve[-1] += [m["rooms_typed"], m["links_found"], m["every_room_right"], m["every_link_right"]]
            model.train()
            model.model.text_backbone.eval()
            if frozen:
                model.model.backbone.eval()
    save(model, folder)
    report(folder, {"before": before, "curve": curve, "steps": steps, "batch": batch, "frozen_backbone": frozen, "seconds": round(time.time() - t0),
                    "peak_GiB": round(torch.cuda.max_memory_allocated() / GiB, 1) if DEVICE == "cuda" else None}, proc, model, sprites)


def report(folder, extra, proc, model, sprites):
    unseen = measure(proc, model, sprites, 300, "test", 700000)
    seen = measure(proc, model, sprites, 150, "train", 600000)
    out = {**extra, "after_unseen_fonts": unseen, "after_seen_fonts": short(seen)}
    (Path(folder) / "dino_bubbles_report.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print("unseen fonts:", json.dumps(short(unseen)))
    print("seen fonts, new drawings:", json.dumps(short(seen)))


def read_picture(folder, picture, out=None, threshold=0.3):
    from PIL import Image, ImageDraw, ImageOps

    proc, model = load(folder)
    model.eval()
    im = ImageOps.exif_transpose(Image.open(picture)).convert("RGB")
    got = find(proc, model, im, threshold)
    prog = read(got, im.width, im.height)
    brief, notes = to_brief(prog)
    res = {"objects": [[c, round(s, 3), [round(v) for v in b]] for c, s, b in got], "program": prog, "brief": brief, "notes": notes}
    if out:
        d = ImageDraw.Draw(im)
        for c, s, b in got:
            col = (0, 150, 0) if "link" in c else (210, 0, 160)
            d.rectangle(b, outline=col, width=2)
            d.text((b[0] + 2, b[1] + 1), f"{c} {s:.2f}", fill=col)
        im.save(out)
    print(json.dumps(res, indent=1, ensure_ascii=False))
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["train", "test", "read"])
    ap.add_argument("folder")
    ap.add_argument("picture", nargs="?")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--steps", type=int, default=8000)
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--frozen", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--cap", type=float, default=26)
    ap.add_argument("--need", type=float, default=28)
    ap.add_argument("--stop", type=float, default=4)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--micro", type=int, default=2, help="drawings per pass through the model; the step still uses --batch drawings")
    ap.add_argument("--threshold", type=float, default=0.3)
    a = ap.parse_args()
    if a.what == "train":
        train(a.folder, a.steps, a.batch, a.lr, a.frozen, a.cap, a.need, a.stop, a.workers, a.micro)
    elif a.what == "test":
        p, m = load(a.folder)
        old = json.loads((Path(a.folder) / "dino_bubbles_report.json").read_text()) if (Path(a.folder) / "dino_bubbles_report.json").exists() else {}
        report(a.folder, {k: v for k, v in old.items() if not k.startswith("after")}, p, m, Sprites(a.folder))
    else:
        read_picture(a.folder, a.picture, a.out, a.threshold)
