"""Bounded click dispatch and independent receipt verification."""

from time import perf_counter

from ..contracts import Status
from .cursor import CursorError, CursorRun
from .win_click import ClickDispatchError, WinClick


RECEIPT_SECONDS = 0.6


class ClickAttempt:
    def __init__(self, landing: CursorRun):
        self.landing = landing
        self.started = perf_counter()
        self.deadline = None
        self.channel: WinClick | None = None
        self.reason: str | None = None
        self.events_sent = 0
        self.attempted = False

    def _record(self, node: str, status: Status, reason: str, **details) -> None:
        log = self.landing.log
        log.write(node, status, reason, (perf_counter() - self.started) * 1000,
                  task_id=log.run_id, observation_id=log.run_id, details=details or None)

    def _end(self, status: Status, reason: str) -> Status:
        self.reason = reason
        self.close()
        self._record("click_result", status, reason, events_sent=self.events_sent)
        return status

    def dispatch(self) -> Status | None:
        if self.attempted or self.reason is not None:
            raise CursorError("click_already_attempted")
        self.attempted = True
        node = "click_precheck"
        try:
            target = self.landing.landing_for_click()
            self.channel = WinClick(self.landing.driver, target)
            self._record(node, Status.PASS, "owned_target_and_landing_rechecked")
            node = "send_click"
            self.channel.send()
            self.events_sent = 2
            self.deadline = perf_counter() + RECEIPT_SECONDS
            self._record(node, Status.PASS, "win32_click_pair_sent", events_sent=2)
            return None
        except CursorError as error:
            self.events_sent = error.events if isinstance(error, ClickDispatchError) else 0
            released = error.released if isinstance(error, ClickDispatchError) else None
            outcome = Status.UNKNOWN if self.events_sent else Status.FAIL
            self._record(node, outcome, str(error), events_sent=self.events_sent, recovery_released=released)
            return self._end(outcome, str(error))

    def poll(self) -> Status | None:
        if self.deadline is None or self.reason is not None or self.channel is None:
            raise CursorError("click_not_pending")
        if perf_counter() >= self.deadline:
            self._record("verify_click", Status.UNKNOWN, "click_receipt_timeout")
            return self._end(Status.UNKNOWN, "click_receipt_timeout")
        if self.channel.received():
            self._record("verify_click", Status.PASS, "tagged_press_and_target_release_received")
            return self._end(Status.PASS, "click_verified")
        return None

    def target_released(self) -> None:
        if self.deadline is not None and perf_counter() < self.deadline and self.channel is not None:
            self.channel.note_target_release()

    def cancel(self) -> Status:
        if self.reason is not None:
            raise CursorError("click_not_pending")
        if self.events_sent:
            return self._end(Status.UNKNOWN, "click_sent_confirmation_stopped")
        return self._end(Status.FAIL, "cursor_cancelled")

    def close(self) -> None:
        if self.channel is not None:
            self.channel.close()
            self.channel = None
