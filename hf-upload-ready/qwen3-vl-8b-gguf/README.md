---
base_model: Qwen/Qwen3-VL-8B-Instruct
pipeline_tag: image-text-to-text
tags:
- gguf
- qwen3-vl
- vision-language
---

# Qwen3-VL-8B-Instruct GGUF inference files

This package preserves the local GGUF text-model/decoder file and its vision projector. It is **not** the `best_v6` LoRA fine-tune: no evidence shows that the LoRA weights were merged into this GGUF file. The upstream base-model card declares Apache-2.0; review upstream model terms before redistribution.

| File | Role | Bytes |
| --- | --- | ---: |
| `model-8b-q4_k_m.gguf` | Q4_K_M text model / decoder | 5,027,784,768 |
| `mmproj.gguf` | Vision projector used with image inputs | 1,159,029,824 |

Both files must be kept together for vision-language inference. A compatible `llama.cpp` version is required. An example local invocation is:

```powershell
llama-server.exe -m model-8b-q4_k_m.gguf --mmproj mmproj.gguf
```

The command is an example, not a validation of a particular runtime build. Do not label this package as the fine-tuned adapter or as a benchmark winner.
