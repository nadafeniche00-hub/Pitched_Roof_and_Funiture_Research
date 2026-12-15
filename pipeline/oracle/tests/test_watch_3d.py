"""Unit + JS<->Python parity tests for pipeline/oracle/watch_3d.py."""
from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "pipeline" / "oracle"))
import watch_3d  # noqa: E402


class TestWatch3D(unittest.TestCase):
    def test_detects_walkthrough_bathroom(self) -> None:
        payload = {
            "room": {"width": 8.2, "depth": 10.2, "kneeWall": 0.8, "pitch": 41, "maxHeight": 3.0},
            "plan": {
                "rooms": [
                    {"id": "hall", "type": "hall", "rect": [0, 0, 8.2, 2.4]},
                    {"id": "bath", "type": "bath", "rect": [0, 2.4, 8.2, 5.2]},
                    {"id": "study", "type": "study", "rect": [0, 5.2, 8.2, 10.2]},
                ]
            },
            "items": [],
        }
        res = watch_3d.watch_3d(payload)
        self.assertFalse(res["ok"])
        self.assertEqual(res["walkthroughs"], 1)
        self.assertTrue(any("bath" in b for b in res["blockers"]))

    def test_detects_low_headroom_wardrobe_and_dormer_rescue(self) -> None:
        base_room = {"width": 8.2, "depth": 10.2, "kneeWall": 0.8, "pitch": 41, "maxHeight": 3.0, "dormers": []}
        wardrobe_at_eave = {"id": "w1", "type": "wardrobe", "x": 0.4, "y": 4.8, "rot": 90, "placed": True}
        r_fail = watch_3d.watch_3d({"room": base_room, "plan": {"rooms": []}, "items": [wardrobe_at_eave]})
        self.assertFalse(r_fail["ok"])
        self.assertGreaterEqual(r_fail["roofViolations"], 1)

        dormer_room = {**base_room, "dormers": [{"side": "left", "center": 5.2, "width": 2.4, "depth": 1.6, "height": 2.4}]}
        r_ok = watch_3d.watch_3d({"room": dormer_room, "plan": {"rooms": []}, "items": [wardrobe_at_eave]})
        self.assertEqual(r_ok["roofViolations"], 0)
        self.assertTrue(r_ok["ok"])

    def test_detects_l_shape_boundary_breach(self) -> None:
        l_poly = {
            "points": [
                {"x": 0, "y": 0}, {"x": 8, "y": 0}, {"x": 8, "y": 5},
                {"x": 4, "y": 5}, {"x": 4, "y": 10}, {"x": 0, "y": 10},
            ]
        }
        room = {"width": 8.0, "depth": 10.0, "kneeWall": 1.2, "pitch": 45, "maxHeight": 4.0}
        # Item sitting in the cut-out notch (x=5..6.4, y=6..6.7)
        outside_desk = {"id": "d1", "type": "desk", "x": 5.0, "y": 6.0, "rot": 0, "placed": True}
        res = watch_3d.watch_3d({"room": room, "plan": {"rooms": []}, "items": [outside_desk], "boundary": l_poly})
        self.assertFalse(res["ok"])
        self.assertEqual(res["boundaryBreaches"], 1)

    def test_js_python_parity_on_median_preset(self) -> None:
        """Generate a real watched layout via Node (shared/watcher.js) and verify watch_3d.py agrees."""
        js_cmd = (
            "import('./shared/plans.js').then(async ({generatePlans}) => {"
            " const {PRESETS} = await import('./shared/presets.js');"
            " const {sanitizeRoom} = await import('./shared/engine.js');"
            " const {rankPlansWithWatcher} = await import('./shared/watcher.js');"
            " const room = sanitizeRoom(PRESETS.find(p => p.id === 'median').room);"
            " const brief = { rooms: [{id:'bed1',type:'bedroom',area:14},{id:'bed2',type:'bedroom',area:14},{id:'bath',type:'bath',area:4},{id:'study',type:'study',area:6}], links: [['bath','bed1','want']] };"
            " const ranked = rankPlansWithWatcher(room, generatePlans(room, brief, { keep: 3 }), { repairAttempts: 0 });"
            " const top = ranked[0];"
            " console.log(JSON.stringify({ room, plan: { rooms: top.plan.rooms }, items: top.watch.items, jsWatch: top.watch.metrics }));"
            "})"
        )
        proc = subprocess.run(
            ["node", "-e", js_cmd],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            check=True,
        )
        data = json.loads(proc.stdout)
        py_res = watch_3d.watch_3d(data)
        self.assertEqual(py_res["walkthroughs"], data["jsWatch"]["walkthroughs"])
        self.assertEqual(py_res["unreachable"], data["jsWatch"]["unreachable"])
        self.assertEqual(py_res["collisions"], 0)
        self.assertEqual(py_res["unplaced"], 0)


if __name__ == "__main__":
    unittest.main()
