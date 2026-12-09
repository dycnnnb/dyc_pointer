import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from anywhere.contracts import Status
from anywhere.diagnostics import RunLog
from anywhere.tasks import InvalidTask, LiveTaskUnavailable, TaskRequest, run_task


class TaskIntegrationTests(unittest.TestCase):
    def payload(self, **changes):
        return {"instruction": "核对字段 🧪\n  中文", "mode": "guide", "execution": "simulation", **changes}

    def test_verification_uses_observed_text_without_logging_it(self):
        task = TaskRequest.parse(self.payload())
        with tempfile.TemporaryDirectory() as directory:
            with RunLog(Path(directory)) as log:
                result = run_task(log, task)
            traces = log.path.read_text(encoding="utf-8")
            self.assertIn('"node":"verify_final","status":"pass"', traces)
            self.assertNotIn("中文", traces)
            self.assertNotIn("e4b8ade69687", traces)
        self.assertEqual(result.status, Status.PASS)
        self.assertEqual(result.mode, "guide")
        self.assertEqual(
            result.verified_text_sha256, hashlib.sha256(task.instruction.encode("utf-8")).hexdigest()
        )

    def test_invalid_body_and_hard_length_cap(self):
        for changes in (
            {"instruction": ""},
            {"instruction": "\x00"},
            {"instruction": "\udc00"},
            {"instruction": "汉" * 2001},
            {"instruction": "🧪" * 1001},
            {"mode": "unsafe"},
            {"execution": "auto"},
            {"runs": 2},
        ):
            with self.subTest(field=next(iter(changes))), self.assertRaises(InvalidTask):
                TaskRequest.parse(self.payload(**changes))
        TaskRequest.parse(self.payload(instruction="🧪" * 1000))

    def test_live_execution_never_runs_simulation(self):
        request = TaskRequest.parse(self.payload(execution="live"))
        with patch("anywhere.tasks.run_demo") as simulation:
            with self.assertRaises(LiveTaskUnavailable):
                run_task(None, request)
        simulation.assert_not_called()
