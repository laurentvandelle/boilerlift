"""Tests of the release event decisions. Run with `python3 -m unittest discover -s .github/scripts`."""

import unittest

from release_event import decide, is_release_merge, is_release_pull_request, template_branch_from_body

MERGE_SHA = "440fb8ceb17b32c8bdc292d28f4cc03978b7768b"
RUN_SHA = "0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e"
REPOSITORY = {"full_name": "laurentvandelle/boilerlift"}
BODY = "### Added\n\n- New thing.\n\nTemplate branch: tech/90-template\n"


def pull_request(**changes):
    base = {
        "number": 130,
        "merged": True,
        "title": "chore(release): v0.5.0",
        "head": {"ref": "release/v0.5.0", "repo": REPOSITORY},
        "base": {"ref": "main", "repo": REPOSITORY},
        "merge_commit_sha": MERGE_SHA,
        "body": BODY,
    }
    return {**base, **changes}


class IsReleasePullRequestTest(unittest.TestCase):
    def test_should_be_a_release_when_the_branch_and_the_title_are_a_release(self):
        release = is_release_pull_request("release/v0.5.0", "chore(release): v0.5.0")

        self.assertTrue(release)

    def test_should_not_be_a_release_when_the_title_is_not_a_release(self):
        release = is_release_pull_request("release/v0.5.0", "feat: something")

        self.assertFalse(release)

    def test_should_not_be_a_release_when_the_branch_is_not_a_version(self):
        release = is_release_pull_request("release/next", "chore(release): v0.5.0")

        self.assertFalse(release)


class IsReleaseMergeTest(unittest.TestCase):
    def test_should_be_a_release_merge_when_a_release_pull_request_is_merged(self):
        merge = is_release_merge(pull_request())

        self.assertTrue(merge)

    def test_should_not_be_a_release_merge_when_the_release_pull_request_is_closed_without_merging(self):
        merge = is_release_merge(pull_request(merged=False))

        self.assertFalse(merge)

    def test_should_not_be_a_release_merge_when_another_pull_request_is_merged(self):
        merge = is_release_merge(pull_request(title="feat: something", head={"ref": "tech/90-template", "repo": REPOSITORY}))

        self.assertFalse(merge)

    def test_should_not_be_a_release_merge_when_the_pull_request_comes_from_a_fork(self):
        merge = is_release_merge(pull_request(head={"ref": "release/v0.5.0", "repo": {"full_name": "someone/boilerlift"}}))

        self.assertFalse(merge)


class TemplateBranchFromBodyTest(unittest.TestCase):
    def test_should_read_the_branch_when_the_body_has_a_template_branch_line(self):
        branch = template_branch_from_body(BODY)

        self.assertEqual(branch, "tech/90-template")

    def test_should_use_main_when_the_body_has_no_template_branch_line(self):
        branch = template_branch_from_body("### Added\n\n- New thing.\n")

        self.assertEqual(branch, "main")

    def test_should_use_main_when_the_body_is_empty(self):
        branch = template_branch_from_body(None)

        self.assertEqual(branch, "main")

    def test_should_read_the_branch_when_the_body_has_windows_line_endings(self):
        branch = template_branch_from_body("- New thing.\r\nTemplate branch: tech/90-template\r\n")

        self.assertEqual(branch, "tech/90-template")


class DecideTest(unittest.TestCase):
    def test_should_release_the_merge_commit_when_a_release_pull_request_is_merged(self):
        outputs = decide("pull_request", {"pull_request": pull_request()}, RUN_SHA, "")

        self.assertEqual(outputs, {"release": "true", "sha": MERGE_SHA, "template_branch": "tech/90-template", "pr": "130"})

    def test_should_release_nothing_when_the_release_pull_request_is_closed_without_merging(self):
        outputs = decide("pull_request", {"pull_request": pull_request(merged=False)}, RUN_SHA, "")

        self.assertEqual(outputs["release"], "false")

    def test_should_release_the_run_commit_with_the_input_when_the_workflow_is_dispatched(self):
        outputs = decide("workflow_dispatch", {}, RUN_SHA, "tech/90-template")

        self.assertEqual(outputs, {"release": "true", "sha": RUN_SHA, "template_branch": "tech/90-template", "pr": ""})

    def test_should_use_main_when_the_workflow_is_dispatched_without_a_template_branch(self):
        outputs = decide("workflow_dispatch", {}, RUN_SHA, "")

        self.assertEqual(outputs["template_branch"], "main")


if __name__ == "__main__":
    unittest.main()
