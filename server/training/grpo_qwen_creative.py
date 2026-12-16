"""Stage 2 for Qwen: GRPO on creative space under the roof, with the engine's Neufert reward (reward_server.mjs).

Follows the RLVR floor plan paper (Lara et al. 2026, arXiv 2605.14117): 4 answers per prompt, temperature 0.9, clip 0.2, KL weight 0.04, best step chosen on val. The paper's learning rate is
1e-6 for a 70B model; the default here is 5e-6, our own choice for a 7B model, not measured yet.
The paper dropped its 8B model because it repeated itself and drew broken shapes: check `buildable` after stage 1 (qwen_creative_eval.py) before spending GPU time here.

It goes on training the adapter of stage 1 (finetune_qwen_lora.py --creative). A frozen copy of that adapter is the reference of the KL term.

    python server/training/grpo_qwen_creative.py --model Qwen/Qwen2.5-7B-Instruct --sft-adapter /workspace/pitchWise/lora-creative --out /workspace/pitchWise/grpo-creative --steps 200

Only roofs that stage 1 never saw: on its own training roofs a model already answers right and there is nothing to learn (measured with the compact model, docs/CREATIVE_TRAINING.md).
Reads train and val tasks only. Needs node (on the PATH, or its path in PITCHWISE_NODE). Can be stopped like stage 1: file STOP in --out, or low memory.
"""
from __future__ import annotations

import argparse
import json
import random
import time
from pathlib import Path

import torch

from lora import answer_logits, autocast, available_gb, cap_memory, freeze_reference, load_adapter, load_model, lora_layers, memory_low, need_memory, peak_gb, save_adapter, trained, use
from train_creative import Judge, OUT, summary


def tasks_of(split: str, unseen: bool = False) -> list[dict]:
    seen = {json.loads(x)["task"] for x in open(OUT / "sft.jsonl", encoding="utf-8")} if unseen else set()
    with open(OUT / "tasks.jsonl", encoding="utf-8") as fh:
        return [t for t in map(json.loads, fh) if t["set"] == split and t["ok"] and t["task"] not in seen]


class TextJudge(Judge):
    """The same judge, for raw text: an answer that is not JSON scores 0."""

    def prompts(self, tasks: list[dict]) -> tuple[str, list[str]]:
        p = self.p[0]
        p.stdin.write(json.dumps({"id": 0, "prompt": [{"room": t["room"], "wish": t["wish"]} for t in tasks]}) + "\n")
        p.stdin.flush()
        a = json.loads(p.stdout.readline())
        return a["system"], a["prompts"]

    def texts(self, tasks: list[dict], texts: list[str]):
        k, r, m = len(self.p), [0.0] * len(tasks), [None] * len(tasks)
        for i, p in enumerate(self.p):
            p.stdin.write(json.dumps({"id": i, "detail": True, "items": [{"room": t["room"], "wish": t["wish"], "targets": t["targets"], "text": x} for t, x in zip(tasks[i::k], texts[i::k])]}) + "\n")
            p.stdin.flush()
        for i, p in enumerate(self.p):
            a = json.loads(p.stdout.readline())
            r[i::k], m[i::k] = a["rewards"], [{**q, "parts": z} for q, z in zip(a["measures"], a["parts"])]
        return r, m


def chats(tok, judge: TextJudge, tasks: list[dict]) -> list[list[dict]]:
    s, ps = judge.prompts(tasks)
    return [[{"role": "system", "content": s}, {"role": "user", "content": p}] for p in ps]


def answer(model, tok, dev, messages: list[list[dict]], max_new: int, temp: float):
    """(all tokens, attention, which tokens are the answer, its texts). The answer ends with and includes its first end token."""
    tok.padding_side = "left"
    x = tok([tok.apply_chat_template(m, tokenize=False, add_generation_prompt=True) for m in messages], return_tensors="pt", padding=True, add_special_tokens=False).to(dev)
    was = model.training
    model.eval()
    how = dict(do_sample=True, temperature=temp, top_p=1.0, top_k=0, repetition_penalty=1.0) if temp > 0 else dict(do_sample=False, temperature=None, top_p=None, top_k=None, repetition_penalty=1.0)
    with torch.no_grad(), autocast(dev):
        y = model.generate(**x, max_new_tokens=max_new, pad_token_id=tok.pad_token_id, eos_token_id=tok.eos_token_id, use_cache=True, **how)
    model.train(was)
    P = x["input_ids"].shape[1]
    new = y[:, P:]
    end = (new == tok.eos_token_id).long()
    ours = (end.cumsum(1) - end) == 0
    keep = torch.cat([torch.zeros_like(y[:, :P], dtype=torch.bool), ours], 1)
    texts = [tok.decode(t[k], skip_special_tokens=True) for t, k in zip(new, ours)]
    return y, torch.cat([x["attention_mask"], ours.long()], 1), keep, texts


