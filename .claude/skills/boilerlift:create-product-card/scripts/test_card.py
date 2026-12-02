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


class Board:
    """A fake board Status: each read returns the next scripted value, each write is counted."""

    def __init__(self, reads):
        self.reads, self.writes, self.sleeps = list(reads), 0, 0

    def read(self):
        return self.reads.pop(0)

    def write(self):
        self.writes += 1

    def sleep(self, _delay):
        self.sleeps += 1

    def settle(self, wanted="In progress", tries=3):
        return card.settle(wanted, self.read, self.write, tries=tries, delay=0, sleep=self.sleep)


class SettleTest(unittest.TestCase):
    def test_should_stop_without_writing_when_the_status_stays_put(self):
        board = Board(["in progress"])

        final = board.settle()

        self.assertEqual((final, board.writes), ("in progress", 0))
        self.assertTrue(card.settled("In progress", final))

    def test_should_set_it_again_when_a_board_rule_moved_it_to_in_review(self):
        board = Board(["In review", "In progress"])

        final = board.settle()

        self.assertEqual((final, board.writes), ("In progress", 1))
        self.assertTrue(card.settled("In progress", final))

    def test_should_report_the_last_status_when_it_never_stays_put(self):
        board = Board(["In review"] * 4)

        final = board.settle(tries=3)

        self.assertEqual((final, board.writes, board.sleeps), ("In review", 3, 4))
        self.assertFalse(card.settled("In progress", final))

    def test_should_not_count_a_card_off_the_board_as_settled(self):
        board = Board([None, None])

        final = board.settle(tries=1)

        self.assertEqual((final, board.writes), (None, 1))
        self.assertFalse(card.settled("In progress", final))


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


def hit(number, created, card_type="story", status="Done", state="CLOSED", reason="COMPLETED",
        project=3, owner="laurentvandelle"):
    values = [{"name": status, "field": {"name": "Status"}}]
    if card_type:
        values.append({"name": card_type, "field": {"name": "Card type"}})
    return {"number": number, "title": f"Card {number}", "body": "b", "createdAt": created, "state": state,
            "stateReason": reason, "url": f"https://github.com/laurentvandelle/boilerlift/issues/{number}",
            "projectItems": {"nodes": [{"project": {"number": project, "owner": {"login": owner}},
                                        "fieldValues": {"nodes": values}}]}}


class SearchQueryTest(unittest.TestCase):
    def test_should_search_issues_of_the_repository_newest_first_when_given_words(self):
        q = card.search_query("  deploy   diff ")

        self.assertEqual(q, "repo:laurentvandelle/boilerlift is:issue sort:created-desc deploy diff")

    def test_should_refuse_when_the_query_is_blank(self):
        with self.assertRaises(card.Fail) as ctx:
            card.search_query("   ")

        self.assertEqual(ctx.exception.code, 2)


class CloseReasonTest(unittest.TestCase):
    def test_should_name_the_reason_in_words_when_the_issue_is_closed(self):
        reasons = [card.close_reason("CLOSED", r) for r in ["COMPLETED", "NOT_PLANNED", "DUPLICATE"]]

        self.assertEqual(reasons, ["completed", "not planned", "duplicate"])

    def test_should_give_none_when_the_issue_is_open(self):
        reason = card.close_reason("OPEN", "REOPENED")

        self.assertIsNone(reason)


class SearchCardsTest(unittest.TestCase):
    def test_should_keep_only_cards_of_project_3_when_results_mix_issues(self):
        nodes = [hit(1, "2026-01-01"), hit(2, "2026-01-02", card_type=None), hit(3, "2026-01-03", project=4),
                 hit(4, "2026-01-04", owner="someone"), {}, {"number": 5, "projectItems": {"nodes": []}}]

        cards = card.search_cards(nodes, 20)

        self.assertEqual([c["number"] for c in cards], [1])

    def test_should_return_newest_first_and_cap_when_there_are_more_cards_than_the_limit(self):
        nodes = [hit(n, f"2026-01-{n:02d}") for n in range(1, 6)]

        cards = card.search_cards(nodes, 3)

        self.assertEqual([c["number"] for c in cards], [5, 4, 3])

    def test_should_give_type_status_state_close_reason_and_body_when_a_card_is_found(self):
        cards = card.search_cards([hit(7, "2026-01-07", card_type="bug", reason="NOT_PLANNED")], 20)

        c = cards[0]
        self.assertEqual((c["type"], c["status"], c["state"], c["close_reason"], c["body"]),
                         ("bug", "Done", "CLOSED", "not planned", "b"))

    def test_should_give_no_close_reason_when_the_card_is_open(self):
        cards = card.search_cards([hit(8, "2026-01-08", status="Ready", state="OPEN", reason=None)], 20)

        self.assertIsNone(cards[0]["close_reason"])


if __name__ == "__main__":
    unittest.main()
