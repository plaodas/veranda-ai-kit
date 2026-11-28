from dataclasses import replace
import unittest

import torch

from veranda_kit.core import GenerationConfig, Windows, evaluate, generate
from veranda_kit.model import ModelConfig, SeedModel
from veranda_kit.vocabulary import UNK, Vocabulary


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        torch.set_num_threads(3)

    def test_seed_initialization_and_parameter_count(self):
        config = ModelConfig(vocab_size=1890)
        torch.manual_seed(42)
        first = SeedModel(config)
        torch.manual_seed(42)
        second = SeedModel(config)
        torch.manual_seed(43)
        different = SeedModel(config)
        for left, right in zip(first.parameters(), second.parameters()):
            self.assertTrue(torch.equal(left, right))
        self.assertFalse(torch.equal(first.tokens.weight, different.tokens.weight))
        self.assertEqual(sum(p.numel() for p in first.parameters()), 97600)

    def test_attention_is_causal(self):
        model = SeedModel(ModelConfig(vocab_size=8))
        inputs = torch.tensor([[0, 2, 3, 4], [0, 2, 3, 5]])
        logits = model(inputs)
        torch.testing.assert_close(logits[0, :-1], logits[1, :-1])

    def test_validation_loss_counts_only_known_targets_in_primary_metric(self):
        model = SeedModel(ModelConfig(vocab_size=3, context=2))
        vocab = Vocabulary.from_text("甲")
        windows = Windows("甲乙甲", [0, 3], vocab, context=2)
        metrics = evaluate(model, windows, [0], batch_size=1)
        self.assertEqual(metrics["target_count"], 2)
        self.assertEqual(metrics["known_target_count"], 1)
        self.assertEqual(metrics["unk_rate"], 0.5)
        logits = model(torch.tensor([[2, UNK]]))
        self.assertAlmostEqual(metrics["loss_known"], -logits[0, 1].log_softmax(dim=-1)[2].item())

    def test_generation_repeats_for_all_three_seeds(self):
        vocab = Vocabulary.from_text("民藝甲乙丙")
        model = SeedModel(ModelConfig(vocab_size=len(vocab)))
        config = replace(GenerationConfig(), new_characters=5)
        state = torch.get_rng_state()
        first = generate(model, vocab, config, ("", "民藝"))
        self.assertEqual(first, generate(model, vocab, config, ("", "民藝")))
        self.assertTrue(torch.equal(state, torch.get_rng_state()))
        self.assertEqual([sample["seed"] for sample in first], [2026, 2027, 2028] * 2)
        for sample in first:
            self.assertEqual(len(sample["continuation"]), 5)
            self.assertEqual(sample["continuation"], vocab.decode(sample["generated_ids"]))
