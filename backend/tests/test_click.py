import ctypes
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from anywhere.contracts import Status
from anywhere.diagnostics import RunLog
from anywhere.interaction.click import ClickAttempt
from anywhere.interaction.cursor import CursorError, Target
from anywhere.interaction.win_click import (
    ClickDispatchError, Input, LEFT_DOWN, LEFT_UP, WM_LEFT_DOWN, WinClick,
)


class ClickTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.log = RunLog(Path(directory.name)).__enter__()
        self.addCleanup(self.log.__exit__, None, None, None)
        self.landing = Mock(log=self.log)
        self.landing.landing_for_click.return_value = Target(11, 22, (0, 0, 400, 300), (10, 10, 90, 90), 96)
        self.witness = Mock()
        self.witness.received.return_value = False
        native = patch("anywhere.interaction.click.WinClick", return_value=self.witness)
        self.factory = native.start()
        self.addCleanup(native.stop)
        self.click = ClickAttempt(self.landing)

    def results(self):
        return [json.loads(row) for row in self.log.path.read_text(encoding="utf-8").splitlines()]

    def test_only_one_click_and_target_confirmation_required(self):
        self.assertIsNone(self.click.dispatch())
        self.assertIsNone(self.click.poll())
        self.witness.received.return_value = True
        self.click.target_released()
        self.assertEqual(self.click.poll(), Status.PASS)
        with self.assertRaisesRegex(CursorError, "click_already_attempted"):
            self.click.dispatch()
        self.witness.send.assert_called_once()
        self.witness.note_target_release.assert_called_once()
        self.witness.close.assert_called_once()
        self.assertEqual(self.results()[-1]["reason"], "click_verified")

    def test_changed_landing_blocks_dispatch(self):
        self.landing.landing_for_click.side_effect = CursorError("cursor_target_changed")
        self.assertEqual(self.click.dispatch(), Status.FAIL)
        self.factory.assert_not_called()
        self.assertEqual(self.results()[-1]["details"]["events_sent"], 0)

    def test_missing_receipt_is_unknown_and_never_retried(self):
        self.click.dispatch()
        with patch("anywhere.interaction.click.perf_counter", return_value=self.click.deadline + 1):
            self.assertEqual(self.click.poll(), Status.UNKNOWN)
        self.witness.send.assert_called_once()
        self.assertEqual(self.results()[-1]["reason"], "click_receipt_timeout")

    def test_partial_send_is_not_verified_even_if_up_recovered(self):
        self.witness.send.side_effect = ClickDispatchError("click_partial_input", 1, True)
        self.assertEqual(self.click.dispatch(), Status.UNKNOWN)
        records = self.results()
        self.assertTrue(records[-2]["details"]["recovery_released"])
        self.assertEqual(records[-1]["details"]["events_sent"], 1)
        self.witness.received.assert_not_called()

    def test_tagged_receipt_ignores_manual_and_out_of_order_events(self):
        native = WinClick.__new__(WinClick)
        native.sent, native.tag = True, 420
        native.presses = native.target_releases = 0
        native._api = Mock()
        native._controls = Mock()
        native._api.GetMessageExtraInfo.side_effect = [0, 420]
        native._subclass(22, WM_LEFT_DOWN, 0, 0, 0, 0)
        native.note_target_release()
        self.assertFalse(native.received())
        native._subclass(22, WM_LEFT_DOWN, 0, 0, 0, 0)
        self.assertFalse(native.received())
        native.note_target_release()
        self.assertTrue(native.received())

    def test_partial_windows_submit_only_releases_button(self):
        native = WinClick.__new__(WinClick)
        native.sent, native.tag, native._installed = False, 420, True
        native.target = self.landing.landing_for_click.return_value
        native._api = Mock()
        native._api.GetCapture.return_value = None
        native.cursor = Mock()
        native.cursor.observe.return_value = native.target
        native.cursor.foreground.return_value = native.target.window
        native.cursor.buttons_down.return_value = False
        native.cursor.cursor.return_value = native.target.point
        native.cursor.hit.return_value = True
        native._submit = Mock(side_effect=[1, 1])
        with self.assertRaisesRegex(ClickDispatchError, "click_partial_input") as caught:
            native.send()
        self.assertTrue(caught.exception.released)
        self.assertEqual([call.args for call in native._submit.call_args_list],
                         [((LEFT_DOWN, LEFT_UP), 420), ((LEFT_UP,), 0)])
        with self.assertRaisesRegex(CursorError, "click_already_attempted"):
            native.send()

    def test_input_has_native_windows_layout(self):
        self.assertEqual(ctypes.sizeof(Input), 40 if ctypes.sizeof(ctypes.c_void_p) == 8 else 28)
