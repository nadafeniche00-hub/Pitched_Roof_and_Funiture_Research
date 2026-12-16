"""What the notebook pipeline/notebooks/30_train_qwen_creative.ipynb calls: look at the machine, start a step in the background, watch it, stop it, decide, compare, pack.

Every step runs as its own process: closing the browser or restarting the notebook does not end it, and one process at a time holds the GPU memory.
"""
from __future__ import annotations

import importlib.util
import json
import os
import platform
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

REPO, REVISION, SIZE_GB = "Qwen/Qwen2.5-7B-Instruct", "a09a35458c702b33eeacc393d103063234e8bc28", 15.24  # Apache 2.0
NODE_WHEEL, ACCELERATE = "nodejs-wheel-binaries==24.19.0", "accelerate==1.16.0"
CODE = Path(__file__).resolve().parent
DATA = CODE / "out" / "creative"


class Lab:
    def __init__(self, team_agreed: bool, toy: bool = False, cap_gb: float = 26, need_gb: float = 28, stop_gb: float = 4):
        self.agreed, self.toy = team_agreed or toy, toy
        self.runs = DATA / ("qwen_toy" if toy else "qwen")
        self.runs.mkdir(parents=True, exist_ok=True)
        self.lib, self.model = CODE / "pylib", None
        self.safe = [] if toy else ["--cap-gb", str(cap_gb), "--need-gb", str(need_gb), "--stop-gb", str(stop_gb)]
        self.procs: dict[str, subprocess.Popen] = {}
        if self.lib.exists() and str(self.lib) not in sys.path:
            sys.path.append(str(self.lib))  # at the end: what the lab already has wins

    # ------------------------------------------------------------ the machine
    def node(self) -> str | None:
        own = [p for p in self.lib.rglob("node") if p.is_file() and p.parent.name == "bin"] if self.lib.exists() else []
        return shutil.which("node") or (str(own[0]) if own else None)

    def look(self) -> None:
        """Reads only."""
        import torch
        import transformers
        from lora import available_gb

        free = available_gb()
        print("machine      ", platform.machine(), platform.system(), "Python", platform.python_version())
        print("GPU          ", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "NONE: this would take weeks on the CPU")
        print("memory free  ", f"{free:.0f} GiB (shared with the team's model)" if free else "unknown on this system")
        print("disk free    ", f"{shutil.disk_usage(CODE).free / 1e9:.0f} GB")
        print("torch        ", torch.__version__, "  transformers", transformers.__version__)
        print("accelerate   ", "there" if importlib.util.find_spec("accelerate") else "MISSING (the next cell adds it, 0.4 MB)")
        n = self.node()
        print("node         ", subprocess.run([n, "--version"], capture_output=True, text=True).stdout.strip() if n else "MISSING (the next cell adds it, 61 MB)")

    def add_missing(self) -> None:
        """Only what is missing, into a folder of this project. The team's lab is not changed: no other package is touched or updated."""
        want = ([] if self.node() else [NODE_WHEEL]) + ([] if importlib.util.find_spec("accelerate") else [ACCELERATE])
        if not want:
            return print("Nothing is missing, nothing was installed.")
        self.may()
        print("adding", ", ".join(want), "to", self.lib)
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--no-deps", "--only-binary=:all:", "--target", str(self.lib), *want], check=True)
        if str(self.lib) not in sys.path:
            sys.path.append(str(self.lib))
        importlib.invalidate_caches()
        n = self.node()
        assert n and importlib.util.find_spec("accelerate"), "something is still missing: send me this cell's output"
        os.chmod(n, 0o755)
        print("node", subprocess.run([n, "--version"], capture_output=True, text=True, check=True).stdout.strip(), "is ready")

    def may(self) -> None:
        assert self.agreed, "Ask the team first, then set TEAM_AGREED = True in the first cell and run that cell again."

    def get_model(self) -> str:
        """Qwen2.5-7B-Instruct from Hugging Face, one fixed version. Loaded once, then read from the disk."""
        if self.toy:
            from lora import toy_model

            self.model = toy_model(self.runs / "toy_model")
            return print("toy model in", self.model)
        self.may()
        from huggingface_hub import snapshot_download

        what = dict(repo_id=REPO, revision=REVISION, allow_patterns=["*.json", "*.safetensors", "merges.txt", "LICENSE"])
        try:
            self.model = snapshot_download(**what, local_files_only=True)
            size = sum(p.stat().st_size for p in Path(self.model).iterdir()) / 1e9
            if size < SIZE_GB - 0.1:
                raise FileNotFoundError("only a part is there")
        except Exception:
            place = Path(os.environ.get("HF_HOME", Path.home()))
            free = shutil.disk_usage(next(q for q in (place, *place.parents) if q.exists())).free / 1e9
            assert free > 40, f"only {free:.0f} GB of disk are free"
            print(f"loading {SIZE_GB} GB from huggingface.co/{REPO} ...")
            self.model = snapshot_download(**what)
        print("model in", self.model)

    # ------------------------------------------------------------ steps in the background
    def start(self, name: str, script: str, *args) -> None:
        self.may()
        for other in self.names():
            assert not self.alive(other), f"'{other}' is still running: wait for it, or lab.stop('{other}')"
        n = self.node()
        assert n, "node is missing: run the cell that adds it"
        env = {**os.environ, "PITCHWISE_NODE": n, "PYTHONPATH": os.pathsep.join([*filter(None, [os.environ.get("PYTHONPATH")]), str(self.lib)]), "TOKENIZERS_PARALLELISM": "false", "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8", "HF_HUB_OFFLINE": "1"}
        cmd = [sys.executable, str(CODE / script), *map(str, args)]
        with open(self.runs / f"{name}.log", "w", encoding="utf-8") as fh:
            p = subprocess.Popen(cmd, stdout=fh, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=env, cwd=CODE, start_new_session=True)
        self.procs[name] = p
        (self.runs / f"{name}.pid").write_text(json.dumps({"pid": p.pid, "cmd": cmd}), encoding="utf-8")
        print(f"'{name}' runs in the background. You may close the browser.")

    def names(self) -> list[str]:
        return [p.stem for p in self.runs.glob("*.pid")]

    def alive(self, name: str) -> bool:
        if name in self.procs:
            return self.procs[name].poll() is None
        f = self.runs / f"{name}.pid"
        if not f.exists():
            return False
        pid = json.loads(f.read_text(encoding="utf-8"))["pid"]
        try:  # after a restart of the notebook. The number can belong to another program by now: look at what runs under it
            return CODE.name in (w := Path(f"/proc/{pid}/cmdline").read_bytes().decode(errors="replace")) and ".py" in w
        except OSError:
            return False

    def lines(self, name: str) -> list[str]:
        f = self.runs / f"{name}.log"
        return [x for x in f.read_text(encoding="utf-8", errors="replace").replace("\r", "\n").splitlines() if x.strip()] if f.exists() else []

    def done(self, name: str) -> bool:
        return not self.alive(name) and any(x.startswith(("DONE", "PILOT", "SELF-TEST PASSED")) for x in self.lines(name)[-3:])

    @staticmethod
    def short(line: str) -> str:
        if not line.startswith("{"):
            return line[:170]
        r = json.loads(line)
        names = {"step": "step", "of": "of", "loss": "loss", "valLoss": "VAL LOSS", "sampledReward": "reward", "sampledBuildable": "can be built", "differentRewards": "groups with a difference", "valReward": "VAL REWARD", "valBuildable": "VAL can be built", "valAllRules": "VAL every rule", "valUsableMezzanine": "VAL usable mezzanine", "kl": "kl", "secPerStep": "s/step", "hoursLeft": "hours left", "peakGiB": "GiB used", "freeGiB": "GiB free"}
        return "  ".join(f"{n} {r[k]}" for k, n in names.items() if r.get(k) is not None)

    def status(self, name: str, last: int = 6) -> None:
        L = self.lines(name)
        print(f"--- {name}: {'running' if self.alive(name) else 'finished' if self.done(name) else 'NOT RUNNING, not finished' if L else 'not started'}")
        for x in L[-last:]:
            print(self.short(x))

    def watch(self, name: str, every: int = 15) -> None:
        """Shows new lines until the step ends. The stop button of the notebook ends only the watching."""
        seen = 0
        try:
            while True:
                running = self.alive(name)
                L = self.lines(name)
                for x in L[seen:]:
                    if x.startswith(("{", "DONE", "PILOT", "STOPPED", "ok", "FAIL", "SELF", "Only", "round", "going", "Loaded", "GPU memory")) or "parameters" in x or "roofs" in x:
                        print(self.short(x), flush=True)
                seen = len(L)
                if not running:
                    break
                time.sleep(2 if self.toy else every)
        except KeyboardInterrupt:
            return print(f"stopped watching. '{name}' goes on: lab.status('{name}')")
        if not self.done(name) and not any(x.startswith("STOPPED") for x in L[-3:]):
            print("\n".join(L[-25:]))
            raise RuntimeError(f"'{name}' ended with an error: send me the lines above")

    def stop(self, name: str) -> None:
        """Asks a training to save and stop after its current step. Start the same cell again to go on."""
        cmd = json.loads((self.runs / f"{name}.pid").read_text(encoding="utf-8"))["cmd"]
        (Path(cmd[cmd.index("--out") + 1]) / "STOP").touch()
        print(f"'{name}' saves and stops after its current step.")

    # ------------------------------------------------------------ the steps
    def selftest(self):
        self.start("selftest", "qwen_selftest.py")
        self.watch("selftest")

    def measure(self, name: str, which: str = "val", adapter: str | None = None, n: int = 64):
        if (self.runs / f"eval_{which}_{name}.json").exists():
            return print(f"'{name}' on {which} is measured already (delete eval_{which}_{name}.json to repeat)")
        if adapter and not (self.runs / adapter / "adapter_model.safetensors").exists():
            return print(f"'{adapter}' was not trained, so there is nothing to measure")
        self.start(f"eval_{which}_{name}", "qwen_creative_eval.py", "--model", self.ready(), "--name", name, "--set", which, "--n", 6 if self.toy else n, "--out", self.runs, *self.safe[:4], *(["--adapter", self.runs / adapter] if adapter else []), *(["--max-new", 30] if self.toy else []))
        self.watch(f"eval_{which}_{name}")

    def ready(self) -> str:
        assert self.model, "run the cell that loads the model first (it is quick when the model is there)"
        return self.model

    def stage1(self, pilot: bool = False):
        a = ["--creative", "--model", self.ready(), "--lora-r", 64, "--lr", "1e-4", "--epochs", 2, *self.safe]
        a += ["--max-steps", 6, "--every", 3, "--val", 8, "--lora-r", 8, "--max-len", 16000] if self.toy else []
        if pilot:
            self.start("pilot1", "finetune_qwen_lora.py", *a, "--out", self.runs / "pilot1", "--pilot", 2 if self.toy else 10)
            return self.watch("pilot1")
        self.start("stage1", "finetune_qwen_lora.py", *a, "--out", self.runs / "stage1")

    def good_enough(self, least: float = 0.6) -> bool:
        """Stage 2 pays only when stage 1 writes proposals that can be built: the paper gave up its 8B model at this point."""
        a, b = (json.loads((self.runs / f"eval_val_{k}.json").read_text(encoding="utf-8"))["afterRepair"] for k in ("before", "stage1"))
        print(f"                 before   after stage 1\ncan be built    {a['buildable']:7.0%}   {b['buildable']:7.0%}\nevery rule      {a['allRules']:7.0%}   {b['allRules']:7.0%}\nscore           {a['reward']:7.2f}   {b['reward']:7.2f}\nusable mezzanine{a['usableMezzanineWhereWanted']:7.0%}   {b['usableMezzanineWhereWanted']:7.0%}")
        go = b["buildable"] >= least and b["reward"] > a["reward"]
        print("GO: stage 2 makes sense." if go else f"STOP: stage 2 needs at least {least:.0%} that can be built and a better score than before. Send me the result file instead.")
        return go or self.toy

    def stage2(self, pilot: bool = False, steps: int = 200):
        assert self.done("stage1"), "stage 1 is not finished"
        assert self.good_enough(), "stage 1 is not good enough for stage 2"
        a = ["--model", self.ready(), "--sft-adapter", self.runs / "stage1", "--steps", steps, *self.safe]
        a += ["--steps", 2, "--every", 1, "--val", 4, "--tasks", 2, "--max-new", 30, "--workers", 2] if self.toy else []
        if pilot:
            self.start("pilot2", "grpo_qwen_creative.py", *a, "--out", self.runs / "pilot2", "--pilot", 1 if self.toy else 3)
            return self.watch("pilot2")
        self.start("stage2", "grpo_qwen_creative.py", *a, "--out", self.runs / "stage2")

    # ------------------------------------------------------------ results
    def table(self) -> None:
        rows = []
        for k, label in (("before", "Qwen2.5-7B as downloaded"), ("stage1", "after stage 1 (imitation)"), ("stage2", "after stage 2 (Neufert reward)")):
            f = self.runs / f"eval_test_{k}.json"
            if f.exists():
                r = json.loads(f.read_text(encoding="utf-8"))
                rows.append((label, r["sameRoofsAsTeamQwen"], r["afterRepair"]))
        team = json.loads((DATA / "team_qwen.json").read_text(encoding="utf-8"))
        print(f"{'':34}{'can be built':>13}{'every rule':>12}{'score':>8}{'usable mezzanine':>18}")
        line = lambda n, s: print(f"{n:34}{s['buildable']:>13.0%}{s['allRules']:>12.0%}{s['reward']:>8.2f}{s['usableMezzanineWhereWanted']:>18.0%}")
        n = rows[0][1]["tasks"] if rows else 60
        print(f"The {n} roofs the team's Qwen was asked about" + (" (toy run: numbers mean nothing)" if self.toy else ""))
        line("team's Qwen 3.8 27B, not trained", team["qwen"])
        for label, same, _ in rows:
            line(label, same)
        line("compact model (laptop)", team["compact"])
        if rows and rows[0][2]["tasks"] > n:
            print(f"\nAll {rows[0][2]['tasks']} held-out roofs")
            for label, _, every in rows:
                line(label, every)

    def pack(self) -> None:
        """The adapter that is better on VAL, all measurements and logs. Not the 15 GB model."""
        val = {k: json.loads(p.read_text(encoding="utf-8"))["afterRepair"]["reward"] for k in ("stage1", "stage2") if (p := self.runs / f"eval_val_{k}.json").exists()}
        best = max(val, key=val.get)
        cfg = self.runs / best / "adapter_config.json"
        c = json.loads(cfg.read_text(encoding="utf-8"))
        if not self.toy:
            c |= {"base_model_name_or_path": REPO, "revision": REVISION}
            cfg.write_text(json.dumps(c, indent=2), encoding="utf-8")
        out = self.runs / "qwen_creative_result.zip"
        with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
            for p in sorted(self.runs.glob("*.json*")) + sorted(self.runs.glob("*.log")) + sorted(self.runs.glob("*/*log.jsonl")) + sorted(self.runs.glob("*/pilot.json")):
                z.write(p, p.relative_to(self.runs))
            for f in ("adapter_model.safetensors", "adapter_config.json", "training.json"):
                z.write(self.runs / best / f, f"adapter/{f}")
        print(f"val scores {val}: '{best}' is packed\n{out}  {out.stat().st_size / 1e6:.0f} MB")
