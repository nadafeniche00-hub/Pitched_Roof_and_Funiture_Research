"""Fine-tune a Qwen model with LoRA (SFT on sft.jsonl, optional DPO on pairs.jsonl) for pitchWise attic plan generation.

Strictly obeys the task split of server/training/out/:
  - train (2,409 tasks) -> gradient updates
  - val     (289 tasks) -> validation loss / checkpoint selection
  - test    (267 tasks) -> NEVER read here (scored by the engine via server/training/eval_llm_test.mjs)

Shared-GX10 safety:
  - Uses LoRA (r=16, alpha=32) + gradient checkpointing + micro-batch 1 so GPU memory stays bounded.
  - Check available memory on the GX10 first and coordinate with the team before running full training.

Dry-run (verifies dataset splits, formats, and length stats with zero GPU or model download):
    python server/training/finetune_qwen_lora.py --dry-run

Run SFT on the GX10:
    python server/training/finetune_qwen_lora.py --model Qwen/Qwen2.5-7B-Instruct --out /workspace/pitchWise/lora-qwen --epochs 3
"""
from __future__ import annotations

import argparse
import json
import os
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


def dry_run() -> None:
    tr, va, te = load_sft(SFT_PATH)
    ptr, pva, pte = load_pairs(PAIRS_PATH)
    tr_tasks = {x["task"] for x in tr}
    va_tasks = {x["task"] for x in va}
    assert tr_tasks.isdisjoint(va_tasks), "train and val task overlap!"
    user_chars = [len(x["messages"][1]["content"]) for x in tr]
    asst_chars = [len(x["messages"][2]["content"]) for x in tr]
    summary = {
        "dryRun": True,
        "sft": {"train": len(tr), "val": len(va), "testHeldOut": te, "meanUserChars": round(sum(user_chars) / len(user_chars), 1), "maxAsstChars": max(asst_chars)},
        "pairs": {"train": len(ptr), "val": len(pva), "testHeldOut": pte},
        "leakCheck": "PASS (train/val disjoint, test excluded)",
    }
    print(json.dumps(summary, indent=2))


def run_sft(args: argparse.Namespace) -> None:
    import torch
    from datasets import Dataset
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForCausalLM, AutoTokenizer, TrainingArguments, Trainer

    tr, va, te = load_sft(SFT_PATH)
    print(f"Loaded SFT split: train={len(tr)}, val={len(va)}, held-out test={te} (excluded)")

    tok = AutoTokenizer.from_pretrained(args.model, trust_remote_code=True)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    def encode(row: dict) -> dict:
        prompt_text = tok.apply_chat_template(row["messages"][:-1], tokenize=False, add_generation_prompt=True)
        full_text = tok.apply_chat_template(row["messages"], tokenize=False, add_generation_prompt=False)
        prompt_ids = tok(prompt_text, add_special_tokens=False)["input_ids"]
        full = tok(full_text, truncation=True, max_length=args.max_len, add_special_tokens=False)
        labels = list(full["input_ids"])
        # Mask prompt tokens so loss is computed strictly on the assistant JSON plan output
        for i in range(min(len(prompt_ids), len(labels))):
            labels[i] = -100
        full["labels"] = labels
        return full

    ds_train = Dataset.from_list(tr).map(encode, remove_columns=["task", "score", "messages"])
    ds_val = Dataset.from_list(va).map(encode, remove_columns=["task", "score", "messages"])

    dtype = torch.bfloat16 if torch.cuda.is_available() and torch.cuda.is_bf16_supported() else torch.float16
    model = AutoModelForCausalLM.from_pretrained(args.model, torch_dtype=dtype, device_map="auto", trust_remote_code=True)
    model.gradient_checkpointing_enable()
    model.enable_input_require_grads()

    lora = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_r * 2,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(model, lora)
    model.print_trainable_parameters()

    def collate(batch: list[dict]) -> dict:
        max_l = max(len(b["input_ids"]) for b in batch)
        ids, mask, labs = [], [], []
        for b in batch:
            pad = max_l - len(b["input_ids"])
            ids.append(b["input_ids"] + [tok.pad_token_id] * pad)
            mask.append(b["attention_mask"] + [0] * pad)
            labs.append(b["labels"] + [-100] * pad)
        return {
            "input_ids": torch.tensor(ids, dtype=torch.long),
            "attention_mask": torch.tensor(mask, dtype=torch.long),
            "labels": torch.tensor(labs, dtype=torch.long),
        }

    targs = TrainingArguments(
        output_dir=args.out,
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        learning_rate=args.lr,
        warmup_ratio=0.05,
        lr_scheduler_type="cosine",
        bf16=(dtype == torch.bfloat16),
        fp16=(dtype == torch.float16),
        logging_steps=20,
        eval_strategy="epoch",
        save_strategy="epoch",
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        save_total_limit=2,
        report_to="none",
        seed=42,
    )
    trainer = Trainer(model=model, args=targs, train_dataset=ds_train, eval_dataset=ds_val, data_collator=collate)
    trainer.train()
    os.makedirs(args.out, exist_ok=True)
    model.save_pretrained(args.out)
    tok.save_pretrained(args.out)
    print(f"Saved LoRA adapter to {args.out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="LoRA SFT fine-tuning for pitchWise on sft.jsonl (train/val only)")
    ap.add_argument("--dry-run", action="store_true", help="Verify split integrity and token stats without GPU/model")
    ap.add_argument("--model", default="Qwen/Qwen2.5-7B-Instruct")
    ap.add_argument("--out", default="server/training/out/lora-qwen")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--max-steps", type=int, default=-1)
    ap.add_argument("--batch-size", type=int, default=1)
    ap.add_argument("--grad-accum", type=int, default=16)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--lora-r", type=int, default=16)
    ap.add_argument("--max-len", type=int, default=1024)
    ns = ap.parse_args()
    if ns.dry_run:
        dry_run()
    else:
        run_sft(ns)
