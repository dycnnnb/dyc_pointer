import http.client
import json
import hashlib
import os
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from threading import Event, Thread
import unittest
from unittest.mock import patch

from server import APP, MAX_DEMO_RUNS, LocalServer


BACKEND = Path(os.environ.get("ANYWHERE_TEST_BACKEND", APP.parent.parent / "backend"))


class BridgeTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        self.root = Path(folder)
        self.app = self.root / "app"
        self.app.mkdir()
        (self.app / "index.html").write_text("<!doctype html><title>Test</title>", encoding="utf-8")
        (self.app / "server.py").touch()
        assets = self.app / "assets"
        assets.mkdir()
        (assets / "icon.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg"/>', encoding="utf-8")

    def start(self, backend=BACKEND, base_model=None):
        self.server = self.enterContext(LocalServer(0, backend, self.app, base_model=base_model))
        thread = Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02})
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=20)
        try:
            connection.request(method, path, body, headers or {})
            response = connection.getresponse()
            data = response.read()
            if data and response.headers.get_content_type() == "application/json":
                data = json.loads(data)
            return response.status, data, response.headers
        finally:
            connection.close()

    def post(self, path, body, **headers):
        return self.request("POST", path, body, {
            "Content-Type": "application/json", "Origin": self.server.origin, **headers,
        })

    def test_static_allowlist_and_browser_policy(self):
        self.start()
        status, data, headers = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b"<title>Test", data)
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        status, _, headers = self.request("GET", "/assets/icon.svg")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "image/svg+xml")
        for path in ("/server.py", "/assets/../server.py", "/assets/%2e%2e/server.py", "/assets/"):
            with self.subTest(path=path):
                self.assertEqual(self.request("GET", path)[0], 404)
        self.assertEqual(self.request("HEAD", "/")[1], b"")

    def test_host_origin_and_media_type_are_enforced(self):
        self.start()
        self.assertEqual(self.request("GET", "/api/status", headers={"Host": "elsewhere.test"})[:2],
                         (403, {"error": "forbidden"}))
        self.assertEqual(self.post("/api/check", "{}", Origin="http://example.test")[:2],
                         (403, {"error": "forbidden"}))
        self.assertEqual(self.post("/api/check", "{}", **{"Sec-Fetch-Site": "same-site"})[0], 403)
        self.assertEqual(self.post("/api/check", "{}", **{"Content-Type": "text/plain"})[0], 400)
        self.assertEqual(self.request("GET", "/api/demo")[0], 405)
        self.assertEqual(self.post("/api/status", "{}")[0], 405)

    def test_rejects_invalid_bodies_before_calling_worker(self):
        self.start()
        with patch.object(self.server.diagnostics, "_run_worker") as worker:
            for body in ("{}", "[1]", "not-json", '{"runs":true}', '{"runs":1.0}', '{"runs":0}',
                         '{"runs":6}', '{"runs":NaN}', '{"runs":1,"runs":2}',
                         '{"runs":1,"prompt":"type this"}', " " * 1025, b"\xff"):
                with self.subTest(body=body[:80]):
                    self.assertEqual(self.post("/api/demo", body)[:2], (400, {"error": "invalid_request"}))
            self.assertEqual(self.post("/api/check", '{"path":"C:/private"}')[0], 400)
            worker.assert_not_called()

    def test_missing_backend_does_not_prevent_static_ui(self):
        self.start(self.root / "absent-backend")
        _, payload, _ = self.request("GET", "/api/status")
        self.assertIs(payload["backend_available"], False)
        self.assertIs(payload["simulation_available"], False)
        self.assertIs(payload["real_inference_available"], False)
        self.assertIs(payload["desktop_available"], False)
        self.assertEqual(self.post("/api/check", "{}")[:2], (503, {"error": "backend_unavailable"}))
        self.assertEqual(self.request("GET", "/")[0], 200)

    @unittest.skipUnless((BACKEND / "anywhere" / "orchestrator.py").is_file(), "local backend not available")
    def test_actual_backend_bridge(self):
        self.start()
        _, payload, _ = self.request("GET", "/api/status")
        self.assertIs(payload["backend_available"], True)
        self.assertIs(payload["simulation_available"], True)
        self.assertIs(payload["real_inference_available"], False)
        self.assertIs(payload["desktop_available"], False)
        self.assertEqual(payload["limits"]["max_demo_runs"], MAX_DEMO_RUNS)
        status, result, _ = self.post("/api/check", "{}")
        self.assertEqual(status, 200)
        self.assertEqual(result["provider"], "gguf")
        self.assertIs(result["inference_verified"], False)
        self.assertEqual(len(result["checks"]), 4)
        self.assertTrue(all("path" not in item for item in result["checks"]))

        status, result, _ = self.post("/api/demo", json.dumps({"runs": MAX_DEMO_RUNS}))
        self.assertEqual(status, 200)
        self.assertIs(result["simulation_only"], True)
        self.assertEqual((result["runs"], result["passed"], result["failed"]), (MAX_DEMO_RUNS, MAX_DEMO_RUNS, 0))
        self.assertTrue(all(row["status"] == "pass" for row in result["results"]))
        for trial in result["results"]:
            self.assertLessEqual(len(trial["nodes"]), 20)
            self.assertEqual(trial["nodes"][-1]["node"], "verify_final")
            self.assertTrue(any(node.get("screen_point") == [320, 440] for node in trial["nodes"]))
        self.assertGreaterEqual(result["elapsed_ms"]["p95"], result["elapsed_ms"]["p50"])

    @unittest.skipUnless((BACKEND / "anywhere" / "orchestrator.py").is_file(), "local backend not available")
    def test_hf_asset_provider_uses_only_the_configured_path(self):
        base = self.root / "base"
        base.mkdir()
        config = {
            "model_type": "qwen3_vl",
            "text_config": {"hidden_size": 4096, "intermediate_size": 12288, "num_hidden_layers": 36},
            "vision_config": {"depth": 27},
        }
        (base / "config.json").write_text(json.dumps(config), encoding="utf-8")
        metadata = b'{"tensor":{"dtype":"U8","shape":[1],"data_offsets":[0,1]}}'
        (base / "model.safetensors").write_bytes(struct.pack("<Q", len(metadata)) + metadata + b"\0")
        self.start(base_model=base)
        status = self.request("GET", "/api/v1/capabilities")[1]
        self.assertEqual(status["assets"], {"providers": ["gguf", "hf-lora"], "hf_base_configured": True})

        code, assets, _ = self.post("/api/v1/assets/check", '{"provider":"hf-lora"}')
        self.assertEqual(code, 200)
        self.assertEqual(assets["provider"], "hf-lora")
        self.assertIs(assets["inference_verified"], False)
        self.assertEqual(next(check for check in assets["checks"] if check["name"] == "hf_base")["status"], "pass")
        self.assertTrue(all("path" not in item for item in assets["checks"]))
        self.assertEqual(self.post("/api/v1/assets/check", '{"provider":"hf-lora","base_model":"D:/fake"}')[0], 400)
        self.assertEqual(self.post("/api/check", '{"provider":"hf-lora"}')[0], 400)

    @unittest.skipUnless((BACKEND / "anywhere" / "orchestrator.py").is_file(), "local backend not available")
    def test_hf_without_base_does_not_use_gguf(self):
        self.start()
        code, assets, _ = self.post("/api/v1/assets/check", '{"provider":"hf-lora"}')
        self.assertEqual(code, 200)
        self.assertIs(assets["passed"], False)
        base = next(check for check in assets["checks"] if check["name"] == "hf_base")
        self.assertEqual(base["reason"], "local_base_path_required")

    @unittest.skipUnless((BACKEND / "anywhere" / "orchestrator.py").is_file(), "local backend not available")
    def test_versioned_task_roundtrip_and_explicit_live_rejection(self):
        self.start()
        code, capabilities, _ = self.request("GET", "/api/v1/capabilities")
        self.assertEqual(code, 200)
        self.assertEqual(capabilities["api_version"], 1)
        self.assertIs(capabilities["task_integration_available"], True)

        value = "中文🧪\n" + "工作区" * 600 + " "
        task = {"instruction": value, "mode": "assist", "execution": "simulation"}
        status, result, _ = self.post("/api/v1/tasks", json.dumps(task, ensure_ascii=False).encode("utf-8"))
        self.assertEqual(status, 200)
        self.assertTrue(result["simulation_only"])
        self.assertEqual((result["mode"], result["execution"], result["status"]), ("assist", "simulation", "pass"))
        self.assertEqual(result["verified_text_sha256"], hashlib.sha256(value.encode("utf-8")).hexdigest())
        self.assertNotIn(value, json.dumps(result, ensure_ascii=False))
        self.assertEqual(result["nodes"][-1]["node"], "verify_final")
        self.assertTrue(any(node.get("screen_point") == [320, 440] for node in result["nodes"]))
        self.assertEqual(self.post("/api/v1/tasks", json.dumps({**task, "execution": "live"}))[:2],
                         (501, {"error": "live_execution_unavailable"}))
        self.assertEqual(self.post("/api/v1/tasks", json.dumps({**task, "instruction": "字" * 2001}))[0], 400)
        self.assertEqual(self.post("/api/v1/tasks", json.dumps({**task, "runs": 2}))[0], 400)

    @unittest.skipUnless((BACKEND / "anywhere" / "orchestrator.py").is_file(), "local backend not available")
    def test_single_slot_has_no_queue(self):
        self.start()
        entered, release = Event(), Event()
        responses = []

        def worker(_command, _runs):
            entered.set()
            if not release.wait(4):
                raise RuntimeError("test did not release the diagnostic worker")
            return {"fixture": True}

        with patch.object(self.server.diagnostics, "_run_worker", side_effect=worker) as mock_worker:
            first = Thread(target=lambda: responses.append(self.post("/api/check", "{}")))
            first.start()
            try:
                self.assertTrue(entered.wait(2))
                self.assertIs(self.request("GET", "/api/status")[1]["busy"], True)
                self.assertEqual(self.post("/api/demo", '{"runs":1}')[:2], (409, {"error": "busy"}))
            finally:
                release.set()
                first.join(5)
            self.assertEqual(responses[0][:2], (200, {"fixture": True}))
            self.assertIs(self.request("GET", "/api/status")[1]["busy"], False)
            mock_worker.assert_called_once()

    def test_timeout_reaps_worker_and_releases_slot(self):
        backend = self.root / "backend"
        package = backend / "anywhere"
        model = package / "model"
        model.mkdir(parents=True)
        (package / "__init__.py").touch()
        (package / "contracts.py").write_text("class Status:\n    PASS = 'pass'\n", encoding="utf-8")
        (model / "assets.py").write_text("from time import sleep\nsleep(60)\n", encoding="utf-8")
        self.start(backend)
        with patch("server.TIMEOUT_SECONDS", 0.5):
            self.assertEqual(self.post("/api/check", "{}")[:2], (504, {"error": "timeout"}))
        _, payload, _ = self.request("GET", "/api/status")
        self.assertIs(payload["busy"], False)
        (model / "assets.py").write_text("def inspect_assets(*args):\n    return []\n", encoding="utf-8")
        self.assertEqual(self.post("/api/check", "{}")[0], 200)


if __name__ == "__main__":
    unittest.main()
