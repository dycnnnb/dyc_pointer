import json
from datetime import datetime, timezone
from math import ceil
from pathlib import Path
from typing import TextIO
from uuid import uuid4

from .contracts import Status


class RunLog:
    def __init__(self, directory: Path):
        self.run_id = uuid4().hex
        self.path = directory / f"{self.run_id}.jsonl"
        self._stream: TextIO | None = None

    def __enter__(self) -> "RunLog":
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._stream = self.path.open("x", encoding="utf-8", newline="\n")
        return self

    def __exit__(self, *_exception: object) -> None:
        if self._stream is not None:
            self._stream.close()

    def write(
        self,
        node: str,
        status: Status,
        reason: str,
        elapsed_ms: float,
        *,
        task_id: str | None = None,
        step: int | None = None,
        observation_id: str | None = None,
        details: dict | None = None,
    ) -> None:
        if self._stream is None:
            raise RuntimeError("run log is not open")
        event = {
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
            "run_id": self.run_id,
            "task_id": task_id,
            "step": step,
            "observation_id": observation_id,
            "node": node,
            "status": status,
            "reason": reason,
            "elapsed_ms": elapsed_ms,
        }
        if details is not None:
            event["details"] = details
        self._stream.write(json.dumps(event, allow_nan=False, separators=(",", ":")) + "\n")
        self._stream.flush()


def percentile(samples: list[float], quantile: float) -> float | None:
    if not samples:
        return None
    return sorted(samples)[ceil(len(samples) * quantile) - 1]
