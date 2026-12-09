import unittest

from anywhere.interaction.search_ocr import SearchText, find_app_card


class SearchOcrTests(unittest.TestCase):
    def test_exact_name_requires_apps_only_category_and_unique_candidate(self):
        heading = SearchText("应 用 的 最 佳 匹 配 项", (45, 100, 230, 125))
        actual = SearchText("Calculator", (150, 175, 280, 195))
        wrong = SearchText("Calculator download", (150, 200, 300, 223))
        names = {"calculator"}
        self.assertEqual(find_app_card((heading, actual, wrong), names, 2), actual)
        self.assertIsNone(find_app_card((actual,), names, 2))
        self.assertIsNone(find_app_card((heading, wrong), names, 2))
        self.assertIsNone(find_app_card((heading, actual, actual), names, 2))
