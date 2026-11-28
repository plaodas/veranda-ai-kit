import random
import unittest

from veranda_kit.overlap import TrainingOverlap, reference_windows


class OverlapTests(unittest.TestCase):
    def test_exact_metrics_and_duplicate_windows(self):
        scorer = TrainingOverlap("前あいうえおかきくけこ後")
        result = scorer.score("もしあいうえおかきくけなら")
        self.assertEqual(result["longest_match"], 9)
        self.assertEqual(result["matching_windows"], 2)
        self.assertEqual(result["eight_char_ratio"], 2 / 6)
        self.assertEqual(scorer.score("あい")["longest_match"], 2)
        self.assertIsNone(scorer.score("あい")["eight_char_ratio"])
        self.assertEqual(scorer.score("")["longest_match"], 0)
        self.assertEqual(TrainingOverlap("あ" * 9).score("あ" * 10)["matching_windows"], 3)

    def test_longest_match_against_brute_force(self):
        rng = random.Random(42)
        for _ in range(24):
            train = "".join(rng.choices("あいう", k=24))
            query = "".join(rng.choices("あいう", k=14))
            expected = max(
                len(query[start:end])
                for start in range(len(query) + 1)
                for end in range(start, len(query) + 1)
                if query[start:end] in train
            )
            self.assertEqual(TrainingOverlap(train).score(query)["longest_match"], expected)

    def test_real_text_windows_respect_section_boundaries(self):
        result = reference_windows("あいうえお甲乙丙丁戊", [0, 5, 10], width=4, count=8)
        self.assertEqual([entry["offset"] for entry in result], [0, 1, 5, 6])
