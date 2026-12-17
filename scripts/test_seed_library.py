#!/usr/bin/env python3
"""Regression tests for curated distractors and the checked-in quiz corpus."""
from __future__ import annotations

from collections import Counter
import json
import runpy
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GENERATOR = runpy.run_path(str(ROOT / "scripts" / "build_seed_library.py"))
ROUNDS = GENERATOR["ROUNDS"]
DISTRACTORS = GENERATOR["DISTRACTORS"]
BUILD_QUESTION = GENERATOR["build_question"]
VALIDATE_OUTPUT = GENERATOR["validate_output"]
CORPUS_PATH = ROOT / "scripts" / "seed" / "quizzes.json"


class SeedLibraryTest(unittest.TestCase):
    def test_every_question_has_three_curated_incorrect_distractors(self) -> None:
        round_titles = {round_data["title"] for round_data in ROUNDS}
        self.assertEqual(set(DISTRACTORS), round_titles)
        for round_data in ROUNDS:
            title = round_data["title"]
            self.assertEqual(len(round_data["questions"]), 15, title)
            self.assertEqual(len(DISTRACTORS[title]), 15, title)
            for index, (_, correct, _) in enumerate(round_data["questions"]):
                choices = DISTRACTORS[title][index]
                self.assertEqual(len(choices), 3, f"{title} question {index + 1}")
                folded = [choice.casefold() for choice in choices]
                self.assertEqual(len(set(folded)), 3, f"duplicate distractor in {title} question {index + 1}")
                self.assertNotIn(correct.casefold(), folded, f"correct answer reused as a distractor in {title} question {index + 1}")

    def test_all_900_prompts_are_unique_case_insensitively(self) -> None:
        quizzes = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
        prompts = [question["prompt"].strip().casefold() for quiz in quizzes for question in quiz["questions"]]
        self.assertEqual(len(prompts), 900)
        self.assertEqual(len(set(prompts)), 900)

    def test_correct_answer_positions_are_balanced_without_long_runs(self) -> None:
        quizzes = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
        for quiz in quizzes:
            positions = [question["answer"] for question in quiz["questions"]]
            self.assertEqual(sorted(Counter(positions).values()), [3, 4, 4, 4], quiz["title"])
            for index in range(2, len(positions)):
                three_in_a_row = positions[index] == positions[index - 1] == positions[index - 2]
                self.assertFalse(three_in_a_row, f"three consecutive answers share a position in {quiz['title']}")

    def test_checked_in_json_matches_all_source_questions_and_choice_sets(self) -> None:
        generated = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
        self.assertEqual(len(generated), 60)
        expected: list[dict] = []
        for round_index, round_data in enumerate(ROUNDS):
            expected.append(
                {
                    "title": round_data["title"],
                    "description": round_data["description"],
                    "category": round_data["category"],
                    "difficulty": round_data["difficulty"],
                    "background": round_data["background"],
                    "questions": [
                        BUILD_QUESTION(round_index, question_index, round_data, row)
                        for question_index, row in enumerate(round_data["questions"])
                    ],
                }
            )
        VALIDATE_OUTPUT(expected)
        self.assertEqual(generated, expected, "Run python3 scripts/build_seed_library.py after editing seed content or distractors.")
        self.assertEqual(sum(len(quiz["questions"]) for quiz in generated), 900)


if __name__ == "__main__":
    unittest.main(verbosity=2)
