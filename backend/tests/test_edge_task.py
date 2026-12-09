import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, Mock, patch

from PIL import Image

from anywhere.contracts import Rejected
from anywhere.desktop_plan import Plan, make_plan
from anywhere.desktop_search_task import execute_search
from anywhere.interaction.cursor import CursorError
from anywhere.interaction.edge_search import _matches_search_url, _search_text
from anywhere.interaction.search_ocr import SearchText
from anywhere.model.desktop_runtime import InferenceError


def response(action, count, target="Microsoft Edge"):
    return SimpleNamespace(text=json.dumps({"action": action, "target": target, "aliases": [],
                                            "steps": [f"Step {index}" for index in range(count)]}))


class EdgePlanTests(unittest.TestCase):
    def test_chinese_and_english_requests_bind_literal_search_to_seven_steps(self):
        for request, term in (("打开edge并搜索hello", "hello"), ('Open Microsoft Edge and search for "Hello World"', "Hello World")):
            with self.subTest(request=request):
                job = Mock()
                job.run.return_value = response("search_edge", 7)
                plan = make_plan(job, "qwen", request)
                self.assertEqual((plan.query, plan.search_term, len(plan.steps)), ("Microsoft Edge", term, 7))

    def test_model_cannot_silently_drop_the_search_step(self):
        job = Mock()
        job.run.return_value = response("open", 4)
        with self.assertRaisesRegex(Rejected, "task_plan_invalid"):
            make_plan(job, "qwen", "打开edge并搜索hello")

    def test_compound_or_navigation_requests_are_rejected_before_model_execution(self):
        for request in ("open calculator and then close it", "打开edge并搜索https://example.org",
                        "open edge and search example.org", "open edge and search hello and click first result"):
            with self.subTest(request=request):
                job = Mock()
                with self.assertRaises(Rejected):
                    make_plan(job, "qwen", request)
                job.run.assert_not_called()

    def test_open_calculator_still_has_four_steps(self):
        job = Mock()
        job.run.return_value = response("open", 4, "Calculator")
        plan = make_plan(job, "qwen", "Open Calculator.")
        self.assertIsNone(plan.search_term)
        self.assertEqual(len(plan.steps), 4)

    def test_planning_uses_unadapted_mode_or_falls_back_to_the_separate_base(self):
        job = Mock()
        job.run.side_effect = [InferenceError("adapter_mode_not_verified"), response("search_edge", 7)]
        self.assertEqual(make_plan(job, "base", "open edge and search hello", locator="locator").search_term, "hello")
        warm, cold = job.run.call_args_list
        self.assertEqual(warm.args[0], "locator")
        self.assertFalse(warm.kwargs["apply_adapter"])
        self.assertTrue(warm.kwargs["keep_warm"])
        self.assertEqual(cold.args[0], "base")


class EdgeVerificationTests(unittest.TestCase):
    def test_address_matches_only_the_exact_web_query(self):
        self.assertTrue(_matches_search_url("https://www.bing.com/search?q=Hello+World&form=QBLH", "hello world"))
        self.assertTrue(_matches_search_url("duckduckgo.com/?q=hello", "hello"))
        for address in ("file:///search?q=hello", "https://user@bing.com/search?q=hello", "https://www.bing.com/search?q=helloworld",
                        "https://www.bing.com/search?q=hello&q=other", "https://bing.com/maps?q=hello", "hello"):
            self.assertFalse(_matches_search_url(address, "hello"), address)

    def test_edge_may_hide_the_search_prefix_in_its_accessible_value(self):
        self.assertEqual(_search_text("hello"), "hello")
        self.assertEqual(_search_text("? hello"), "hello")
        self.assertIsNone(_search_text(None))

    def run_workflow(self, edge, driver, *, capture_blocker=None):
        job = Mock()
        job.run.return_value = SimpleNamespace(text="Click at coordinates (0.5, 0.5)", adapter_verified=True,
                                               log_path=Path("inference.jsonl"))
        plan = Plan("Microsoft Edge", (), tuple(f"Step {i}" for i in range(7)), "hello")
        frame = SimpleNamespace(rect=(0, 0, 800, 600), dpi=96, hwnd=7)
        driver.search_frame.return_value = frame
        driver.clear_search_area.return_value.__enter__.return_value = "unchanged"
        driver.input_value.side_effect = ["", "apps:Microsoft Edge"]
        def capture(_frame, rect):
            if capture_blocker and (reason := capture_blocker()):
                raise CursorError(reason)
            return Image.new("RGB", (rect[2] - rect[0], rect[3] - rect[1]))

        driver.capture.side_effect = capture
        driver.escape_pressed.return_value = False
        driver.buttons_down.return_value = False
        driver.cursor.return_value = (110, 170)
        edge.opened_frame.return_value = "browser"
        edge.selected_tab.side_effect = ["original", "new"]
        edge.address.return_value = ""
        steps = []
        with (
            TemporaryDirectory() as directory,
            patch("anywhere.desktop_search_task.RUNTIME", Path(directory)),
            patch("anywhere.desktop_search_task.EdgeSearch", return_value=edge),
            patch("anywhere.desktop_search_task._read_app", return_value=SearchText("Microsoft Edge", (100, 160, 121, 181))),
        ):
            result = execute_search(job, "locator", plan, driver=driver, stopped=Event(),
                                    dispatch=lambda action: action(), update=steps.append)
        return result, steps

    def test_opened_edge_continues_through_real_workflow_boundaries(self):
        root = Mock()
        driver, edge = root.driver, root.edge
        root.configure_mock(**{"driver.clear_search_area.return_value": MagicMock()})
        result, states = self.run_workflow(edge, driver)
        events = [event[0] for event in root.mock_calls]
        expected = ["driver.send_left_click", "edge.new_tab", "edge.focus_search", "edge.type_search", "edge.submit", "edge.results_visible"]
        self.assertEqual([event for event in events if event in expected], expected)
        self.assertTrue(result["searched"])
        self.assertEqual(states[-1], ("done",) * 7)

    def test_keeps_opening_steps_but_does_not_submit_if_search_field_changes(self):
        driver, edge = MagicMock(), Mock()
        edge.type_search.side_effect = Rejected("edge_search_field_not_ready")
        result, states = self.run_workflow(edge, driver)
        edge.submit.assert_not_called()
        self.assertEqual(result["error"], "edge_search_field_not_ready")
        self.assertEqual(states[-1], ("done",) * 5 + ("failed", "pending"))

    def test_initial_search_transition_does_not_permit_a_click_on_a_covered_window(self):
        for reasons, expected in (
            (["task_window_covered"], None),
            (["task_window_covered", "task_window_changed"], "task_window_changed"),
            ([None, "task_window_covered"], "task_window_covered"),
        ):
            with self.subTest(reasons=reasons):
                driver, edge = MagicMock(), Mock()
                blockers = iter(reasons)
                result, _states = self.run_workflow(edge, driver, capture_blocker=lambda: next(blockers, None))
                self.assertEqual(result.get("error"), expected)
                self.assertEqual(driver.send_left_click.call_count, int(expected is None))
