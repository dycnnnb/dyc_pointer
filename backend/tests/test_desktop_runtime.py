from contextlib import nullcontext
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from dataclasses import replace
from unittest.mock import Mock, patch

from anywhere.model import desktop_runtime as runtime
from anywhere.model import gpu


class DesktopRuntimeTests(unittest.TestCase):
    def setUp(self):
        self.files = runtime.LocalModel(
            Path("llama-server.exe"), Path("base.gguf"), Path("mmproj.gguf"), Path("trained.gguf")
        )

    def test_engine_cannot_expand_context_or_offload(self):
        args = runtime.engine_args(self.files, 3100, "one-time-token")
        for flag, value in (("--host", "127.0.0.1"), ("-ngl", "0"), ("--device", "none"),
                            ("--cache-ram", "0"), ("--ctx-checkpoints", "0"),
                            ("-c", "2048"), ("-np", "1"), ("--lora", "trained.gguf")):
            self.assertEqual(args[args.index(flag) + 1], value)
        self.assertIn("--no-webui", args)
        self.assertIn("--no-mmproj-offload", args)

    def test_adapter_must_match_path_and_be_applied(self):
        self.assertIsNotNone(runtime._adapter_record([{"path": "trained.gguf", "scale": 1}], self.files.adapter, 1))
        self.assertIsNone(runtime._adapter_record([{"path": "trained.gguf", "scale": 0}], self.files.adapter, 1))
        self.assertIsNone(runtime._adapter_record([{"path": "other.gguf", "scale": 1}], self.files.adapter, 1))

    def test_one_vision_engine_runs_base_plan_then_verified_locator(self):
        job = runtime.InferenceJob()
        child = Mock()
        child.poll.return_value = None
        scale = 1
        completed_at = []

        def launch(*_args):
            job._child = child
            return 3100, "key"

        def request(_port, _token, method, path, body=None, _timeout=None):
            nonlocal scale
            if path == "/lora-adapters":
                if method == "POST":
                    self.assertEqual(body[0]["id"], 0)
                    scale = body[0]["scale"]
                    return 200, {"success": True}
                return 200, [{"id": 0, "path": "trained.gguf", "scale": scale}]
            if path == "/slots/0?action=erase":
                return 200, {"id_slot": 0, "n_erased": 3}
            self.assertEqual(path, "/v1/chat/completions")
            completed_at.append(scale)
            return 200, {"choices": [{"message": {"content": "result"}}]}

        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", side_effect=nullcontext) as mutex,
            patch.object(runtime, "available_ram", return_value=runtime.MIN_FREE_RAM),
            patch.object(runtime, "image_data_url", return_value="data:image/png;base64,test"),
            patch.object(runtime, "_local_request", side_effect=request),
            patch.object(job, "_launch", side_effect=launch) as start,
            patch.object(job, "_ready"),
            patch.object(job, "_reap"),
        ):
            try:
                plan = job.run(self.files, "plan", keep_warm=True, apply_adapter=False)
                point = job.run(self.files, "locate", b"pixels", keep_warm=True)
                again = job.run(self.files, "plan again", keep_warm=True, apply_adapter=False)
                self.assertFalse(plan.adapter_verified)
                self.assertTrue(point.adapter_verified)
                self.assertFalse(again.adapter_verified)
                self.assertTrue(point.timings.reused_engine and again.timings.reused_engine)
                self.assertEqual(completed_at, [0, 1, 0])
                self.assertIn("base_mode_verified", plan.log_path.read_text(encoding="utf-8"))
                self.assertIn("adapter_enabled", point.log_path.read_text(encoding="utf-8"))
                start.assert_called_once()
                mutex.assert_called_once()
            finally:
                job.close()

    def test_unverified_adapter_scale_blocks_completion_and_reaps_engine(self):
        job = runtime.InferenceJob()
        active = [{"id": 0, "path": "trained.gguf", "scale": 1}]
        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", side_effect=nullcontext),
            patch.object(runtime, "available_ram", return_value=runtime.MIN_FREE_RAM),
            patch.object(runtime, "_local_request", side_effect=[(200, active), (200, {"success": True}), (200, active)]) as api,
            patch.object(job, "_launch", return_value=(3100, "key")),
            patch.object(job, "_ready"),
            patch.object(job, "_reap") as reap,
        ):
            with self.assertRaisesRegex(runtime.InferenceError, "adapter_mode_not_verified"):
                job.run(self.files, "plan", keep_warm=True, apply_adapter=False)
            self.assertEqual([call.args[3] for call in api.call_args_list], ["/lora-adapters"] * 3)
            self.assertFalse(job.is_warm)
            reap.assert_called_once()

    def test_gpu_budget_matches_device_name_not_enumeration_order(self):
        devices = "Available devices:\n  Vulkan0: Radeon (4096 MiB)\n  Vulkan1: NVIDIA GeForce RTX 5060 Laptop GPU (8151 MiB)"
        name = "NVIDIA GeForce RTX 5060 Laptop GPU"
        chosen = gpu.choose_plan(devices, f"{name}, 5550", True)
        self.assertEqual((chosen.device, chosen.layers, chosen.projector_on_gpu), ("Vulkan1", 20, True))
        cpu_projector = gpu.choose_plan(devices, f"{name}, 4800", False)
        self.assertFalse(cpu_projector.projector_on_gpu)
        restricted = gpu.choose_plan(devices, f"{name}, 3350", True)
        self.assertEqual((restricted.layers, restricted.projector_on_gpu), (5, True))
        with self.assertRaisesRegex(ValueError, "insufficient_vram"):
            gpu.choose_plan(devices, f"{name}, 3100", True)
        with self.assertRaisesRegex(ValueError, "gpu_not_detected"):
            gpu.choose_plan(devices, "RTX 2070, 6000", False)

    def test_gpu_requires_reported_offload(self):
        plan = gpu.GPUPlan("Vulkan1", "RTX", 5550, 20, True)
        params = runtime.engine_args(replace(self.files, accelerator="gpu", gpu=plan), 3100, "key")
        self.assertEqual(params[params.index("--device") + 1], "Vulkan1")
        self.assertNotIn("--no-mmproj-offload", params)
        decoder = "Vulkan1\nload_tensors: offloaded 20/37 layers to GPU"
        self.assertTrue(gpu.verified_offload(plan, decoder + "\nmtmd_backends: using Vulkan1 backend"))
        self.assertFalse(gpu.verified_offload(plan, decoder + "\nmtmd_backends: using CPU backend"))
        self.assertFalse(gpu.verified_offload(plan, "Vulkan1\nload_tensors: offloaded 0/37 layers to GPU"))

    def test_supported_input_is_bounded(self):
        payload = runtime.request_payload("note", None, 8)
        self.assertEqual(payload["max_tokens"], 8)
        self.assertFalse(payload["cache_prompt"])
        for prompt, tokens in (("", 8), ("汉" * 1001, 8), ("test", 129), ("test", True)):
            with self.subTest(tokens=tokens, size=len(prompt)), self.assertRaises(runtime.InferenceError):
                runtime.request_payload(prompt, None, tokens)

    def test_grammar_is_only_set_when_explicitly_requested(self):
        from anywhere.model.output_parser import NATIVE_CLICK_GRAMMAR

        self.assertNotIn("grammar", runtime.request_payload("ordinary chat", None, 8))
        payload = runtime.request_payload("grounded click", None, 36, grammar=NATIVE_CLICK_GRAMMAR)
        self.assertEqual(payload["grammar"], NATIVE_CLICK_GRAMMAR)

    def test_follow_up_uses_structured_turns_with_the_same_byte_budget(self):
        payload = runtime.request_payload("follow-up", None, 8, history=(("question", "reply"),))
        self.assertEqual(payload["messages"], [
            {"role": "user", "content": "question"},
            {"role": "assistant", "content": "reply"},
            {"role": "user", "content": "follow-up"},
        ])
        with self.assertRaisesRegex(runtime.InferenceError, "invalid_prompt"):
            runtime.request_payload("follow-up", None, 8, history=(("question", "汉" * 1000),))

    def test_low_memory_does_not_create_model_process(self):
        job = runtime.InferenceJob()
        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", return_value=nullcontext()),
            patch.object(runtime, "available_ram", return_value=1),
            patch.object(job, "_launch") as start,
        ):
            with self.assertRaisesRegex(runtime.InferenceError, "insufficient_ram") as checked:
                job.run(self.files, "private text")
            self.assertNotIn("private text", checked.exception.log_path.read_text(encoding="utf-8"))
            start.assert_not_called()

    def test_generated_text_is_not_logged_and_model_is_reaped(self):
        job = runtime.InferenceJob()
        responses = [
            (200, [{"path": "trained.gguf", "scale": 1}]),
            (200, {"choices": [{"message": {"content": "model reply"}}]}),
        ]
        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", return_value=nullcontext()),
            patch.object(runtime, "available_ram", return_value=runtime.MIN_FREE_RAM),
            patch.object(runtime, "_local_request", side_effect=responses),
            patch.object(job, "_launch", return_value=(3100, "key")),
            patch.object(job, "_ready"),
            patch.object(job, "_reap") as reap,
        ):
            result = job.run(self.files, "private text")
            self.assertTrue(result.adapter_verified)
            self.assertEqual(result.text, "model reply")
            traces = result.log_path.read_text(encoding="utf-8")
            self.assertNotIn("private text", traces)
            self.assertNotIn("model reply", traces)
            reap.assert_called_once()

    def test_cancel_after_start_never_reuses_a_result(self):
        job = runtime.InferenceJob()
        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", return_value=nullcontext()),
            patch.object(runtime, "available_ram", return_value=runtime.MIN_FREE_RAM),
            patch.object(job, "_launch", return_value=(3100, "key")),
            patch.object(job, "_ready", side_effect=job._check_cancel),
            patch.object(job, "_reap") as reap,
        ):
            def launch(*_args):
                job.cancel()
                return 3100, "key"
            job._launch.side_effect = launch
            with self.assertRaisesRegex(runtime.InferenceError, "inference_cancelled"):
                job.run(self.files, "cancel me")
            reap.assert_called_once()

    def test_invalid_timings_are_not_logged_as_measurements(self):
        timings = runtime.InferenceTimings.from_response(
            {"timings": {"prompt_ms": float("nan"), "predicted_ms": 41.3,
                         "prompt_n": True, "predicted_n": 6, "cache_n": -1}},
            reused=True, startup_ms=0, request_ms=60,
        )
        self.assertIsNone(timings.prompt_ms)
        self.assertEqual(timings.decode_ms, 41.3)
        self.assertIsNone(timings.prompt_tokens)
        self.assertEqual(timings.generated_tokens, 6)
        self.assertIsNone(timings.cached_tokens)

    def test_reuse_requires_clean_context_and_matching_model(self):
        job = runtime.InferenceJob()
        child = Mock()
        child.poll.return_value = None
        completion = {"choices": [{"message": {"content": "local reply"}}],
                      "timings": {"prompt_ms": 11, "predicted_ms": 21, "cache_n": 0}}

        def launch(*_args):
            job._child = child
            return 3100, "key"

        def request(_port, _token, _method, path, *_args):
            if path == "/lora-adapters":
                return 200, [{"path": "trained.gguf", "scale": 1}]
            if path == "/slots/0?action=erase":
                return 200, {"id_slot": 0, "n_erased": 37}
            return 200, completion

        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", side_effect=nullcontext) as mutex,
            patch.object(runtime, "available_ram", return_value=runtime.MIN_FREE_RAM),
            patch.object(runtime, "_local_request", side_effect=request) as api,
            patch.object(job, "_launch", side_effect=launch) as start,
            patch.object(job, "_ready"),
            patch.object(job, "_reap") as reap,
        ):
            self.addCleanup(job.close)
            cold = job.run(self.files, "private first", keep_warm=True)
            warm = job.run(self.files, "private second", keep_warm=True)
            self.assertFalse(cold.timings.reused_engine)
            self.assertTrue(warm.timings.reused_engine)
            self.assertEqual((warm.timings.startup_ms, warm.timings.prompt_ms, warm.timings.decode_ms), (0, 11, 21))
            start.assert_called_once()
            mutex.assert_called_once()
            reap.assert_not_called()
            events = [json.loads(line) for line in warm.log_path.read_text(encoding="utf-8").splitlines()]
            self.assertIn(("model_load", "skipped"), {(row["node"], row["status"]) for row in events})
            posts = [call.args[4] for call in api.call_args_list if call.args[3] == "/v1/chat/completions"]
            self.assertEqual([post["messages"] for post in posts], [
                [{"role": "user", "content": "private first"}],
                [{"role": "user", "content": "private second"}],
            ])
            different = job.run(replace(self.files, adapter=None), "switch model")
            self.assertFalse(different.timings.reused_engine)
            self.assertEqual(start.call_count, 2)
            self.assertEqual(reap.call_count, 2)

    def test_context_clear_failure_does_not_keep_model(self):
        job = runtime.InferenceJob()
        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "exclusive_inference", return_value=nullcontext()),
            patch.object(runtime, "available_ram", return_value=runtime.MIN_FREE_RAM),
            patch.object(runtime, "_local_request", side_effect=[
                (200, {"choices": [{"message": {"content": "advice"}}]}),
                (501, {"error": "not supported"}),
            ]),
            patch.object(job, "_launch", return_value=(3100, "key")),
            patch.object(job, "_ready"),
            patch.object(job, "_reap") as reap,
        ):
            result = job.run(replace(self.files, adapter=None), "one task", keep_warm=True)
            self.assertFalse(result.retained)
            self.assertFalse(job.is_warm)
            self.assertIn("context_not_cleared_unloading", result.log_path.read_text(encoding="utf-8"))
            reap.assert_called_once()

    def test_warm_gpu_pressure_releases_without_sending_or_retrying(self):
        job = runtime.InferenceJob()
        model = replace(self.files, accelerator="gpu")
        plan = gpu.GPUPlan("Vulkan0", "RTX", 5550, 20, True)
        job._engine = runtime._LiveEngine((model, False), plan, 3100, "key", True)
        job._child = Mock()
        job._child.poll.return_value = None
        cleanup = Mock()
        job._stack.callback(cleanup)
        with (
            TemporaryDirectory() as directory,
            patch.object(runtime, "RUNTIME", Path(directory)),
            patch.object(runtime, "available_ram", return_value=runtime.WARM_FREE_RAM),
            patch.object(runtime, "free_gpu_mib", return_value=runtime.WARM_FREE_VRAM_MIB - 1),
            patch.object(runtime, "_local_request") as api,
            patch.object(job, "_launch") as launch,
        ):
            with self.assertRaisesRegex(runtime.InferenceError, "warm_memory_pressure") as failure:
                job.run(model, "do not send", keep_warm=True)
            records = failure.exception.log_path.read_text(encoding="utf-8")
            self.assertIn('"node":"preflight","status":"fail"', records)
            self.assertNotIn("do not send", records)
        self.assertFalse(job.is_warm)
        cleanup.assert_called_once()
        api.assert_not_called()
        launch.assert_not_called()
