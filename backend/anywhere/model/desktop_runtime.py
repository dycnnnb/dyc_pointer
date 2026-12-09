"""Bounded llama.cpp requests and the lifetime of their private engine."""

import base64
import ctypes
from contextlib import ExitStack, contextmanager
from dataclasses import asdict, dataclass, replace
import http.client
from io import BytesIO
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Event, Lock, Thread
from time import monotonic
from typing import Callable

from ..contracts import Rejected, Status
from ..diagnostics import RunLog
from .gpu import GPUPlan, free_gpu_mib, prepare_gpu, verified_offload


BACKEND = (Path(sys.executable).resolve().parent / "backend" if getattr(sys, "frozen", False)
           else Path(__file__).resolve().parents[2])
RUNTIME = BACKEND / "runtime"
MODEL_DIR = BACKEND.parent / "hf-upload-ready" / "qwen3-vl-8b-gguf"
ADAPTER = RUNTIME / "models" / "best-v6-adapter.gguf"
CONTEXT_TOKENS = 2048
OUTPUT_TOKENS = 128
MAX_PROMPT_BYTES = 3000
MAX_IMAGE_BYTES = 12 * (1 << 20)
MIN_FREE_RAM = 10 * (1 << 30)
WARM_FREE_RAM = 2 * (1 << 30)
WARM_FREE_VRAM_MIB = 512
LOAD_TIMEOUT = 150
GENERATE_TIMEOUT = 150
STARTUP_LOG_BYTES = 256 * 1024
_fallback_lock = Lock()


class InferenceError(Rejected):
    pass


@contextmanager
def exclusive_inference():
    if os.name != "nt":
        if not _fallback_lock.acquire(blocking=False):
            raise InferenceError("inference_busy")
        try:
            yield
        finally:
            _fallback_lock.release()
        return

    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    for name, result, args in (
        ("CreateMutexW", wintypes.HANDLE, (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)),
        ("WaitForSingleObject", wintypes.DWORD, (wintypes.HANDLE, wintypes.DWORD)),
        ("ReleaseMutex", wintypes.BOOL, (wintypes.HANDLE,)),
        ("CloseHandle", wintypes.BOOL, (wintypes.HANDLE,)),
    ):
        function = getattr(kernel, name)
        function.restype, function.argtypes = result, args
    handle = kernel.CreateMutexW(None, False, "Local\\AnywhereCpuInference-v1")
    if not handle:
        raise InferenceError("inference_lock_unavailable")
    try:
        status = kernel.WaitForSingleObject(handle, 0)
        if status == 258:
            raise InferenceError("inference_busy")
        if status not in (0, 0x80):
            raise InferenceError("inference_lock_unavailable")
        try:
            yield
        finally:
            kernel.ReleaseMutex(handle)
    finally:
        kernel.CloseHandle(handle)


def available_ram() -> int | None:
    if os.name != "nt":
        return None

    class MemoryStatus(ctypes.Structure):
        _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
            (key, ctypes.c_uint64) for key in
            ("physical", "free", "page", "free_page", "virtual", "free_virtual", "extended")
        ]

    memory = MemoryStatus()
    memory.length = ctypes.sizeof(memory)
    if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory)):
        return memory.free
    return None


def find_runtime(accelerator: str = "cpu") -> Path | None:
    root = RUNTIME / ("llama-vulkan" if accelerator == "gpu" else "llama-cpu")
    installed = sorted(root.glob("**/llama-server.exe")) if root.is_dir() else []
    if installed:
        return installed[0]
    executable = shutil.which("llama-server") if accelerator == "cpu" else None
    return Path(executable).resolve() if executable else None


@dataclass(frozen=True)
class LocalModel:
    engine: Path
    model: Path
    projector: Path
    adapter: Path | None = None
    accelerator: str = "cpu"
    gpu: GPUPlan | None = None

    @property
    def name(self) -> str:
        return "best-v6 LoRA + Qwen3-VL-8B GGUF" if self.adapter else "Qwen3-VL-8B GGUF (base)"


