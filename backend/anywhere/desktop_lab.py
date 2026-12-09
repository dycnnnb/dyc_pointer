"""A rendered, isolated form exercised by real local model inference."""

from dataclasses import asdict, dataclass
from io import BytesIO
from pathlib import Path
from time import perf_counter
from typing import Callable

from .context import CompletionCondition, TaskContext
from .contracts import Action, ActionKind, Rejected, Status
from .diagnostics import RunLog
from .model.desktop_runtime import RUNTIME, InferenceError, InferenceJob, InferenceResult, LocalModel
from .model.output_parser import parse_native_click
from .orchestrator import DemoResult, run_demo
from .perception.coordinates import Geometry, Observation
from .simulation import Simulation
from .verification import InterfaceState


LAB_GEOMETRY = Geometry(
    origin=(-320, 80), capture_size=(1280, 720), dpi=(120, 120),
    crop=(160, 80, 960, 560), resized_size=(576, 336), padding=(32, 72, 32, 72),
)
PROMPT = "Click the Notes input field."


class LabForm(Simulation):
    def __init__(self, task_id: str, *, swap_fields: bool):
        super().__init__(task_id)
        self.geometry = LAB_GEOMETRY
        upper, lower = (350, 226, 930, 330), (350, 350, 930, 560)
        self.field_bounds = {"editor": upper if swap_fields else lower, "other": lower if swap_fields else upper}

    def render(self) -> bytes:
        try:
            from PIL import Image, ImageDraw, ImageFont
        except ImportError as error:
            raise Rejected("pillow_required_for_images") from error

        geometry = self.geometry
        with Image.new("RGB", geometry.capture_size, "#eef2f4") as capture:
            draw = ImageDraw.Draw(capture)
            draw.rectangle((248, 119, 1032, 599), fill="#ffffff", outline="#b8c6cc", width=3)
            draw.text((350, 146), "Anywhere Test Form", fill="#1b2730", font=ImageFont.load_default(size=46))
            font = ImageFont.load_default(size=42)
            labels = {"editor": "Notes input", "other": "Reference input"}
            for field, (left, top, right, bottom) in self.field_bounds.items():
                draw.rounded_rectangle((left, top, right - 1, bottom - 1), radius=12,
                                       fill="#f7fafb", outline="#495c69", width=4)
                draw.text((left + 28, (top + bottom) // 2), labels[field], anchor="lm", fill="#203644", font=font)
            x, y, width, height = geometry.crop
            with capture.crop((x, y, x + width, y + height)) as cropped:
                with cropped.resize(geometry.resized_size, Image.Resampling.LANCZOS) as content:
                    with Image.new("RGB", geometry.canvas_size, "#19272f") as canvas, BytesIO() as out:
                        canvas.paste(content, geometry.padding[:2])
                        canvas.save(out, format="PNG")
                        return out.getvalue()


@dataclass(frozen=True)
class LabResult:
    result: DemoResult
    log_path: Path
    inference: InferenceResult | None
    evidence: InterfaceState | None
    retained: bool


def run_lab(
    job: InferenceJob, model: LocalModel, expected_text: str, *, swap_fields: bool = False,
    keep_warm: bool = False, update: Callable[[str], None] = lambda _node: None,
) -> LabResult:
    inference = None
    retain_engine = False
    try:
        try:
            size = len(expected_text.encode("utf-8"))
        except UnicodeError as error:
            raise Rejected("invalid_lab_text") from error
        if not expected_text.strip() or "\x00" in expected_text or size > 512:
            raise Rejected("invalid_lab_text")
        job.ensure_active()
        with RunLog(RUNTIME / "logs") as log:
            form = LabForm(log.run_id, swap_fields=swap_fields)
            condition = CompletionCondition("editor", expected_text)
            log.write("lab_start", Status.PASS, "isolated_real_model_test", 0, task_id=log.run_id,
                      details={"simulation_only": True, "layout": "swapped" if swap_fields else "standard"})

            def propose(context: TaskContext, observation: Observation) -> str:
                nonlocal inference
                job.ensure_active()
                if context.step == 2:
                    update("lab_verify")
                    return "type_text"

                details = {"task_id": log.run_id, "step": context.step,
                           "observation_id": observation.observation_id}
                started = perf_counter()
                update("lab_render")
                try:
                    image = form.render()
                except Exception as error:
                    reason = str(error) if isinstance(error, Rejected) else "render_failed"
                    log.write("render_test_form", Status.FAIL, reason, (perf_counter() - started) * 1000, **details)
                    raise Rejected(reason) from error
                log.write("render_test_form", Status.PASS, "observation_rendered",
                          (perf_counter() - started) * 1000, **details)

                started = perf_counter()
                try:
                    inference = job.run(model, PROMPT, image, tokens=36, temperature=0.0,
                                        keep_warm=keep_warm, update=update)
                except Rejected as error:
                    path = getattr(error, "log_path", None)
                    log.write("model_request", Status.FAIL, str(error), (perf_counter() - started) * 1000,
                              details={"inference_log": path.name if path else None}, **details)
                    raise
                log.write("model_request", Status.PASS, "model_output_received", (perf_counter() - started) * 1000,
                          details={"inference_log": inference.log_path.name, "device": inference.device,
                                   "adapter_verified": inference.adapter_verified,
                                   "timings": asdict(inference.timings)}, **details)
                job.ensure_active()
                return inference.text

            def parse(context: TaskContext, raw: str) -> Action:
                if context.step == 1:
                    return Action(ActionKind.CLICK, parse_native_click(raw))
                if raw != "type_text":
                    raise Rejected("unexpected_local_action")
                return Action(ActionKind.TYPE_TEXT)

            result = run_demo(log, log.run_id, environment=form, propose=propose, parse=parse, condition=condition,
                              goal="Fill Notes input on the isolated test form.")
            try:
                job.ensure_active()
            except InferenceError as error:
                error.log_path = log.path
                raise
            evidence = form.read_state() if result.status == Status.PASS else None
            retain_engine = result.status == Status.PASS and job.is_warm
            return LabResult(result, log.path, inference, evidence, retain_engine)
    finally:
        if not retain_engine:
            job.close()
