"""Fit the room-type weights from the MSD calibration (127,908 real rooms): per type a log-normal over the net area, and how common the type is.
Writes shared/typePriors.js (a module, so the browser and node read it alike), which shared/planImport.js uses to type the rooms of a sketch. A fit of distributions (two numbers per type), not a neural model:
the calibration already holds the percentiles of every type, so nothing is read from the CSV again. Standard library only.

  python pipeline/oracle/msd/fit_type_priors.py
"""
import json
import math
from pathlib import Path

here = Path(__file__).resolve().parent
cal = json.loads((here / "calibration_results.json").read_text(encoding="utf-8"))
Z95 = 1.6449  # a normal distribution has its 5th and 95th percentile 1.645 sigma from the middle
MAP = {"bedroom": "bedroom", "living": "living", "kitchen": "kitchen", "bath": "bath", "storage": "storage"}  # MSD names -> the app's
types = {}
total = sum(v["n"] for k, v in cal["percentiles_by_type"].items() if k in MAP)
for k, v in cal["percentiles_by_type"].items():
    if k not in MAP:
        continue
    a = v["net_area"]
    types[MAP[k]] = {"n": v["n"], "share": round(v["n"] / total, 4), "mu": round(math.log(a["p50"]), 4), "sigma": round((math.log(a["p95"]) - math.log(a["p5"])) / (2 * Z95), 4), "median_m2": a["p50"]}
out = {"source": cal["source"], "rooms_used": cal["rooms_used"], "model": "log-normal over the net area per room type; share = how common the type is", "types": types}
head = "// Written by pipeline/oracle/msd/fit_type_priors.py from the MSD calibration. Do not edit by hand." + chr(10) + "export const TYPE_PRIORS = "
(here.parents[2] / "shared" / "typePriors.js").write_text(head + json.dumps(out, indent=1) + ";" + chr(10), encoding="utf-8")
print(json.dumps(types, indent=1))
