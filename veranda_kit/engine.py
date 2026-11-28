"""Adapt the original CPU training primitives to kit datasets and run storage."""

import random

import torch
from safetensors.torch import load, save
from torch.nn import functional as F

from .core import GenerationConfig, TrainingConfig, Windows, evaluate, generate
from .model import ModelConfig, SeedModel
from .overlap import TrainingOverlap
from .vocabulary import Vocabulary


def pack(model, optimizer):
    tensors = {f"model.{key}": value.detach().contiguous() for key, value in model.state_dict().items()}
    for index, param in enumerate(model.parameters()):
        for key, value in optimizer.state.get(param, {}).items():
            tensors[f"adam.{index}.{key}"] = value.detach().contiguous()
    return save(tensors)


def restore(model, optimizer, payload, include_optimizer):
    tensors = load(payload)
    prefix = "model."
    model.load_state_dict({key.removeprefix(prefix): value for key, value in tensors.items()
                           if key.startswith(prefix)})
    if include_optimizer:
        for index, param in enumerate(model.parameters()):
            prefix = f"adam.{index}."
            state = {key.removeprefix(prefix): value for key, value in tensors.items()
                     if key.startswith(prefix)}
            if state:
                optimizer.state[param] = state


def cultivate(record, restored, is_resume, *, save_point, on_progress, should_stop):
    cfg = record["config"]
    torch.set_num_threads(1)
    torch.manual_seed(cfg["initialization_seed"])
    vocabulary = Vocabulary(record["vocabulary"])
    model = SeedModel(ModelConfig(
        vocab_size=len(vocabulary), **{name: cfg[name] for name in ("context", "width", "heads", "layers")}))
    training = TrainingConfig(batch_size=cfg["batch_size"], learning_rate=cfg["learning_rate"])
    generation = GenerationConfig(prompt=cfg["prompt"], seeds=(cfg["generation_seed"],),
                                  temperature=cfg["temperature"], top_k=cfg["top_k"], new_characters=cfg["length"])
    optimizer = torch.optim.AdamW(model.parameters(), lr=training.learning_rate, betas=training.betas,
                                  eps=training.epsilon, weight_decay=training.weight_decay,
                                  foreach=False, fused=False)
    windows = {name: Windows(record[name], [0, len(record[name])], vocabulary, cfg["context"])
               for name in ("train", "validation")}
    fixed = {name: split.evaluation_starts(cfg["evaluation_windows"]) for name, split in windows.items()}
    overlap = TrainingOverlap(record["train"])
    step = restored[0] if is_resume else 0
    if restored:
        restore(model, optimizer, restored[1], is_resume)

    def checkpoint():
        metrics = {}
        for name, split in windows.items():
            result = evaluate(model, split, fixed[name], training.batch_size)
            metrics[name] = {
                "loss": result["loss_all"], "known_loss": result["loss_known"],
                "targets": result["target_count"], "unknown": result["target_count"] - result["known_target_count"],
                "starts": fixed[name],
            }
        sample = generate(model, vocabulary, generation, (generation.prompt,))[0]
        metrics["generation"] = {key: value for key, value in sample.items() if key != "continuation"}
        metrics["overlap"] = overlap.score(sample["continuation"])
        save_point(step, metrics, sample["continuation"], pack(model, optimizer))

    if not is_resume:
        checkpoint()
    last_saved = step
    for step_next in range(step + 1, cfg["steps"] + 1):
        if should_stop():
            break
        model.train()
        rng = random.Random(f"{cfg['batch_seed']}:{step_next}")
        batch = windows["train"].training_batch(rng, training.batch_size)
        optimizer.zero_grad(set_to_none=True)
        loss = F.cross_entropy(model(batch[:, :-1]).flatten(0, 1), batch[:, 1:].reshape(-1))
        if not torch.isfinite(loss):
            raise ValueError("学習値が有限でなくなりました。学習率を下げた別の実験をお試しください。")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), training.clip_norm, error_if_nonfinite=True)
        optimizer.step()
        step = step_next
        on_progress(step)
        if step % cfg["observe_every"] == 0:
            checkpoint()
            last_saved = step

    if last_saved != step:
        checkpoint()
    return step
