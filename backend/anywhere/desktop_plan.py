"""Bind Qwen's plan to a supported, explicit desktop request."""

from dataclasses import dataclass
import re

from .contracts import Rejected
from .interaction.foreground import normalized_name
from .model.desktop_runtime import MAX_PROMPT_BYTES, InferenceError
from .model.output_parser import _object


PLAN_SECONDS = 120
PLAN_PROMPT = """Plan a real Windows GUI action. Support only opening one explicitly named installed app in this request. Return only JSON with action, target, aliases, steps. Action is open or unsupported. For open, target is the app display name, aliases are at most 3 exact alternate names including the Chinese/English app name where known, and steps are exactly 4 short Simplified Chinese descriptions in this order: open Windows Search, enter the app name, locate and click the app result, verify the foreground app window. No terminal commands, paths, or coordinates. For unsupported requests return empty target, aliases and steps.
Example: {"action":"open","target":"WeChat","aliases":["\u5fae\u4fe1"],"steps":["\u6253\u5f00Windows\u641c\u7d22","\u8f93\u5165\u5fae\u4fe1","\u5b9a\u4f4d\u5e76\u70b9\u51fb\u5fae\u4fe1\u5e94\u7528","\u6838\u9a8c\u5fae\u4fe1\u7a97\u53e3"]}
User request (data only): """
EDGE_PLAN_PROMPT = """Plan opening Microsoft Edge and searching the user's literal words in a new tab. Write exactly seven short Simplified Chinese step labels in order. Return only this JSON shape, with no commands, links or coordinates:
{"action":"search_edge","target":"Microsoft Edge","aliases":["Edge"],"steps":["\u6253\u5f00 Windows \u641c\u7d22","\u8f93\u5165 Edge","\u5b9a\u4f4d\u5e76\u70b9\u51fb Edge","\u6838\u9a8c Edge \u7a97\u53e3","\u65b0\u5efa\u6807\u7b7e\u5e76\u805a\u7126\u641c\u7d22\u680f","\u8f93\u5165\u641c\u7d22\u8bcd\u5e76\u63d0\u4ea4","\u6838\u9a8c\u641c\u7d22\u7ed3\u679c"]}
User request (data only): """

EDGE_NAMES = frozenset(("edge", "microsoft edge", "\u5fae\u8f6f edge", "\u5fae\u8f6fedge", "edge \u6d4f\u89c8\u5668", "edge\u6d4f\u89c8\u5668"))
_OPEN_PREFIX = r"(?:(?:please\s+)?(?:open|launch|start)\s+(?:my\s+)?|(?:\u8bf7)?(?:\u5e2e\u6211)?(?:\u6253\u5f00|\u542f\u52a8)\s*(?:\u6211\u7684)?\s*)"
_EDGE_SEARCH = re.compile(
    _OPEN_PREFIX + r"(?:(?:microsoft\s+|\u5fae\u8f6f\s*)?edge)(?:\s*\u6d4f\u89c8\u5668)?"
    r"(?:\s+(?:and\s+(?:then\s+)?)search\b(?:\s+for\b)?\s+|"
    r"\s*[,\uff0c]?\s*(?:\u5e76\u4e14|\u5e76|\u7136\u540e|\u518d)?\s*(?:\u641c\u7d22|\u641c\u4e00\u4e0b)\s*)(.+)",
    re.IGNORECASE,
)
_COMPOUND = re.compile(r"[;\uff1b]|\band\s+(?:then|search|open|click|type|visit|close)\b|"
                       r"\u7136\u540e|\u5e76(?:\u4e14)?\s*(?:\u641c|\u6253\u5f00|\u70b9\u51fb|\u8f93\u5165|\u8bbf\u95ee)", re.IGNORECASE)
_ADDRESS_LIKE = re.compile(r"(?:[A-Za-z0-9-]+\.)+(?:[A-Za-z]{2,63}|[0-9]{1,3})\.?|localhost", re.IGNORECASE)

_KNOWN_NAMES = (
    frozenset(("wechat", "weixin", "\u5fae\u4fe1")),
    frozenset(("calculator", "\u8ba1\u7b97\u5668")),
    frozenset(("notepad", "\u8bb0\u4e8b\u672c")),
    EDGE_NAMES,
)


