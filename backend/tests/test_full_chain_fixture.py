from dataclasses import replace
import unittest
from unittest.mock import Mock

from anywhere.interaction.cursor import CursorError, Target
from anywhere.perception.coordinates import Geometry
from scripts.dev.full_chain import MappedCursor, map_proposal


class FullChainFixtureTests(unittest.TestCase):
    def setUp(self):
        self.frame = Target(11, 22, (-400, 80, 900, 1000), (-300, 120, 500, 720), 144)
        self.target = Target(11, 33, (-400, 80, 900, 1000), (-100, 450, 300, 690), 144)
        self.geometry = Geometry((-300, 120), (800, 600), (144, 144), (0, 0, 800, 600), (640, 480), (0, 0, 0, 0))

    def test_click_point_is_model_point_not_center_of_known_control(self):
        point = map_proposal("Click at coordinates (0.501, 0.705)", self.geometry, self.target)
        self.assertEqual(point, (100, 542))
        self.assertNotEqual(point, self.target.point)

    def test_wrong_field_coordinates_are_not_corrected_to_target_center(self):
        with self.assertRaisesRegex(CursorError, "model_point_outside_target"):
            map_proposal("Click at coordinates (0.501, 0.255)", self.geometry, self.target)

    def test_click_observation_rejects_stale_frame_even_if_target_has_not_changed(self):
        point = (100, 542)
        driver = Mock()
        driver.observe.side_effect = [self.target, self.frame, self.target, replace(self.frame, dpi=192)]
        cursor = MappedCursor(driver, self.frame, self.target, point)
        self.assertEqual(cursor.observe(11, 33).point, point)
        with self.assertRaisesRegex(CursorError, "live_observation_changed"):
            cursor.observe(11, 33)
