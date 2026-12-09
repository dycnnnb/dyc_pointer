from dataclasses import dataclass

from .context import CompletionCondition
from .contracts import ActionKind, Decision, Status


@dataclass(frozen=True)
class InterfaceState:
    window_id: str
    focused_field: str | None
    fields: tuple[tuple[str, str], ...]


def verify_focus(state: InterfaceState | None, window_id: str, field_id: str) -> Decision:
    if state is None or state.window_id != window_id:
        return Decision(Status.UNKNOWN, "target_state_unavailable")
    if state.focused_field != field_id:
        return Decision(Status.FAIL, "focused_field_mismatch")
    return Decision(Status.PASS, "focus_matches")


def verify_final(
    state: InterfaceState | None, window_id: str, condition: CompletionCondition
) -> Decision:
    if state is None or state.window_id != window_id:
        return Decision(Status.UNKNOWN, "target_state_unavailable")
    fields = dict(state.fields)
    if condition.field_id not in fields:
        return Decision(Status.UNKNOWN, "target_field_not_observed")
    if fields[condition.field_id] != condition.expected_text:
        return Decision(Status.FAIL, "target_text_mismatch")
    return Decision(Status.PASS, "target_text_matches")


def verify_step(
    state: InterfaceState | None, window_id: str, condition: CompletionCondition, kind: ActionKind
) -> Decision:
    if kind == ActionKind.CLICK:
        return verify_focus(state, window_id, condition.field_id)
    focus = verify_focus(state, window_id, condition.field_id)
    if focus.status != Status.PASS:
        return focus
    return verify_final(state, window_id, condition)
