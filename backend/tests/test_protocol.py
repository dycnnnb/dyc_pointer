import json
import unittest
from dataclasses import replace
from pathlib import Path

from anywhere.context import CompletionCondition, TaskContext
from anywhere.contracts import ActionKind, CoordinateSpace, NormalizedPoint, Rejected
from anywhere.model.output_parser import parse_simulated_output
from anywhere.perception.coordinates import Geometry, to_screen
from anywhere.simulation import DEFAULT_GEOMETRY


class CoordinatesTests(unittest.TestCase):
    def test_fixed_resolution_cases(self):
        path = Path(__file__).parent / "fixtures" / "coordinate_cases.json"
        for case in json.loads(path.read_text(encoding="utf-8")):
            with self.subTest(case=case["name"]):
                geometry = Geometry(**{key: tuple(value) for key, value in case["geometry"].items()})
                point = NormalizedPoint(CoordinateSpace(case["space"]), *case["point"])
                self.assertEqual(to_screen(point, geometry), tuple(case["expected"]))

    def test_physical_endpoints_do_not_apply_dpi_again(self):
        for dpi in (96, 120, 144):
            with self.subTest(dpi=dpi):
                geometry = replace(DEFAULT_GEOMETRY, dpi=(dpi, dpi))
                space = CoordinateSpace.CAPTURE_NORMALIZED
                self.assertEqual(to_screen(NormalizedPoint(space, 0, 0), geometry), (-320, 80))
                self.assertEqual(to_screen(NormalizedPoint(space, 1, 1), geometry), (959, 799))

    def test_padding_has_no_screen_target(self):
        for y in (0, 1):
            with self.subTest(y=y), self.assertRaisesRegex(Rejected, "coordinate_in_padding"):
                to_screen(NormalizedPoint(CoordinateSpace.CANVAS_NORMALIZED, 0.5, y), DEFAULT_GEOMETRY)

    def test_invalid_crop_and_coordinate(self):
        with self.assertRaisesRegex(Rejected, "invalid_geometry"):
            replace(DEFAULT_GEOMETRY, crop=(0, 0, 1281, 720))
        for invalid in (-0.01, 1.01, float("nan"), float("inf"), True):
            with self.subTest(value=invalid), self.assertRaises(Rejected):
                to_screen(
                    NormalizedPoint(CoordinateSpace.CAPTURE_NORMALIZED, invalid, 0), DEFAULT_GEOMETRY
                )


class OutputProtocolTests(unittest.TestCase):
    def test_valid_single_actions(self):
        click = parse_simulated_output(
            '{"version":1,"action":"click","space":"capture_normalized","x":0,"y":1}'
        )
        self.assertEqual(click.point, NormalizedPoint(CoordinateSpace.CAPTURE_NORMALIZED, 0, 1))
        self.assertEqual(parse_simulated_output('{"version":1,"action":"type_text"}').kind, ActionKind.TYPE_TEXT)

    def test_rejects_invalid_actions(self):
        for reply in (
            "",
            '[]',
            '{"version":true,"action":"type_text"}',
            '{"version":2,"action":"type_text"}',
            '{"version":1,"action":"type_text","text":"not a model capability"}',
            '{"version":1,"action":"type_text","action":"click"}',
            '{"version":1,"action":"shell"}',
            '{"version":1,"action":"click","x":0,"y":1}',
            '{"version":1,"action":"click","space":"guess","x":0,"y":1}',
            '{"version":1,"action":"click","space":"capture_normalized","x":NaN,"y":1}',
            '{"version":1,"action":"click","space":"capture_normalized","x":1e999,"y":1}',
            '{"version":1,"action":"click","space":"capture_normalized","x":true,"y":1}',
            '{"version":1,"action":"click","space":"capture_normalized","x":2,"y":1}',
        ):
            with self.subTest(reply=reply), self.assertRaises(Rejected):
                parse_simulated_output(reply)


class ContextTests(unittest.TestCase):
    def test_context_is_per_task_and_summary_is_bounded(self):
        condition = CompletionCondition("field", "expected")
        initial = TaskContext("first", "original goal", condition)
        current = initial
        for number in range(1, 6):
            current = current.observing(f"obs-{number}").verified(ActionKind.CLICK, "focus_matches")
        self.assertEqual(current.step, 6)
        self.assertEqual(current.goal, initial.goal)
        self.assertEqual(current.condition, condition)
        self.assertEqual([item.step for item in current.recent_verified], [3, 4, 5])
        self.assertEqual(initial.recent_verified, ())
        self.assertEqual(TaskContext("another", "another goal", condition).recent_verified, ())
