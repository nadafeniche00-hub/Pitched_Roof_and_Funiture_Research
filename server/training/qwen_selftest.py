"""Try every part of the Qwen training on a random toy model, in about a minute, before a real model is loaded. Downloads nothing, keeps nothing.

    python server/training/qwen_selftest.py

Each check compares two ways to get the same number, or asks that training changes what it should. It stops with the reason at the first thing that is wrong.
"""
from __future__ import annotations

import argparse
import io
import json
import contextlib
import tempfile
import time
from pathlib import Path

import torch

import finetune_qwen_lora as sft
import grpo_qwen_creative as rl
from lora import add_lora, answer_logits, autocast, freeze_reference, load_adapter, load_model, lora_layers, save_adapter, toy_model, use
from train_creative import OUT

DEV = "cuda" if torch.cuda.is_available() else "cpu"


def ok(name: str, good: bool, what: str = "") -> None:
    print(f"{'ok  ' if good else 'FAIL'} {name}{'  ' + what if what else ''}", flush=True)
    if not good:
        raise SystemExit(f"self-test failed: {name}. Do not start the training.")


def quiet(fn, *a):
    s = io.StringIO()
    code = 0
    with contextlib.redirect_stdout(s):
        try:
            fn(*a)
        except SystemExit as e:
            code = e.code
    return s.getvalue(), code


def engine():
    j = rl.TextJudge(2)
    ts = rl.tasks_of("val")[:20]
    r, _ = j.texts(ts, [json.dumps(t["solution"]) for t in ts])
    ok("the engine gives its own proposals the reward in the file", max(abs(a - t["reward"]) for a, t in zip(r, ts)) < 1e-6, f"mean {sum(r) / 20:.3f}")
    r, m = j.texts(ts, ["no idea"] * 20)
    ok("an answer that is not JSON scores 0 and gets a reason", sum(r) == 0 and all(x["reasons"] for x in m))
    s, ps = j.prompts(ts[:2])
    ok("the prompt carries the Neufert dimensions", len(ps) == 2 and "Neufert" in ps[0] and "JSON" in s)
    j.close()


def lora(folder: Path, base: str):
    m, tok = load_model(base, DEV)
    msg = [[{"role": "user", "content": "one"}], [{"role": "user", "content": "a longer question, so that one row is padded"}]]
    torch.manual_seed(3)
    y, att, keep, _ = rl.answer(m, tok, DEV, msg, 12, 0.0)
    with torch.no_grad(), autocast(DEV):
        pos = (att.cumsum(1) - 1).clamp(min=0)
        full = m(input_ids=y, attention_mask=att, position_ids=pos).logits[:, :-1][keep[:, 1:]].float()
        some = answer_logits(m, y, att, keep)
    ok("logits of the answer only = logits of everything", torch.allclose(full, some, atol=1e-3))
    ok("the generated answer is what the logits say (padding and positions)", bool((some.argmax(-1) == y[keep]).float().mean() > 0.95))
    add_lora(m, 4, 8, 0.0)
    f = lambda: answer_logits(m, y, att, keep).detach()
    with torch.no_grad(), autocast(DEV):
        ok("a new adapter changes nothing", torch.equal(f(), some))
        for q in lora_layers(m).values():
            q.B.normal_(0, 0.05)
        on = f()
        ok("a filled adapter changes the model", not torch.allclose(on, some, atol=1e-2))
        with use(m, "off"):
            ok("switched off it is the model as downloaded", torch.equal(f(), some))
        freeze_reference(m)
        for q in lora_layers(m).values():
            q.B.mul_(2)
        with use(m, "ref"):
            ok("the frozen copy stays where it was", torch.equal(f(), on))
        want = f()
        save_adapter(m, folder / "a", base)
        m2, _ = load_model(base, DEV)
        load_adapter(m2, folder / "a")
        ok("saved and loaded it answers the same", torch.equal(answer_logits(m2, y, att, keep), want))


