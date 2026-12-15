#!/usr/bin/env python3
"""Print the entire generated corpus in compact, human-reviewable batches.

Usage: python3 scripts/review_seed_library.py [--round 1..52]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

CORPUS = Path(__file__).resolve().parent / "seed" / "quizzes.json"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--round", type=int, dest="round_number", help="only show this 1-based round")
    args = parser.parse_args()
    quizzes = json.loads(CORPUS.read_text(encoding="utf-8"))
    if args.round_number is not None and not 1 <= args.round_number <= len(quizzes):
        parser.error(f"--round must be between 1 and {len(quizzes)}")

    selected = enumerate(quizzes, start=1)
    if args.round_number is not None:
        selected = ((number, quiz) for number, quiz in selected if number == args.round_number)

    for number, quiz in selected:
        print(f"\nROUND {number:02}: {quiz['title']}")
        for question_number, question in enumerate(quiz["questions"], start=1):
            choices = question["options"]
            correct = next(option["text"] for option in choices if option["id"] == question["answer"])
            distractors = [option["text"] for option in choices if option["id"] != question["answer"]]
            print(f"{question_number:02}. {question['prompt']}\n    Answer: {correct}\n    Distractors: {' | '.join(distractors)}")


if __name__ == "__main__":
    main()
