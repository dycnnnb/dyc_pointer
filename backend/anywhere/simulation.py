from .context import CompletionCondition, TaskContext
from .contracts import Rejected
from .perception.coordinates import Geometry, Observation
from .verification import InterfaceState


DEFAULT_GOAL = "Enter the requested text in the editable field."
DEFAULT_CONDITION = CompletionCondition(field_id="editor", expected_text="Anywhere")
DEFAULT_GEOMETRY = Geometry(
    origin=(-320, 80),
    capture_size=(1280, 720),
    dpi=(120, 120),
    crop=(240, 160, 800, 400),
    resized_size=(400, 200),
    padding=(0, 100, 0, 100),
)


class Simulation:
    """An in-memory window. No OS capture, input, or network capabilities."""

    field_bounds = {"editor": (550, 330, 730, 390), "other": (550, 430, 730, 490)}

    def __init__(self, task_id: str):
        self.window_id = "simulated-window"
        self.geometry = DEFAULT_GEOMETRY
        self._task_id = task_id
        self._sequence = 0
        self._latest_id: str | None = None
        self._focus: str | None = None
        self._fields = dict.fromkeys(self.field_bounds, "")

    def observe(self) -> Observation:
        self._sequence += 1
        self._latest_id = f"{self._task_id}-obs-{self._sequence}"
        return Observation(self._latest_id, self.window_id, self.geometry)

    def current_observation(self) -> Observation | None:
        if self._latest_id is None:
            return None
        return Observation(self._latest_id, self.window_id, self.geometry)

    def click(self, screen_point: tuple[int, int]) -> None:
        self._latest_id = None
        x = screen_point[0] - self.geometry.origin[0]
        y = screen_point[1] - self.geometry.origin[1]
        # Hit boxes are defined independently of the model's crop and coordinates.
        self._focus = next((field for field, (left, top, right, bottom) in self.field_bounds.items()
                            if left <= x < right and top <= y < bottom), None)

    def type_text(self, text: str) -> None:
        self._latest_id = None
        if self._focus is None:
            raise Rejected("no_focused_field")
        self._fields[self._focus] += text

    def read_state(self) -> InterfaceState | None:
        return InterfaceState(self.window_id, self._focus, tuple(self._fields.items()))


def fixture_proposal(context: TaskContext, _observation: Observation) -> str:
    if context.step == 1:
        return '{"version":1,"action":"click","space":"canvas_normalized","x":0.5,"y":0.5}'
    return '{"version":1,"action":"type_text"}'
