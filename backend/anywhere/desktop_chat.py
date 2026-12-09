"""Narrow WebView bridge to Anywhere's existing local inference service."""

from collections import deque
from concurrent.futures import CancelledError
from pathlib import Path
from secrets import token_urlsafe
from threading import Event, Lock
from time import monotonic
import sys

from .contracts import Rejected
from .desktop_plan import PLAN_SECONDS, make_plan
from .desktop_search_task import execute_search
from .interaction.windows_search import WindowsSearch
from .model.desktop_runtime import ADAPTER, InferenceError, MAX_PROMPT_BYTES, find_runtime, resolve_model
from .model.desktop_service import DesktopInferenceService


ROOT = Path(sys._MEIPASS) if getattr(sys, "frozen", False) else Path(__file__).resolve().parents[2]
UI = ROOT / "ui-design" / "chat" / "index.html"
CODE_PREFIX = "When useful, answer with code and a brief explanation.\n\n"
HISTORY_TURNS = 3


class ChatBridge:
    def __init__(self, service):
        self._service = service
        self._lock = Lock()
        self._image = None
        self._choosing_image = False
        self._active = None
        self._cancelled = False
        self._task_stop = None
        self._pending_plan = None
        self._task_steps = ()
        self._chat_hwnd = 0
        self._phase = "idle"
        self._history = deque(maxlen=HISTORY_TURNS)
        self._pick = lambda: None
        self._close = lambda: None
        self._drag = lambda _edge: None
        self._glass_mode = "opaque"

    def configuration(self):
        return {"model": "best-v6" if ADAPTER.is_file() else "base", "device": "gpu" if find_runtime("gpu") else "cpu",
                "maxPromptBytes": MAX_PROMPT_BYTES, "codePrefixBytes": len(CODE_PREFIX),
                "glassMode": self._glass_mode}

    def check_model(self, model, device):
        try:
            resolve_model(model, device)
        except (InferenceError, OSError) as error:
            if isinstance(error, OSError):
                return {"error": "model_asset_unavailable"}
            return {"error": str(error)}
        return {"ok": True}

    def progress(self):
        with self._lock:
            return self._phase

    def _update(self, phase):
        with self._lock:
            if not self._cancelled:
                self._phase = phase

    def task_progress(self):
        with self._lock:
            return self._task_steps

    def _update_task(self, states):
        with self._lock:
            self._task_steps = states

    def _recent_turns(self, remaining):
        turns = []
        for turn in reversed(self._history):
            remaining -= sum(len(text.encode("utf-8")) for text in turn)
            if remaining < 0:
                break
            turns.append(turn)
        return tuple(reversed(turns))

    def close(self):
        self._close()

    def begin_window_drag(self, edge):
        self._drag(edge)

    def shutdown(self):
        with self._lock:
            if self._task_stop is not None:
                self._task_stop.set()
            self._pending_plan = None
            self._service.shutdown()

    def check_task_models(self, device):
        for profile in ("base", "best-v6"):
            checked = self.check_model(profile, device)
            if "error" in checked:
                return checked
        return {"ok": True}

    def _task_error(self, error):
        code = str(error) if isinstance(error, Rejected) else (
            "inference_cancelled" if isinstance(error, CancelledError) else "task_failed"
        )
        result = {"error": code}
        if (path := getattr(error, "log_path", None)):
            result["log"] = path.name
        return result

    def _task_work(self, prepare, phase, finish=None):
        stopped = Event()
        try:
            with self._lock:
                if self._active is not None or self._choosing_image:
                    raise Rejected("inference_busy")
                future = self._service.submit_workflow(prepare(stopped))
                self._active = future
                self._task_stop = stopped
                self._cancelled = False
                self._phase = phase
        except Exception as error:
            return self._task_error(error)
        try:
            value = future.result()
            with self._lock:
                if finish is not None:
                    if stopped.is_set():
                        raise Rejected("inference_cancelled")
                    return finish(value)
                return value
        except Exception as error:
            return self._task_error(error)
        finally:
            with self._lock:
                self._task_stop = self._active = None
                self._phase = "idle"

    def plan_task(self, instruction, device):
        def prepare(_stopped):
            self._pending_plan = None
            model = resolve_model("base", device)
            locator = resolve_model("best-v6", device)
            return lambda job: make_plan(job, model, instruction, locator=locator)

        def publish(plan):
            key = token_urlsafe(18)
            self._pending_plan = (key, plan, device, monotonic() + PLAN_SECONDS)
            return {"id": key, "target": plan.target, "steps": list(plan.steps), "search": plan.search_term}

        return self._task_work(prepare, "task_plan", publish)

    def discard_plan(self, key):
        with self._lock:
            if self._pending_plan and self._pending_plan[0] == key:
                self._pending_plan = None
        return {"ok": True}

    def execute_task(self, key):
        def prepare(stopped):
            pending = self._pending_plan
            if not pending or pending[0] != key:
                raise Rejected("task_no_plan")
            self._pending_plan = None
            _, plan, device, expires = pending
            if monotonic() > expires:
                raise Rejected("task_plan_expired")
            if not self._chat_hwnd:
                raise Rejected("task_foreground_required")
            locator = resolve_model("best-v6", device)

            self._task_steps = ("pending",) * len(plan.steps)

            def dispatch(click):
                with self._lock:
                    if stopped.is_set():
                        raise InferenceError("inference_cancelled")
                    click()

            return lambda job: execute_search(job, locator, plan, driver=WindowsSearch(self._chat_hwnd),
                                              stopped=stopped, dispatch=dispatch, update=self._update_task)

        return self._task_work(prepare, "task_locate")

    def pick_image(self):
        with self._lock:
            if self._active is not None or self._choosing_image:
                return {"error": "inference_busy"}
            self._choosing_image = True
        try:
            selected = self._pick()
            if not selected:
                return {"cancelled": True}
            with self._lock:
                self._image = Path(selected[0])
                return {"name": self._image.name}
        finally:
            with self._lock:
                self._choosing_image = False

    def clear_image(self):
        with self._lock:
            if self._active is not None or self._choosing_image:
                return {"error": "inference_busy"}
            self._image = None
        return {"ok": True}

    def new_chat(self):
        with self._lock:
            if self._active is not None or self._choosing_image:
                return {"error": "inference_busy"}
            self._history.clear()
            self._pending_plan = None
            self._image = None
            self._phase = "idle"
        return {"ok": True}

    def send(self, prompt, model, device, code_mode):
        if (not isinstance(prompt, str) or not prompt.strip() or type(code_mode) is not bool
                or model not in ("best-v6", "base") or device not in ("gpu", "cpu")):
            return {"error": "invalid_prompt"}
        message = prompt.strip()
        prompt = (CODE_PREFIX if code_mode else "") + message
        try:
            size = len(prompt.encode("utf-8"))
            if size > MAX_PROMPT_BYTES or "\x00" in prompt:
                return {"error": "invalid_prompt"}
        except UnicodeEncodeError:
            return {"error": "invalid_prompt"}

        try:
            with self._lock:
                if self._active is not None or self._choosing_image:
                    return {"error": "inference_busy"}
                self._pending_plan = None
                local_model = resolve_model(model, device)
                turns = self._recent_turns(MAX_PROMPT_BYTES - size)
                future = self._service.submit(local_model, prompt, self._image, history=turns, update=self._update)
                self._active = future
                self._cancelled = False
                self._phase = "preflight"
        except InferenceError as error:
            return {"error": str(error)}
        except OSError:
            return {"error": "model_asset_unavailable"}

        result = {"error": "inference_failed"}
        try:
            value = future.result()
            result = {"text": value.text, "device": value.device, "seconds": value.elapsed_s}
        except CancelledError:
            result = {"error": "inference_cancelled"}
        except InferenceError as error:
            result = {"error": str(error)}
            if (log_path := getattr(error, "log_path", None)):
                result["log"] = log_path.name
        except Exception:
            result = {"error": "inference_failed"}
        finally:
            with self._lock:
                cancelled = self._cancelled
                if not cancelled and "text" in result:
                    self._history.append((message, result["text"]))
                    self._image = None
                self._active = None
                self._phase = "idle"
        return {"error": "inference_cancelled"} if cancelled else result

    def stop(self):
        with self._lock:
            if self._active is not None:
                self._cancelled = True
                self._phase = "cancelling"
                if self._task_stop is not None:
                    self._task_stop.set()
                self._service.stop()
                return {"stopped": True}
        return {"stopped": False}

    def release(self):
        with self._lock:
            if self._active is not None:
                return {"error": "inference_busy"}
            self._service.stop()
        return {"ok": True}


