"""LoRA and the safety of a shared machine, for the Qwen training (finetune_qwen_lora.py, grpo_qwen_creative.py, qwen_creative_eval.py).

Written here instead of installing `peft`: nothing is added to the team's lab, and every line is tested on a toy model. The adapter is saved in the file format of `peft`
(adapter_config.json, adapter_model.safetensors), so other tools can read it.

The GX10 has ONE memory for the GPU, the CPU and the team's language model. Three things protect the others:
  cap_memory     this process may not take more than a fixed share of the GPU memory: it fails, not the team's model
  need_memory    do not start when too little is free
  memory_low     asked during training: save and stop when the machine runs short
"""
from __future__ import annotations

import contextlib
import json
import math
from pathlib import Path

import torch
import torch.nn as nn

TARGETS = ("q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj")


# ---------------------------------------------------------------- memory of the shared machine
def available_gb() -> float | None:
    """Memory that can be taken without pushing anything out (GiB). None where the system does not say (not Linux)."""
    try:
        for line in open("/proc/meminfo", encoding="ascii"):
            if line.startswith("MemAvailable"):
                return int(line.split()[1]) / 2**20
    except OSError:
        pass
    return None


def need_memory(gb: float) -> None:
    free = available_gb()
    if free is not None and free < gb:
        raise SystemExit(f"Only {free:.0f} GiB of memory are free, this step needs {gb:.0f}. The team's model shares this memory: try again later or ask the team. Nothing was started.")


def memory_low(gb: float) -> bool:
    free = available_gb()
    return free is not None and free < gb


def cap_memory(gb: float) -> None:
    if torch.cuda.is_available() and gb > 0:
        total = torch.cuda.get_device_properties(0).total_memory / 2**30
        torch.cuda.set_per_process_memory_fraction(min(1.0, gb / total))
        print(f"GPU memory of this process: at most {min(gb, total):.0f} of {total:.0f} GiB", flush=True)


def peak_gb() -> float:
    return round(torch.cuda.max_memory_allocated() / 2**30, 2) if torch.cuda.is_available() else 0.0


# ---------------------------------------------------------------- LoRA
class LoRALinear(nn.Module):
    """A frozen linear layer plus a small trained correction B A x. `state`: 'on', 'off' (the model as downloaded) or 'ref' (the frozen copy that stage 2 measures its distance to)."""

    def __init__(self, base: nn.Linear, r: int, alpha: int, dropout: float):
        super().__init__()
        self.base, self.scale, self.drop, self.state = base, alpha / r, nn.Dropout(dropout), "on"
        where = dict(device=base.weight.device, dtype=torch.float32)
        self.A, self.B = nn.Parameter(torch.empty(r, base.in_features, **where)), nn.Parameter(torch.zeros(base.out_features, r, **where))
        nn.init.kaiming_uniform_(self.A, a=math.sqrt(5))
        self.ref = None

    def forward(self, x):
        y = self.base(x)
        if self.state == "off":
            return y
        a, b = self.ref if self.state == "ref" else (self.A, self.B)
        d = nn.functional.linear(nn.functional.linear(self.drop(x).to(a.dtype), a), b)
        return y + (d * self.scale).to(y.dtype)


def lora_layers(model: nn.Module) -> dict[str, LoRALinear]:
    return {n: m for n, m in model.named_modules() if isinstance(m, LoRALinear)}


def add_lora(model: nn.Module, r: int = 64, alpha: int | None = None, dropout: float = 0.1) -> nn.Module:
    """Freeze the model and give every attention and feed-forward layer its correction. The output layer stays as it is."""
    model.requires_grad_(False)
    model.lora = {"r": r, "alpha": alpha or 2 * r, "dropout": dropout}
    for name, m in list(model.named_modules()):
        if isinstance(m, nn.Linear) and name.rsplit(".", 1)[-1] in TARGETS:
            parent = model.get_submodule(name.rsplit(".", 1)[0])
            setattr(parent, name.rsplit(".", 1)[-1], LoRALinear(m, r, alpha or 2 * r, dropout))
    if not lora_layers(model):
        raise ValueError("no layer found for LoRA: is this a Qwen or Llama type model?")
    return model


def trained(model: nn.Module) -> list[nn.Parameter]:
    return [p for p in model.parameters() if p.requires_grad]


@contextlib.contextmanager
def use(model: nn.Module, state: str):
    layers = lora_layers(model).values()
    before = [m.state for m in layers]
    for m in layers:
        m.state = state
    try:
        yield model
    finally:
        for m, s in zip(layers, before):
            m.state = s


def freeze_reference(model: nn.Module) -> None:
    for m in lora_layers(model).values():
        m.ref = (m.A.detach().clone(), m.B.detach().clone())


