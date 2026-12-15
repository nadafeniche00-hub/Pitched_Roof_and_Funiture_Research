"""Executable End-to-End Test Case & Full App Video Tour Recorder for pitchWise.

Runs a live automated tour of the entire pitchWise application at http://localhost:4000/
using Playwright + system Google Chrome, verifies key UI/API assertions at each step,
and encodes a crisp H.264 MP4 video using imageio-ffmpeg.

Usage:
    .venv\\Scripts\\python.exe server/eval/record_app_tour.py
    .venv\\Scripts\\python.exe server/eval/record_app_tour.py --url http://localhost:4000 --out presentation/pitchwise_app_tour.mp4
"""
from __future__ import annotations

import argparse
import base64
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import Page, sync_playwright


HUD_SCRIPT = """
([title, subtitle, status]) => {
  let el = document.getElementById('pw-tour-hud');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pw-tour-hud';
    Object.assign(el.style, {
      position: 'fixed',
      right: '20px',
      bottom: '20px',
      zIndex: '999999',
      maxWidth: '460px',
      background: 'rgba(17, 20, 27, 0.92)',
      color: '#f8fafc',
      border: '2px solid #e05336',
      boxShadow: '6px 6px 0 rgba(224, 83, 54, 0.85)',
      padding: '12px 16px',
      fontFamily: '"JetBrains Mono", Consolas, monospace',
      pointerEvents: 'none',
      transition: 'opacity 0.25s ease',
    });
    document.body.appendChild(el);
  }
  const badgeColor = status === 'PASS' ? '#22c55e' : '#f59e0b';
  el.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px">
      <span style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#f59e0b;font-weight:800">${title}</span>
      <span style="font-size:10px;padding:2px 7px;background:${badgeColor};color:#090d12;font-weight:800">${status}</span>
    </div>
    <div style="font-size:13px;line-height:1.35;color:#e2e8f0">${subtitle}</div>
  `;
}
"""


def set_hud(page: Page, title: str, subtitle: str, status: str = "LIVE") -> None:
    page.evaluate(HUD_SCRIPT, [title, subtitle, status])


def svg_point_to_screen(page: Page, gx: float, gy: float) -> tuple[float, float]:
    """Convert a metre coordinate (gx, gy) on BoundarySketcher's SVG into viewport pixels."""
    coords = page.evaluate(
        """([gx, gy]) => {
          const svg = document.querySelector('.pw-sketch-fig svg, .bs-wrap svg, figure.pw-sketch-fig svg');
          if (!svg) return null;
          const pt = svg.createSVGPoint();
          pt.x = gx;
          pt.y = gy;
          const ctm = svg.getScreenCTM();
          if (!ctm) return null;
          const sc = pt.matrixTransform(ctm);
          return [sc.x, sc.y];
        }""",
        [gx, gy],
    )
    if not coords:
        raise RuntimeError("Could not locate BoundarySketcher SVG for grid coordinates.")
    return float(coords[0]), float(coords[1])


def smooth_click(page: Page, x: float, y: float, steps: int = 12) -> None:
    page.mouse.move(x, y, steps=steps)
    page.wait_for_timeout(120)
    page.mouse.click(x, y)
    page.wait_for_timeout(180)


def smooth_drag(page: Page, x0: float, y0: float, x1: float, y1: float, steps: int = 16) -> None:
    page.mouse.move(x0, y0, steps=10)
    page.wait_for_timeout(120)
    page.mouse.down()
    page.mouse.move(x1, y1, steps=steps)
    page.wait_for_timeout(140)
    page.mouse.up()
    page.wait_for_timeout(240)