def _startup_error(message):
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, message, "Anywhere Chat", 0x10)
    elif sys.stderr is not None:
        print(message, file=sys.stderr)
    return 1


def main():
    if sys.platform != "win32":
        return _startup_error("Anywhere Chat requires Windows and Microsoft Edge WebView2.")
    try:
        import webview
    except ImportError:
        return _startup_error("Install the Windows chat dependencies: python -m pip install -r ui-design/chat/requirements.txt")

    service = DesktopInferenceService()
    bridge = ChatBridge(service)
    try:
        webview.settings["ALLOW_FILE_URLS"] = False
        webview.settings["ALLOW_DOWNLOADS"] = False
        from .windows_glass import configure_glass, set_chat_topmost
        from .windows_resize import MIN_SIZE, load_window_size

        width, height = load_window_size()
        window = webview.create_window("Anywhere", str(UI), js_api=bridge, width=width, height=height, min_size=MIN_SIZE,
                                       text_select=True, frameless=True, easy_drag=False, shadow=False, on_top=True,
                                       transparent=True, resizable=True, background_color="#e8edf5")
        bridge._pick = lambda: window.create_file_dialog(webview.FileDialog.OPEN, file_types=(
            "Images (*.png;*.jpg;*.jpeg;*.webp)",
        ))
        bridge._close = window.destroy

        def apply_glass():
            bridge._chat_hwnd = window.native.Handle.ToInt64()
            bridge._glass_mode = configure_glass(window)
            bridge._drag = window._anywhere_drag.start
            set_chat_topmost(bridge._chat_hwnd, True)

        window.events.before_show += apply_glass
        window.events.closing += bridge.shutdown
        webview.start(gui="edgechromium", http_server=True)
        return 0
    except Exception as error:
        return _startup_error(f"Could not open the Anywhere window. Check that WebView2 is installed.\n\n{error}")
    finally:
        bridge.shutdown()
        service.join()
