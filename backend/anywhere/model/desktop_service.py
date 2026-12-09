"""Keep one verified engine on its owning thread for a bounded idle period."""

from concurrent.futures import Future
from dataclasses import dataclass
from pathlib import Path
from threading import Condition, Thread
from time import monotonic
from typing import Callable, TypeVar

from .desktop_runtime import InferenceError, InferenceJob, InferenceResult, LocalModel, OUTPUT_TOKENS


IDLE_SECONDS = 45.0
T = TypeVar("T")


@dataclass(frozen=True)
class _Request:
    run: Callable[[InferenceJob], object]
    future: Future


class DesktopInferenceService:
    def __init__(self, idle_seconds: float = IDLE_SECONDS,
                 on_release: Callable[[], None] = lambda: None):
        self._idle_seconds = idle_seconds
        self._on_release = on_release
        self._condition = Condition()
        self._pending: _Request | None = None
        self._job: InferenceJob | None = None
        self._running = False
        self._release = False
        self._closed = False
        self._thread = Thread(target=self._worker, name="local-inference", daemon=False)
        self._thread.start()

    def submit(self, model: LocalModel, prompt: str, image: Path | None = None, *,
               tokens: int = OUTPUT_TOKENS,
               history: tuple[tuple[str, str], ...] = (),
               update: Callable[[str], None] = lambda _node: None) -> Future[InferenceResult]:
        return self.submit_workflow(
            lambda job: job.run(model, prompt, image, tokens=tokens, keep_warm=True, history=history, update=update),
        )

    def submit_workflow(self, run: Callable[[InferenceJob], T]) -> Future[T]:
        with self._condition:
            if self._closed:
                raise InferenceError("inference_cancelled")
            if self._running or self._pending is not None:
                raise InferenceError("inference_busy")
            future: Future[T] = Future()
            self._pending = _Request(run, future)
            self._condition.notify()
            return future

    def stop(self) -> None:
        with self._condition:
            pending = self._stop_locked()
        if pending:
            pending.future.cancel()

    def shutdown(self) -> None:
        with self._condition:
            self._closed = True
            pending = self._stop_locked()
        if pending:
            pending.future.cancel()

    def join(self, timeout: float | None = None) -> bool:
        self._thread.join(timeout)
        return not self._thread.is_alive()

    def _stop_locked(self) -> _Request | None:
        pending, self._pending = self._pending, None
        if self._running and self._job:
            self._job.cancel()
        self._release = True
        self._condition.notify()
        return pending

    def _worker(self) -> None:
        deadline = None
        try:
            while True:
                with self._condition:
                    self._condition.wait_for(
                        lambda: self._closed or self._release or self._pending is not None,
                        timeout=None if deadline is None else max(0, deadline - monotonic()),
                    )
                    if self._closed:
                        break
                    expired = deadline is not None and monotonic() >= deadline
                    if self._release or expired:
                        release, self._job = self._job, None
                        self._release = False
                        deadline = None
                        request = None
                    else:
                        request, self._pending = self._pending, None
                        if request is None or not request.future.set_running_or_notify_cancel():
                            continue
                        self._job = self._job or InferenceJob()
                        self._running = True
                        release = None

                if release:
                    release.close()
                    self._on_release()
                if request is None:
                    continue

                error = None
                result = None
                job = self._job
                try:
                    result = request.run(job)
                except Exception as caught:
                    error = caught
                finally:
                    with self._condition:
                        self._running = False
                        if job.is_warm:
                            deadline = monotonic() + self._idle_seconds
                        else:
                            self._job = None
                            deadline = None
                if error is not None:
                    request.future.set_exception(error)
                else:
                    request.future.set_result(result)
        finally:
            if self._job:
                self._job.close()
