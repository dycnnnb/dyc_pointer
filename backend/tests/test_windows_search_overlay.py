from contextlib import nullcontext
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, call

from anywhere.interaction.windows_search import WindowsSearch, _aside_position


class SearchOverlayTests(unittest.TestCase):
    def setUp(self):
        self.driver = WindowsSearch.__new__(WindowsSearch)
        self.driver.chat_hwnd = 7
        self.driver._owned = Mock(return_value=True)
        self.driver._physical_dpi_scope = nullcontext
        self.driver._rect = Mock(return_value=(200, 100, 560, 428))
        self.driver._place_chat = Mock(return_value=True)
        self.driver._api = Mock()
        self.frame = SimpleNamespace(hwnd=11, dpi=96)
        self.region = (350, 160, 720, 475)

    def test_position_favors_the_nearest_free_area_in_physical_pixels(self):
        self.assertEqual(_aside_position((200, 100, 560, 428), self.region, (0, 0, 1240, 750), 12), (732, 100))
        self.assertEqual(_aside_position((-1600, 100, -1200, 400), (-1500, 120, -1000, 500),
                                         (-1920, 0, 0, 900), 12), (-1912, 100))
        self.assertIsNone(_aside_position((200, 100, 560, 428), self.region, (120, 0, 850, 550), 12))

    def test_fitting_chat_remains_topmost_and_returns_to_original_position(self):
        def monitor_info(_handle, info):
            info._obj.work.right, info._obj.work.bottom = 1240, 750
            return True

        self.driver._api.GetMonitorInfoW.side_effect = monitor_info
        self.driver._rect.side_effect = [(200, 100, 560, 428), (732, 100, 1092, 428), (732, 100, 1092, 428)]
        with self.driver.clear_search_area(self.frame, self.region) as placement:
            self.assertEqual(placement, "beside")
        self.assertEqual(self.driver._place_chat.call_args_list, [call(True, (732, 100)), call(True, (200, 100))])

    def test_layer_is_restored_on_an_exception_if_there_is_no_room(self):
        self.driver._api.GetMonitorInfoW.return_value = False
        with self.assertRaisesRegex(RuntimeError, "no point"):
            with self.driver.clear_search_area(self.frame, self.region) as placement:
                self.assertEqual(placement, "lowered")
                raise RuntimeError("no point")
        self.assertEqual(self.driver._place_chat.call_args_list, [call(False), call(True, None)])
