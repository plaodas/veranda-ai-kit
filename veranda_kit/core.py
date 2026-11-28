"""Portable learning primitives extracted from Veranda AI Phase 0A."""

from dataclasses import dataclass

import torch
from torch.nn import functional as F

from .vocabulary import BOS, UNK


@dataclass(frozen=True)
class TrainingConfig:
    max_steps: int = 50
    max_seconds: float = 120
    observe_every: int = 10
    threads: int = 3
    batch_size: int = 8
    evaluation_windows: int = 64
    seed: int = 42
    learning_rate: float = 3e-4
    betas: tuple = (0.9, 0.95)
    epsilon: float = 1e-8
    weight_decay: float = 0.01
    clip_norm: float = 1.0


@dataclass(frozen=True)
class GenerationConfig:
    prompt: str = "民藝"
    seeds: tuple = (2026, 2027, 2028)
    temperature: float = 0.8
    top_k: int = 20
    new_characters: int = 120


class Windows:
    def __init__(self, text, offsets, vocabulary, context):
        if not offsets or offsets[0] != 0 or offsets[-1] != len(text):
            raise ValueError("Section offsets must cover this split exactly")
        if any(left >= right for left, right in zip(offsets, offsets[1:])):
            raise ValueError("Section offsets must be increasing")
        self.tokens = vocabulary.encode(text)
        self.context = context
        self.starts = [
            start
            for left, right in zip(offsets, offsets[1:])
            for start in range(left, right - context)
        ]
        self.paragraphs = []
        for left, right in zip(offsets, offsets[1:]):
            start = left
            for line in text[left:right].splitlines(keepends=True):
                if line.strip() and start + context <= right:
                    self.paragraphs.append(start)
                start += len(line)
        if not self.starts:
            raise ValueError("No complete next-character windows for this split")

    def window(self, start, bos=False):
        end = start + self.context + (not bos)
        tokens = self.tokens[start:end]
        return [BOS, *tokens] if bos else tokens

    def training_batch(self, rng, size):
        if not self.paragraphs:
            raise ValueError("No paragraph has enough following text for a BOS window")
        rows = [self.window(rng.choice(self.paragraphs), bos=True)]
        rows.extend(self.window(rng.choice(self.starts)) for _ in range(size - 1))
        return torch.tensor(rows, dtype=torch.long)

    def evaluation_starts(self, limit):
        size = min(limit, len(self.starts))
        if size == 1:
            return [self.starts[0]]
        last = len(self.starts) - 1
        return [self.starts[index * last // (size - 1)] for index in range(size)]


@torch.inference_mode()
def evaluate(model, windows, starts, batch_size):
    model.eval()
    all_loss = known_loss = known_count = total = 0
    for offset in range(0, len(starts), batch_size):
        rows = torch.tensor([windows.window(start) for start in starts[offset:offset + batch_size]])
        logits = model(rows[:, :-1])
        targets = rows[:, 1:].reshape(-1)
        losses = F.cross_entropy(logits.flatten(0, 1), targets, reduction="none")
        known = targets != UNK
        all_loss += losses.sum().item()
        known_loss += losses[known].sum().item()
        known_count += known.sum().item()
        total += targets.numel()
    return {
        "loss_all": all_loss / total,
        "loss_known": known_loss / known_count if known_count else None,
        "unk_rate": (total - known_count) / total,
        "target_count": total,
        "known_target_count": known_count,
    }


@torch.inference_mode()
def generate(model, vocabulary, config, prompts):
    model.eval()
    results = []
    k = min(config.top_k, len(vocabulary.characters))
    for prompt in prompts:
        prompt_ids = [BOS, *vocabulary.encode(prompt)]
        for seed in config.seeds:
            rng = torch.Generator(device="cpu").manual_seed(seed)
            ids = prompt_ids.copy()
            for _ in range(config.new_characters):
                tokens = torch.tensor([ids[-model.config.context:]])
                scores = model(tokens)[0, -1, 2:] / config.temperature
                values, indices = scores.topk(k)
                choice = torch.multinomial(values.softmax(dim=-1), 1, generator=rng).item()
                ids.append(indices[choice].item() + 2)
            continuation = ids[len(prompt_ids):]
            results.append({
                "prompt": prompt, "prompt_ids": prompt_ids, "seed": seed,
                "temperature": config.temperature, "top_k": k,
                "continuation": vocabulary.decode(continuation), "generated_ids": continuation,
            })
    return results
