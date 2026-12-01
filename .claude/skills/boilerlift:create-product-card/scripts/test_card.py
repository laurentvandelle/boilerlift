#!/usr/bin/env python3
"""Unit tests for the pure helpers of card.py (no gh, no network).

Run from the repository root:
  python3 -m unittest discover -s .claude/skills/boilerlift:create-product-card/scripts
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import card  # noqa: E402


class IssueNumberTest(unittest.TestCase):
    def test_should_read_the_number_when_given_a_number_a_hash_or_the_url(self):
        refs = ["12", "#12", " 12 ", "https://github.com/laurentvandelle/boilerlift/issues/12",
                "https://github.com/laurentvandelle/boilerlift/issues/12#issuecomment-1"]

        numbers = [card.issue_number(r) for r in refs]

        self.assertEqual(numbers, [12] * len(refs))

    def test_should_refuse_when_the_url_is_another_repository(self):
        ref = "https://github.com/someone/else/issues/12"

        with self.assertRaises(card.Fail) as ctx:
            card.issue_number(ref)

        self.assertEqual(ctx.exception.code, 2)

    def test_should_refuse_when_the_url_is_a_pull_request(self):
        ref = "https://github.com/laurentvandelle/boilerlift/pull/12"

        with self.assertRaises(card.Fail):
            card.issue_number(ref)


class StatusAllowedTest(unittest.TestCase):
    def test_should_allow_when_the_card_has_no_status_yet(self):
        allowed = card.status_allowed(None, ["Backlog"])

        self.assertTrue(allowed)

    def test_should_allow_when_the_status_is_listed_in_any_case(self):
        allowed = card.status_allowed("ready", ["Backlog", "Ready"])

        self.assertTrue(allowed)

    def test_should_skip_when_the_card_is_already_further_on(self):
        allowed = card.status_allowed("In review", ["Backlog", "Ready"])

        self.assertFalse(allowed)

    def test_should_allow_when_no_only_from_is_given(self):
        allowed = card.status_allowed("Done", [])

        self.assertTrue(allowed)


class BlockersToAddTest(unittest.TestCase):
    def test_should_keep_the_order_and_drop_repeats_when_given_several_blockers(self):
        todo = card.blockers_to_add(40, [38, 36, 38], [])

        self.assertEqual(todo, [38, 36])

    def test_should_skip_a_blocker_when_the_link_already_exists(self):
        todo = card.blockers_to_add(40, [36, 38], [36])

        self.assertEqual(todo, [38])

    def test_should_refuse_when_the_issue_blocks_itself(self):
        with self.assertRaises(card.Fail) as ctx:
            card.blockers_to_add(40, [36, 40], [])

        self.assertEqual(ctx.exception.code, 2)

    def test_should_refuse_when_no_blocker_is_given(self):
        with self.assertRaises(card.Fail) as ctx:
            card.blockers_to_add(40, [], [])

        self.assertEqual(ctx.exception.code, 2)


class TriageCommentTest(unittest.TestCase):
    def test_should_list_every_card_when_there_are_several(self):
        comment = card.triage_comment([35, 36])

        self.assertIn("product cards:", comment)
        self.assertIn("- #35\n- #36", comment)

    def test_should_say_card_when_there_is_one(self):
        comment = card.triage_comment([35])

        self.assertIn("product card:", comment)


class NativeForTest(unittest.TestCase):
    def test_should_map_ready_to_todo_in_any_case(self):
        natives = [card.native_for(s) for s in ["Ready", "ready"]]

        self.assertEqual(natives, ["Todo", "Todo"])

    def test_should_keep_the_name_when_the_status_is_not_ready(self):
        natives = [card.native_for(s) for s in ["Backlog", "In progress", "In review", "Done"]]

        self.assertEqual(natives, ["Backlog", "In progress", "In review", "Done"])


def item(**over):
    base = {"repo": "laurentvandelle/boilerlift", "state": "OPEN", "type": "story", "board": "Ready",
            "native": "Backlog", "number": 7, "url": "https://github.com/laurentvandelle/boilerlift/issues/7",
            "node_id": "I_7"}
    return {**base, **over}


class NativeDriftTest(unittest.TestCase):
    def test_should_list_an_open_card_when_its_native_status_differs(self):
        drift = card.native_drift([item()])

        self.assertEqual([(d["number"], d["native"], d["set"]) for d in drift], [(7, "Backlog", "Todo")])

    def test_should_skip_a_card_when_its_native_status_already_matches(self):
        drift = card.native_drift([item(board="In review", native="In review"), item(native="todo")])

        self.assertEqual(drift, [])

    def test_should_list_a_card_when_it_has_no_native_status(self):
        drift = card.native_drift([item(native=None)])

        self.assertEqual(len(drift), 1)

    def test_should_skip_items_that_are_not_open_product_cards_of_the_repository(self):
        items = [item(state="CLOSED"), item(type=None), item(board=None), item(repo="someone/else")]

        drift = card.native_drift(items)

        self.assertEqual(drift, [])


class CloseLabelTest(unittest.TestCase):
    def test_should_pick_duplicate_when_the_reason_is_duplicate(self):
        label = card.close_label("duplicate")

        self.assertEqual(label, "duplicate")

    def test_should_pick_wontfix_when_the_reason_is_not_planned(self):
        label = card.close_label("not planned")

        self.assertEqual(label, "wontfix")


class PresentLabelsTest(unittest.TestCase):
    def test_should_keep_the_label_when_it_exists_in_the_repository(self):
        labels, warnings = card.present_labels(["wontfix"], ["duplicate", "wontfix"])

        self.assertEqual((labels, warnings), (["wontfix"], []))

    def test_should_drop_the_label_and_warn_when_it_is_missing_from_the_repository(self):
        labels, warnings = card.present_labels(["documentation"], ["bug", "enhancement"])

        self.assertEqual((labels, warnings), ([], ["label documentation missing"]))

    def test_should_warn_nothing_when_no_label_is_wanted(self):
        labels, warnings = card.present_labels([], ["bug"])

        self.assertEqual((labels, warnings), ([], []))


if __name__ == "__main__":
    unittest.main()
