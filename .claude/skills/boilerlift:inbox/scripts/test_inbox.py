#!/usr/bin/env python3
"""Unit tests for the pure helpers of inbox.py (no gh, no network).

Run from the repository root:
  python3 -m unittest discover -s .claude/skills/boilerlift:inbox/scripts
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import inbox  # noqa: E402


class PresentLabelsTest(unittest.TestCase):
    def test_should_keep_the_label_when_it_exists_in_the_repository(self):
        labels, warnings = inbox.present_labels(["enhancement"], ["bug", "enhancement"])

        self.assertEqual(labels, ["enhancement"])
        self.assertEqual(warnings, [])

    def test_should_match_the_label_when_the_repository_spells_it_in_another_case(self):
        labels, warnings = inbox.present_labels(["bug"], ["Bug"])

        self.assertEqual(labels, ["bug"])
        self.assertEqual(warnings, [])

    def test_should_drop_the_label_and_warn_when_it_is_missing_from_the_repository(self):
        labels, warnings = inbox.present_labels(["documentation"], ["bug", "enhancement"])

        self.assertEqual(labels, [])
        self.assertEqual(warnings, ["label documentation missing"])


if __name__ == "__main__":
    unittest.main()
