from dataclasses import replace
from contextlib import contextmanager
import ctypes
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from anywhere.contracts import Status
from anywhere.diagnostics import RunLog
from anywhere.interaction.cursor import CursorError, CursorRun, MAX_FRAMES, Target, trajectory
from anywhere.interaction.win_cursor import WinCursor, win


class FakeDriver:
    target = Target(11, 22, (-990, 150, -500, 570), (-900, 190, -699, 301), 144)
    point = (-910, 425)
    focused = 11
    covered = False
    button = False
    blocked_path = None
    clamp = False

    def __init__(self):
        self.moves = []

    def observe(self, _window, _control):
        return self.target

    def cursor(self):
        return self.point

    def foreground(self):
        return self.focused

    def buttons_down(self):
        return self.button

    def hit(self, point, hwnd):
        return not ((hwnd == 22 and self.covered) or point == self.blocked_path)

    def move(self, point):
        self.moves.append(point)
        if not self.clamp:
            self.point = point


class CursorTests(unittest.TestCase):
    def setUp(self):
        self.driver = FakeDriver()
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.log = RunLog(Path(directory.name))
        self.log.__enter__()
        self.addCleanup(self.log.__exit__, None, None, None)
        self.run_move = CursorRun(self.driver, 11, 22, self.log)

    def test_negative_coordinates_are_physical_and_dpi_is_not_applied_twice(self):
        for dpi in (96, 120, 144, 192):
            self.assertEqual(replace(self.driver.target, dpi=dpi).point, (-800, 245))

    def test_trajectory_is_bounded_monotonic_and_exact(self):
        start, end = (-1200, 400), (-200, -400)
        path = trajectory(start, end)
        self.assertLessEqual(len(path), MAX_FRAMES)
        self.assertEqual(path[-1], end)
        for previous, current in zip((start, *path), path):
            self.assertLessEqual(previous[0], current[0])
            self.assertGreaterEqual(previous[1], current[1])
            self.assertNotEqual(previous, current)
        self.assertFalse(trajectory(end, end))
        with self.assertRaisesRegex(CursorError, "cursor_distance_limit"):
            trajectory((0, 0), (2000, 0))

    def test_cursor_success_is_verified_and_does_not_send_click(self):
        self.assertIsNone(self.run_move.start())
        for _ in range(MAX_FRAMES + 1):
            result = self.run_move.tick()
            if result is not None:
                break
        self.assertEqual(result, Status.PASS)
        self.assertEqual(self.driver.moves[-1], (-800, 245))
        records = [json.loads(line) for line in self.log.path.read_text(encoding="utf-8").splitlines()]
        self.assertEqual(records[-2]["node"], "verify_cursor_landing")
        self.assertEqual(records[-1]["details"], {"click_sent": False})

    def test_stop_on_focus_or_layout_changes_and_do_not_retry(self):
        self.run_move.start()
        self.driver.target = replace(self.driver.target, dpi=192)
        self.assertEqual(self.run_move.tick(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_target_changed")
        self.assertFalse(self.driver.moves)
        with self.assertRaisesRegex(CursorError, "cursor_run_closed"):
            self.run_move.tick()

    def test_stop_on_user_movement_after_first_step(self):
        self.run_move.start()
        self.run_move.tick()
        self.driver.point = (-910, 444)
        self.assertEqual(self.run_move.tick(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_user_interrupted")
        self.assertEqual(len(self.driver.moves), 1)

    def test_stop_on_foreground_loss(self):
        self.run_move.start()
        self.driver.focused = 99
        self.assertEqual(self.run_move.tick(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_focus_changed")
        self.assertFalse(self.driver.moves)

    def test_path_hits_overlay_before_calling_move(self):
        self.run_move.start()
        self.driver.blocked_path = self.run_move.nodes[0]
        self.assertEqual(self.run_move.tick(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_path_outside_test_window")
        self.assertFalse(self.driver.moves)

    def test_windows_can_report_success_without_reaching_position(self):
        self.run_move.start()
        self.driver.clamp = True
        self.assertEqual(self.run_move.tick(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_move_unverified")

    def test_timeout_does_not_move(self):
        self.run_move.start()
        with patch("anywhere.interaction.cursor.perf_counter", return_value=self.run_move.started + 2):
            self.assertEqual(self.run_move.tick(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_timeout")
        self.assertFalse(self.driver.moves)

    def test_manual_cancel_does_not_move(self):
        self.run_move.start()
        self.assertEqual(self.run_move.cancel(), Status.FAIL)
        self.assertEqual(self.run_move.reason, "cursor_cancelled")
        self.assertFalse(self.driver.moves)

    def test_win32_hit_and_cursor_read_write_use_physical_dpi_scope(self):
        scope = []
        calls = []
        adapter = WinCursor.__new__(WinCursor)
        self_assert = self.assertTrue

        @contextmanager
        def physical():
            scope.append(True)
            try:
                yield
            finally:
                scope.pop()

        class User32:
            def WindowFromPhysicalPoint(self, point):
                self_assert(scope)
                calls.append(("hit", point.x, point.y))
                return 22

            def GetPhysicalCursorPos(self, pointer):
                self_assert(scope)
                actual = ctypes.cast(pointer, ctypes.POINTER(win.POINT)).contents
                actual.x, actual.y = -800, 245
                calls.append(("read", actual.x, actual.y))
                return 1

            def SetPhysicalCursorPos(self, x, y):
                self_assert(scope)
                calls.append(("move", x, y))
                return 1

        adapter._api = User32()
        adapter._physical_dpi_scope = physical
        self.assertTrue(adapter.hit((-800, 245), 22))
        self.assertEqual(adapter.cursor(), (-800, 245))
        adapter.move((-800, 245))
        self.assertEqual(calls, [("hit", -800, 245), ("read", -800, 245), ("move", -800, 245)])
        self.assertFalse(scope)
