"""A bounded, interruptible move-only cursor trajectory."""

from dataclasses import asdict, dataclass
from math import ceil, hypot
from time import perf_counter
from typing import Protocol

from ..contracts import Rejected, Status
from ..diagnostics import RunLog
from ..perception.coordinates import CoordinateSpace, Geometry, NormalizedPoint, to_screen


Point = tuple[int, int]
Rect = tuple[int, int, int, int]
STEP_MS = 16
MAX_DISTANCE = 1400
MAX_SECONDS = 1.25
MAX_FRAMES = 36


class CursorError(Rejected):
    pass


def inside(point: Point, rect: Rect) -> bool:
    x, y = point
    left, top, right, bottom = rect
    return left <= x < right and top <= y < bottom


@dataclass(frozen=True)
class Target:
    window: int
    control: int
    window_rect: Rect
    control_rect: Rect
    dpi: int

    @property
    def point(self) -> Point:
        left, top, right, bottom = self.control_rect
        size = (right - left, bottom - top)
        geometry = Geometry((left, top), size, (self.dpi, self.dpi),
                            (0, 0, *size), size, (0, 0, 0, 0))
        return to_screen(NormalizedPoint(CoordinateSpace.CAPTURE_NORMALIZED, 0.5, 0.5), geometry)


class CursorDriver(Protocol):
    def observe(self, window: int, control: int) -> Target: ...
    def cursor(self) -> Point: ...
    def foreground(self) -> int: ...
    def buttons_down(self) -> bool: ...
    def hit(self, point: Point, hwnd: int) -> bool: ...
    def move(self, point: Point) -> None: ...


def trajectory(start: Point, finish: Point) -> tuple[Point, ...]:
    distance = hypot(finish[0] - start[0], finish[1] - start[1])
    if distance > MAX_DISTANCE:
        raise CursorError("cursor_distance_limit")
    if start == finish:
        return ()
    frames = min(MAX_FRAMES, max(10, ceil(distance / 22)))
    points = []
    previous = start
    for frame in range(1, frames + 1):
        t = frame / frames
        eased = t**3 * (10 - 15 * t + 6 * t**2)
        point = (round(start[0] + (finish[0] - start[0]) * eased),
                 round(start[1] + (finish[1] - start[1]) * eased))
        if point != previous:
            points.append(point)
            previous = point
    return tuple(points)


class CursorRun:
    """Revalidate physical ownership on every tick; a pass never grants click authority."""

    def __init__(self, driver: CursorDriver, window: int, control: int, log: RunLog):
        self.driver, self.window, self.control, self.log = driver, window, control, log
        self.target: Target | None = None
        self.nodes: tuple[Point, ...] = ()
        self.previous: Point | None = None
        self.index = 0
        self.started = perf_counter()
        self.done = False
        self.reason: str | None = None

    def _record(self, node: str, status: Status, reason: str, **details) -> None:
        self.log.write(node, status, reason, (perf_counter() - self.started) * 1000,
                       task_id=self.log.run_id, observation_id=self.log.run_id if self.target else None,
                       details=details or None)

    def _end(self, status: Status, reason: str) -> Status:
        self.done = True
        self.reason = reason
        self._record("cursor_result", status, reason, click_sent=False)
        return status

    def cancel(self) -> Status:
        if self.done:
            raise CursorError("cursor_run_closed")
        self._record("cursor_cancel", Status.FAIL, "cursor_cancelled")
        return self._end(Status.FAIL, "cursor_cancelled")

    def landing_for_click(self) -> Target:
        if self.reason != "cursor_ready_without_click" or self.target is None:
            raise CursorError("click_landing_missing")
        self._guard()
        return self.target

    def _guard(self) -> None:
        if perf_counter() - self.started > MAX_SECONDS:
            raise CursorError("cursor_timeout")
        if self.driver.foreground() != self.window:
            raise CursorError("cursor_focus_changed")
        if self.driver.observe(self.window, self.control) != self.target:
            raise CursorError("cursor_target_changed")
        if not self.driver.hit(self.target.point, self.control):
            raise CursorError("cursor_target_covered")
        if self.driver.buttons_down():
            raise CursorError("cursor_button_held")
        if self.driver.cursor() != self.previous:
            raise CursorError("cursor_user_interrupted")

    def _failed(self, node: str, error: Rejected) -> Status:
        self._record(node, Status.FAIL, str(error), frame=self.index)
        return self._end(Status.FAIL, str(error))

    def start(self) -> Status | None:
        if self.target is not None or self.done:
            raise CursorError("cursor_run_closed")
        node = "observe_cursor_target"
        try:
            self.target = self.driver.observe(self.window, self.control)
            self._record(node, Status.PASS, "physical_bounds_read", **asdict(self.target))
            node = "plan_cursor_path"
            start = self.driver.cursor()
            finish = self.target.point
            if not inside(start, self.target.window_rect) or not self.driver.hit(start, self.window):
                raise CursorError("cursor_start_not_in_test_window")
            if not inside(finish, self.target.window_rect):
                raise CursorError("cursor_target_outside_test_window")
            self.nodes = trajectory(start, finish)
            self.previous = start
            self._record(node, Status.PASS, "bounded_path_planned", start=start, goal=finish, frames=len(self.nodes))
            return None
        except Rejected as error:
            return self._failed(node, error)

    def tick(self) -> Status | None:
        if self.done or self.target is None:
            raise CursorError("cursor_run_closed")
        node = "cursor_precheck"
        try:
            self._guard()
            self._record(node, Status.PASS, "target_and_cursor_unchanged", frame=self.index)
            if self.index < len(self.nodes):
                node = "move_cursor"
                next_point = self.nodes[self.index]
                if not self.driver.hit(next_point, self.window):
                    raise CursorError("cursor_path_outside_test_window")
                self.driver.move(next_point)
                if self.driver.cursor() != next_point:
                    raise CursorError("cursor_move_unverified")
                self.previous = next_point
                self.index += 1
                self._record(node, Status.PASS, "physical_move_sent", point=next_point, frame=self.index)
                return None
            node = "verify_cursor_landing"
            actual = self.driver.cursor()
            if actual != self.target.point or not self.driver.hit(actual, self.control):
                raise CursorError("cursor_landing_unverified")
            self._record(node, Status.PASS, "physical_landing_verified", point=actual)
            return self._end(Status.PASS, "cursor_ready_without_click")
        except Rejected as error:
            return self._failed(node, error)
