"""Local HTTP bridge for Anywhere's diagnostics and bounded task integration."""

import argparse
from contextlib import suppress
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import islice
import json
from pathlib import Path
import re
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile
from threading import BoundedSemaphore, Lock


APP = Path(__file__).resolve().parent
MAX_DEMO_RUNS = 5
TIMEOUT_SECONDS = 15
MAX_BODY_BYTES = 1024
MAX_TASK_BODY_BYTES = 16384
MAX_RESPONSE_BYTES = 16384
MAX_TRACE_ROWS = 20
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".ico": "image/x-icon",
}
STATIC_PATHS = {
    "/": "index.html", "/index.html": "index.html", "/styles.css": "styles.css",
    "/app.js": "app.js", "/api.js": "api.js", "/motion.css": "motion.css",
    **{f"/vue/{name}.js": f"vue/{name}.js" for name in (
        "App", "RealismButton", "TraceResult", "labels", "runtime", "useAnywhere",
    )},
}
ASSET_PATH = re.compile(r"/assets/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(?:png|webp|jpe?g|svg|woff2|ico)")
STATUS_PATHS = {"/api/status", "/api/v1/capabilities"}
POST_ROUTES = {
    "/api/check": "check", "/api/v1/assets/check": "check",
    "/api/demo": "demo", "/api/v1/diagnostics": "demo",
    "/api/v1/tasks": "task",
}


class APIError(Exception):
    def __init__(self, status: HTTPStatus, code: str):
        super().__init__(code)
        self.status = status
        self.code = code


def _object_without_duplicates(items: list[tuple[str, object]]) -> dict:
    result = {}
    for name, value in items:
        if name in result:
            raise ValueError("duplicate key")
        result[name] = value
    return result


def _reject_constant(_value: str) -> None:
    raise ValueError("invalid JSON value")