def resolve_model(profile: str, accelerator: str = "cpu") -> LocalModel:
    if profile not in ("base", "best-v6"):
        raise InferenceError("unknown_model_profile")
    adapter = ADAPTER if profile == "best-v6" else None
    if adapter and not adapter.is_file():
        raise InferenceError("converted_adapter_missing")
    if accelerator not in ("cpu", "gpu"):
        raise InferenceError("unknown_accelerator")
    engine = find_runtime(accelerator)
    if engine is None or not engine.is_file():
        raise InferenceError("gpu_runtime_missing" if accelerator == "gpu" else "llama_runtime_missing")
    model = LocalModel(engine, MODEL_DIR / "model-8b-q4_k_m.gguf", MODEL_DIR / "mmproj.gguf", adapter, accelerator)
    for path in (model.model, model.projector, model.adapter):
        if path is None:
            continue
        try:
            with path.open("rb") as handle:
                if handle.read(4) != b"GGUF":
                    raise InferenceError("invalid_gguf_asset")
        except OSError as error:
            raise InferenceError("model_asset_unavailable") from error
    return model


def image_data_url(image: Path | bytes) -> str:
    try:
        from PIL import Image, ImageOps
    except ImportError as error:
        raise InferenceError("pillow_required_for_images") from error
    try:
        if isinstance(image, bytes):
            raw = image
        else:
            with image.open("rb") as source:
                raw = source.read(MAX_IMAGE_BYTES + 1)
        if len(raw) > MAX_IMAGE_BYTES:
            raise InferenceError("image_file_too_large")
        with Image.open(BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as picture:
            if picture.width * picture.height > 24_000_000:
                raise InferenceError("image_resolution_too_large")
            picture = ImageOps.exif_transpose(picture)
            picture.thumbnail((960, 960))
            with BytesIO() as output:
                picture.convert("RGB").save(output, format="JPEG", quality=86)
                return "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode("ascii")
    except (OSError, Image.DecompressionBombError) as error:
        raise InferenceError("invalid_image") from error


def request_payload(prompt: str, image: Path | bytes | None, tokens: int, temperature: float = 0.15,
                    *, history: tuple[tuple[str, str], ...] = (), grammar: str | None = None) -> dict:
    try:
        size = len(prompt.encode("utf-8"))
        size += sum(len(text.encode("utf-8")) for turn in history for text in turn)
    except UnicodeError as error:
        raise InferenceError("invalid_prompt") from error
    if not prompt.strip() or size > MAX_PROMPT_BYTES or "\x00" in prompt:
        raise InferenceError("invalid_prompt")
    if type(tokens) is not int or not 1 <= tokens <= OUTPUT_TOKENS:
        raise InferenceError("invalid_token_budget")
    content = prompt
    if image is not None:
        content = [
            {"type": "image_url", "image_url": {"url": image_data_url(image)}},
            {"type": "text", "text": prompt},
        ]
    messages = [message for question, answer in history for message in (
        {"role": "user", "content": question}, {"role": "assistant", "content": answer},
    )]
    messages.append({"role": "user", "content": content})
    payload = {"messages": messages, "max_tokens": tokens,
               "temperature": temperature, "stream": False, "cache_prompt": False}
    if grammar is not None:
        payload["grammar"] = grammar
    return payload


def engine_args(model: LocalModel, port: int, token: str, slot_directory: str | None = None) -> list[str]:
    gpu = model.gpu
    command = [str(model.engine), "-m", str(model.model), "--mmproj", str(model.projector),
               "--host", "127.0.0.1", "--port", str(port), "--api-key", token,
               "--no-webui", "--fit", "off", "-ngl", str(gpu.layers if gpu else 0),
               "--device", gpu.device if gpu else "none",
               "--no-warmup", "--cache-ram", "0", "--ctx-checkpoints", "0",
               "-np", "1", "-c", str(CONTEXT_TOKENS), "-b", "256", "-ub", "128",
               "-t", str(min(8, max(1, (os.cpu_count() or 4) // 2)))]
    if gpu is None or not gpu.projector_on_gpu:
        command.append("--no-mmproj-offload")
    command.extend(("--log-verbosity", "4") if gpu else ("--log-disable",))
    if slot_directory is not None:
        # The pinned server gates even slot erase behind this option.
        command.extend(("--slot-save-path", slot_directory))
    if model.adapter is not None:
        command.extend(("--lora", str(model.adapter)))
    return command


def _local_request(port: int, token: str, method: str, path: str,
                   body: dict | list | None = None, timeout: float = 2) -> tuple[int, object]:
    # Direct loopback; never consult system HTTP proxies.
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        connection.request(method, path, json.dumps(body).encode("utf-8") if body is not None else None,
                           {"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        response = connection.getresponse()
        raw = response.read(65537)
        if len(raw) > 65536:
            raise InferenceError("oversized_model_response")
        return response.status, json.loads(raw)
    finally:
        connection.close()


def _adapter_record(value: object, expected: Path, scale: int) -> dict | None:
    if not isinstance(value, list) or len(value) != 1:
        return None
    item = value[0]
    if (isinstance(item, dict) and type(item.get("scale")) in (int, float) and item["scale"] == scale
            and isinstance(item.get("path"), str) and Path(item["path"]) == expected):
        return item
    return None


@dataclass(frozen=True)
class InferenceTimings:
    reused_engine: bool
    startup_ms: float
    request_ms: float
    prompt_ms: float | None
    decode_ms: float | None
    prompt_tokens: int | None
    generated_tokens: int | None
    cached_tokens: int | None

    @classmethod
    def from_response(cls, data: dict, *, reused: bool, startup_ms: float, request_ms: float):
        reported = data.get("timings")
        values = reported if isinstance(reported, dict) else {}

        def time_value(key):
            value = values.get(key)
            # Also bounds untrusted JSON values before converting integers to floats.
            return float(value) if type(value) in (int, float) and 0 <= value <= 1e9 else None

        def count(key):
            value = values.get(key)
            return value if type(value) is int and 0 <= value <= CONTEXT_TOKENS else None

        return cls(reused, startup_ms, request_ms, time_value("prompt_ms"), time_value("predicted_ms"),
                   count("prompt_n"), count("predicted_n"), count("cache_n"))


@dataclass(frozen=True)
class InferenceResult:
    text: str
    model: str
    adapter_verified: bool
    elapsed_s: float
    log_path: Path
    timings: InferenceTimings
    device: str = "CPU"
    gpu_layers: int = 0
    retained: bool = False


@dataclass(frozen=True)
class _LiveEngine:
    key: tuple[LocalModel, bool]
    gpu: GPUPlan | None
    port: int
    token: str
    adapted: bool
    adapter_id: int | None = None


def engine_environment() -> dict[str, str]:
    return {key: value for key, value in os.environ.items()
            if not key.upper().startswith(("LLAMA_", "HF_", "GGML_"))}


class InferenceJob:
    def __init__(self) -> None:
        self._stop = Event()
        self._guard = Lock()
        self._child: subprocess.Popen | None = None
        self._stack = ExitStack()
        self._engine: _LiveEngine | None = None
        self._reader: Thread | None = None
        self._startup = bytearray()
        self._capture_startup = False

    @property
    def is_warm(self) -> bool:
        return self._engine is not None

    def ensure_active(self) -> None:
        self._check_cancel()

    def close(self) -> None:
        # The worker that acquires the Windows mutex must also release it.
        self._engine = None
        self._stack.close()

    def cancel(self) -> None:
        self._stop.set()
        with self._guard:
            if self._child is not None and self._child.poll() is None:
                try:
                    self._child.terminate()
                except OSError:
                    pass

    def _check_cancel(self) -> None:
        if self._stop.is_set():
            raise InferenceError("inference_cancelled")

    def run(self, model: LocalModel, prompt: str, image: Path | bytes | None = None, *,
            tokens: int = OUTPUT_TOKENS, keep_warm: bool = False,
            temperature: float = 0.15,
            grammar: str | None = None,
            apply_adapter: bool = True,
            history: tuple[tuple[str, str], ...] = (),
            update: Callable[[str], None] = lambda _node: None) -> InferenceResult:
        started = monotonic()
        retained = False
        try:
            with RunLog(RUNTIME / "logs") as log:
                node = "preflight"
                stage = started
                try:
                    self._check_cancel()
                    # Planning can share the vision-ready engine while running the unadapted base.
                    vision = image is not None or (model.adapter is not None and not apply_adapter)
                    key = (model, vision)
                    engine = self._engine
                    reused = (engine is not None and engine.key == key and self._child is not None
                              and self._child.poll() is None)
                    if not reused:
                        self.close()
                        self._stack.enter_context(exclusive_inference())
                    free = available_ram()
                    if os.name == "nt" and free is None:
                        raise InferenceError("memory_status_unavailable")
                    if free is not None and free < (WARM_FREE_RAM if reused else MIN_FREE_RAM):
                        raise InferenceError("warm_memory_pressure" if reused else "insufficient_ram")
                    payload = request_payload(prompt, image, tokens, temperature, history=history, grammar=grammar)
                    self._check_cancel()
                    gpu = engine.gpu if reused else None
                    budget = {"free_ram_bytes": free, "reused_engine": reused}
                    if reused and gpu:
                        budget["free_vram_mib"] = free_gpu_mib(gpu, engine_environment())
                        if budget["free_vram_mib"] < WARM_FREE_VRAM_MIB:
                            raise InferenceError("warm_memory_pressure")
                    elif not reused and model.accelerator == "gpu":
                        gpu = prepare_gpu(model.engine, vision, engine_environment())
                        budget["gpu_plan"] = asdict(gpu)
                    log.write(node, Status.PASS, "gpu_budget_confirmed" if gpu else "cpu_budget_confirmed",
                              (monotonic() - stage) * 1000, details=budget)
                    node, stage = "model_load", monotonic()
                    startup_ms = 0.0
                    if not reused:
                        update(node)
                        engine = self._start_engine(key, gpu)
                        startup_ms = (monotonic() - stage) * 1000
                    log.write(node, Status.SKIPPED if reused else Status.PASS,
                              "model_reused" if reused else "model_ready", startup_ms)

                    desired_adapter = model.adapter is not None and apply_adapter
                    if engine.adapted != desired_adapter:
                        node, stage = "adapter_mode", monotonic()
                        engine = self._set_adapter_mode(engine, desired_adapter)
                        log.write(node, Status.PASS, "adapter_enabled" if desired_adapter else "base_mode_verified",
                                  (monotonic() - stage) * 1000)

                    node, stage = "generate", monotonic()
                    self._check_cancel()
                    update(node)
                    status, data = _local_request(engine.port, engine.token, "POST", "/v1/chat/completions",
                                                  payload, GENERATE_TIMEOUT)
                    self._check_cancel()
                    if status != 200:
                        raise InferenceError("model_request_failed")
                    timings = InferenceTimings.from_response(
                        data, reused=reused, startup_ms=startup_ms, request_ms=(monotonic() - stage) * 1000,
                    )
                    log.write(node, Status.PASS, "completion_received", timings.request_ms, details=asdict(timings))
                    node, stage = "verify_response", monotonic()
                    text = data["choices"][0]["message"]["content"]
                    if not isinstance(text, str) or not text.strip():
                        raise InferenceError("empty_model_response")
                    log.write(node, Status.PASS, "text_received", (monotonic() - stage) * 1000)

                    if keep_warm:
                        node, stage = "clear_context", monotonic()
                        clean = self._clear_context(engine)
                        self._check_cancel()
                        log.write(node, Status.PASS if clean else Status.FAIL,
                                  "context_cleared" if clean else "context_not_cleared_unloading",
                                  (monotonic() - stage) * 1000)
                    else:
                        clean = False
                    span = monotonic() - started
                    self._check_cancel()
                    log.write("total", Status.PASS, "request_completed", span * 1000)
                    result_model = model if desired_adapter else replace(model, adapter=None)
                    result = InferenceResult(text.strip(), result_model.name, engine.adapted, span, log.path, timings,
                                             gpu.name if gpu else "CPU", gpu.layers if gpu else 0, clean)
                    retained = clean
                    return result
                except (OSError, http.client.HTTPException, ValueError, KeyError, IndexError,
                        TypeError, AttributeError) as error:
                    if self._stop.is_set():
                        reason = "inference_cancelled"
                    elif isinstance(error, Rejected):
                        reason = str(error)
                    elif isinstance(error, TimeoutError):
                        reason = "inference_timeout"
                    else:
                        reason = "engine_or_response_error"
                    log.write(node, Status.FAIL, reason, (monotonic() - stage) * 1000,
                              details={"total_ms": (monotonic() - started) * 1000})
                    failure = InferenceError(reason)
                    failure.log_path = log.path
                    raise failure from error
        finally:
            if not retained:
                self.close()

    def _start_engine(self, key: tuple[LocalModel, bool], gpu: GPUPlan | None) -> _LiveEngine:
        model = replace(key[0], gpu=gpu)
        directory = self._stack.enter_context(TemporaryDirectory(prefix="anywhere-inference-"))
        self._stack.callback(self._reap)
        port, token = self._launch(model, directory)
        self._ready(port, token)
        if gpu:
            self._confirm_offload(gpu)
        adapter_id = None
        adapted = model.adapter is not None
        if model.adapter is not None:
            status, adapters = _local_request(port, token, "GET", "/lora-adapters")
            record = _adapter_record(adapters, model.adapter, 1) if status == 200 else None
            if record is None:
                raise InferenceError("adapter_not_active")
            if type(record.get("id")) is int and record["id"] >= 0:
                adapter_id = record["id"]
        self._engine = _LiveEngine(key, gpu, port, token, adapted, adapter_id)
        return self._engine

    def _set_adapter_mode(self, engine: _LiveEngine, enabled: bool) -> _LiveEngine:
        expected = engine.key[0].adapter
        if expected is None or engine.adapter_id is None:
            raise InferenceError("adapter_mode_not_verified")
        scale = int(enabled)
        try:
            status, _ = _local_request(engine.port, engine.token, "POST", "/lora-adapters",
                                      [{"id": engine.adapter_id, "scale": scale}])
            if status == 200:
                self._check_cancel()
                status, adapters = _local_request(engine.port, engine.token, "GET", "/lora-adapters")
                record = _adapter_record(adapters, expected, scale) if status == 200 else None
                if record is not None and type(record.get("id")) is int and record["id"] == engine.adapter_id:
                    self._engine = replace(engine, adapted=enabled)
                    return self._engine
        except (OSError, http.client.HTTPException, json.JSONDecodeError) as error:
            raise InferenceError("adapter_mode_not_verified") from error
        raise InferenceError("adapter_mode_not_verified")

    @staticmethod
    def _clear_context(engine: _LiveEngine) -> bool:
        try:
            status, data = _local_request(engine.port, engine.token, "POST", "/slots/0?action=erase", {})
            return (status == 200 and isinstance(data, dict) and data.get("id_slot") == 0
                    and type(data.get("n_erased")) is int and data["n_erased"] >= 0)
        except (OSError, http.client.HTTPException, ValueError):
            return False

    def _launch(self, model: LocalModel, cwd: str) -> tuple[int, str]:
        with socket.socket() as reserve:
            reserve.bind(("127.0.0.1", 0))
            port = reserve.getsockname()[1]
        token = secrets.token_hex(24)
        with self._guard:
            self._check_cancel()
            def start(stderr):
                return subprocess.Popen(
                    engine_args(model, port, token, cwd), cwd=cwd, env=engine_environment(),
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=stderr,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
            if model.gpu is None:
                self._child = start(subprocess.DEVNULL)
            else:
                self._capture_startup = True
                self._child = start(subprocess.PIPE)
                self._reader = Thread(target=self._drain_stderr, args=(self._child.stderr,), daemon=True)
                self._reader.start()
        return port, token

    def _drain_stderr(self, stream) -> None:
        with stream:
            while chunk := stream.read1(4096):
                with self._guard:
                    if self._capture_startup:
                        self._startup.extend(chunk[:max(0, STARTUP_LOG_BYTES - len(self._startup))])

    def _confirm_offload(self, gpu: GPUPlan) -> None:
        deadline = monotonic() + 0.5
        try:
            while True:
                self._check_cancel()
                with self._guard:
                    startup = self._startup.decode("utf-8", errors="replace")
                if verified_offload(gpu, startup):
                    return
                if monotonic() >= deadline:
                    raise InferenceError("gpu_offload_not_verified")
                self._stop.wait(0.025)
        finally:
            with self._guard:
                self._capture_startup = False
                self._startup.clear()

    def _ready(self, port: int, token: str) -> None:
        deadline = monotonic() + LOAD_TIMEOUT
        while monotonic() < deadline:
            self._check_cancel()
            if self._child is None or self._child.poll() is not None:
                raise InferenceError("model_process_exited")
            try:
                code, _ = _local_request(port, token, "GET", "/health")
                if code == 200:
                    # Health is public; verify the new private server owns the port.
                    own_code, _ = _local_request(port, token, "GET", "/props")
                    if own_code == 200:
                        return
                    raise InferenceError("model_endpoint_unavailable")
            except (OSError, http.client.HTTPException):
                pass
            self._stop.wait(0.25)
        raise InferenceError("model_load_timeout")

    def _reap(self) -> None:
        with self._guard:
            child, self._child = self._child, None
            self._capture_startup = False
            self._startup.clear()
        if child is not None:
            if child.poll() is None:
                try:
                    child.terminate()
                except ProcessLookupError:
                    pass
            try:
                child.wait(timeout=4)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
        reader, self._reader = self._reader, None
        if reader is not None:
            reader.join(timeout=1)
