---
base_model: Qwen/Qwen3-VL-8B-Instruct
library_name: peft
pipeline_tag: image-text-to-text
tags:
- qwen3-vl
- lora
- computer-use
---

# DYC Pointer computer-use adapter (best_v6)

This repository contains a PEFT LoRA adapter for Qwen3-VL-8B-Instruct, selected from the local `best_v6_download/best` artifact. It is an **adapter only**, not a standalone model; load it on top of the matching base model.

The upstream base-model card declares Apache-2.0. The fine-tuning data has not completed a manual rights review, so no license claim is made for this adapter package.

The adapter is intended for screen-grounded computer-use experiments. The local artifact contains no reproducible evaluation metrics, so `best_v6` is an artifact label, **not a verified benchmark ranking**. Do not claim a task-success improvement until evaluation on a held-out set has been published.

## Files

| File | Purpose |
| --- | --- |
| `adapter_model.safetensors` | LoRA weights (349,251,312 bytes). |
| `adapter_config.json` | PEFT configuration; base model path normalized from a machine-local path to the upstream model ID. |
| `processor_config.json`, `tokenizer.json`, `tokenizer_config.json`, `chat_template.jinja` | Companion processor and tokenizer files from the same checkpoint. |
| `EVALUATION.md` | Provenance and evaluation status. |

## Loading

Use a compatible Transformers/PEFT environment and load `Qwen/Qwen3-VL-8B-Instruct` first, then attach this adapter. Respect the base model's official processor and chat-template requirements. This adapter has not been validated here as a merged GGUF model or standalone inference artifact.

## Limitations

Training data may include third-party desktop or web screenshots. Verify privacy, rights, and license compatibility before making the repository public. Do not use unattended for logins, purchases, messaging, deletion, or other sensitive actions.
