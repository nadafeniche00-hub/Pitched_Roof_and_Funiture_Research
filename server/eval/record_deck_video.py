"""Records the two videos of the V2 deck in a hidden Chrome, so nobody's screen is used. Real run, real numbers; only the time the model thinks is played faster, and the picture says so.

    app    the app: a request, Qwen and the repair loop, the furnished plan, the roof turning, a roof that is too low     -> presentation/pitchwise-app-v2.mp4
    deck   presentation/pitchwise-creative-v2.html from the first to the last slide                                       -> presentation/pitchwise-creative-v2.mp4

Start a server with its own database first, so that no saved session is touched (PowerShell):
    $env:PORT=4010; $env:DB_FILE="$env:TEMP\\pw_rec.db"; $env:SESSIONS_DIR="$env:TEMP\\pw_rec"; node server/index.js
    .venv\\Scripts\\python server\\eval\\record_deck_video.py app
"""
from __future__ import annotations

import base64
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
CAPTION = """([step, text, note]) => { let e = document.getElementById('rec-cap'); if (!e) { e = document.createElement('div'); e.id = 'rec-cap';
  e.style.cssText = 'position:fixed;left:584px;bottom:22px;z-index:99999;background:#fff;border:4px solid #14161c;box-shadow:8px 8px 0 #3f6fb5;padding:14px 22px;font-family:"JetBrains Mono",Consolas,monospace;color:#14161c;display:flex;gap:18px;align-items:center;max-width:960px'; document.body.appendChild(e); }
  e.innerHTML = `<b style="font-size:40px;line-height:1;color:#3f6fb5">${step}</b><span><b style="font-size:24px;display:block">${text}</b><span style="font-size:17px;color:#5d626b;font-weight:700">${note || ''}</span></span>`; }"""


class Recorder:
    """Frames of a page with their real times. fast(a, b, to): the stretch a..b is played in `to` seconds."""

    def __init__(self, page, context, size):
        self.dir, self.frames, self.quick, self.page, self.done = Path(tempfile.mkdtemp(prefix="pw_rec_")), [], [], page, False
        self.cdp = context.new_cdp_session(page)
        self.cdp.on("Page.screencastFrame", self._got)
        self.cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": size[0], "maxHeight": size[1], "everyNthFrame": 1})

    def _got(self, q):
        if self.done:  # a late picture after the end
            return
        f = self.dir / f"f_{len(self.frames):06d}.jpg"
        f.write_bytes(base64.b64decode(q["data"]))
        self.frames.append((float(q["metadata"]["timestamp"]), f))
        try:
            self.cdp.send("Page.screencastFrameAck", {"sessionId": q["sessionId"]})
        except Exception:  # the page is closing
            pass

    def now(self):
        self.page.wait_for_timeout(120)
        return self.frames[-1][0]

    def fast(self, a, b, to):
        if b - a > to:
            self.quick.append((a, b, to / (b - a)))

    def save(self, out: Path, crf=20, fps=30):
        end = time.time()
        self.cdp.send("Page.stopScreencast")
        self.done = True
        at, lines = 0.0, []
        for i, (ts, f) in enumerate(self.frames):
            dt = self.frames[i + 1][0] - ts if i + 1 < len(self.frames) else max(1.0, end - ts)  # a still picture sends no frames
            dt *= next((k for a, b, k in self.quick if a <= ts < b), 1)
            at += dt
            lines += [f"file '{f.as_posix()}'", f"duration {dt:.5f}"]
        lines.append(f"file '{self.frames[-1][1].as_posix()}'")
        (self.dir / "list.txt").write_text("\n".join(lines), encoding="utf-8")
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-f", "concat", "-safe", "0", "-i", str(self.dir / "list.txt"), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p", "-r", str(fps), "-c:v", "libx264",
                        "-preset", "slow", "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)], check=True, capture_output=True)
        shutil.rmtree(self.dir, ignore_errors=True)
        return {"file": out.name, "seconds": round(at, 1), "frames": len(self.frames), "MB": round(out.stat().st_size / 2**20, 1)}


def web_font(route):
    """The web font now and then never finishes loading and holds the page back: 8 seconds, then go on without it."""
    try:
        route.fulfill(response=route.fetch(timeout=8000))
    except Exception:
        route.abort()


