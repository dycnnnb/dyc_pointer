from dataclasses import dataclass
from enum import StrEnum


class Status(StrEnum):
    PASS = "pass"
    FAIL = "fail"
    UNKNOWN = "unknown"
    SKIPPED = "skipped"


class CoordinateSpace(StrEnum):
    CAPTURE_NORMALIZED = "capture_normalized"
    CANVAS_NORMALIZED = "canvas_normalized"


class ActionKind(StrEnum):
    CLICK = "click"
    TYPE_TEXT = "type_text"


class Rejected(ValueError):
    """Expected failure with a stable, content-free reason code."""


@dataclass(frozen=True)
class NormalizedPoint:
    space: CoordinateSpace
    x: float
    y: float


@dataclass(frozen=True)
class Action:
    kind: ActionKind
    point: NormalizedPoint | None = None


@dataclass(frozen=True)
class Decision:
    status: Status
    reason: str