def logprobs(model, dev, y, att, keep, temp):
    """Log probability of every answer token, in one row, under the temperature it was drawn with."""
    with autocast(dev):
        lg = answer_logits(model, y, att, keep)
    return (lg.float() / temp).log_softmax(-1).gather(-1, y[keep][:, None])[:, 0]


def main(a):
    dev, out = "cuda" if torch.cuda.is_available() else "cpu", Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "STOP").unlink(missing_ok=True)
    need_memory(a.need_gb)
    cap_memory(a.cap_gb)
    train, val = tasks_of("train", unseen=True), tasks_of("val", unseen=True)[: a.val]
    print(f"{len(train)} train roofs that stage 1 never saw, {len(val)} val roofs", flush=True)
    model, tok = load_model(a.model, dev)
    load_adapter(model, a.sft_adapter)
    freeze_reference(model)
    for m in lora_layers(model).values():
        m.drop.p = 0.0  # the old, the new and the reference policy must be the same function
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    judge = TextJudge(a.workers)
    opt = torch.optim.AdamW(trained(model), lr=a.lr, weight_decay=0.0)
    step, best, state = 0, -1.0, out / "resume.pt"
    settings = {k: str(v) for k, v in vars(a).items() if k in ("model", "sft_adapter", "lr", "tasks", "group", "temp", "clip", "beta", "seed")}

    def keep_state():
        torch.save({"step": step, "best": best, "settings": settings, "opt": opt.state_dict(), "lora": {n: (m.A.detach().cpu(), m.B.detach().cpu()) for n, m in lora_layers(model).items()}}, out / "resume.part")
        (out / "resume.part").replace(state)

    if state.exists() and not a.pilot:
        k = torch.load(state, map_location="cpu", weights_only=True)
        if k["settings"] != settings:
            raise SystemExit(f"{state} comes from other settings. Delete it to start again, or use another --out.")
        with torch.no_grad():
            for n, m in lora_layers(model).items():
                m.A.copy_(k["lora"][n][0])
                m.B.copy_(k["lora"][n][1])
        opt.load_state_dict(k["opt"])
        step, best = k["step"], k["best"]
        print(f"going on after step {step} of {a.steps}", flush=True)

    def check():
        texts, size = [], a.tasks * a.group
        for i in range(0, len(val), size):
            texts += answer(model, tok, dev, chats(tok, judge, val[i:i + size]), a.max_new, 0.0)[3]
        r, m = judge.texts(val, texts)
        return summary(val, r, m)

    def write(row):
        print(json.dumps(row), flush=True)
        with open(out / ("pilot_log.jsonl" if a.pilot else "grpo_log.jsonl"), "a", encoding="utf-8") as fh:
            fh.write(json.dumps(row) + "\n")

    def judged(row):
        nonlocal best
        v = check()
        row |= {"valReward": v["reward"], "valBuildable": v["buildable"], "valAllRules": v["allRules"], "valUsableMezzanine": v["usableMezzanineWhereWanted"]}
        if v["reward"] > best and not a.pilot:
            best = v["reward"]
            save_adapter(model, out, a.model, {**row, "settings": settings})
        return row

    t = time.time()
    if step == 0:
        write(judged({"step": 0}))
    checks, first, t0 = time.time() - t, step, time.time()
    end = step + a.pilot if a.pilot else a.steps
    while step < end:
        step += 1
        rng = random.Random(a.seed * 100003 + step)  # the same roofs and draws after a restart
        torch.manual_seed(a.seed * 100003 + step)
        picked = [t for t in rng.sample(train, a.tasks) for _ in range(a.group)]
        y, att, keep, texts = answer(model, tok, dev, chats(tok, judge, picked), a.max_new, a.temp)
        r, m = judge.texts(picked, texts)
        R = torch.tensor(r, device=dev, dtype=torch.float32).view(a.tasks, a.group)
        adv = ((R - R.mean(1, keepdim=True)) / (R.std(1, keepdim=True) + 1e-4)).view(-1)
        opt.zero_grad(set_to_none=True)
        kls = []
        model.train()
        for i in range(0, len(picked), a.micro):
            s = slice(i, i + a.micro)
            row_of = keep[s].nonzero()[:, 0]  # to which answer a token belongs
            with torch.no_grad(), use(model, "ref"):
                rl = logprobs(model, dev, y[s], att[s], keep[s], a.temp)
            new = logprobs(model, dev, y[s], att[s], keep[s], a.temp)
            ratio = (new - new.detach()).exp()  # one update per batch: the answers come from the current policy
            d = rl - new
            kl = d.exp() - d - 1
            g = adv[s][row_of]
            obj = torch.min(ratio * g, ratio.clamp(1 - a.clip, 1 + a.clip) * g) - a.beta * kl
            per = torch.zeros(len(y[s]), device=dev).index_add(0, row_of, obj) / keep[s].sum(1)
            (-per.sum() / len(picked)).backward()
            kls.append(kl.mean().item())
        torch.nn.utils.clip_grad_norm_(trained(model), 1.0)
        opt.step()
        sec = (time.time() - t0) / (step - first)
        row = {"step": step, "of": a.steps, "sampledReward": round(R.mean().item(), 4), "sampledBuildable": round(sum(q["gate"] for q in m) / len(m), 4), "differentRewards": int((R.std(1) > 1e-4).sum()), "kl": round(sum(kls) / len(kls), 5), "answerTokens": round(keep.sum().item() / len(picked)), "secPerStep": round(sec, 1), "hoursLeft": round(sec * (a.steps - step) / 3600, 2), "peakGiB": peak_gb(), "freeGiB": available_gb() and round(available_gb(), 1)}
        stop = "the file STOP" if (out / "STOP").exists() else f"less than {a.stop_gb} GiB free on the machine" if memory_low(a.stop_gb) else None
        if not a.pilot and (step % a.every == 0 or step == a.steps):
            row = judged(row)
            keep_state()
        elif stop and not a.pilot:
            keep_state()
        write(row)
        if stop and step < end:
            print(f"STOPPED at step {step}: {stop}. Start the same command again to go on.", flush=True)
            judge.close()
            raise SystemExit(3)
    judge.close()
    if a.pilot:
        est = {"secPerStep": round(sec, 1), "steps": a.steps, "hours": round((sec * a.steps + checks * (1 + a.steps / a.every)) / 3600, 2), "peakGiB": peak_gb()}
        (out / "pilot.json").write_text(json.dumps(est, indent=2), encoding="utf-8")
        print("PILOT " + json.dumps(est), flush=True)
        return
    state.unlink(missing_ok=True)
    print(f"DONE. Best val reward {best}. Adapter in {out}", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    ap.add_argument("--sft-adapter", required=True, help="LoRA of stage 1")
    ap.add_argument("--out", default=str(OUT / "grpo-qwen"))
    ap.add_argument("--steps", type=int, default=200)
    ap.add_argument("--tasks", type=int, default=4, help="prompts per step")
    ap.add_argument("--group", type=int, default=4, help="answers per prompt (the paper's G)")
    ap.add_argument("--micro", type=int, default=2, help="answers per backward pass, bounds the memory")
    ap.add_argument("--lr", type=float, default=5e-6)
    ap.add_argument("--temp", type=float, default=0.9)
    ap.add_argument("--clip", type=float, default=0.2)
    ap.add_argument("--beta", type=float, default=0.04)
    ap.add_argument("--max-new", type=int, default=900)
    ap.add_argument("--val", type=int, default=64, help="val roofs per check")
    ap.add_argument("--every", type=int, default=25)
    ap.add_argument("--pilot", type=int, default=0, help="measure time and memory with this many steps, then stop")
    ap.add_argument("--cap-gb", type=float, default=0)
    ap.add_argument("--need-gb", type=float, default=0)
    ap.add_argument("--stop-gb", type=float, default=0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seed", type=int, default=7)
    main(ap.parse_args())