def app(url="http://localhost:4010"):
    size = (1600, 1000)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True, args=["--disable-quic"])
        context = browser.new_context(viewport={"width": size[0], "height": size[1]})
        page, errors = context.new_page(), []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/fonts.g*/**", web_font)
        page.goto(url, wait_until="domcontentloaded", timeout=180000)
        page.locator("textarea").first.wait_for(state="visible", timeout=180000)
        page.wait_for_timeout(2500)
        cap = lambda *a: page.evaluate(CAPTION, list(a) + [""] * (3 - len(a)))  # noqa: E731
        rec, said = Recorder(page, context, size), {}

        def turn(a, b, seconds):
            """Turns the view step by step and waits for the picture of every step, so the video is smooth even when the 3D view draws slowly."""
            box, steps, t0 = page.locator(".pw-turn input"), round(seconds * 24), rec.now()
            for i in range(steps + 1):
                u, had, wait = i / steps, len(rec.frames), time.time()
                u = u * u * (3 - 2 * u)
                box.evaluate("(e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }", str(round(a + (b - a) * u)))
                while len(rec.frames) == had and time.time() - wait < 1.5:
                    page.wait_for_timeout(15)
            rec.fast(t0, rec.now(), seconds)

        def wait_for(action, done, text, note, to=7):
            cap(*text, note)
            page.wait_for_timeout(900)
            a = rec.now()
            action()
            done()
            b = rec.now()
            page.evaluate("document.getElementById('rec-cap')?.remove()")
            rec.fast(a, b, to)
            return round(b - a)

        cap("1", "Say which rooms you want", "in your own words")
        box = page.locator("textarea").first
        box.evaluate("e => { e.spellcheck = false; }")
        box.click()
        box.fill("")
        box.press_sequentially("Two bedrooms, a study and a bathroom next to the main bedroom.", delay=38)
        page.wait_for_timeout(700)
        s = wait_for(lambda: page.get_by_role("button", name="Ask pitchWise").click(), lambda: page.locator(".pw-tabs button").first.wait_for(state="visible", timeout=240000),
                     ("2", "Qwen proposes, the engine measures, DINO looks"), "played faster")
        said["asked"] = {"seconds": s, "options": page.locator(".pw-tabs button").all_inner_texts()}
        cap("3", "The plan, the roof and the furniture", f"this answer took {s} seconds")
        page.wait_for_timeout(2600)
        turn(45, 225, 6.5)
        page.wait_for_timeout(500)
        tabs = page.locator(".pw-tabs button")
        if tabs.count() > 1:
            cap("4", "More than one answer", "rooms measured in all, furniture checked in the best one")
            for i in range(1, min(3, tabs.count())):
                tabs.nth(i).click()
                page.wait_for_timeout(1900)
            tabs.nth(0).click()
            page.wait_for_timeout(700)
        cap("5", "It says what was checked and what is still open", "grade, furniture, self-repair, storage with Neufert page numbers")
        page.evaluate("document.querySelector('.pw-main').scrollTo({ top: 640, behavior: 'smooth' })")
        page.wait_for_timeout(4800)
        said["facts"] = [t for t in page.locator(".pw-facts").all_inner_texts()]
        page.evaluate("document.querySelector('.pw-main').scrollTo({ top: 0, behavior: 'smooth' })")
        page.wait_for_timeout(900)
        low = page.locator(".pw-iter-name", has_text="Shallow").first
        if low.is_visible():
            cap("6", "And when the roof is too low, it says so", "a saved test, 28 degrees: no place for the bed or the bathroom")
            low.click()
            page.wait_for_timeout(2600)
            turn(225, 300, 3)
        page.wait_for_timeout(1200)
        out = rec.save(ROOT / "presentation" / "pitchwise-app-v2.mp4")
        browser.close()
    out |= {"errors": errors, "said": said}
    (ROOT / "presentation" / "pitchwise-app-v2.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(out, indent=1, ensure_ascii=True)[:6000])


def deck(seconds):
    size = (1920, 1200)
    page_file = (ROOT / "presentation" / "pitchwise-creative-v2.html").as_uri()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True, args=["--disable-quic", "--allow-file-access-from-files", "--autoplay-policy=no-user-gesture-required"])
        context = browser.new_context(viewport={"width": size[0], "height": size[1]})
        page, errors = context.new_page(), []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/fonts.g*/**", web_font)
        page.goto(page_file, wait_until="domcontentloaded", timeout=120000)
        page.wait_for_timeout(2500)
        page.evaluate("go(0)")
        page.keyboard.press("a")
        rec = Recorder(page, context, size)
        for i, s in enumerate(seconds):
            if i:
                page.keyboard.press("ArrowRight")
            page.wait_for_timeout(int(s * 1000))
        out = rec.save(ROOT / "presentation" / "pitchwise-creative-v2.mp4", crf=23)
        browser.close()
    print(json.dumps(out | {"errors": errors}))


if __name__ == "__main__":
    app() if sys.argv[1] == "app" else deck([float(v) for v in sys.argv[2].split(",")])
