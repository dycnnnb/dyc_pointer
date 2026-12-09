from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path
from threading import Event, Thread
from types import SimpleNamespace
import unittest
from unittest.mock import ANY, Mock, patch

from anywhere.desktop_chat import CODE_PREFIX, ChatBridge
from anywhere.desktop_plan import Plan
from anywhere.model.desktop_runtime import InferenceError


class DesktopChatTests(unittest.TestCase):
    def setUp(self):
        self.service = Mock()
        self.bridge = ChatBridge(self.service)
        self.future = Future()
        self.service.submit.return_value = self.future

    def test_sends_current_prompt_and_picker_selected_image_to_inference(self):
        self.bridge._pick = lambda: ("C:/local/selected.png",)
        self.assertEqual(self.bridge.pick_image(), {"name": "selected.png"})
        self.future.set_result(SimpleNamespace(text="Result", device="CPU", elapsed_s=1.25))
        with patch("anywhere.desktop_chat.resolve_model", return_value="resolved") as resolve:
            result = self.bridge.send("  Show code  ", "base", "cpu", True)
        resolve.assert_called_once_with("base", "cpu")
        self.service.submit.assert_called_once_with("resolved", CODE_PREFIX + "Show code", Path("C:/local/selected.png"),
                                                  history=(), update=ANY)
        self.assertEqual(result, {"text": "Result", "device": "CPU", "seconds": 1.25})
        self.assertEqual(self.bridge.clear_image(), {"ok": True})

    def test_validates_prompt_and_backend_options_before_resolving_model(self):
        with patch("anywhere.desktop_chat.resolve_model") as resolve:
            for prompt, mode, device, code in [
                (" ", "base", "cpu", False), ("é" * 1501, "base", "cpu", False),
                ("\ud800", "base", "cpu", False), ("hi", "model/path", "cpu", False),
                ("hi", "base", "remote", False), ("hi", "base", "cpu", "true"),
            ]:
                self.assertEqual(self.bridge.send(prompt, mode, device, code), {"error": "invalid_prompt"})
            resolve.assert_not_called()

    @patch("anywhere.desktop_chat.resolve_model", return_value="resolved")
    def test_stop_invalidates_racing_result_and_blocks_second_request(self, _resolve):
        submitted = Event()

        def submit(*_args, **_kwargs):
            submitted.set()
            return self.future

        self.service.submit.side_effect = submit
        result = []
        worker = Thread(target=lambda: result.append(self.bridge.send("one", "base", "cpu", False)))
        worker.start()
        try:
            self.assertTrue(submitted.wait(2))
            self.assertEqual(self.bridge.progress(), "preflight")
            self.service.submit.call_args.kwargs["update"]("model_load")
            self.assertEqual(self.bridge.progress(), "model_load")
            self.assertEqual(self.bridge.send("two", "base", "cpu", False), {"error": "inference_busy"})
            self.assertEqual(self.bridge.stop(), {"stopped": True})
            self.assertEqual(self.bridge.progress(), "cancelling")
            self.service.stop.assert_called_once()
        finally:
            self.future.set_result(SimpleNamespace(text="Late result", device="CPU", elapsed_s=1))
            worker.join(2)
        self.assertEqual(result, [{"error": "inference_cancelled"}])
        self.assertEqual(self.bridge.progress(), "idle")

    def test_backend_error_is_not_shown_as_an_answer(self):
        self.future.set_exception(InferenceError("insufficient_ram"))
        with patch("anywhere.desktop_chat.resolve_model", return_value="resolved"):
            self.assertEqual(self.bridge.send("test", "base", "cpu", False), {"error": "insufficient_ram"})

    @patch("anywhere.desktop_chat.resolve_model", return_value="resolved")
    def test_bounded_history_and_attachment_are_reset_by_new_chat(self, _resolve):
        self.bridge._pick = lambda: ("C:/local/selected.png",)
        self.bridge.pick_image()
        self.future.set_result(SimpleNamespace(text="answer", device="CPU", elapsed_s=1))
        self.bridge.send("previous", "base", "cpu", True)
        self.bridge.send("汉" * 1000, "base", "cpu", False)
        self.assertEqual(self.service.submit.call_args.kwargs["history"], ())
        self.assertIsNone(self.service.submit.call_args.args[2])
        self.bridge.send("follow up", "base", "cpu", False)
        self.assertEqual(self.service.submit.call_args.kwargs["history"], ())
        self.bridge.send("one more", "base", "cpu", False)
        self.assertEqual(self.service.submit.call_args.kwargs["history"], (("follow up", "answer"),))
        self.assertEqual(self.bridge.new_chat(), {"ok": True})
        self.bridge.send("fresh", "base", "cpu", False)
        self.assertEqual(self.service.submit.call_args.kwargs["history"], ())

    @patch("anywhere.desktop_chat.WindowsSearch")
    @patch("anywhere.desktop_chat.execute_search", return_value={"opened": "WeChat"})
    @patch("anywhere.desktop_chat.make_plan", return_value=Plan("WeChat", ("微信",), ("Search", "Type", "Click", "Verify")))
    @patch("anywhere.desktop_chat.resolve_model", side_effect=lambda profile, _device: profile)
    def test_only_a_valid_one_use_plan_can_reach_real_search(self, _resolve, planner, execute, _driver):
        job = object()

        with ThreadPoolExecutor(max_workers=1) as workers:
            self.service.submit_workflow.side_effect = lambda run: workers.submit(run, job)
            self.bridge._chat_hwnd = 7
            plan = self.bridge.plan_task("open my wechat", "gpu")
            planner.assert_called_once_with(job, "base", "open my wechat", locator="best-v6")
            self.assertEqual(plan["steps"], ["Search", "Type", "Click", "Verify"])
            execute.assert_not_called()
            self.assertEqual(self.bridge.execute_task("wrong"), {"error": "task_no_plan"})
            self.assertEqual(self.bridge.execute_task(plan["id"]), {"opened": "WeChat"})
            self.assertEqual(execute.call_args.args[:3], (job, "best-v6", planner.return_value))
            self.assertEqual(self.bridge.execute_task(plan["id"]), {"error": "task_no_plan"})
            execute.assert_called_once()


