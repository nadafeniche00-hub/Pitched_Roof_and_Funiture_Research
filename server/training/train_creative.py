"""Creative space under a pitched roof (eaves storage, mezzanines): a compact model trained in the two stages of the RLVR floor plan paper
(Lara et al. 2026, arXiv 2605.14117), with Neufert dimensions in the reward.

  stage 1  supervised: imitate the engine's proposals (tasks.jsonl from generate_creative.mjs)
  stage 2  GRPO: sample 4 proposals per task, let the engine measure them (reward_server.mjs, the same JavaScript as in the app), push towards the better ones

This is a small transformer trained from zero on this computer, NOT Qwen: it writes one proposal as a short sequence of words and grid numbers (0.05 m).
It shows on real numbers what the Neufert reward does before the team's GPU is used for Qwen (grpo_qwen_creative.py).

    .venv/Scripts/python.exe server/training/train_creative.py sft
    .venv/Scripts/python.exe server/training/train_creative.py grpo --reward neufert
    .venv/Scripts/python.exe server/training/train_creative.py grpo --reward sizes      # only sizes are rewarded: what does Neufert add?
    .venv/Scripts/python.exe server/training/train_creative.py final                    # held-out tasks, once, at the end

train: gradients. val: choosing the checkpoint. test: only read by `final`.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import time
from pathlib import Path

import torch
import torch.nn as nn
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
OUT = HERE / "out" / "creative"
MODEL = OUT / "model"

# ---------------------------------------------------------------- one proposal as a sequence
STEP, NUMS = 0.05, 281  # 0.00 to 14.00 m
USES, SIDES, LOFTS, WAYS = ["drawers", "shelves", "wardrobe", "bed", "desk"], ["left", "right"], ["storage", "sleep", "work"], ["stair", "alternating", "steep", "ladder"]
WORDS = ["<pad>", "<go>", "<end>", "<no loft>", *[f"use:{u}" for u in USES], *[f"side:{s}" for s in SIDES], *[f"loft:{u}" for u in LOFTS], *[f"way:{w}" for w in WAYS]]
W2I = {w: NUMS + i for i, w in enumerate(WORDS)}
VOCAB, PAD, GO, END = NUMS + len(WORDS), W2I["<pad>"], W2I["<go>"], W2I["<end>"]
MAX_UNITS = 8
LEN = 1 + 11 + 6 * MAX_UNITS + 1  # go, mezzanine, units, end
# grammar: the mezzanine first (it decides where the way up stands), then the units. State -> allowed tokens
S_LOFT, S_NUM0, S_WAY, S_USE, S_SIDE, S_DONE = 0, 1, 6, 11, 12, 17  # 1-5 x0 x1 y0 y1 deck, 6 way, 7-10 way x0 x1 y0 y1, 11 use or end, 12 side, 13-16 y0 y1 depth height, 17 done


def grammar() -> torch.Tensor:
    m = torch.zeros(18, VOCAB, dtype=torch.bool)
    m[S_LOFT, [W2I["<no loft>"], *[W2I[f"loft:{u}"] for u in LOFTS]]] = True
    for s in [1, 2, 3, 4, 5, 7, 8, 9, 10, 13, 14, 15, 16]:
        m[s, :NUMS] = True
    m[S_WAY, [W2I[f"way:{w}"] for w in WAYS]] = True
    m[S_USE, [END, *[W2I[f"use:{u}"] for u in USES]]] = True
    m[S_SIDE, [W2I[f"side:{s}"] for s in SIDES]] = True
    m[S_DONE, PAD] = True
    return m


def advance(state: torch.Tensor, tok: torch.Tensor) -> torch.Tensor:
    nxt = state + 1
    nxt = torch.where((state == S_LOFT) & (tok == W2I["<no loft>"]), torch.full_like(state, S_USE), nxt)
    nxt = torch.where(state == 16, torch.full_like(state, S_USE), nxt)
    nxt = torch.where((state == S_USE) & (tok == END), torch.full_like(state, S_DONE), nxt)
    return torch.where(state == S_DONE, state, nxt)


def n(v: float) -> int:
    return max(0, min(NUMS - 1, round(v / STEP)))


def encode(p: dict) -> list[int]:
    out, m = [GO], p.get("mezzanine")
    if m:
        a = m["access"]
        out += [W2I[f"loft:{m['use']}"], n(m["x0"]), n(m["x1"]), n(m["y0"]), n(m["y1"]), n(m["deckHeight"]), W2I[f"way:{a['type']}"], n(a["x0"]), n(a["x1"]), n(a["y0"]), n(a["y1"])]
    else:
        out.append(W2I["<no loft>"])
    for s in p["storage"][:MAX_UNITS]:
        out += [W2I[f"use:{s['use']}"], W2I[f"side:{s['side']}"], n(s["y0"]), n(s["y1"]), n(s["depth"]), n(s["height"])]
    return out + [END]


def decode(ids: list[int]) -> dict:
    word = lambda t: WORDS[t - NUMS].split(":")[1]
    v = lambda t: round(t * STEP, 2)
    i, mezz, units = 1, None, []
    if ids[i] == W2I["<no loft>"]:
        i += 1
    else:
        u, x0, x1, y0, y1, d, w, a0, a1, b0, b1 = ids[i:i + 11]
        mezz = {"use": word(u), "x0": v(x0), "x1": v(x1), "y0": v(y0), "y1": v(y1), "deckHeight": v(d), "access": {"type": word(w), "x0": v(a0), "x1": v(a1), "y0": v(b0), "y1": v(b1)}}
        i += 11
    while i + 5 < len(ids) and ids[i] not in (END, PAD):
        u, s, y0, y1, d, h = ids[i:i + 6]
        units.append({"use": word(u), "side": word(s), "y0": v(y0), "y1": v(y1), "depth": v(d), "height": v(h)})
        i += 6
    return {"storage": units, "mezzanine": mezz}


def mirror(t: dict) -> dict:
    """The same attic seen from the other gable side: left and right swap, everything else stays true."""
    r, w = t["room"], t["room"]["width"]
    o = {"left": "right", "right": "left"}
    room = {**r, "dormers": [{**d, "side": o[d["side"]]} for d in r["dormers"]], "stair": {**r["stair"], "x": round(w - r["stair"]["x"] - r["stair"]["w"], 2)}}
    s, m = t["solution"], t["solution"]["mezzanine"]
    fx = lambda q: {**q, "x0": round(w - q["x1"], 2), "x1": round(w - q["x0"], 2)}
    return {**t, "room": room, "solution": {"storage": [{**u, "side": o[u["side"]]} for u in s["storage"]], "mezzanine": {**fx(m), "access": fx(m["access"])} if m else None}}


# ---------------------------------------------------------------- roof and wishes as numbers
SLOTS = 14 + 4 * 3 + 7
WALL = 0.365


def condition(t: dict) -> tuple[list[float], list[float]]:
    r, w = t["room"], t["wish"]
    tan = math.tan(math.radians(r["pitch"]))
    h = lambda x: min(r["maxHeight"], r["kneeWall"] + tan * max(0.0, min(x, r["width"] - x)))
    s = r["stair"]
    b = [r["width"], r["depth"], r["kneeWall"], tan, r["pitch"] / 10, r["maxHeight"], h(r["width"] / 2), r["width"] / 2, s["x"], s["x"] + s["w"], s["y"], s["y"] + s["d"], r["width"] - WALL, r["depth"] - WALL]
    ds = sorted(r["dormers"], key=lambda d: (d["side"], d["center"]))[:4]
    for k in range(4):
        b += [1.0 if ds[k]["side"] == "left" else 2.0, ds[k]["center"] - 0.75, ds[k]["center"] + 0.75] if k < len(ds) else [0.0, 0.0, 0.0]
    loft = w.get("loft")
    b += [w["storage_m3"], w["hang_m"], float(w["bed"]), float(w["desk"]), float(1 + LOFTS.index(loft["use"])) if loft else 0.0, loft["area"] if loft else 0.0, 1.0]
    # the section of the roof: clear height along the eaves, and how far a body can crawl at deck height
    prof = [h(WALL + 0.1 * k) for k in range(0, 24)] + [max(0.0, 2 * (r["width"] / 2 - (d + 0.75 - r["kneeWall"]) / tan)) if h(r["width"] / 2) > d + 0.75 else 0.0 for d in (2.2, 2.3, 2.4, 2.5, 2.6, 2.8, 3.0)]
    return b, prof


class Fourier(nn.Module):
    def __init__(self, d: int, bands: int = 10):
        super().__init__()
        self.register_buffer("f", 2.0 ** torch.arange(-4, bands - 4) * math.pi)
        self.net = nn.Sequential(nn.Linear(2 * bands + 1, d), nn.GELU(), nn.Linear(d, d))

    def forward(self, v: torch.Tensor) -> torch.Tensor:
        a = v[..., None] * self.f
        return self.net(torch.cat([v[..., None] / 5, a.sin(), a.cos()], -1))


class Block(nn.Module):
    def __init__(self, d: int, heads: int, drop: float):
        super().__init__()
        self.h, self.drop = heads, drop
        self.n1, self.n2 = nn.LayerNorm(d), nn.LayerNorm(d)
        self.qkv, self.o = nn.Linear(d, 3 * d), nn.Linear(d, d)
        self.ff = nn.Sequential(nn.Linear(d, 4 * d), nn.GELU(), nn.Linear(4 * d, d), nn.Dropout(drop))

    def forward(self, x, mask=None, cache=None):
        b, l, d = x.shape
        q, k, v = (t.view(b, l, self.h, d // self.h).transpose(1, 2) for t in self.qkv(self.n1(x)).chunk(3, -1))
        if cache is not None:
            if cache:
                k, v = torch.cat([cache[0], k], 2), torch.cat([cache[1], v], 2)
            cache[:] = [k, v]
        a = F.scaled_dot_product_attention(q, k, v, attn_mask=mask, dropout_p=self.drop if self.training else 0.0)
        x = x + self.o(a.transpose(1, 2).reshape(b, l, d))
        return x + self.ff(self.n2(x))


class Planner(nn.Module):
    def __init__(self, d: int = 256, layers: int = 6, heads: int = 8, drop: float = 0.1):
        super().__init__()
        self.num, self.slot = Fourier(d), nn.Parameter(torch.randn(SLOTS, d) * 0.02)
        self.prof = nn.Sequential(nn.Linear(31, d), nn.GELU(), nn.Linear(d, d))
        self.tok, self.pos, self.st = nn.Embedding(VOCAB, d), nn.Embedding(LEN, d), nn.Embedding(18, d)
        self.blocks = nn.ModuleList(Block(d, heads, drop) for _ in range(layers))
        self.norm, self.head = nn.LayerNorm(d), nn.Linear(d, VOCAB)
        self.register_buffer("allowed", grammar(), persistent=False)
        self.register_buffer("value", torch.arange(NUMS) * STEP, persistent=False)
        self.P = SLOTS + 1

    def prefix(self, c, prof):
        return torch.cat([self.num(c) + self.slot, self.prof(prof / 3)[:, None]], 1)

    def embed(self, t, pos, state):
        e = self.tok(t) + self.pos(pos) + self.st(state)
        is_num = (t < NUMS)[..., None]
        return e + is_num * self.num(self.value[t.clamp(max=NUMS - 1)])

    @staticmethod
    def states(t):
        """Grammar state after each token (the state decides what may come next)."""
        s, out = torch.zeros(t.shape[0], dtype=torch.long, device=t.device), []
        out.append(s)
        for i in range(1, t.shape[1]):
            s = advance(s, t[:, i])
            out.append(s)
        return torch.stack(out, 1)

    def forward(self, c, prof, t):
        """Logits for the token after every position, with everything the grammar forbids at -inf."""
        L, st = t.shape[1], self.states(t)
        x = torch.cat([self.prefix(c, prof), self.embed(t, torch.arange(L, device=t.device), st)], 1)
        n_all = self.P + L
        mask = torch.ones(n_all, n_all, dtype=torch.bool, device=t.device).tril()
        mask[: self.P, : self.P] = True
        for b in self.blocks:
            x = b(x, mask)
        y = self.head(self.norm(x[:, self.P:])).float()
        return y.masked_fill(~self.allowed[st], -1e9)

    @torch.no_grad()
    def sample(self, c, prof, temp: float = 0.0, top_p: float = 1.0):
        self.eval()
        B, dev = c.shape[0], c.device
        caches = [[] for _ in self.blocks]
        x = self.prefix(c, prof)
        for b, k in zip(self.blocks, caches):
            x = b(x, None, k)
        t, st, units, out = torch.full((B,), GO, device=dev), torch.zeros(B, dtype=torch.long, device=dev), torch.zeros(B, dtype=torch.long, device=dev), []
        out.append(t)
        for i in range(LEN - 1):
            x = self.embed(t[:, None], torch.full((1,), i, device=dev), st[:, None])
            for b, k in zip(self.blocks, caches):
                x = b(x, None, k)
            y = self.head(self.norm(x[:, 0])).float().masked_fill(~self.allowed[st], -1e9)
            full = (st == S_USE) & (units >= MAX_UNITS)
            if full.any():
                y[full] = -1e9
                y[full, END] = 0.0
            if temp <= 0:
                t = y.argmax(-1)
            else:
                p = (y / temp).softmax(-1)
                if top_p < 1:
                    s, idx = p.sort(-1, descending=True)
                    s = s.masked_fill(s.cumsum(-1) - s > top_p, 0.0)
                    p = torch.zeros_like(p).scatter_(-1, idx, s)
                t = torch.multinomial(p, 1)[:, 0]
            units += (st == S_USE) & (t != END)
            st = advance(st, t)
            out.append(t)
            if bool((st == S_DONE).all()):
                break
        r = torch.stack(out, 1)
        return F.pad(r, (0, LEN - r.shape[1]), value=PAD)


# ---------------------------------------------------------------- the engine as judge
class Judge:
    def __init__(self, workers: int = 12):
        self.p = [subprocess.Popen([os.environ.get("PITCHWISE_NODE", "node"), str(HERE / "reward_server.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8") for _ in range(workers)]

    def __call__(self, tasks: list[dict], proposals: list[dict], mode: str = "neufert", detail: bool = False):
        k = len(self.p)
        for i, p in enumerate(self.p):
            items = [{"room": t["room"], "wish": t["wish"], "targets": t["targets"], "proposal": q, "solution": t.get("solution")} for t, q in zip(tasks[i::k], proposals[i::k])]
            p.stdin.write(json.dumps({"id": i, "mode": mode, "detail": detail, "items": items}) + "\n")
            p.stdin.flush()
        rewards, measures = [0.0] * len(tasks), [None] * len(tasks)
        for i, p in enumerate(self.p):
            a = json.loads(p.stdout.readline())
            rewards[i::k] = a["rewards"]
            if detail:
                measures[i::k] = [{**m, "parts": q} for m, q in zip(a["measures"], a["parts"])]
        return rewards, measures

    def close(self):
        for p in self.p:
            p.stdin.close()
            p.wait(timeout=20)


def load(split: set[str], folder: Path = OUT) -> list[dict]:
    with open(folder / "tasks.jsonl", encoding="utf-8") as fh:
        return [t for t in map(json.loads, fh) if t["set"] in split and t["ok"]]


def tensors(tasks: list[dict], dev: str):
    c = [condition(t) for t in tasks]
    return torch.tensor([a for a, _ in c], device=dev), torch.tensor([b for _, b in c], device=dev)


def autocast(dev: str):
    return torch.autocast("cuda", torch.bfloat16, enabled=dev == "cuda")


def measure(model, tasks, judge, dev, best_of: int = 1, temp: float = 0.0, top_p: float = 1.0, chunk: int = 2048):
    """Mean measures on tasks. best_of > 1: sample several, keep the one the engine scores best (the paper's best of 10)."""
    c, prof = tensors(tasks, dev)
    rows = [t for t in tasks for _ in range(best_of)]
    c, prof = c.repeat_interleave(best_of, 0), prof.repeat_interleave(best_of, 0)
    props = []
    for i in range(0, len(rows), chunk):
        with autocast(dev):
            s = model.sample(c[i:i + chunk], prof[i:i + chunk], temp, top_p)
        props += [decode(x) for x in s.tolist()]
    r, m = judge(rows, props, detail=True)
    keep = [max(range(i, i + best_of), key=lambda j: r[j]) for i in range(0, len(rows), best_of)]
    return summary([rows[j] for j in keep], [r[j] for j in keep], [m[j] for j in keep]), [props[j] for j in keep]


def summary(tasks, r, m) -> dict:
    mean = lambda xs: round(sum(xs) / max(1, len(xs)), 4)
    loft = [(t, x) for t, x in zip(tasks, m) if t["targets"]["loft"]]
    return {
        "tasks": len(r), "reward": mean(r), "buildable": mean([float(x["gate"]) for x in m]), "allRules": mean([float(x["ok"]) for x in m]),
        "storage_m3": mean([x["storageM3"] if x["gate"] else 0.0 for x in m]), "mezzanine_m2": mean([x["mezzM2"] if x["gate"] else 0.0 for x in m]),
        "usableMezzanineWhereWanted": mean([float(x["gate"] and x["mezzM2"] > 0) for _, x in loft]),
        # the new rule of the window experiment (reward_server.mjs windowFree): one dormer kept free, on the roofs that have dormers
        "dormerKeptFree": mean([float(x.get("window", True)) for t, x in zip(tasks, m) if t["room"].get("dormers")]),
        "allRulesAndWindow": mean([float(x["ok"] and x.get("window", True)) for x in m]),
        "parts": {k: mean([(x["parts"] or {}).get(k, 0.0) for x in m]) for k in ("storage", "loft", "wishes", "neufert", "low")},
    }


def save(model, name: str, info: dict):
    MODEL.mkdir(parents=True, exist_ok=True)
    torch.save({"state": model.state_dict(), "info": info}, MODEL / f"{name}.pt")


def restore(name: str, dev: str) -> tuple[Planner, dict]:
    k = torch.load(MODEL / f"{name}.pt", map_location=dev, weights_only=True)
    m = Planner().to(dev)
    m.load_state_dict(k["state"])
    return m, k["info"]


def log(name: str, row: dict):
    with open(OUT / f"{name}_log.jsonl", "a", encoding="utf-8") as fh:
        fh.write(json.dumps(row) + "\n")


# ---------------------------------------------------------------- stage 1
def sft(a):
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    torch.manual_seed(a.seed)
    (OUT / "sft_log.jsonl").unlink(missing_ok=True)
    train, val = load({"train"}), load({"val"})
    both = train + [mirror(t) for t in train]
    c, prof = tensors(both, dev)
    y = torch.full((len(both), LEN), PAD, device=dev)
    for i, t in enumerate(both):
        e = encode(t["solution"])
        y[i, :len(e)] = torch.tensor(e, device=dev)
    vc, vp = tensors(val, dev)
    vy = torch.full((len(val), LEN), PAD, device=dev)
    for i, t in enumerate(val):
        e = encode(t["solution"])
        vy[i, :len(e)] = torch.tensor(e, device=dev)
    model, judge = Planner().to(dev), Judge(a.workers)
    steps = a.epochs * (len(both) // a.batch)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.01, betas=(0.9, 0.95))
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, s / 300) * (0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * min(1, s / steps)))))
    print(f"{sum(p.numel() for p in model.parameters()) / 1e6:.2f} M parameters, {len(train)} train tasks (x2 mirrored), {len(val)} val, {steps} steps on {dev}", flush=True)
    best, t0, step = -1.0, time.time(), 0

    def loss_of(mod, cc, pp, yy):
        with autocast(dev):
            lg = mod(cc, pp, yy[:, :-1])
        return F.cross_entropy(lg.reshape(-1, VOCAB), yy[:, 1:].reshape(-1), ignore_index=PAD)

    for ep in range(1, a.epochs + 1):
        model.train()
        order, tot = torch.randperm(len(both), device=dev), 0.0
        for i in range(0, len(both) - a.batch + 1, a.batch):
            j = order[i:i + a.batch]
            loss = loss_of(model, c[j], prof[j], y[j])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            tot += loss.item()
            step += 1
        if ep % a.every == 0 or ep == a.epochs:
            model.eval()
            with torch.no_grad():
                vl = sum(loss_of(model, vc[i:i + 512], vp[i:i + 512], vy[i:i + 512]).item() * len(vc[i:i + 512]) for i in range(0, len(val), 512)) / len(val)
            m, _ = measure(model, val[:1000], judge, dev)
            row = {"epoch": ep, "step": step, "trainLoss": round(tot / (len(both) // a.batch), 4), "valLoss": round(vl, 4), "valReward": m["reward"], "valBuildable": m["buildable"], "valAllRules": m["allRules"], "seconds": round(time.time() - t0)}
            log("sft", row)
            print(json.dumps(row), flush=True)
            if m["reward"] > best:
                best = m["reward"]
                save(model, "sft", {**row, "args": vars(a)})
    judge.close()
    print(f"best val reward {best}", flush=True)


# ---------------------------------------------------------------- stage 2
def grpo(a):
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    torch.manual_seed(a.seed)
    name = f"grpo_{a.reward}"
    (OUT / f"{name}_log.jsonl").unlink(missing_ok=True)
    # roofs the supervised stage never saw: on its own training roofs the model already scores 0.99 and all four answers are the same
    train, val = load({"train", "val", "test"}, OUT.parent / "creative_rl"), load({"val"})[:a.val]
    model, info = restore("sft", dev)
    ref, _ = restore("sft", dev)
    for m in (model, ref):
        m.eval()  # no dropout: the log probabilities of old, new and reference policy must be comparable
    c, prof = tensors(train, dev)
    judge = Judge(a.workers)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.0)
    m0, _ = measure(model, val, judge, dev)
    best, t0 = m0["reward"] if a.reward == "neufert" else -1.0, time.time()
    row = {"step": 0, "valReward": m0["reward"], "valBuildable": m0["buildable"], "valAllRules": m0["allRules"], "valAllRulesAndWindow": m0["allRulesAndWindow"]}
    log(name, row)
    print(json.dumps(row), flush=True)
    save(model, name, {**row, "args": vars(a)})

    def logp(mod, cc, pp, seq, full=False):
        with autocast(dev):
            lg = mod(cc, pp, seq[:, :-1])
        lp = (lg / a.temp).log_softmax(-1)
        tk = lp.gather(-1, seq[:, 1:, None])[..., 0]
        return (tk, lp) if full else tk

    run = []
    for step in range(1, a.steps + 1):
        j = torch.randint(len(train), (a.tasks,), device=dev)
        cc, pp = c[j].repeat_interleave(a.group, 0), prof[j].repeat_interleave(a.group, 0)
        with autocast(dev):
            seq = model.sample(cc, pp, a.temp)
        rows = [train[k] for k in j.tolist() for _ in range(a.group)]
        r, _ = judge(rows, [decode(s) for s in seq.tolist()], mode=a.reward)
        R = torch.tensor(r, device=dev, dtype=torch.float32).view(a.tasks, a.group)
        adv = ((R - R.mean(1, keepdim=True)) / (R.std(1, keepdim=True) + 1e-4)).view(-1, 1)
        mask = (seq[:, 1:] != PAD).float()
        with torch.no_grad():
            old = logp(model, cc, pp, seq)
            _, rl = logp(ref, cc, pp, seq, True)
        for _ in range(a.inner):
            new, nl = logp(model, cc, pp, seq, True)
            ratio = ((new - old) * mask).exp()
            obj = torch.min(ratio * adv, ratio.clamp(1 - a.clip, 1 + a.clip) * adv)
            p = nl.exp()
            kl = (p * (nl - rl).clamp(-50, 50)).sum(-1)
            loss = -(((obj - a.beta * kl) * mask).sum(1) / mask.sum(1)).mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        run.append(R.mean().item())
        if step % a.every == 0 or step == a.steps:
            m, _ = measure(model, val, judge, dev)
            k = ((kl * mask).sum() / mask.sum()).item()
            row = {"step": step, "sampledReward": round(sum(run[-a.every:]) / len(run[-a.every:]), 4), "kl": round(k, 4), "valReward": m["reward"], "valBuildable": m["buildable"], "valAllRules": m["allRules"], "valAllRulesAndWindow": m["allRulesAndWindow"], "seconds": round(time.time() - t0)}
            log(name, row)
            print(json.dumps(row), flush=True)
            # the Neufert run keeps its best step on val; the sizes run is judged by what it was trained for, so its last step is kept
            if a.reward != "neufert" or m["reward"] > best:
                best = max(best, m["reward"])
                save(model, name, {**row, "args": vars(a)})
        if a.stop:
            from lora import memory_low
            if memory_low(a.stop):
                save(model, f"{name}_stopped", {"step": step, "args": vars(a)})
                print(f"the machine runs short of memory: saved {name}_stopped at step {step} and stopped", flush=True)
                break
    judge.close()


# ---------------------------------------------------------------- held-out tasks, once
def final(a):
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    test, judge, out = load({"test"}), Judge(a.workers), {}
    paper = lambda props: round(sum(judge(test, props, mode="lara")[0]) / len(test), 4)  # every model also on the yardstick of the RLVR paper, not only on ours
    r, m = judge(test, [t["solution"] for t in test], detail=True)
    out["engine (teacher, sets the targets)"] = {**summary(test, r, m), "paperReward": paper([t["solution"] for t in test])}
    asked = {json.loads(x)["task"] for x in open(OUT / "llm.jsonl", encoding="utf-8")} if (OUT / "llm.jsonl").exists() else set()
    same = [t for t in test if t["task"] in asked]  # the roofs the team's Qwen was asked about (creative_llm_check.mjs)
    for name in a.models.split(","):
        if not (MODEL / f"{name}.pt").exists():
            continue
        model, info = restore(name, dev)
        torch.manual_seed(a.seed)
        one, props = measure(model, test, judge, dev)
        ten, tens = measure(model, test, judge, dev, best_of=10, temp=0.7, top_p=0.9)
        one["paperReward"] = paper(props)
        out[name] = {"one answer": one, "best of 10": ten, "on the roofs Qwen was asked": measure(model, same, judge, dev)[0] if same else None, "checkpoint": {k: v for k, v in info.items() if k != "args"}, "settings": info.get("args")}
        with open(OUT / f"answers_{name}.jsonl", "w", encoding="utf-8") as fh:
            fh.writelines(json.dumps({"task": t["task"], "one": p, "best10": q}) + "\n" for t, p, q in zip(test, props, tens))
    judge.close()
    # models tested earlier stay in the file: a run with --models grpo_lara adds its line instead of replacing the others
    prev = json.loads((OUT / "results.json").read_text(encoding="utf-8")).get("results", {}) if (OUT / "results.json").exists() else {}
    res = {"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "testTasks": len(test), "trainTasks": len(load({"train"})), "parameters": sum(p.numel() for p in Planner().parameters()), "results": {**prev, **out}}
    (OUT / "results.json").write_text(json.dumps(res, indent=2), encoding="utf-8")
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("sft")
    s.add_argument("--epochs", type=int, default=60)
    s.add_argument("--batch", type=int, default=256)
    s.add_argument("--lr", type=float, default=6e-4)
    s.add_argument("--every", type=int, default=5)
    g = sub.add_parser("grpo")
    # lara: the RLVR paper's own reward, carried over. window: the Neufert reward plus one new rule the solver does not know (reward_server.mjs)
    g.add_argument("--reward", choices=["neufert", "sizes", "lara", "window"], default="neufert")
    g.add_argument("--steps", type=int, default=600)
    g.add_argument("--tasks", type=int, default=128)
    g.add_argument("--group", type=int, default=4)  # the paper's G
    g.add_argument("--inner", type=int, default=1)
    g.add_argument("--lr", type=float, default=3e-5)
    g.add_argument("--temp", type=float, default=0.9)  # the paper's temperature
    g.add_argument("--clip", type=float, default=0.2)
    g.add_argument("--beta", type=float, default=0.04)  # the paper's KL weight
    g.add_argument("--every", type=int, default=50)
    g.add_argument("--val", type=int, default=4000)
    f = sub.add_parser("final")
    f.add_argument("--models", default="sft,grpo_sizes,grpo_lara,grpo_neufert")
    for q in (s, g, f):
        q.add_argument("--seed", type=int, default=7)
        q.add_argument("--workers", type=int, default=12)
        # the shared GX10 (lora.py): at most --cap GiB of GPU memory, do not start below --need GiB free, save and stop below --stop GiB. 0 = off (a computer of its own)
        q.add_argument("--cap", type=float, default=0)
        q.add_argument("--need", type=float, default=0)
        q.add_argument("--stop", type=float, default=0)
    ns = ap.parse_args()
    if ns.need:
        from lora import need_memory
        need_memory(ns.need)
    if ns.cap:
        from lora import cap_memory
        cap_memory(ns.cap)
    {"sft": sft, "grpo": grpo, "final": final}[ns.cmd](ns)
