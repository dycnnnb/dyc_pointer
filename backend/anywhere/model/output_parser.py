import json
import re

from ..contracts import Action, ActionKind, CoordinateSpace, NormalizedPoint, Rejected
from ..perception.coordinates import checked_normalized


def _unique_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise Rejected("duplicate_output_field")
        result[key] = value
    return result


def _reject_constant(_value: str) -> None:
    raise Rejected("non_finite_output")


def _object(raw: str) -> dict:
    if not isinstance(raw, str) or len(raw) > 4096:
        raise Rejected("invalid_output_size_or_type")
    try:
        payload = json.loads(raw, object_pairs_hook=_unique_keys, parse_constant=_reject_constant)
    except (json.JSONDecodeError, RecursionError) as error:
        raise Rejected("malformed_output") from error
    if not isinstance(payload, dict):
        raise Rejected("expected_single_action")
    return payload


_DECIMAL = r"-?[0-9]{1,4}(?:\.[0-9]{1,9})?"
_NATIVE_CLICK = re.compile(rf"Click at coordinates \(({_DECIMAL}), ?({_DECIMAL})\)")
NATIVE_CLICK_GRAMMAR = r'''root ::= "Click at coordinates (" coordinate ", " coordinate ")" | "Not found"
coordinate ::= "0" ("." [0-9]{1,7})? | "1" ("." "0"{1,7})?
'''


def parse_native_click(raw: str) -> NormalizedPoint:
    """Read one observed best-v6 click; the lab binds its space to the supplied canvas."""
    if not isinstance(raw, str) or len(raw) > 128:
        raise Rejected("invalid_output_size_or_type")
    match = _NATIVE_CLICK.fullmatch(raw)
    if not match:
        raise Rejected("unexpected_native_click_format")
    x, y = (checked_normalized(float(axis)) for axis in match.groups())
    return NormalizedPoint(CoordinateSpace.CANVAS_NORMALIZED, x, y)


def parse_simulated_output(raw: str) -> Action:
    """Parse the demo's v1 protocol, not the LoRA's unverified training format."""
    payload = _object(raw)
    version = payload.get("version")
    if type(version) is not int or version != 1:
        raise Rejected("unsupported_output_version")
    kind = payload.get("action")
    if kind == ActionKind.TYPE_TEXT:
        if set(payload) != {"version", "action"}:
            raise Rejected("unexpected_output_fields")
        return Action(ActionKind.TYPE_TEXT)
    if kind != ActionKind.CLICK:
        raise Rejected("unsupported_action")
    if set(payload) != {"version", "action", "space", "x", "y"}:
        raise Rejected("unexpected_output_fields")
    try:
        space = CoordinateSpace(payload["space"])
    except ValueError as error:
        raise Rejected("unknown_coordinate_space") from error
    return Action(
        ActionKind.CLICK,
        NormalizedPoint(space, checked_normalized(payload["x"]), checked_normalized(payload["y"])),
    )
