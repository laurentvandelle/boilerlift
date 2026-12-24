"""Tests of the wait for npm. Run with `python3 -m unittest discover -s .github/scripts`."""

import unittest

from npm_available import tarball_url, uncached, wait_until

TARBALL = "https://registry.npmjs.org/boilerlift/-/boilerlift-0.2.0.tgz"
DOCUMENT = {"versions": {"0.2.0": {"dist": {"tarball": TARBALL}}}}


class FakeClock:
    def __init__(self):
        self.time = 0.0

    def now(self) -> float:
        return self.time

    def sleep(self, seconds: float) -> None:
        self.time += seconds


class TarballUrlTest(unittest.TestCase):
    def test_should_return_the_tarball_when_the_registry_lists_the_version(self):
        url = tarball_url(DOCUMENT, "0.2.0")

        self.assertEqual(url, TARBALL)

    def test_should_return_nothing_when_the_registry_does_not_list_the_version(self):
        url = tarball_url(DOCUMENT, "0.3.0")

        self.assertIsNone(url)


class UncachedTest(unittest.TestCase):
    def test_should_ask_another_url_when_the_token_changes(self):
        urls = {TARBALL, uncached(TARBALL, "1"), uncached(TARBALL, "2")}

        self.assertEqual(len(urls), 3)


class WaitUntilTest(unittest.TestCase):
    def test_should_not_wait_when_the_version_is_already_served(self):
        clock = FakeClock()

        served = wait_until(lambda: True, 60, 15, clock.now, clock.sleep)

        self.assertEqual((served, clock.time), (True, 0))

    def test_should_succeed_when_the_version_is_served_after_some_tries(self):
        clock = FakeClock()

        served = wait_until(lambda: clock.time >= 30, 60, 15, clock.now, clock.sleep)

        self.assertEqual((served, clock.time), (True, 30))

    def test_should_give_up_when_the_version_is_not_served_in_time(self):
        clock = FakeClock()

        served = wait_until(lambda: False, 60, 15, clock.now, clock.sleep)

        self.assertEqual((served, clock.time), (False, 60))


if __name__ == "__main__":
    unittest.main()
