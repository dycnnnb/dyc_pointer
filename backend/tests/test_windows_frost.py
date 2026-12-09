import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from PIL import Image

from anywhere.windows_frost import DesktopFrost, frost_image


class FrostImageTests(unittest.TestCase):
    def test_blurs_the_boundary_without_erasing_the_backdrop(self):
        with Image.new("RGB", (320, 200), "#fa8264") as backdrop:
            backdrop.paste("#4b82f5", (0, 0, 160, 200))
            with frost_image(backdrop, 1, (0, 0, 320, 200)) as pane:
                self.assertEqual(pane.size, (160, 100))
                cool, warm = [pane.getpixel((x, 50))[0] for x in (20, 140)]
                boundary = pane.getpixel((80, 50))[0]
                self.assertGreater(warm - cool, 70)
                self.assertTrue(cool + 25 < boundary < warm - 25)

    def test_keeps_the_window_crop_after_filtering_the_margin(self):
        with Image.new("RGB", (480, 320), "white") as backdrop:
            with frost_image(backdrop, 2, (40, 20, 440, 300)) as pane:
                self.assertEqual(pane.size, (100, 70))

    def test_idle_ticks_do_not_recapture_the_backdrop(self):
        frost = DesktopFrost.__new__(DesktopFrost)
        frost._foreground = 15
        frost._refresh_at = None
        frost._drag = SimpleNamespace(dragging=False)
        frost._get_foreground = Mock(return_value=15)
        frost._draw = Mock()
        with patch("anywhere.windows_frost.monotonic") as clock:
            clock.return_value = 100
            frost._tick()
            frost._draw.assert_not_called()
            frost._get_foreground.return_value = 20
            frost._tick()
            clock.return_value = 100.1
            frost.schedule()  # A move restarts the settling interval.
            clock.return_value = 100.2
            frost._tick()
            frost._draw.assert_not_called()
            clock.return_value = 101
            frost._tick()
            clock.return_value = 105
            frost._tick()
            frost._draw.assert_called_once()

    def test_capture_waits_until_the_active_drag_is_released(self):
        frost = DesktopFrost.__new__(DesktopFrost)
        frost._foreground = 15
        frost._refresh_at = 10
        frost._drag = SimpleNamespace(dragging=True)
        frost._get_foreground = Mock(return_value=15)
        frost._draw = Mock()
        with patch("anywhere.windows_frost.monotonic", return_value=20) as clock:
            frost._tick()
            frost._draw.assert_not_called()
            frost._drag.dragging = False
            frost.schedule()
            frost._tick()
            frost._draw.assert_not_called()
            clock.return_value = 21
            frost._tick()
            frost._draw.assert_called_once()