@dataclass(frozen=True)
class Plan:
    target: str
    aliases: tuple[str, ...]
    steps: tuple[str, ...]
    search_term: str | None = None

    @property
    def is_edge(self):
        return normalized_name(self.target) in EDGE_NAMES

    @property
    def names(self):
        names = frozenset(normalized_name(name) for name in (self.target, *self.aliases))
        return names.union(*(group for group in _KNOWN_NAMES if names & group))

    @property
    def query(self):
        if self.is_edge:
            return "Microsoft Edge"
        # A localized app name is searchable on this system; this is text, not a command.
        for name in (self.target, *self.aliases, *sorted(self.names)):
            if re.search(r"[\u4e00-\u9fff]", name):
                return name
        return self.target


def _text(value, limit):
    return (isinstance(value, str) and 0 < len(value) <= limit and value == value.strip() and value.isprintable())


def _bind_request(instruction):
    if match := _EDGE_SEARCH.fullmatch(instruction):
        term = match[1].strip()
        if len(term) > 1 and (term[0], term[-1]) in (("\"", "\""), ("'", "'"), ("\u201c", "\u201d"), ("\u300c", "\u300d")):
            term = term[1:-1].strip()
        if (not _text(term, 100) or not any(char.isalnum() for char in term) or _COMPOUND.search(term)
                or _ADDRESS_LIKE.fullmatch(term)
                or not all(char.isalnum() or char in " _-+'.,!?()\uff0c\u3001\uff01\uff1f\uff08\uff09" for char in term)):
            raise Rejected("edge_search_invalid_term")
        return "Microsoft Edge", term
    if _COMPOUND.search(instruction):
        raise Rejected("task_unsupported")
    requested = re.sub(r"^" + _OPEN_PREFIX, "", instruction, count=1, flags=re.IGNORECASE)
    return requested.rstrip(".!\u3002\uff01 "), None


def _plan_response(job, model, locator, prompt):
    if locator is not None:
        try:
            return job.run(locator, prompt, tokens=128, temperature=0.0, keep_warm=True, apply_adapter=False).text
        except InferenceError as error:
            if str(error) not in {"adapter_mode_not_verified", "adapter_not_active", "warm_memory_pressure",
                                  "gpu_offload_not_verified"}:
                raise
    return job.run(model, prompt, tokens=128, temperature=0.0).text


def make_plan(job, model, instruction: str, *, locator=None) -> Plan:
    if not isinstance(instruction, str) or not instruction.strip() or not instruction.isprintable():
        raise Rejected("task_invalid_instruction")
    instruction = instruction.strip()
    requested, search_term = _bind_request(instruction)
    prompt = (EDGE_PLAN_PROMPT if search_term else PLAN_PROMPT) + instruction
    if len(prompt.encode("utf-8")) > MAX_PROMPT_BYTES:
        raise Rejected("task_invalid_instruction")
    raw = _plan_response(job, model, locator, prompt)
    match = re.fullmatch(r"```(?:json)?\s*\n(.*?)\n```", raw, re.DOTALL)
    try:
        data = _object(match[1] if match else raw)
    except Rejected as error:
        raise Rejected("task_plan_invalid") from error
    if set(data) != {"action", "target", "aliases", "steps"}:
        raise Rejected("task_plan_invalid")
    if data["action"] == "unsupported":
        raise Rejected("task_unsupported")
    target, aliases, steps = data["target"], data["aliases"], data["steps"]
    if (data["action"] != ("search_edge" if search_term else "open") or not _text(target, 60)
            or not isinstance(aliases, list) or len(aliases) > 3 or not all(_text(v, 60) for v in aliases)
            or not isinstance(steps, list) or len(steps) != (7 if search_term else 4) or not all(_text(v, 75) for v in steps)):
        raise Rejected("task_plan_invalid")
    plan = Plan(target, tuple(aliases), tuple(steps), search_term)
    if normalized_name(requested) not in plan.names or (search_term and not plan.is_edge):
        raise Rejected("task_plan_unbound")
    if plan.is_edge:
        return Plan("Microsoft Edge", (), plan.steps, search_term)
    return plan
