# https://stackoverflow.com/a/50169991/6242649
import unittest


def load_tests(loader, tests, pattern):
    """Keep legacy pytest-style tests out of `python -m unittest discover`."""
    return unittest.TestSuite()