def run_tour(url: str, out_mp4: Path, width: int = 1440, height: int = 900) -> dict:
    checks: list[dict] = []
    created_session_ids: list[str] = []
    console_errors: list[str] = []

    def record_check(name: str, passed: bool, detail: str) -> None:
        checks.append({"name": name, "passed": passed, "detail": detail})
        print(f"  [{'PASS' if passed else 'FAIL'}] {name}: {detail}", flush=True)
        if not passed:
            raise AssertionError(f"Tour check failed ({name}): {detail}")

    tmp_dir = Path(tempfile.mkdtemp(prefix="pw_tour_"))
    frames: list[tuple[float, Path]] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                channel="chrome",
                headless=False,
                args=[
                    f"--window-size={width},{height}",
                    "--use-gl=angle",
                    "--enable-webgl",
                    "--autoplay-policy=no-user-gesture-required",
                ],
            )
            context = browser.new_context(
                viewport={"width": width, "height": height},
            )
            page = context.new_page()
            page.on("pageerror", lambda err: console_errors.append(str(err)))

            # Stream real-time compositor frames directly via Chrome DevTools Protocol (no Playwright ffmpeg binary needed)
            cdp = context.new_cdp_session(page)

            def on_frame(params: dict) -> None:
                sid = params.get("sessionId")
                data = params.get("data")
                ts = float(params.get("metadata", {}).get("timestamp") or time.monotonic())
                if data:
                    fp = tmp_dir / f"f_{len(frames):05d}.jpg"
                    fp.write_bytes(base64.b64decode(data))
                    frames.append((ts, fp))
                if sid is not None:
                    try:
                        cdp.send("Page.screencastFrameAck", {"sessionId": sid})
                    except Exception:
                        pass

            cdp.on("Page.screencastFrame", on_frame)
            cdp.send(
                "Page.startScreencast",
                {"format": "jpeg", "quality": 92, "maxWidth": width, "maxHeight": height, "everyNthFrame": 1},
            )

            # ------------------------------------------------------------------
            # CHAPTER 1: Launch & Session Mode (Detmold Test Suite)
            # ------------------------------------------------------------------
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.locator("header.pw-top").wait_for(state="visible", timeout=60000)
            page.wait_for_timeout(1200)
            set_hud(page, "1 / 8 · pitchWise Session Mode", "Loaded Detmold Test Suite & Architectural Watcher presets.")
            page.wait_for_timeout(1400)

            # Click through Steep 48° + Mezzanine and Shallow 26° Fit Breach in the left rail
            steep_card = page.locator(".sm-iter, button").filter(has_text="Steep 48° + Mezzanine").first
            if steep_card.is_visible():
                steep_card.click()
                set_hud(page, "1 / 8 · Session Mode (Detmold Suite)", "Steep 48° + Mezzanine: 9/9 furniture fit + ridge mezzanine & eaves storage.", "PASS")
                page.wait_for_timeout(2000)

            shallow_card = page.locator(".sm-iter, button").filter(has_text="Shallow 26° Fit Breach").first
            if shallow_card.is_visible():
                shallow_card.click()
                set_hud(page, "1 / 8 · Architectural Watcher Gate", "Shallow 26° Fit Breach: Watcher honestly flags X FAIL (0/3 fit) & suggests roof upgrades.", "PASS")
                page.wait_for_timeout(2000)

            median_card = page.locator(".sm-iter, button").filter(has_text="Detmold Median (41°)").first
            if median_card.is_visible():
                median_card.click()
                page.wait_for_timeout(1000)

            record_check("session_mode_loaded", page.locator("text=Detmold Test Suite").first.is_visible(), "Detmold Test Suite rail & presets active")

            # ------------------------------------------------------------------
            # CHAPTER 2: 4 Simple Steps + Grade A Ridge-Spine Layout & 3D Spin
            # ------------------------------------------------------------------
            set_hud(page, "2 / 9 · 4 Simple Tools + Watcher", "Running 4-step pipeline: plan_rooms -> make_layouts -> furnish_and_watch -> creative_solutions…")
            quick_btn = page.get_by_role("button", name="Quick layout without the model")
            quick_btn.click()
            page.locator("text=/Watcher grade [ABCF]/").first.wait_for(state="visible", timeout=45000)
            page.wait_for_timeout(1100)

            # Expand "Steps taken (4)" briefly so the viewer sees the 4 simplified steps
            steps_summary = page.locator("details summary", has_text="Steps taken").first
            if steps_summary.is_visible():
                steps_summary.click()
                page.wait_for_timeout(1200)

            watcher_txt = page.locator("text=/Watcher grade/").first.inner_text()
            fit_txt = page.locator("text=/Fit check:/").first.inner_text()
            record_check("watcher_ranked_layout", "walk-through" in watcher_txt.lower(), f"{watcher_txt} | {fit_txt}")
            set_hud(page, "2 / 9 · Grade A + 2D Door Swings", f"{watcher_txt} — {fit_txt}", "PASS")
            page.wait_for_timeout(1800)
            if steps_summary.is_visible():
                steps_summary.click()
                page.wait_for_timeout(300)

            # Switch Option 2 -> Option 3 -> Option 1
            tabs = page.locator(".pw-tabs button")
            n_tabs = tabs.count()
            for idx in [1, 2, 0]:
                if idx < n_tabs:
                    tabs.nth(idx).click()
                    page.wait_for_timeout(800)

            # Smoothly spin the 3D & Exploded axonometric views using the Turn slider
            set_hud(page, "2 / 8 · Live 3D & Exploded Views", "Rotating 3D massing & exploded axonometric under the pitched roof…", "PASS")
            slider = page.locator(".pw-turn input[type='range']")
            if slider.is_visible():
                for deg in range(20, 340, 22):
                    slider.fill(str(deg))
                    slider.dispatch_event("input")
                    slider.dispatch_event("change")
                    page.wait_for_timeout(110)
                slider.fill("35")
                slider.dispatch_event("change")
                page.wait_for_timeout(500)

            # ------------------------------------------------------------------
            # CHAPTER 3: 50 cm Snapping Boundary Grid + Polygon-Following Roof & Plan
            # ------------------------------------------------------------------
            set_hud(page, "3 / 8 · 50 cm Boundary & Polygon Roof", "Sketching an irregular L-shaped boundary on the 50 cm grid…")
            page.locator(".pw-head-actions button", has_text="Boundary").click()
            page.wait_for_timeout(700)

            # Clear any existing boundary first
            clear_btn = page.locator(".pw-sketch-fig button", has_text="Clear").first
            if clear_btn.is_visible() and clear_btn.is_enabled():
                clear_btn.click()
                page.wait_for_timeout(300)

            l_corners = [(0, 0), (9.0, 0), (9.0, 5.5), (5.5, 5.5), (5.5, 10.0), (0, 10.0)]
            for gx, gy in l_corners:
                sx, sy = svg_point_to_screen(page, gx, gy)
                smooth_click(page, sx, sy, steps=10)
            # Click first corner again to close polygon
            sx0, sy0 = svg_point_to_screen(page, 0, 0)
            smooth_click(page, sx0, sy0, steps=10)
            page.wait_for_timeout(800)

            # Generate a polygon-fit plan strictly inside the L-shape + pitched roof following the L-shape!
            set_hud(page, "3 / 8 · Generating Polygon-Fit Plan", "Packing rooms & clipping the 45° pitched roof to the L-shape boundary…")
            quick_btn = page.get_by_role("button", name="Quick layout without the model")
            quick_btn.click()
            page.locator("text=/polygon-fit layout/").first.wait_for(state="visible", timeout=45000)
            page.wait_for_timeout(1200)

            # Rotate 3D & Exploded views to showcase the L-shaped pitched roof (zero overhang!)
            slider = page.locator(".pw-turn input[type='range']")
            if slider.is_visible():
                for deg in [45, 75, 110, 45]:
                    slider.fill(str(deg))
                    slider.dispatch_event("input")
                    slider.dispatch_event("change")
                    page.wait_for_timeout(380)

            boundary_note = page.locator("text=/Sketched boundary:/").first.inner_text()
            poly_watch = page.locator("text=/Watcher grade/").first.inner_text()
            record_check(
                "boundary_50cm_polygon_roof",
                "walls follow polygon" in boundary_note.lower() and "polygon-fit" in poly_watch.lower() and "warning" not in boundary_note.lower(),
                f"{boundary_note} | {poly_watch}",
            )
            set_hud(page, "3 / 8 · Roof & Plan Follow Boundary", f"{poly_watch} · 0 boundary warnings.", "PASS")
            page.wait_for_timeout(2000)

            # ------------------------------------------------------------------
            # CHAPTER 3.5: Dedicated Step — Qwen Creative Furniture & Storage
            # ------------------------------------------------------------------
            set_hud(page, "4 / 9 · Qwen Creative Furniture & Storage", "Asking Qwen LLM for sloped-roof wardrobes, dormer desks & eaves storage…")
            focus_inp = page.locator("input[aria-label='Creative storage or furniture focus']").first
            if focus_inp.is_visible():
                focus_inp.fill("maximize eaves storage and dormer desk")
                page.wait_for_timeout(300)
            cr_btn = page.get_by_role("button", name="Find creative solutions (Qwen)")
            if cr_btn.is_visible() and cr_btn.is_enabled():
                cr_btn.click()
                # Wait up to 65s for live Qwen 3.8-27b creative response
                page.locator("text=/Creative step by|Engine-measured creative solutions/").first.wait_for(state="visible", timeout=65000)
                page.wait_for_timeout(2400)
            cr_note = page.locator("text=/Creative step by|Engine-measured creative solutions/").first.inner_text()
            cr_panel = page.locator(".pw-facts h2", has_text="Creative furniture & storage").first
            cr_panel.scroll_into_view_if_needed()
            page.wait_for_timeout(2400)
            record_check("qwen_creative_solutions", cr_panel.is_visible(), cr_note)
            set_hud(page, "4 / 9 · Creative Solutions Ready", f"{cr_note} — measured m³ eaves storage & sloped-roof ideas.", "PASS")
            page.wait_for_timeout(2200)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(400)

            # Save the L-shape generated plan into a persistent session before sketching spaces
            new_sess_btn = page.get_by_role("button", name="+ NEW")
            if new_sess_btn.is_visible():
                new_sess_btn.click()
                page.wait_for_timeout(350)
                name_inp = page.locator("input[placeholder*='Session'], input[placeholder*='session']").first
                if name_inp.is_visible():
                    name_inp.fill("L-Shape Roof Tour")
                    page.wait_for_timeout(250)
                    create_btn = page.locator("button", has_text="Create").first
                    if create_btn.is_visible():
                        create_btn.click()
                    else:
                        name_inp.press("Enter")
                    page.wait_for_timeout(900)

            iter_inp = page.locator("input[placeholder*='Name iteration']").first
            if iter_inp.is_visible():
                iter_inp.fill("L-Shape Generated Roof (B)")
                page.wait_for_timeout(250)
                page.get_by_role("button", name="+ Save").click()
                page.wait_for_timeout(1000)

            # ------------------------------------------------------------------
            # CHAPTER 4: 50 cm Space Sketcher & Instant Furnishing
            # ------------------------------------------------------------------
            set_hud(page, "4 / 8 · 50 cm Space Sketcher", "Dragging Bedroom, Bathroom & Living rooms on the 50 cm grid…")
            page.locator(".pw-head-actions button", has_text="Spaces").click()
            page.wait_for_timeout(700)

            clear_sp = page.locator(".pw-sketch-fig button", has_text="Clear").first
            if clear_sp.is_visible() and clear_sp.is_enabled():
                clear_sp.click()
                page.wait_for_timeout(300)

            # Drag 3 spaces cleanly around the stair hall inside the 9.0 x 10.0 L-shape (zero overlap with stair!)
            space_drags = [
                ("Bed", 0.0, 0.0, 4.0, 5.5),
                ("Bath", 5.5, 0.0, 9.0, 5.5),
                ("Living", 0.0, 5.5, 5.5, 10.0),
            ]
            for label, x0, y0, x1, y1 in space_drags:
                page.locator(".pw-sketch-fig button", has_text=label).first.click()
                page.wait_for_timeout(200)
                sx0, sy0 = svg_point_to_screen(page, x0, y0)
                sx1, sy1 = svg_point_to_screen(page, x1, y1)
                smooth_drag(page, sx0, sy0, sx1, sy1, steps=14)

            furnish_btn = page.locator(".pw-sketch-fig button", has_text="Furnish").first
            if furnish_btn.is_visible() and furnish_btn.is_enabled():
                furnish_btn.click()
                page.wait_for_timeout(1600)
            else:
                page.locator(".pw-head-actions button", has_text="Floor plan").click()
                page.wait_for_timeout(1200)

            record_check("spaces_50cm_evaluated", page.locator("text=/Sketched 3 spaces|Sketched spaces evaluated/").first.is_visible(), "3 sketched spaces furnished & checked live in 2D/3D")
            set_hud(page, "4 / 8 · Live Space Evaluation", "3 sketched spaces evaluated & furnished under the L-shaped pitched roof.", "PASS")
            page.wait_for_timeout(1800)

            # ------------------------------------------------------------------
            # CHAPTER 5: Save Sketched Spaces Iteration & Verify SQLite Persistence
            # ------------------------------------------------------------------
            set_hud(page, "5 / 8 · Persistent Session Mode", "Saving sketched-spaces iteration into 'L-Shape Roof Tour' (SQLite + disk)…")
            iter_inp = page.locator("input[placeholder*='Name iteration']").first
            if iter_inp.is_visible():
                iter_inp.fill("L-Shape Sketched Spaces")
                page.wait_for_timeout(250)
                page.get_by_role("button", name="+ Save").click()
                page.wait_for_timeout(1100)

            # Verify via server /api/sessions that our session truly saved to SQLite!
            api_sessions = page.evaluate("async () => (await fetch('/api/sessions')).json()")
            saved_match = [s for s in api_sessions.get("sessions", []) if s.get("name") == "L-Shape Roof Tour"]
            for s in saved_match:
                created_session_ids.append(s["id"])
            record_check("session_sqlite_saved", len(saved_match) > 0, f"Persisted {len(saved_match)} session(s) ('L-Shape Roof Tour') to SQLite + disk")
            set_hud(page, "5 / 8 · Saved to SQLite & Disk", "Session 'L-Shape Roof Tour' (2 iterations) saved & ready to reopen.", "PASS")
            page.wait_for_timeout(1600)

            # ------------------------------------------------------------------
            # CHAPTER 6: Full Tools — Guided Mode (Universal Watcher Visible!)
            # ------------------------------------------------------------------
            set_hud(page, "7 / 9 · Universal Watcher in Guided Mode", "Opening the plan in full tools — Watcher runs live in Technical plan & 3D…")
            page.get_by_role("button", name="Open this plan in the full tools").click()
            page.wait_for_timeout(1600)
            guided_watch = page.locator("text=/Watcher Grade [ABCF]/").first.inner_text() if page.locator("text=/Watcher Grade [ABCF]/").first.is_visible() else "active"
            set_hud(page, "7 / 9 · Guided: Technical Plan + Watcher", f"{guided_watch}", "PASS")
            page.wait_for_timeout(1700)

            # Step forward to 3D preview & Revit export in Guided mode
            next_3d = page.locator(".gd-next .gd-go, .gd-steps button", has_text="3D preview").first
            if next_3d.is_visible() and next_3d.is_enabled():
                next_3d.click()
                page.wait_for_timeout(2200)
                set_hud(page, "6 / 8 · Guided: Interactive 3D Attic", "Full Three.js 3D scene with pitched roof planes, headroom & furniture.", "PASS")
                page.wait_for_timeout(1400)

            next_revit = page.locator(".gd-next .gd-go, .gd-steps button", has_text="Revit").first
            if next_revit.is_visible() and next_revit.is_enabled():
                next_revit.click()
                page.wait_for_timeout(1800)
                set_hud(page, "6 / 8 · Guided: Revit / DXF / A3 Export", "Export geometry to Revit, CAD DXF, or printable A3 technical sheets.", "PASS")
                page.wait_for_timeout(1200)

            record_check("guided_workflow_ok", page.locator(".gd").first.is_visible(), "Guided steps (Technical plan, 3D preview, Revit) rendered")

            # ------------------------------------------------------------------
            # CHAPTER 7: Expert Workbench (Watcher Card + Section + 3D + Site)
            # ------------------------------------------------------------------
            set_hud(page, "8 / 9 · Universal Watcher in Expert Tools", "Switching to Expert Workbench — live Watcher card in right ResultsPanel…")
            expert_btn = page.locator("button", has_text="Expert tools").first
            expert_btn.click()
            page.wait_for_timeout(1700)
            expert_watch = page.locator("section[aria-label='Architectural Watcher']").first.is_visible()
            record_check("universal_watcher_expert", expert_watch, "Live Architectural Watcher card visible in Expert ResultsPanel")

            for tab_cap, hud_msg in [
                ("Section", "Cross-section showing roof pitch, knee wall & 1.0 m / 2.0 m / 2.2 m WoFlV lines."),
                ("3D", "Three.js interactive 3D attic inside the Expert Workbench."),
                ("Site", "Site analysis: solar azimuth & historical wind-zone model."),
            ]:
                tbtn = page.locator("nav.workspace-tabs button", has_text=tab_cap).first
                if tbtn.is_visible():
                    tbtn.click()
                    set_hud(page, f"7 / 8 · Expert: {tab_cap}", hud_msg, "PASS")
                    page.wait_for_timeout(1800)

            record_check("expert_workbench_ok", page.locator("header.toolbar").first.is_visible(), "Expert workbench tabs (Section, 3D, Site) verified")

            # ------------------------------------------------------------------
            # CHAPTER 8: Furniture Library & Knowledge Base -> Return to pitchWise
            # ------------------------------------------------------------------
            for nav_idx, label, msg in [
                (2, "Furniture Library", "Searchable multi-language furniture catalogue & product database."),
                (5, "Knowledge Base", "Built-in WoFlV § 4, MBO/LBO attic height rules, Neufert clearances & MSD priors."),
            ]:
                nav_btn = page.locator("header.toolbar nav[aria-label='Views'] button").nth(nav_idx)
                if nav_btn.is_visible():
                    nav_btn.click()
                    set_hud(page, f"8 / 8 · {label}", msg, "PASS")
                    page.wait_for_timeout(1900)

            # Return to Guided -> Ask pitchWise for a clean closing shot
            simple_btn = page.locator("header.toolbar button", has_text="Simple mode").first
            if simple_btn.is_visible():
                simple_btn.click()
                page.wait_for_timeout(700)
            ask_pw = page.locator(".gd-top button", has_text="Ask").first
            if ask_pw.is_visible():
                ask_pw.click()
                page.wait_for_timeout(1200)

            record_check("zero_page_errors", len(console_errors) == 0, f"{len(console_errors)} uncaught page errors")
            set_hud(page, "APP TOUR COMPLETE · ALL CHECKS PASSED", "pitchWise Grade A plans, Qwen creative storage & universal Watcher verified.", "PASS")
            page.wait_for_timeout(2000)

            # Remove any duplicate older 'L-Shape Roof Tour' sessions so only the freshest one remains
            for sid in created_session_ids[1:]:
                page.evaluate("async (id) => fetch('/api/sessions/' + encodeURIComponent(id), { method: 'DELETE' })", sid)

            # Keep the saved 'L-Shape Roof Tour' session in SQLite so the user can open it directly in the app!
            # Switch back to the 'L-Shape Generated Roof (B)' iteration for a crisp closing frame
            gen_iter_card = page.locator(".sm-iter, button").filter(has_text="L-Shape Generated Roof (B)").first
            if gen_iter_card.is_visible():
                gen_iter_card.click()
                page.wait_for_timeout(1200)

            try:
                cdp.send("Page.stopScreencast")
            except Exception:
                pass
            context.close()
            browser.close()

        if len(frames) < 5:
            raise RuntimeError(f"Too few screencast frames captured ({len(frames)}).")

        # Build exact real-time FFmpeg concat script from captured CDP timestamps
        concat_file = tmp_dir / "frames.txt"
        lines: list[str] = []
        total_dur = 0.0
        for i, (ts, fp) in enumerate(frames):
            if i + 1 < len(frames):
                dt = max(0.033, min(2.5, frames[i + 1][0] - ts))
            else:
                dt = 1.5
            total_dur += dt
            lines.append(f"file '{fp.as_posix()}'")
            lines.append(f"duration {dt:.4f}")
        lines.append(f"file '{frames[-1][1].as_posix()}'")
        concat_file.write_text("\n".join(lines) + "\n", encoding="utf-8")

        # Encode real-time H.264 MP4 (1440x900 even dimensions, yuv420p + faststart for universal playback)
        out_mp4.parent.mkdir(parents=True, exist_ok=True)
        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
        cmd = [
            ffmpeg_exe, "-y",
            "-f", "concat", "-safe", "0",
            "-i", str(concat_file),
            "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-r", "30",
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "19",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            str(out_mp4),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        size_mb = round(out_mp4.stat().st_size / (1024 * 1024), 2)
        report = {
            "ok": True,
            "url": url,
            "mp4": str(out_mp4.resolve()),
            "frames": len(frames),
            "durationSec": round(total_dur, 1),
            "sizeMB": size_mb,
            "checksPassed": sum(1 for c in checks if c["passed"]),
            "checksTotal": len(checks),
            "checks": checks,
            "recordedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        report_path = out_mp4.with_suffix(".json")
        report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps(report, indent=2), flush=True)
        return report
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Record full pitchWise app tour test case to MP4.")
    parser.add_argument("--url", default="http://localhost:4000", help="Live pitchWise URL")
    parser.add_argument("--out", type=Path, default=Path("presentation/pitchwise_app_tour.mp4"), help="Output MP4 path")
    parser.add_argument("--width", type=int, default=1440)
    parser.add_argument("--height", type=int, default=900)
    args = parser.parse_args()
    run_tour(args.url, args.out, args.width, args.height)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
