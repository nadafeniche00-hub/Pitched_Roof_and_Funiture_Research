"""Fine-tune a Qwen model with LoRA (SFT on sft.jsonl) for pitchWise: attic floor plans, or with --creative eaves storage and mezzanines.

Strictly obeys the task split of server/training/out/:
  - train (2,409 tasks) -> gradient updates
  - val     (289 tasks) -> validation loss / checkpoint selection
  - test    (267 tasks) -> NEVER read here (scored by the engine via server/training/eval_llm_test.mjs)

Shared-GX10 safety:
  - LoRA from lora.py (no peft, nothing to install), gradient checkpointing, small micro-batches.
  - --cap-gb: this process can never take more GPU memory. --need-gb: does not start when less is free. --stop-gb: saves and stops when the machine runs short.
  - --pilot 10: ten steps, then the measured time and memory of the full run. Nothing is trained for use.
  - Check available memory on the GX10 first and coordinate with the team before running full training.

Dry-run (verifies dataset splits, formats, and length stats with zero GPU or model download):
    python server/training/finetune_qwen_lora.py --dry-run

Run SFT on the GX10:
    python server/training/finetune_qwen_lora.py --model Qwen/Qwen2.5-7B-Instruct --out /workspace/pitchWise/lora-qwen --epochs 3

Creative space (eaves storage and mezzanines with Neufert dimensions, data from generate_creative.mjs), stage 1; stage 2 is grpo_qwen_creative.py:
    python server/training/finetune_qwen_lora.py --creative --dry-run
    python server/training/finetune_qwen_lora.py --creative --model Qwen/Qwen2.5-7B-Instruct --out /workspace/pitchWise/lora-creative --lora-r 64 --lr 1e-4 --epochs 2
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent / "out"
SFT_PATH = OUT_DIR / "sft.jsonl"
PAIRS_PATH = OUT_DIR / "pairs.jsonl"
SYSTEM_PROMPT = "You are the planning assistant of an attic design tool. Answer with JSON only, no text around it. Numbers are metres."


def load_sft(path: Path) -> tuple[list[dict], list[dict], int]:
    train, val, test_skipped = [], [], 0
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            row = json.loads(line)
            if row["set"] == "test":
                test_skipped += 1
                continue
            item = {
                "task": row["task"],
                "score": row["score"],
                "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *row["messages"]],
            }
            if row["set"] == "train":
                train.append(item)
            elif row["set"] == "val":
                val.append(item)
    return train, val, test_skipped


def load_pairs(path: Path) -> tuple[list[dict], list[dict], int]:
    train, val, test_skipped = [], [], 0
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            row = json.loads(line)
            if row["set"] == "test":
                test_skipped += 1
                continue
            item = {"task": row["task"], "prompt": row["prompt"], "chosen": row["chosen"], "rejected": row["rejected"]}
            if row["set"] == "train":
                train.append(item)
            elif row["set"] == "val":
                val.append(item)
    return train, val, test_skipped


def dry_run(args: argparse.Namespace) -> None:
    tr, va, te = load_sft(args.sft_path)
    ptr, pva, pte = load_pairs(args.pairs_path)
    tr_tasks = {x["task"] for x in tr}
    va_tasks = {x["task"] for x in va}
    assert tr_tasks.isdisjoint(va_tasks), "train and val task overlap!"
    user_chars = [len(x["messages"][1]["content"]) for x in tr]
    asst_chars = [len(x["messages"][2]["content"]) for x in tr]
    summary = {
        "dryRun": True,
        "sft": {"train": len(tr), "val": len(va), "testHeldOut": te, "meanUserChars": round(sum(user_chars) / len(user_chars), 1), "maxAsstChars": max(asst_chars), "longestRowChars": max(u + a for u, a in zip(user_chars, asst_chars)), "maxLenTokens": args.max_len},
        "pairs": {"train": len(ptr), "val": len(pva), "testHeldOut": pte},
        "leakCheck": "PASS (train/val disjoint, test excluded)",
    }
    print(json.dumps(summary, indent=2))


def run_sft(args: argparse.Namespace) -> None:
    """Own training loop on lora.py: no extra packages, only the adapter is saved, it can be stopped (file STOP in --out, or low memory) and goes on where it was."""
    import math
    import random
    import time

    import torch

    from lora import add_lora, answer_logits, autocast, available_gb, cap_memory, load_model, lora_layers, memory_low, need_memory, peak_gb, save_adapter, trained

    dev, out = "cuda" if torch.cuda.is_available() else "cpu", Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "STOP").unlink(missing_ok=True)
    need_memory(args.need_gb)
    cap_memory(args.cap_gb)
    torch.manual_seed(args.seed)
    tr, va, te = load_sft(args.sft_path)
    random.Random(args.seed).shuffle(va)
    va = va[: args.val]
    print(f"Loaded SFT split: train={len(tr)}, val={len(va)} used, held-out test={te} (excluded)", flush=True)
    model, tok = load_model(args.model, dev)
    add_lora(model, args.lora_r, 2 * args.lora_r, args.dropout)
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    print(f"{sum(p.numel() for p in trained(model)) / 1e6:.1f} M trained of {sum(p.numel() for p in model.parameters()) / 1e6:.0f} M parameters", flush=True)

    def encode(row: dict) -> tuple[list[int], int]:
        q = tok(tok.apply_chat_template(row["messages"][:-1], tokenize=False, add_generation_prompt=True), add_special_tokens=False)["input_ids"]
        return q + tok(row["messages"][-1]["content"], add_special_tokens=False)["input_ids"] + [tok.eos_token_id], len(q)

    train, val = [encode(r) for r in tr], [encode(r) for r in va]
    longest = max(len(i) for i, _ in train + val)
    print(f"longest row {longest} tokens, mean {sum(len(i) for i, _ in train) / len(train):.0f}", flush=True)
    if longest > args.max_len:
        raise SystemExit(f"the longest row has {longest} tokens, --max-len is {args.max_len}: its answer would be cut off. Raise --max-len.")

    def losses(rows: list[tuple[list[int], int]]) -> tuple[torch.Tensor, int]:
        """Summed loss over the answer tokens, and how many there are. The question is read, not learned."""
        L = max(len(i) for i, _ in rows)
        ids = torch.tensor([i + [tok.pad_token_id] * (L - len(i)) for i, _ in rows], device=dev)
        att = torch.tensor([[1] * len(i) + [0] * (L - len(i)) for i, _ in rows], device=dev)
        keep = torch.tensor([[q <= k < len(i) for k in range(L)] for i, q in rows], device=dev)
        with autocast(dev):
            lg = answer_logits(model, ids, att, keep)
        return torch.nn.functional.cross_entropy(lg.float(), ids[keep], reduction="sum"), int(keep.sum())

    def val_loss() -> float:
        model.eval()
        with torch.no_grad():
            q = [losses(val[i : i + args.batch_size]) for i in range(0, len(val), args.batch_size)]
        model.train()
        return sum(a.item() for a, _ in q) / sum(b for _, b in q)

    group = args.batch_size * args.grad_accum
    per_epoch = math.ceil(len(train) / group)
    total = args.max_steps if args.max_steps > 0 else per_epoch * args.epochs
    opt = torch.optim.AdamW(trained(model), lr=args.lr, weight_decay=0.0)
    warm = max(1, round(0.05 * total))
    lr_at = lambda s: args.lr * (min(1.0, (s + 1) / warm) if s < warm else 0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * (s - warm) / max(1, total - warm))))
    step, best, state = 0, float("inf"), out / "resume.pt"
    settings = {k: str(v) for k, v in vars(args).items() if k in ("model", "lora_r", "lr", "epochs", "max_steps", "batch_size", "grad_accum", "seed", "sft_path")}

    def keep_state() -> None:
        torch.save({"step": step, "best": best, "settings": settings, "opt": opt.state_dict(), "lora": {n: (m.A.detach().cpu(), m.B.detach().cpu()) for n, m in lora_layers(model).items()}}, out / "resume.part")
        (out / "resume.part").replace(state)

    if state.exists() and not args.pilot:
        k = torch.load(state, map_location="cpu", weights_only=True)
        if k["settings"] != settings:
            raise SystemExit(f"{state} comes from other settings. Delete it to start again, or use another --out.")
        with torch.no_grad():
            for n, m in lora_layers(model).items():
                m.A.copy_(k["lora"][n][0])
                m.B.copy_(k["lora"][n][1])
        opt.load_state_dict(k["opt"])
        step, best = k["step"], k["best"]
        print(f"going on after step {step} of {total}", flush=True)

    end, t0, first, tokens = min(total, step + args.pilot) if args.pilot else total, time.time(), step, 0
    log = open(out / ("pilot_log.jsonl" if args.pilot else "sft_log.jsonl"), "a", encoding="utf-8")
    model.train()
    while step < end:
        epoch, at = divmod(step, per_epoch)
        order = list(range(len(train)))
        random.Random(args.seed * 1000 + epoch).shuffle(order)  # the same order after a restart
        rows = sorted((train[i] for i in order[at * group : (at + 1) * group]), key=lambda r: len(r[0]))  # similar lengths together: less padding
        n = sum(len(i) - q for i, q in rows)
        for g in opt.param_groups:
            g["lr"] = lr_at(step)
        opt.zero_grad(set_to_none=True)
        tot = 0.0
        for i in range(0, len(rows), args.batch_size):
            s, _ = losses(rows[i : i + args.batch_size])
            (s / n).backward()
            tot += s.item()
        torch.nn.utils.clip_grad_norm_(trained(model), 1.0)
        opt.step()
        step += 1
        tokens += sum(len(i) for i, _ in rows)
        sec = (time.time() - t0) / (step - first)
        row = {"step": step, "of": total, "loss": round(tot / n, 4), "lr": float(f"{lr_at(step - 1):.3g}"), "secPerStep": round(sec, 1), "hoursLeft": round(sec * (total - step) / 3600, 2), "peakGiB": peak_gb(), "freeGiB": available_gb() and round(available_gb(), 1)}
        stop = "the file STOP" if (out / "STOP").exists() else f"less than {args.stop_gb} GiB free on the machine" if memory_low(args.stop_gb) else None
        if not args.pilot and (step % args.every == 0 or step == total):
            row["valLoss"] = round(val_loss(), 4)
            if row["valLoss"] < best:
                best = row["valLoss"]
                save_adapter(model, out, args.model, {**row, "settings": settings})
            keep_state()
        elif stop and not args.pilot:
            keep_state()
        print(json.dumps(row), flush=True)
        log.write(json.dumps(row) + "\n")
        log.flush()
        if stop and step < end:
            print(f"STOPPED at step {step}: {stop}. Start the same command again to go on.", flush=True)
            raise SystemExit(3)
    if args.pilot:
        t = time.time()
        val_loss()
        checks = (time.time() - t) * math.ceil(total / args.every)
        est = {"secPerStep": round(sec, 1), "steps": total, "hours": round((sec * total + checks) / 3600, 2), "peakGiB": peak_gb(), "tokensPerSecond": round(tokens / (time.time() - t0 - (time.time() - t)))}
        (out / "pilot.json").write_text(json.dumps(est, indent=2), encoding="utf-8")
        print("PILOT " + json.dumps(est), flush=True)
        return
    state.unlink(missing_ok=True)
    print(f"DONE. Best val loss {best}. Adapter in {out}", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="LoRA SFT fine-tuning for pitchWise on sft.jsonl (train/val only)")
    ap.add_argument("--dry-run", action="store_true", help="Verify split integrity and token stats without GPU/model")
    ap.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    ap.add_argument("--out", default="server/training/out/lora-qwen")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--max-steps", type=int, default=-1)
    ap.add_argument("--batch-size", type=int, default=2)
    ap.add_argument("--grad-accum", type=int, default=8)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--lora-r", type=int, default=16)
    ap.add_argument("--max-len", type=int, default=None, help="tokens per row: 1024 for plans, 3072 for --creative")
    ap.add_argument("--dropout", type=float, default=0.1, help="the RLVR paper's value")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--val", type=int, default=160, help="val rows for the loss that picks the best step")
    ap.add_argument("--every", type=int, default=50, help="steps between val checks and saved states")
    ap.add_argument("--pilot", type=int, default=0, help="measure time and memory with this many steps, then stop")
    ap.add_argument("--cap-gb", type=float, default=0, help="most GPU memory this process may take, 0: no limit")
    ap.add_argument("--need-gb", type=float, default=0, help="free memory needed to start")
    ap.add_argument("--stop-gb", type=float, default=0, help="save and stop when less is free on the machine")
    ap.add_argument("--creative", action="store_true", help="train on out/creative/ (eaves storage and mezzanines, Neufert) instead of floor plans")
    ap.add_argument("--sft-path", type=Path, default=None)
    ap.add_argument("--pairs-path", type=Path, default=None)
    ns = ap.parse_args()
    folder = OUT_DIR / "creative" if ns.creative else OUT_DIR
    ns.sft_path, ns.pairs_path, ns.max_len = ns.sft_path or folder / "sft.jsonl", ns.pairs_path or folder / "pairs.jsonl", ns.max_len or (3072 if ns.creative else 1024)
    if ns.dry_run:
        dry_run(ns)
    else:
        run_sft(ns)
