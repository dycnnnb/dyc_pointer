import argparse
import sys
from pathlib import Path

from .contracts import Status
from .diagnostics import RunLog, percentile
from .model.assets import inspect_assets
from .orchestrator import run_demo


BACKEND = Path(__file__).resolve().parent.parent
ASSET_ROOT = BACKEND.parent / "hf-upload-ready"
LOG_DIRECTORY = BACKEND / "runtime" / "logs"


def _run_count(value: str) -> int:
    try:
        count = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("runs must be an integer") from error
    if not 1 <= count <= 1000:
        raise argparse.ArgumentTypeError("runs must be between 1 and 1000")
    return count


def _doctor(log: RunLog, provider: str, base: Path | None) -> int:
    print(f"Anywhere doctor | local assets | provider={provider}")
    success = True
    for check in inspect_assets(ASSET_ROOT, provider, base):
        log.write(
            check.name, check.status, check.reason, check.duration_ms,
            details={"required": check.required, "provider": provider},
        )
        qualifier = "required" if check.required else "optional"
        print(f"[{check.status}] {check.name} ({qualifier}): {check.reason}")
        if check.path is not None:
            print(f"  {check.path}")
        if check.required and check.status != Status.PASS:
            success = False
    print("The existing GGUF is not verified to include the best-v6 fine-tune.")
    print(
        "Asset structure check passed; inference not verified."
        if success else "Required asset structure check failed; inference not verified."
    )
    return 0 if success else 1


def _format_percentiles(label: str, samples: list[float]) -> str:
    p50, p95 = percentile(samples, 0.50), percentile(samples, 0.95)
    if p50 is None or p95 is None:
        return f"{label}: no samples"
    return f"{label}: P50={p50:.3f} ms P95={p95:.3f} ms (n={len(samples)})"


def _demo(log: RunLog, count: int) -> int:
    print("Anywhere demo | simulation only | no model inference or desktop input")
    results = []
    for number in range(1, count + 1):
        task_id = f"sim-{number:04d}"
        result = run_demo(log, task_id)
        results.append(result)
        if result.first_issue is not None:
            print(f"[{result.status}] {task_id}: first issue={result.first_issue}, reason={result.reason}")
    failures = sum(result.status != Status.PASS for result in results)
    print(f"Simulated tasks: {count - failures}/{count} passed, {failures} failed or unverified.")
    suggestion_samples = [value for result in results for value in result.suggestion_times_ms]
    print(_format_percentiles("Simulation observation-to-suggestion", suggestion_samples))
    print(_format_percentiles("Simulation end-to-end (all runs)", [r.elapsed_ms for r in results]))
    return 1 if failures else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m anywhere", description="Local Anywhere backend")
    commands = parser.add_subparsers(dest="command", required=True)
    doctor = commands.add_parser("doctor", help="check existing local model files without loading them")
    doctor.add_argument("--provider", choices=("gguf", "hf-lora"), default="gguf")
    doctor.add_argument("--base-model", type=Path, help="local base directory for hf-lora mode")
    demo = commands.add_parser("demo", help="run the simulation without desktop input")
    demo.add_argument("--runs", type=_run_count, default=1)
    options = parser.parse_args(argv)
    if options.command == "doctor" and options.provider == "gguf" and options.base_model:
        doctor.error("--base-model requires --provider hf-lora")
    log = RunLog(LOG_DIRECTORY)
    try:
        with log:
            if options.command == "doctor":
                status = _doctor(log, options.provider, options.base_model)
            else:
                status = _demo(log, options.runs)
    except OSError:
        print(f"Unable to write run log: {log.path}", file=sys.stderr)
        return 1
    print(f"Log: {log.path}")
    return status


if __name__ == "__main__":
    raise SystemExit(main())
