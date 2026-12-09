import sys
import unittest
from unittest.mock import patch


@unittest.skipUnless(sys.platform == "win32", "Windows resize and preference APIs")
class WindowResizeTests(unittest.TestCase):
    def setUp(self):
        from anywhere import windows_resize

        self.resize = windows_resize

    def test_each_edge_changes_only_its_own_axis_and_anchor(self):
        for edge, expected in {
            "n": (100, 120, 360, 308), "s": (100, 100, 360, 348),
            "e": (100, 100, 390, 328), "w": (130, 100, 330, 328),
            "ne": (100, 120, 390, 308), "nw": (130, 120, 330, 308),
            "se": (100, 100, 390, 348), "sw": (130, 100, 330, 348),
        }.items():
            with self.subTest(edge=edge):
                self.assertEqual(self.resize.resized_bounds((100, 100, 360, 328), edge, 30, 20,
                                                            (280, 260), (1920, 1080)), expected)

    def test_clamps_size_while_preserving_the_opposite_corner(self):
        bounds = self.resize.resized_bounds((100, 100, 360, 328), "nw", 150, 200, (280, 260), (1920, 1080))
        self.assertEqual(bounds, (180, 168, 280, 260))

    def test_move_keeps_size_and_applies_physical_offsets(self):
        bounds = self.resize.resized_bounds((100, 100, 360, 328), "move", -40, 63, (280, 260), (1920, 1080))
        self.assertEqual(bounds, (60, 163, 360, 328))

    def test_reads_valid_size_and_disregards_outdated_or_invalid_values(self):
        registry = self.resize.winreg
        with patch.object(registry, "OpenKey"), patch.object(registry, "QueryValueEx") as query:
            query.return_value = (self.resize._SIZE.pack(315, 274), registry.REG_BINARY)
            self.assertEqual(self.resize.load_window_size(), (315, 274))
            for value in ((b"bad", registry.REG_BINARY), (self.resize._SIZE.pack(279, 259), registry.REG_BINARY),
                          (self.resize._SIZE.pack(10000, 300), registry.REG_BINARY), ("400,300", registry.REG_SZ)):
                query.return_value = value
                self.assertEqual(self.resize.load_window_size(), self.resize.DEFAULT_SIZE)

    def test_remembers_a_logical_size_as_a_single_value(self):
        registry = self.resize.winreg
        with patch.object(registry, "CreateKeyEx") as create, patch.object(registry, "SetValueEx") as write:
            self.resize._remember_window_size((315, 274))
        key = create.return_value.__enter__.return_value
        write.assert_called_once_with(key, self.resize._SIZE_VALUE, 0, registry.REG_BINARY,
                                      self.resize._SIZE.pack(315, 274))
