from dataclasses import dataclass, replace

from .contracts import ActionKind


@dataclass(frozen=True)
class CompletionCondition:
    field_id: str
    expected_text: str


@dataclass(frozen=True)
class StepSummary:
    step: int
    observation_id: str
    action: ActionKind
    evidence: str


@dataclass(frozen=True)
class TaskContext:
    task_id: str
    goal: str
    condition: CompletionCondition
    step: int = 1
    latest_observation_id: str | None = None
    recent_verified: tuple[StepSummary, ...] = ()

    def observing(self, observation_id: str) -> "TaskContext":
        return replace(self, latest_observation_id=observation_id)

    def verified(self, action: ActionKind, evidence: str) -> "TaskContext":
        if self.latest_observation_id is None:
            raise ValueError("verification requires an observation")
        summary = StepSummary(self.step, self.latest_observation_id, action, evidence)
        return replace(self, step=self.step + 1, recent_verified=(*self.recent_verified, summary)[-3:])