def stage1(folder: Path, base: str):
    rows = [json.loads(x) for x in open(OUT / "sft.jsonl", encoding="utf-8")]
    short = [r for r in rows if r["kind"].startswith("fact")]
    few = [r for r in short if r["set"] == "train"][:48] + [r for r in short if r["set"] == "val"][:8]
    (folder / "few.jsonl").write_text("".join(json.dumps(r) + "\n" for r in few), encoding="utf-8")

    def args(out, **k):
        return argparse.Namespace(**{**dict(sft_path=folder / "few.jsonl", model=base, out=str(folder / out), epochs=8, max_steps=-1, batch_size=4, grad_accum=2, lr=5e-3, lora_r=16, dropout=0.0, max_len=8192, seed=1, val=8, every=12, pilot=0, cap_gb=0, need_gb=0, stop_gb=0), **k})

    text, _ = quiet(sft.run_sft, args("whole"))
    log = [json.loads(x) for x in text.splitlines() if x.startswith("{")]
    ok("stage 1 learns", log[-1]["loss"] < 0.75 * log[0]["loss"], f"loss {log[0]['loss']:.2f} -> {log[-1]['loss']:.2f}")
    real = sft.run_sft.__globals__["json"].dumps

    def stopping(row, *a, **k):  # ask for a stop in the middle, as the notebook does
        if isinstance(row, dict) and row.get("step") == 19:
            (folder / "halves" / "STOP").touch()
        return real(row, *a, **k)

    sft.run_sft.__globals__["json"].dumps = stopping
    try:
        text, code = quiet(sft.run_sft, args("halves"))
    finally:
        sft.run_sft.__globals__["json"].dumps = real
    ok("the file STOP stops it and keeps the state", code == 3 and (folder / "halves" / "resume.pt").exists(), text.splitlines()[-1][:60])
    text, _ = quiet(sft.run_sft, args("halves"))
    again = [json.loads(x) for x in text.splitlines() if x.startswith("{")]
    ok("it goes on where it was and ends at the same loss", again[0]["step"] in (20, 21) and abs(again[-1]["loss"] - log[-1]["loss"]) < 0.05, f"{again[-1]['loss']:.3f} against {log[-1]['loss']:.3f}")
    text, _ = quiet(sft.run_sft, args("pilot", pilot=3))
    ok("the pilot measures and keeps no model", "PILOT" in text and not (folder / "pilot" / "adapter_model.safetensors").exists())
    return folder / "whole"


def stage2(folder: Path, base: str):
    m, tok = load_model(base, DEV)
    add_lora(m, 16, 32, 0.0)
    save_adapter(m, folder / "start", base)
    keep = rl.TextJudge.texts, rl.chats
    rl.TextJudge.texts = lambda self, ts, xs: ([x.count("e") / max(1, len(x)) for x in xs], keep[0](self, ts, xs)[1])  # a toy wish: write the letter e
    rl.chats = lambda t, j, ts: [[{"role": "user", "content": "write"}]] * len(ts)
    a = argparse.Namespace(model=base, sft_adapter=str(folder / "start"), out=str(folder / "rl"), steps=60, tasks=8, group=4, micro=16, lr=2e-2, temp=0.9, clip=0.2, beta=0.04, max_new=16, val=4, every=1000, pilot=0, cap_gb=0, need_gb=0, stop_gb=0, workers=1, seed=7)
    try:
        text, _ = quiet(rl.main, a)
    finally:
        rl.TextJudge.texts, rl.chats = keep
    log = [json.loads(x) for x in text.splitlines() if x.startswith("{")]
    a0, a1 = log[1]["sampledReward"], log[-1]["sampledReward"]
    ok("stage 2 moves towards what is rewarded", a1 > a0 + 0.2, f"reward {a0:.2f} -> {a1:.2f}")


if __name__ == "__main__":
    t = time.time()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        d = Path(d)
        base = toy_model(d / "toy")
        engine()
        lora(d, base)
        stage1(d, base)
        stage2(d, base)
    print(f"SELF-TEST PASSED in {time.time() - t:.0f} s on {DEV}", flush=True)
