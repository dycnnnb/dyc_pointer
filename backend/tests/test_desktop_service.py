from pathlib import Path
from threading import Event, get_ident
import unittest
from unittest.mock import patch

from anywhere.model.desktop_runtime import InferenceError, LocalModel
from anywhere.model.desktop_service import DesktopInferenceService


class _FakeJob:
    def __init__(self):
        self.started = Event()
        self.stopped = Event()
        self.is_warm = False
        self.calls = []
        self.closed_by = None

    def run(self, _model, prompt, _image, *, tokens, keep_warm, history, update):
        self.calls.append((get_ident(), prompt))
        self.started.set()
        if prompt == "block":
            self.stopped.wait(3)
            self.close()
            raise InferenceError("inference_cancelled")
        self.is_warm = keep_warm
        return prompt

    def close(self):
        self.is_warm = False
        self.closed_by = get_ident()

    def cancel(self):
        self.stopped.set()


class DesktopServiceTests(unittest.TestCase):
    model = LocalModel(Path("engine"), Path("model"), Path("projector"))

    def service(self, **kwargs):
        service = DesktopInferenceService(**kwargs)
        self.addCleanup(self.shutdown, service)
        return service

    def shutdown(self, service):
        service.shutdown()
        self.assertTrue(service.join(3))

    def test_requests_and_shutdown_use_same_owner(self):
        with patch("anywhere.model.desktop_service.InferenceJob", side_effect=_FakeJob) as factory:
            service = self.service()
            self.assertEqual(service.submit(self.model, "first").result(3), "first")
            self.assertEqual(service.submit(self.model, "second").result(3), "second")
            job = service._job
            self.shutdown(service)
            self.assertEqual([owner for owner, _ in job.calls], [job.closed_by] * 2)
            factory.assert_called_once()

    def test_idle_releases_before_next_request(self):
        released = Event()
        with patch("anywhere.model.desktop_service.InferenceJob", side_effect=_FakeJob) as factory:
            service = self.service(idle_seconds=0.03, on_release=released.set)
            service.submit(self.model, "first").result(3)
            self.assertTrue(released.wait(3))
            service.submit(self.model, "second").result(3)
            self.assertEqual(factory.call_count, 2)

    def test_active_cancel_rejects_concurrent_request_and_uses_fresh_job(self):
        active, fresh = _FakeJob(), _FakeJob()
        with patch("anywhere.model.desktop_service.InferenceJob", side_effect=[active, fresh]):
            service = self.service()
            running = service.submit(self.model, "block")
            self.assertTrue(active.started.wait(3))
            with self.assertRaisesRegex(InferenceError, "inference_busy"):
                service.submit(self.model, "overlap")
            service.stop()
            with self.assertRaisesRegex(InferenceError, "inference_cancelled"):
                running.result(3)
            self.assertEqual(service.submit(self.model, "next").result(3), "next")
            self.assertTrue(fresh.started.is_set())
