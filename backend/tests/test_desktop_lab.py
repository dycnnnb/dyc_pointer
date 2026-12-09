from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from anywhere.contracts import Rejected, Status
from anywhere.desktop_lab import LabForm, run_lab
from anywhere.model.desktop_runtime import InferenceError, InferenceTimings
from anywhere.model.output_parser import parse_native_click
from anywhere.perception.coordinates import to_screen


class DesktopLabTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        runtime = Path(directory.name)
        runtime_patch = patch("anywhere.desktop_lab.RUNTIME", runtime)
        runtime_patch.start()
        self.addCleanup(runtime_patch.stop)
        self.job = Mock()
        self.job.is_warm = False
        self.job.run.return_value = SimpleNamespace(
            text="Click at coordinates (0.503, 0.678)", log_path=runtime / "engine.jsonl", device="test-engine",
            adapter_verified=True, timings=InferenceTimings(False, 0, 1, None, None, None, None, None),
        )

    def test_renders_exact_model_canvas(self):
        from PIL import Image

        form = LabForm("geometry", swap_fields=False)
        with Image.open(BytesIO(form.render())) as canvas:
            self.assertEqual(canvas.size, form.geometry.canvas_size)
            self.assertEqual(canvas.getpixel((0, 0)), (25, 39, 47))
        self.assertEqual(to_screen(parse_native_click("Click at coordinates (0.500, 0.407)"),
                                   form.geometry), (320, 365))

    def test_real_model_adapter_path_only_gets_one_call_and_no_user_text(self):
        text = "Private test payload"
        with patch.object(LabForm, "render", return_value=b"image-fixture"):
            value = run_lab(self.job, Mock(), text)
        self.assertEqual(value.result.status, Status.PASS)
        self.assertEqual(dict(value.evidence.fields), {"editor": text, "other": ""})
        self.job.run.assert_called_once()
        self.assertNotIn(text, self.job.run.call_args.args[1])
        records = value.log_path.read_text(encoding="utf-8")
        self.assertNotIn(text, records)
        self.assertNotIn(self.job.run.return_value.text, records)
        self.assertTrue(any(row["node"] == "verify_final" and row["status"] == "pass"
                            for row in map(json.loads, records.splitlines())))

    def test_wrong_field_and_padding_never_trigger_typing_or_retry(self):
        for reply, node, reason in (
            ("Click at coordinates (0.503, 0.678)", "verify_step", "focused_field_mismatch"),
            ("Click at coordinates (0, 0)", "map_coordinates", "coordinate_in_padding"),
            ("Click at coordinates (0.5, 1.001)", "parse", "coordinate_out_of_range"),
        ):
            with self.subTest(reply=reply), patch.object(LabForm, "render", return_value=b"image"), \
                 patch.object(LabForm, "type_text") as type_text:
                self.job.reset_mock()
                self.job.run.return_value.text = reply
                value = run_lab(self.job, Mock(), "sample", swap_fields=True)
                self.assertEqual((value.result.status, value.result.first_issue, value.result.reason),
                                 (Status.FAIL, node, reason))
                self.assertIsNone(value.evidence)
                self.job.run.assert_called_once()
                self.job.close.assert_called_once()
                type_text.assert_not_called()

    def test_inference_error_keeps_diagnostic_reference(self):
        error = InferenceError("insufficient_vram")
        error.log_path = Path("gpu-check.jsonl")
        self.job.run.side_effect = error
        with patch.object(LabForm, "render", return_value=b"image"):
            value = run_lab(self.job, Mock(), "sample")
        self.assertEqual(value.result.reason, "insufficient_vram")
        self.assertIn("gpu-check.jsonl", value.log_path.read_text(encoding="utf-8"))

    def test_native_parser_rejects_wrong_types_and_extra_actions(self):
        for raw in ('{"point_2d":[0.5,0.5]}', "Click at coordinates (0, NaN)", "Click at coordinates (0, -0.02)",
                    "Click at coordinates (0.3, 0.4) then type", "Click at coordinates (0.3, 0.4, 0.5)",
                    "Click at coordinates (0.3, 0.4)\nClick at coordinates (0.5, 0.6)"):
            with self.subTest(raw=raw), self.assertRaises(Rejected):
                parse_native_click(raw)
