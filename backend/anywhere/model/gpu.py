"""Select a bounded Vulkan offload for the NVIDIA device reported by Windows."""

import csv
from dataclasses import dataclass
from pathlib import Path
import re
import shutil
import subprocess

from ..contracts import Rejected


@dataclass(frozen=True)
class GPUPlan:
    device: str
    name: str
    free_mib: int
    layers: int
    projector_on_gpu: bool


def _free_by_name(memory: str) -> dict[str, list[int]]:
    free_by_name: dict[str, list[int]] = {}
    for row in csv.reader(memory.splitlines(), skipinitialspace=True):
        if len(row) == 2 and row[1].strip().isdecimal():
            free_by_name.setdefault(row[0].strip().casefold(), []).append(int(row[1]))
    return free_by_name


def choose_plan(devices: str, memory: str, has_image: bool) -> GPUPlan:
    free_by_name = _free_by_name(memory)
    choices = []
    for device, name in re.findall(r"(?m)^\s*(Vulkan\d+):\s*([^\r\n]+)", devices):
        name = name.split(" (", 1)[0].strip()
        matches = free_by_name.get(name.casefold(), [])
        if len(matches) == 1:
            choices.append((matches[0], device, name))
    if not choices:
        raise Rejected("gpu_not_detected")

    free, device, name = max(choices)
    if has_image:
        # The projector does most of the image-specific work. Preserve space for it.
        for minimum, layers in ((5500, 20), (4700, 15), (3800, 9), (3200, 5)):
            if free >= minimum:
                return GPUPlan(device, name, free, layers, True)
    if free >= 5500:
        return GPUPlan(device, name, free, 28, False)
    if free >= 4700:
        return GPUPlan(device, name, free, 20, False)
    if free >= 3800:
        return GPUPlan(device, name, free, 14, False)
    if free >= 3200:
        return GPUPlan(device, name, free, 10, False)
    raise Rejected("insufficient_vram")


def _probe(args: list[str], env: dict[str, str]) -> str:
    try:
        result = subprocess.run(
            args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            timeout=10, check=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), env=env,
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise Rejected("gpu_probe_failed") from error
    return result.stdout.decode("utf-8", errors="replace")


def prepare_gpu(engine: Path, has_image: bool, env: dict[str, str]) -> GPUPlan:
    devices = _probe([str(engine), "--list-devices"], env)
    return choose_plan(devices, _memory_report(env), has_image)


def _memory_report(env: dict[str, str]) -> str:
    smi = shutil.which("nvidia-smi")
    if smi is None:
        raise Rejected("gpu_probe_failed")
    return _probe([smi, "--query-gpu=name,memory.free", "--format=csv,noheader,nounits"], env)


def free_gpu_mib(plan: GPUPlan, env: dict[str, str]) -> int:
    matches = _free_by_name(_memory_report(env)).get(plan.name.casefold(), [])
    if len(matches) != 1:
        raise Rejected("gpu_not_detected")
    return matches[0]


def verified_offload(gpu: GPUPlan, startup_log: str) -> bool:
    counts = re.findall(r"offloaded (\d+)/\d+ layers to GPU", startup_log)
    decoder = any(int(count) == gpu.layers for count in counts) and gpu.device in startup_log
    vision = not gpu.projector_on_gpu or f"using {gpu.device} backend" in startup_log
    return decoder and vision
