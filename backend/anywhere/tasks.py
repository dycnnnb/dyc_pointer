"""Versioned task input and bounded integration runner."""

from dataclasses import asdict, dataclass
from hashlib import sha256

from .context import CompletionCondition
from .contracts import Status
from .diagnostics import RunLog
from .orchestrator import DemoResult, run_demo
from .simulation import Simulation


MAX_INSTRUCTION_UNITS = 2000


class InvalidTask(ValueError):
    pass


class LiveTaskUnavailable(NotImplementedError):
    pass


@dataclass(frozen=True)
class TaskRequest:
    instruction: str
    mode: str
    execution: str

    @classmethod
    def parse(cls, value: object) -> "TaskRequest":
        if not isinstance(value, dict) or set(value) != {"instruction", "mode", "execution"}:
            raise InvalidTask
        instruction, mode, execution = value["instruction"], value["mode"], value["execution"]
        if (
            not isinstance(instruction, str)
            or not instruction.strip()
            or "\x00" in instruction
            or mode not in ("guide", "assist")
            or execution not in ("simulation", "live")
        ):
            raise InvalidTask
        try:
            if len(instruction.encode("utf-16-le")) // 2 > MAX_INSTRUCTION_UNITS:
                raise InvalidTask
        except UnicodeEncodeError as error:
            raise InvalidTask from error
        return cls(instruction, mode, execution)


@dataclass(frozen=True)
class TaskResult:
    run_id: str
    mode: str
    status: Status
    reason: str
    first_issue: str | None
    elapsed_ms: float
    verified_text_sha256: str | None

    def public_result(self) -> dict:
        return {**asdict(self), "execution": "simulation", "simulation_only": True}


def run_task(log: RunLog, request: TaskRequest) -> TaskResult:
    if request.execution != "simulation":
        raise LiveTaskUnavailable
    environment = Simulation(log.run_id)
    result: DemoResult = run_demo(
        log, log.run_id, environment=environment,
        goal=request.instruction,
        condition=CompletionCondition("editor", request.instruction),
    )
    digest = None
    if result.status == Status.PASS:
        snapshot = environment.read_state()
        actual = dict(snapshot.fields).get("editor") if snapshot is not None else None
        if actual != request.instruction:
            return TaskResult(
                log.run_id, request.mode, Status.UNKNOWN, "task_evidence_unavailable",
                "verify_final", result.elapsed_ms, None,
            )
        digest = sha256(actual.encode("utf-8")).hexdigest()
    return TaskResult(
        log.run_id, request.mode, result.status, result.reason,
        result.first_issue, result.elapsed_ms, digest,
    )
