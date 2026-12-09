from dataclasses import asdict, dataclass
from time import perf_counter
from typing import Callable, TypeVar

from .context import CompletionCondition, TaskContext
from .contracts import Action, ActionKind, Decision, Rejected, Status
from .diagnostics import RunLog
from .model.output_parser import parse_simulated_output
from .perception.coordinates import Observation, to_screen
from .simulation import DEFAULT_CONDITION, DEFAULT_GOAL, Simulation, fixture_proposal
from .verification import InterfaceState, verify_final, verify_focus, verify_step


T = TypeVar("T")
STEP_NODES = (
    "observe",
    "build_context",
    "propose",
    "parse",
    "map_coordinates",
    "precheck",
    "execute_sim",
    "verify_step",
)


class _Stop(Exception):
    def __init__(self, node: str, decision: Decision):
        super().__init__(decision.reason)
        self.node = node
        self.decision = decision


@dataclass(frozen=True)
class DemoResult:
    status: Status
    reason: str
    first_issue: str | None
    elapsed_ms: float
    suggestion_times_ms: tuple[float, ...]


class _Trace:
    def __init__(self, log: RunLog, task_id: str):
        self.log = log
        self.task_id = task_id
        self.step: int | None = None
        self.observation_id: str | None = None
        self.suggestions: list[float] = []

    def record(
        self, node: str, decision: Decision, elapsed_ms: float = 0, details: dict | None = None
    ) -> None:
        self.log.write(
            node,
            decision.status,
            decision.reason,
            elapsed_ms,
            task_id=self.task_id,
            step=self.step,
            observation_id=self.observation_id,
            details=details,
        )

    def skip(self, node: str, reason: str) -> None:
        self.record(node, Decision(Status.SKIPPED, reason))

    def run(self, node: str, operation: Callable[[], T], details: dict | None = None) -> T:
        started = perf_counter()
        stop = None
        try:
            value = operation()
            decision = value if isinstance(value, Decision) else Decision(Status.PASS, "ok")
            if isinstance(value, Observation):
                details = {"window_id": value.window_id, **asdict(value.geometry)}
        except Rejected as error:
            decision = Decision(Status.FAIL, str(error))
            stop = error
        except Exception as error:
            # Never persist exception messages or raw proposals in diagnostics.
            decision = Decision(Status.FAIL, "unexpected_node_error")
            details = {**(details or {}), "error_type": type(error).__name__}
            stop = error
        self.record(node, decision, (perf_counter() - started) * 1000, details)
        if decision.status != Status.PASS:
            raise _Stop(node, decision) from stop
        return value


def run_demo(
    log: RunLog,
    task_id: str,
    *,
    environment: Simulation | None = None,
    propose: Callable[[TaskContext, Observation], str] = fixture_proposal,
    parse: Callable[[TaskContext, str], Action] = lambda _context, raw: parse_simulated_output(raw),
    condition: CompletionCondition = DEFAULT_CONDITION,
    goal: str = DEFAULT_GOAL,
) -> DemoResult:
    environment = Simulation(task_id) if environment is None else environment
    context = TaskContext(task_id, goal, condition)
    trace = _Trace(log, task_id)
    started = perf_counter()
    first_issue = None

    def observe() -> Observation:
        observation = environment.observe()
        trace.observation_id = observation.observation_id
        return observation

    def read_evidence(window_id: str) -> InterfaceState | None:
        fresh = observe()
        return environment.read_state() if fresh.window_id == window_id else None

    def step(expected: ActionKind, target: str | None) -> tuple[str, TaskContext]:
        step_started = perf_counter()
        bound = trace.run("observe", observe)
        snapshot = trace.run("build_context", lambda: context.observing(bound.observation_id))
        proposal_timing = {}

        def suggest() -> str:
            raw = propose(snapshot, bound)
            latency = (perf_counter() - step_started) * 1000
            trace.suggestions.append(latency)
            proposal_timing["observation_to_suggestion_ms"] = latency
            return raw

        raw = trace.run("propose", suggest, proposal_timing)
        action = trace.run("parse", lambda: parse(snapshot, raw))

        screen_point = None
        if action.point is None:
            trace.skip("map_coordinates", "action_has_no_coordinate")
        else:
            metadata = {
                **asdict(bound.geometry),
                "canvas_size": bound.geometry.canvas_size,
                "space": action.point.space,
                "input_point": (action.point.x, action.point.y),
            }

            def map_point() -> tuple[int, int]:
                result = to_screen(action.point, bound.geometry)
                metadata["screen_point"] = result
                return result

            screen_point = trace.run("map_coordinates", map_point, metadata)

        def precheck() -> Decision:
            if target is not None and target != bound.window_id:
                return Decision(Status.FAIL, "task_window_changed")
            current = environment.current_observation()
            if current is None or current.observation_id != bound.observation_id:
                return Decision(Status.FAIL, "stale_observation")
            if current.window_id != bound.window_id or current.geometry != bound.geometry:
                return Decision(Status.FAIL, "observation_geometry_or_window_changed")
            if action.kind != expected:
                return Decision(Status.FAIL, "step_action_mismatch")
            if action.kind == ActionKind.TYPE_TEXT:
                return verify_focus(environment.read_state(), bound.window_id, snapshot.condition.field_id)
            return Decision(Status.PASS, "observation_is_current")

        def execute() -> Decision:
            # Recheck at dispatch as well; input must target the bound scene, not the latest guess.
            decision = precheck()
            if decision.status != Status.PASS:
                return decision
            if screen_point is not None:
                environment.click(screen_point)
            else:
                environment.type_text(snapshot.condition.expected_text)
            return Decision(Status.PASS, "simulation_action_dispatched")

        trace.run("precheck", precheck)
        trace.run("execute_sim", execute)
        evidence = trace.run(
            "verify_step",
            lambda: verify_step(read_evidence(bound.window_id), bound.window_id, snapshot.condition, action.kind),
        )
        assert trace.observation_id is not None
        return bound.window_id, snapshot.observing(trace.observation_id).verified(action.kind, evidence.reason)

    try:
        target = None
        for expected in (ActionKind.CLICK, ActionKind.TYPE_TEXT):
            trace.step = context.step
            trace.observation_id = None
            try:
                target, context = step(expected, target)
            except _Stop as stop:
                for node in STEP_NODES[STEP_NODES.index(stop.node) + 1 :]:
                    trace.skip(node, "prior_node_not_passed")
                raise
        trace.step = None
        assert target is not None
        decision = trace.run("verify_final", lambda: verify_final(read_evidence(target), target, condition))
    except _Stop as stop:
        first_issue, decision = stop.node, stop.decision
        trace.step = None
        if first_issue != "verify_final":
            trace.skip("verify_final", "prior_node_not_passed")

    elapsed_ms = (perf_counter() - started) * 1000
    trace.record("task_result", decision, elapsed_ms, {"first_issue": first_issue, "mode": "simulation"})
    return DemoResult(decision.status, decision.reason, first_issue, elapsed_ms, tuple(trace.suggestions))
