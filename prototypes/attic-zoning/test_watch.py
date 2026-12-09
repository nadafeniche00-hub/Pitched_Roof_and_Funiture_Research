"""python test_watch.py   (needs node: compares the 3D watcher with the JavaScript checker)"""
import json
import subprocess
import unittest
from pathlib import Path

from watch import obj_text, verify

HERE = Path(__file__).parent
ATTIC = {"width": 10, "length": 8, "pitch": 45, "knee": 0.5, "brief": "study",
         "landing": {"x0": 4.5, "y0": 0, "x1": 5.4, "y1": 0.9},
         "obstacles": [{"type": "stair", "x0": 4.5, "y0": 0.9, "x1": 5.4, "y1": 3.3}]}
GOOD = [{"type": "desk", "x": 1.4, "y": 5, "rot": 90}, {"type": "low_shelf", "x": 0.5, "y": 2, "rot": 90},
        {"type": "sofa", "x": 7.4, "y": 4, "rot": 270}]

# Random layouts, many of them wrong, judged by the JavaScript checker. Half start from a valid
# layout with small shifts, so that both verdicts and near misses are well represented.
SAMPLES = """
import { makeDataset, random } from './generate.mjs';
import { checkLayout, CATALOG } from './layout.mjs';
const rng = random(11), out = [];
for (const { baseline, ...attic } of makeDataset(150, 5)) {
  for (let k = 0; k < 12; k++) {
    const items = baseline && k % 2 ? baseline.items.map((i) => ({ ...i })) : Object.keys(CATALOG).slice(0, 3).map((type) =>
      ({ type, x: Math.round(rng() * attic.width * 10) / 10, y: Math.round(rng() * attic.length * 10) / 10, rot: 90 * Math.floor(rng() * 4) }));
    if (k > 2 && k % 2) { const i = items[Math.floor(rng() * items.length)]; i.x = Math.round((i.x + rng() - 0.5) * 100) / 100; i.y = Math.round((i.y + rng() - 0.5) * 100) / 100; }
    const geometry = checkLayout(attic, { items }).errors.filter((e) => !e.startsWith('access:'));
    out.push({ attic, layout: { items }, ok: geometry.length === 0 });
  }
}
console.log(JSON.stringify(out));
"""


class Watch(unittest.TestCase):
    def kinds(self, items):
        return {p.split(":")[0] for p in verify(ATTIC, {"items": items})}

    def change(self, i, **patch):
        return [dict(it, **patch) if k == i else it for k, it in enumerate(GOOD)]

    def test_good_layout(self):
        self.assertEqual(verify(ATTIC, {"items": GOOD}), [])

    def test_mistakes(self):
        self.assertIn("missing", self.kinds([]))
        self.assertIn("roof", self.kinds(self.change(0, x=0.2)))
        self.assertIn("outside", self.kinds(self.change(0, x=-1)))
        self.assertIn("obstacle", self.kinds(self.change(2, x=4.4, y=2)))
        self.assertIn("collision", self.kinds(self.change(1, x=1.5, y=5.2)))
        self.assertIn("format", self.kinds([{"type": "throne", "x": 1, "y": 1, "rot": 0}]))

    def test_export(self):
        text = obj_text(ATTIC, {"items": GOOD})
        self.assertEqual(sum(line.startswith("o ") for line in text.splitlines()), 3 + 1 + 3)

    def test_agrees_with_javascript_checker(self):
        run = subprocess.run(["node", "--input-type=module", "-e", SAMPLES], cwd=HERE, capture_output=True,
                             text=True, check=True)
        rows = json.loads(run.stdout)
        wrong = [r for r in rows if (not verify(r["attic"], r["layout"])) != r["ok"]]
        valid = sum(r["ok"] for r in rows)
        print(f"\ncompared {len(rows)} layouts ({valid} valid, {len(rows) - valid} invalid): {len(wrong)} disagreements")
        self.assertGreater(valid, 100)
        self.assertEqual(wrong[:2], [])


if __name__ == "__main__":
    unittest.main()
