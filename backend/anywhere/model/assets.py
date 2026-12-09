import json
import struct
from dataclasses import dataclass
from pathlib import Path
from time import perf_counter

from ..contracts import Rejected, Status


BASE_MODEL_ID = "Qwen/Qwen3-VL-8B-Instruct"
# Language-layer dimensions recovered from the local best-v6 tensor shapes.
BASE_TEXT_SHAPE = {"hidden_size": 4096, "intermediate_size": 12288, "num_hidden_layers": 36}


@dataclass(frozen=True)
class AssetCheck:
    name: str
    path: Path | None
    status: Status
    reason: str
    required: bool
    duration_ms: float


def _read_object(path: Path) -> dict:
    if path.stat().st_size > 32 * 1024 * 1024:
        raise Rejected("metadata_too_large")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise Rejected("invalid_metadata")
    return data


def _check_gguf(path: Path) -> None:
    with path.open("rb") as source:
        header = source.read(24)
        if len(header) != 24:
            raise Rejected("invalid_gguf_header")
        magic, version, tensors, _ = struct.unpack("<4sIQQ", header)
        if magic != b"GGUF" or version == 0 or tensors == 0 or not source.read(1):
            raise Rejected("invalid_gguf_header")


def _check_safetensors(path: Path) -> None:
    size = path.stat().st_size
    with path.open("rb") as source:
        length = int.from_bytes(source.read(8), "little")
        if not (2 <= length <= 100_000_000 and 8 + length < size and source.read(1) == b"{"):
            raise Rejected("invalid_safetensors_header")


def _check_lora(path: Path) -> None:
    config = _read_object(path / "adapter_config.json")
    if config.get("peft_type") != "LORA" or config.get("base_model_name_or_path") != BASE_MODEL_ID:
        raise Rejected("unexpected_lora_config")
    _check_safetensors(path / "adapter_model.safetensors")


def _check_base(path: Path) -> None:
    config = _read_object(path / "config.json")
    text, vision = config.get("text_config"), config.get("vision_config")
    if (
        config.get("model_type") != "qwen3_vl"
        or not isinstance(text, dict)
        or not isinstance(vision, dict)
        or not vision
        or any(text.get(key) != expected for key, expected in BASE_TEXT_SHAPE.items())
    ):
        raise Rejected("base_model_structure_mismatch")

    index = path / "model.safetensors.index.json"
    if not index.is_file():
        _check_safetensors(path / "model.safetensors")
        return
    mapping = _read_object(index).get("weight_map")
    if not isinstance(mapping, dict) or not mapping:
        raise Rejected("invalid_base_weight_index")
    if any(
        not isinstance(name, str)
        or not name.endswith(".safetensors")
        or any(delimiter in name for delimiter in ("/", "\\", ":"))
        for name in mapping.values()
    ):
        raise Rejected("invalid_base_weight_index")
    for name in sorted(set(mapping.values())):
        _check_safetensors(path / name)


def inspect_assets(root: Path, provider: str, base: Path | None) -> list[AssetCheck]:
    gguf = root / "qwen3-vl-8b-gguf"
    checks = [
        ("gguf_model", gguf / "model-8b-q4_k_m.gguf", _check_gguf, provider == "gguf"),
        ("gguf_projector", gguf / "mmproj.gguf", _check_gguf, provider == "gguf"),
        ("best_v6_lora", root / "best-v6-lora", _check_lora, provider == "hf-lora"),
        ("hf_base", base, _check_base, provider == "hf-lora"),
    ]
    results = []
    for name, path, check, required in checks:
        started = perf_counter()
        status, reason = Status.PASS, "structure_check_passed"
        if name == "hf_base" and not required:
            status, reason = Status.SKIPPED, "provider_not_selected"
        elif path is None:
            status, reason = Status.FAIL, "local_base_path_required"
        else:
            try:
                check(path)
            except (FileNotFoundError, NotADirectoryError):
                status, reason = Status.FAIL, "asset_file_missing"
            except (OSError, UnicodeError, ValueError) as error:
                status = Status.FAIL
                reason = str(error) if isinstance(error, Rejected) else "asset_not_readable_or_invalid"
        results.append(AssetCheck(name, path, status, reason, required, (perf_counter() - started) * 1000))
    return results
