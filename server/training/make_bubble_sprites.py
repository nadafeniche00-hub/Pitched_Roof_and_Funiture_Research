"""Text pictures for the bubble-diagram training: every name of pipeline/services/bubble_words.py, written in the fonts of this computer, as grey-scale pictures (255 = ink).

The lab server has only the DejaVu fonts, too few to learn to read what people write. So the words are written here and only the pictures travel; no font file leaves this computer.
A few fonts are kept for the test only, so the test measures reading in fonts DINO never saw.

    .venv\\Scripts\\python server\\training\\make_bubble_sprites.py pipeline\\data\\pitchwise\\bubbles
writes sprites_1.zip, sprites_2.zip, ... (each under 9 MB, the size one browser upload takes) with the pictures and manifest.json: [{file, text, type, font, split}]
"""
import io
import json
import os
import random
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "pipeline" / "services"))
from bubble_words import NAMES, OTHER  # noqa: E402

WIN = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
MINE = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "Windows" / "Fonts"
TRAIN = ["arial.ttf", "arialbd.ttf", "ariali.ttf", "ARIALN.TTF", "ARLRDBD.TTF", "calibri.ttf", "calibril.ttf", "calibrib.ttf", "Candara.ttf", "Candaral.ttf",
         "corbel.ttf", "corbell.ttf", "constan.ttf", "georgia.ttf", "times.ttf", "tahoma.ttf", "verdana.ttf", "segoeui.ttf", "segoeuil.ttf", "segoeuisl.ttf",
         "seguisb.ttf", "bahnschrift.ttf", "GOTHIC.TTF", "GOTHICB.TTF", "GIL_____.TTF", "GILC____.TTF", "TCM_____.TTF", "TCCM____.TTF", "comic.ttf", "Inkfree.ttf",
         "segoepr.ttf", "segoeprb.ttf", "mvboli.ttf", "BRADHITC.TTF", "LHANDW.TTF", "ITCKRIST.TTF", "TEMPSITC.TTF", "PRISTINA.TTF", "romans__.ttf", "simplex_.ttf",
         "isocp___.ttf", "technic_.ttf", "swissl.ttf", "swiss.ttf", "ERASMD.TTF", "FRABK.TTF", "framd.ttf", "LSANS.TTF", "BKANT.TTF", "pala.ttf", "GARA.TTF",
         "ROCK.TTF", "MAIAN.TTF", "BRLNSR.TTF", "consola.ttf", "cour.ttf", "LiberationSans-Regular.ttf", "olfsimplesansoc-regular.ttf",
         "Artifakt Element Light.ttf", "Artifakt Element Regular.ttf", "JetBrainsMono-Regular.ttf", "Helvetica.ttf", "helvetica-light-587ebe5a59211.ttf"]
TEST = ["trebuc.ttf", "ERASLGHT.TTF", "segoesc.ttf", "isocteur.ttf", "CENTURY.TTF", "helvetica-rounded-bold-5871d05ead8de.otf"]
SIZE = 34  # pixels per line; the drawing scales them down to 7 to 30
LIMIT = 7.0e6


def font_file(name):
    for d in (WIN, MINE):
        if (d / name).exists():
            return d / name
    return None


def missing(font, text):
    """True when the font has no glyph for a letter of the text (it would print a box or nothing)."""
    ink = lambda s: bytes(font.getmask(s))  # noqa: E731  the glyph as bytes
    blank = ink("\u0378")
    return any(ch.strip() and (ink(ch) == blank or not font.getmask(ch).getbbox()) for ch in set(text))


def picture(font, text):
    probe = ImageDraw.Draw(Image.new("L", (1, 1)))
    box = [round(v) for v in probe.multiline_textbbox((0, 0), text, font=font, align="center", spacing=4)]
    im = Image.new("L", (box[2] - box[0] + 6, box[3] - box[1] + 6), 0)
    ImageDraw.Draw(im).multiline_text((3 - box[0], 3 - box[1]), text, font=font, fill=255, align="center", spacing=4)
    return im.crop(im.getbbox()) if im.getbbox() else None


def main(out):
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(5)
    words = [(t, n) for t, ns in NAMES.items() for n in ns] + [(None, n) for n in OTHER]
    items, skipped = [], []
    for split, names in (("train", TRAIN), ("test", TEST)):
        for name in names:
            f = font_file(name)
            if not f:
                skipped.append(name)
                continue
            font = ImageFont.truetype(str(f), SIZE)
            for t, text in words:
                cases = [text.upper(), text] if split == "test" else [rng.choice([text.upper(), text, text.upper(), text.lower() if rng.random() < 0.2 else text])]
                for c in dict.fromkeys(cases):
                    if missing(font, c):
                        continue
                    im = picture(font, c)
                    if im is None:
                        continue
                    b = io.BytesIO()
                    im.save(b, "PNG", optimize=True)
                    items.append({"text": c, "type": t, "font": name, "split": split, "png": b.getvalue()})
    parts, size, k = [[]], 0, 0
    for it in items:
        if size + len(it["png"]) > LIMIT:
            parts.append([])
            size = 0
        parts[-1].append(it)
        size += len(it["png"])
    for i, part in enumerate(parts, 1):
        with zipfile.ZipFile(out / f"sprites_{i}.zip", "w", zipfile.ZIP_STORED) as z:
            man = []
            for it in part:
                k += 1
                fn = f"{k:05d}.png"
                z.writestr(fn, it["png"])
                man.append({"file": fn, **{a: it[a] for a in ("text", "type", "font", "split")}})
            z.writestr("manifest.json", json.dumps(man, ensure_ascii=False))
    print(f"{len(items)} pictures in {len(parts)} parts; train fonts {len(TRAIN) - len([s for s in skipped if s in TRAIN])}, test fonts {len(TEST) - len([s for s in skipped if s in TEST])}; not found: {skipped}")
    for p in sorted(out.glob("sprites_*.zip")):
        print(p.name, round(p.stat().st_size / 1e6, 2), "MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
