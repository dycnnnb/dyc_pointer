# DYC Pointer model upload packages

This folder contains only the model artifacts and essential documentation selected for the project restart. **Upload each subfolder to a separate Hugging Face model repository.** Do not upload this parent folder to the existing `dycnnnb/ai_pointer` dataset repository.

| Folder | Content | Relationship |
| --- | --- | --- |
| `best-v6-lora/` | PEFT LoRA adapter, companion tokenizer/processor files, model card, evaluation status | Fine-tuned adapter; requires Qwen3-VL-8B-Instruct base model. |
| `qwen3-vl-8b-gguf/` | Q4_K_M decoder, `mmproj` vision projector, model card | Local base-model inference pair; **not** merged with the LoRA adapter. |

No training datasets, application code, website code, cached downloads, API keys, or token files are included. The local checkpoint is labeled `best_v6`, but no reproducible benchmark results were present to prove that it outperforms other candidates.

## Suggested manual upload

Create two **private** HF model repositories first, then upload the contents of each folder, for example:

```powershell
hf upload dycnnnb/ai-pointer-best-v6-lora D:\AI_pointer\hf-upload-ready\best-v6-lora . --repo-type model
hf upload dycnnnb/qwen3-vl-8b-gguf D:\AI_pointer\hf-upload-ready\qwen3-vl-8b-gguf . --repo-type model
```

Review the repository file list and licensing/privacy status before making either repository public. `E:\ai_pointer` remains untouched as a recovery source; this upload package is the clean restart selection, not a destructive cleanup of the original workspace.

## Copy verification

The SHA-256 digests of all three large model files in this package match their respective source files:

| File | SHA-256 |
| --- | --- |
| `best-v6-lora/adapter_model.safetensors` | `20B33C3269EC3969E94787E25B67E102269234CDF787D7E1F5F4EE1996174027` |
| `qwen3-vl-8b-gguf/model-8b-q4_k_m.gguf` | `17B4B48822B85818706DC0387F5C493A15723838B14A2597C4A2E3350AAE66E7` |
| `qwen3-vl-8b-gguf/mmproj.gguf` | `F35B7AB43DD00C9E9E80301199E6FABA61B3FA59834DD104CFDE27C6BFC6FE82` |