class Diagnostics:
    def __init__(self, backend: Path, base_model: Path | None = None):
        self.backend = backend.resolve()
        self.base_model = base_model.resolve() if base_model is not None else None
        self._slot = Lock()

    def _available(self, name: str) -> bool:
        package = self.backend / "anywhere"
        return (package / "__init__.py").is_file() and (package / name).is_file()

    def status(self) -> dict:
        return {
            "api_version": 1,
            "backend_available": self._available("model/assets.py"),
            "simulation_available": self._available("orchestrator.py"),
            "task_integration_available": self._available("tasks.py") and self._available("orchestrator.py"),
            "real_inference_available": False,
            "desktop_available": False,
            "busy": self._slot.locked(),
            "assets": {"providers": ["gguf", "hf-lora"], "hf_base_configured": self.base_model is not None},
            "limits": {"max_demo_runs": MAX_DEMO_RUNS, "timeout_seconds": TIMEOUT_SECONDS},
        }

    def run(self, command: str, runs: int = 1, payload: dict | None = None) -> dict:
        module = {"check": "model/assets.py", "demo": "orchestrator.py", "task": "tasks.py"}[command]
        if not self._available(module):
            raise APIError(HTTPStatus.SERVICE_UNAVAILABLE, "backend_unavailable")
        if not self._slot.acquire(blocking=False):
            raise APIError(HTTPStatus.CONFLICT, "busy")
        try:
            if payload is not None:
                return self._run_worker(command, runs, payload)
            return self._run_worker(command, runs)
        finally:
            self._slot.release()

    def _run_worker(self, command: str, runs: int, payload: dict | None = None) -> dict:
        worker = [sys.executable, "-I", "-B", str(Path(__file__).resolve()), "_worker", str(self.backend), command, str(runs)]
        # Never put task text in subprocess arguments, logs, or output.
        encoded = json.dumps(payload, ensure_ascii=True, separators=(",", ":")).encode("ascii") if payload is not None else None
        if encoded is not None and len(encoded) > MAX_TASK_BODY_BYTES:
            raise APIError(HTTPStatus.BAD_REQUEST, "invalid_request")
        input_args = {"input": encoded} if encoded is not None else {"stdin": subprocess.DEVNULL}
        try:
            with TemporaryDirectory(prefix="anywhere-diagnostic-") as scratch, TemporaryFile() as output:
                # The fixed child emits one result. Do not buffer its output in a pipe.
                result = subprocess.run(
                    [*worker, scratch], **input_args, stdout=output, stderr=subprocess.DEVNULL,
                    timeout=TIMEOUT_SECONDS, check=False,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                output.seek(0)
                data = output.read(MAX_RESPONSE_BYTES + 1)
            if result.returncode != 0 or len(data) > MAX_RESPONSE_BYTES:
                raise ValueError("diagnostic worker did not return a bounded result")
            payload = json.loads(data)
            if not isinstance(payload, dict):
                raise ValueError("invalid diagnostic result")
            if command == "task":
                if payload == {"error": "invalid_request"}:
                    raise APIError(HTTPStatus.BAD_REQUEST, "invalid_request")
                if payload == {"error": "live_execution_unavailable"}:
                    raise APIError(HTTPStatus.NOT_IMPLEMENTED, "live_execution_unavailable")
            return payload
        except subprocess.TimeoutExpired as error:
            # subprocess.run terminates and waits for the child before propagating timeout.
            raise APIError(HTTPStatus.GATEWAY_TIMEOUT, "timeout") from error
        except (OSError, ValueError) as error:
            raise APIError(HTTPStatus.SERVICE_UNAVAILABLE, "worker_failed") from error


def _trace_rows(log_path: Path, runs: int) -> dict[str, list[dict]]:
    traces: dict[str, list[dict]] = {}
    with log_path.open(encoding="utf-8") as source:
        for line in islice(source, MAX_TRACE_ROWS * runs):
            event = json.loads(line)
            task_nodes = traces.setdefault(event["task_id"], [])
            if len(task_nodes) >= MAX_TRACE_ROWS or event["node"] == "task_result":
                continue
            row = {key: event[key] for key in ("step", "node", "status", "reason")}
            row["elapsed_ms"] = round(event["elapsed_ms"], 3)
            if "screen_point" in event.get("details", {}):
                row["screen_point"] = event["details"]["screen_point"]
            task_nodes.append(row)
    return traces


def _task_worker(scratch: Path) -> dict:
    from anywhere.diagnostics import RunLog
    from anywhere.tasks import InvalidTask, LiveTaskUnavailable, TaskRequest, run_task

    raw = sys.stdin.buffer.read(MAX_TASK_BODY_BYTES + 1)
    if len(raw) > MAX_TASK_BODY_BYTES:
        return {"error": "invalid_request"}
    try:
        request = TaskRequest.parse(json.loads(raw))
    except (InvalidTask, ValueError, RecursionError):
        return {"error": "invalid_request"}
    try:
        with RunLog(scratch) as log:
            result = run_task(log, request)
    except LiveTaskUnavailable:
        return {"error": "live_execution_unavailable"}
    return {**result.public_result(), "nodes": _trace_rows(log.path, 1).get(result.run_id, [])}


def _worker(backend: Path, command: str, runs: int, scratch: Path) -> dict:
    sys.path.insert(0, str(backend))
    from anywhere.contracts import Status

    if command == "check":
        from anywhere.model.assets import inspect_assets

        raw = sys.stdin.buffer.read(MAX_TASK_BODY_BYTES + 1)
        options = json.loads(raw) if raw else {"provider": "gguf"}
        provider, base_model = options["provider"], options.get("base_model")
        checks = inspect_assets(
            backend.parent / "hf-upload-ready", provider,
            Path(base_model) if provider == "hf-lora" and base_model is not None else None,
        )
        return {
            "provider": provider,
            "passed": all(check.status == Status.PASS for check in checks if check.required),
            "inference_verified": False,
            "checks": [
                {"name": check.name, "status": check.status, "reason": check.reason,
                 "required": check.required, "duration_ms": check.duration_ms}
                for check in checks
            ],
        }

    if command == "task":
        return _task_worker(scratch)
    if command != "demo" or not 1 <= runs <= MAX_DEMO_RUNS:
        raise ValueError("unsupported diagnostic job")
    from anywhere.diagnostics import RunLog, percentile
    from anywhere.orchestrator import run_demo

    with RunLog(scratch) as log:
        results = [run_demo(log, f"sim-{number:04d}") for number in range(1, runs + 1)]

    traces = _trace_rows(log.path, runs)

    def percentiles(values: list[float]) -> dict:
        return {"p50": percentile(values, 0.50), "p95": percentile(values, 0.95)}

    passed = sum(result.status == Status.PASS for result in results)
    return {
        "simulation_only": True,
        "runs": runs,
        "passed": passed,
        "failed": runs - passed,
        "results": [
            {"status": result.status, "reason": result.reason,
             "first_issue": result.first_issue, "elapsed_ms": result.elapsed_ms,
             "nodes": traces.get(f"sim-{number:04d}", [])}
            for number, result in enumerate(results, start=1)
        ],
        "suggestion_ms": percentiles([value for result in results for value in result.suggestion_times_ms]),
        "elapsed_ms": percentiles([result.elapsed_ms for result in results]),
    }


class LocalServer(ThreadingHTTPServer):
    daemon_threads = False

    def __init__(self, port: int, backend: Path, app: Path = APP, *, base_model: Path | None = None):
        self.app = app.resolve()
        self.diagnostics = Diagnostics(backend, base_model)
        self._connections = BoundedSemaphore(16)
        super().__init__(("127.0.0.1", port), Handler)
        self.authority = f"127.0.0.1:{self.server_port}"
        self.origin = f"http://{self.authority}"

    def get_request(self) -> tuple[socket.socket, tuple]:
        connection, address = super().get_request()
        connection.settimeout(5)
        return connection, address

    def process_request(self, request: socket.socket, client_address: tuple) -> None:
        if not self._connections.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self._connections.release()
            raise

    def process_request_thread(self, request: socket.socket, client_address: tuple) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._connections.release()

    def handle_error(self, request: socket.socket, client_address: tuple) -> None:
        print("Anywhere local request interrupted.", file=sys.stderr)


class Handler(BaseHTTPRequestHandler):
    server: LocalServer

    def log_message(self, _format: str, *args: object) -> None:
        pass

    def _headers(self, status: HTTPStatus, content_type: str, size: int) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        )
        self.end_headers()

    def _json(self, status: HTTPStatus, payload: dict) -> None:
        content = json.dumps(payload, allow_nan=False, separators=(",", ":")).encode("utf-8")
        self._headers(status, "application/json; charset=utf-8", len(content))
        if self.command != "HEAD":
            self.wfile.write(content)

    def _error(self, status: HTTPStatus, code: str) -> None:
        self._json(status, {"error": code})

    def _same_origin(self) -> bool:
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        return (
            hosts == [self.server.authority]
            and (not origins or origins == [self.server.origin])
            and self.headers.get("Sec-Fetch-Site", "") not in {"cross-site", "same-site"}
        )

    def _static(self) -> None:
        name = STATIC_PATHS.get(self.path)
        if name is None and ASSET_PATH.fullmatch(self.path):
            name = self.path[1:]
        if name is None:
            self._error(HTTPStatus.NOT_FOUND, "not_found")
            return
        try:
            resource = (self.server.app / name).resolve(strict=True)
            if not resource.is_relative_to(self.server.app) or not resource.is_file():
                raise FileNotFoundError
            with resource.open("rb") as source:
                self._headers(HTTPStatus.OK, CONTENT_TYPES[Path(name).suffix], resource.stat().st_size)
                if self.command != "HEAD":
                    while chunk := source.read(65536):
                        self.wfile.write(chunk)
        except (FileNotFoundError, PermissionError, RuntimeError):
            self._error(HTTPStatus.NOT_FOUND, "not_found")

    def do_GET(self) -> None:
        if not self._same_origin():
            self._error(HTTPStatus.FORBIDDEN, "forbidden")
        elif self.path in STATUS_PATHS:
            self._json(HTTPStatus.OK, self.server.diagnostics.status())
        elif self.path in POST_ROUTES:
            self._error(HTTPStatus.METHOD_NOT_ALLOWED, "method_not_allowed")
        else:
            self._static()

    do_HEAD = do_GET

    def _body(self, size_limit: int) -> dict:
        lengths = self.headers.get_all("Content-Length", [])
        if (
            self.headers.get_all("Transfer-Encoding") is not None
            or len(self.headers.get_all("Content-Type", [])) != 1
            or self.headers.get_content_type() != "application/json"
            or len(lengths) != 1
            or not re.fullmatch(r"[0-9]{1,5}", lengths[0])
            or not 1 <= int(lengths[0]) <= size_limit
        ):
            raise APIError(HTTPStatus.BAD_REQUEST, "invalid_request")
        try:
            length = int(lengths[0])
            raw = self.rfile.read(length)
            if len(raw) != length:
                raise ValueError("incomplete body")
            body = json.loads(
                raw.decode("utf-8"), object_pairs_hook=_object_without_duplicates, parse_constant=_reject_constant
            )
            if not isinstance(body, dict):
                raise ValueError("request must be an object")
            return body
        except (ValueError, TimeoutError, RecursionError) as error:
            raise APIError(HTTPStatus.BAD_REQUEST, "invalid_request") from error

    def do_POST(self) -> None:
        try:
            if not self._same_origin():
                raise APIError(HTTPStatus.FORBIDDEN, "forbidden")
            command = POST_ROUTES.get(self.path)
            if command is None:
                if self.path in STATUS_PATHS:
                    raise APIError(HTTPStatus.METHOD_NOT_ALLOWED, "method_not_allowed")
                raise APIError(HTTPStatus.NOT_FOUND, "not_found")
            body = self._body(MAX_TASK_BODY_BYTES if command == "task" else MAX_BODY_BYTES)
            runs = 1
            payload = None
            if command == "check":
                if body:
                    if (self.path == "/api/check" or set(body) != {"provider"}
                            or body["provider"] not in ("gguf", "hf-lora")):
                        raise APIError(HTTPStatus.BAD_REQUEST, "invalid_request")
                    base_model = self.server.diagnostics.base_model if body["provider"] == "hf-lora" else None
                    payload = {"provider": body["provider"], "base_model": str(base_model) if base_model else None}
            elif command == "demo":
                runs = body.get("runs")
                if set(body) != {"runs"} or type(runs) is not int or not 1 <= runs <= MAX_DEMO_RUNS:
                    raise APIError(HTTPStatus.BAD_REQUEST, "invalid_request")
            else:
                payload = body
            result = self.server.diagnostics.run(command, runs, payload)
        except APIError as error:
            self._error(error.status, error.code)
        else:
            self._json(HTTPStatus.OK, result)


def main() -> int:
    if len(sys.argv) == 6 and sys.argv[1] == "_worker":
        _, _, backend, command, runs, scratch = sys.argv
        print(json.dumps(
            _worker(Path(backend), command, int(runs), Path(scratch)),
            allow_nan=False, separators=(",", ":"),
        ))
        return 0

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--backend", type=Path, default=APP.parent.parent / "backend")
    parser.add_argument("--base-model", type=Path, help="optional local HF base allowed for file inspection")
    options = parser.parse_args()
    if not 0 <= options.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    try:
        with LocalServer(options.port, options.backend, base_model=options.base_model) as server:
            print(f"{server.origin}/", flush=True)
            with suppress(KeyboardInterrupt):
                server.serve_forever()
    except OSError as error:
        print(f"Unable to start Anywhere local server: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
