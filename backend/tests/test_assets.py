import contextlib
import io
import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from anywhere import __main__ as cli
from anywhere.contracts import Status
from anywhere.model.assets import BASE_MODEL_ID, BASE_TEXT_SHAPE, inspect_assets


def _write_json(path, data):
    path.write_text(json.dumps(data), encoding="utf-8")


def _write_weights(path):
    metadata = b'{"tensor":{"dtype":"U8","shape":[1],"data_offsets":[0,1]}}'
    path.write_bytes(struct.pack("<Q", len(metadata)) + metadata + b"\0")


class AssetTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        gguf = self.root / "qwen3-vl-8b-gguf"
        gguf.mkdir()
        for name in ("model-8b-q4_k_m.gguf", "mmproj.gguf"):
            (gguf / name).write_bytes(struct.pack("<4sIQQ", b"GGUF", 3, 1, 0) + b"\0")
        lora = self.root / "best-v6-lora"
        lora.mkdir()
        _write_json(lora / "adapter_config.json", {"peft_type": "LORA", "base_model_name_or_path": BASE_MODEL_ID})
        _write_weights(lora / "adapter_model.safetensors")

    def check(self, provider, base=None):
        return {item.name: item for item in inspect_assets(self.root, provider, base)}

    def cli(self, *args):
        output = io.StringIO()
        with (
            patch.object(cli, "ASSET_ROOT", self.root),
            patch.object(cli, "LOG_DIRECTORY", self.root / "logs"),
            contextlib.redirect_stdout(output),
        ):
            code = cli.main(list(args))
        return code, output.getvalue()

    def test_default_needs_no_base(self):
        checks = self.check("gguf")
        self.assertEqual(checks["hf_base"].status, Status.SKIPPED)
        self.assertEqual(checks["best_v6_lora"].status, Status.PASS)
        code, output = self.cli("doctor")
        self.assertEqual(code, 0)
        self.assertIn("inference not verified", output)
        self.assertIn("Log:", output)
        self.assertEqual(len(list((self.root / "logs").glob("*.jsonl"))), 1)

    def test_missing_gguf_projector_fails_default(self):
        (self.root / "qwen3-vl-8b-gguf" / "mmproj.gguf").unlink()
        self.assertEqual(self.cli("doctor")[0], 1)

    def test_existing_but_invalid_gguf_is_rejected(self):
        (self.root / "qwen3-vl-8b-gguf" / "mmproj.gguf").write_bytes(b"not GGUF")
        self.assertEqual(self.check("gguf")["gguf_projector"].reason, "invalid_gguf_header")

    def test_hf_path_is_required_and_no_gguf_fallback_occurs(self):
        code, output = self.cli("doctor", "--provider", "hf-lora")
        self.assertEqual(code, 1)
        self.assertIn("local_base_path_required", output)
        self.assertEqual(self.check("hf-lora", self.root / "absent")["hf_base"].reason, "asset_file_missing")

    def test_local_sharded_base_checks_config_and_each_shard(self):
        base = self.root / "base"
        base.mkdir()
        config = {"model_type": "qwen3_vl", "text_config": BASE_TEXT_SHAPE, "vision_config": {"depth": 27}}
        _write_json(base / "config.json", config)
        shard = base / "model-00001-of-00001.safetensors"
        _write_json(base / "model.safetensors.index.json", {"weight_map": {"tensor": shard.name}})
        self.assertEqual(self.check("hf-lora", base)["hf_base"].reason, "asset_file_missing")
        _write_weights(shard)
        self.assertEqual(self.cli("doctor", "--provider", "hf-lora", "--base-model", str(base))[0], 0)
        config["text_config"] = {**BASE_TEXT_SHAPE, "hidden_size": 2560}
        _write_json(base / "config.json", config)
        self.assertEqual(self.check("hf-lora", base)["hf_base"].reason, "base_model_structure_mismatch")
