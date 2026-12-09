# Evaluation and provenance

| Item | Status |
| --- | --- |
| Base model | Qwen3-VL-8B-Instruct, identified from the local base-model card and config. |
| Checkpoint | `E:\ai_pointer\model\best_v6_download\best` |
| Artifact type | PEFT LoRA, rank 32, alpha 64. |
| Reproducible model metrics | Not found beside this checkpoint. |
| Task success, click accuracy, latency | Not verified; no numeric score claimed. |
| Associated data | Private `dycnnnb/ai_pointer` training candidate; see its `EVALUATION.md`. |

The dataset report documents 13,847 action rows and 5,229 guidance rows, but these are **training counts**, not model evaluation results. A best-model claim requires a separate held-out evaluation using fixed hardware, prompts, decoding settings, and task set. Report task success, wrong-click and repeat-click rates, and latency before ranking checkpoints.