def save_adapter(model: nn.Module, folder: Path | str, base: str, info: dict | None = None) -> None:
    from safetensors.torch import save_file

    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    w = {}
    for n, m in lora_layers(model).items():
        w[f"base_model.model.{n}.lora_A.weight"], w[f"base_model.model.{n}.lora_B.weight"] = m.A.detach().cpu().contiguous(), m.B.detach().cpu().contiguous()
    save_file(w, folder / "adapter_model.safetensors.part")
    (folder / "adapter_model.safetensors.part").replace(folder / "adapter_model.safetensors")  # a stop in the middle of saving leaves the old file whole
    c = model.lora
    (folder / "adapter_config.json").write_text(json.dumps({"peft_type": "LORA", "task_type": "CAUSAL_LM", "base_model_name_or_path": base, "r": c["r"], "lora_alpha": c["alpha"], "lora_dropout": c["dropout"], "target_modules": list(TARGETS), "bias": "none", "fan_in_fan_out": False, "inference_mode": True}, indent=2), encoding="utf-8")
    if info is not None:
        (folder / "training.json").write_text(json.dumps(info, indent=2), encoding="utf-8")


def load_adapter(model: nn.Module, folder: Path | str) -> nn.Module:
    """Put a saved adapter on a model (adds the layers when the model has none)."""
    from safetensors.torch import load_file

    folder = Path(folder)
    c = json.loads((folder / "adapter_config.json").read_text(encoding="utf-8"))
    if not lora_layers(model):
        add_lora(model, c["r"], c["lora_alpha"], c["lora_dropout"])
    w = load_file(folder / "adapter_model.safetensors")
    layers = lora_layers(model)
    if len(w) != 2 * len(layers):
        raise ValueError(f"the adapter has {len(w)} tables, the model needs {2 * len(layers)}: another model?")
    with torch.no_grad():
        for n, m in layers.items():
            m.A.copy_(w[f"base_model.model.{n}.lora_A.weight"])
            m.B.copy_(w[f"base_model.model.{n}.lora_B.weight"])
    return model


# ---------------------------------------------------------------- the language model
def load_model(path: str, dev: str):
    """Model and tokenizer, straight onto the GPU in 16 bit: loading to the CPU first would need the memory twice. Runs no code from the download (trust_remote_code stays off)."""
    from transformers import AutoModelForCausalLM, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(path)
    tok.pad_token = tok.pad_token or tok.eos_token
    model = AutoModelForCausalLM.from_pretrained(path, dtype=torch.bfloat16, device_map={"": 0} if dev == "cuda" else None)
    return model, tok


def autocast(dev: str):
    # without its cache: it keeps a 16 bit copy of every trained weight while the block is open, and a change of the weight would not be seen
    return torch.autocast(dev, torch.bfloat16, cache_enabled=False)


def answer_logits(model, ids: torch.Tensor, att: torch.Tensor, keep: torch.Tensor) -> torch.Tensor:
    """Logits that predict the tokens marked in `keep` (batch x length), one row each. Only these: 152,000 words times every token of the prompt would need gigabytes."""
    pos = (att.cumsum(1) - 1).clamp(min=0)
    h = model.model(input_ids=ids, attention_mask=att, position_ids=pos, use_cache=False).last_hidden_state
    return model.lm_head(h[:, :-1][keep[:, 1:]]).float()


def toy_model(folder: Path | str) -> str:
    """A random two-layer Qwen2 with a byte tokenizer, saved like a download: every step of the training can be tried in a minute, on any computer."""
    from tokenizers import Tokenizer, decoders, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast, Qwen2Config, Qwen2ForCausalLM

    torch.manual_seed(1)
    vocab = {c: i for i, c in enumerate(["<pad>", "<eos>", *sorted(pre_tokenizers.ByteLevel.alphabet())])}
    t = Tokenizer(models.BPE(vocab=vocab, merges=[]))
    t.pre_tokenizer, t.decoder = pre_tokenizers.ByteLevel(add_prefix_space=False), decoders.ByteLevel()
    tok = PreTrainedTokenizerFast(tokenizer_object=t, pad_token="<pad>", eos_token="<eos>")
    tok.chat_template = "{% for m in messages %}{{ m['role'] }}: {{ m['content'] }}\n{% endfor %}assistant: "
    cfg = Qwen2Config(vocab_size=len(vocab), hidden_size=64, intermediate_size=128, num_hidden_layers=2, num_attention_heads=4, num_key_value_heads=2, max_position_embeddings=16384, initializer_range=0.2, pad_token_id=0, eos_token_id=1, bos_token_id=None)
    Qwen2ForCausalLM(cfg).save_pretrained(folder)
    tok.save_pretrained(folder)
    return str(folder)
