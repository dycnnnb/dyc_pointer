# Anywhere 后端

Anywhere（原 AI Pointer）是面向 Windows 的本地操作助手。旧的诊断入口仍提供**本地模型资产检查和模拟操作闭环**；[Anywhere Windows 桌面版](../docs/Anywhere-Windows.md) 支持本地模型建议、隔离表单测试，以及仅限自身测试窗口的 Win32 光标移动和单击，不向其他应用发送输入。

## 运行

使用已安装的 Python 3.11，在本文件所在的 `backend` 目录执行，无需安装第三方库：

```powershell
python -m anywhere doctor
python -m anywhere demo
python -m anywhere demo --runs 20
python -m unittest discover -s tests -v
```

`doctor` 默认检查工作区现有 GGUF 和视觉投影文件，同时报告 `best-v6-lora` 的结构状态。GGUF 的资产检查通过不代表已运行推理，也不能证明 GGUF 已合并该微调。只有明确选择 HF + LoRA 时才检查指定基座：

```powershell
python -m anywhere doctor --provider hf-lora --base-model "<本地 HF 基座目录>"
```

基座检查配置、文本维度及权重文件结构；不验证权重内容、训练版本或推理兼容性。没有指定或找不到对应本地基座时，命令返回失败，不下载、不切换提供方。项目路径与模型路径按相对目录结构解析，不依赖旧项目位置。

## 模块导航

| 位置 | 用途 |
| --- | --- |
| `anywhere/__main__.py` | CLI 与模拟测速汇总 |
| `anywhere/model/` | 模型资产检查、模拟输出协议解析 |
| `anywhere/desktop.py`、`anywhere/model/desktop_runtime.py` | Windows 窗口、CPU/GPU 推理与模型保护 |
| `anywhere/desktop_lab.py` | 隔离表单渲染、best-v6 定位、调用既有闭环 |
| `anywhere/interaction/` | Win32 物理光标、逐帧复核、受控单击及原生事件回执 |
| `anywhere/perception/coordinates.py` | 物理像素坐标、裁剪、缩放、padding 和 DPI 元数据 |
| `anywhere/contracts.py`、`context.py` | 动作类型与任务上下文；仅保留最近三条已验证步骤摘要 |
| `anywhere/orchestrator.py` | 逐节点推进、安全复核、首个失败定位 |
| `anywhere/simulation.py`、`verification.py` | 内存模拟界面、独立步骤与最终验证 |
| `anywhere/diagnostics.py` | 结构化 JSONL 日志和 P50/P95 统计 |
| `tests/fixtures/` | 固定回归样例 |
| `scripts/dev/` | 临时探测和复现脚本，不作为正式运行依赖 |

## 排错

命令结束打印本次日志的绝对路径，日志位于 `runtime/logs/`。按 `task_id` 和 `step` 定位，再找第一个 `fail` 或 `unknown`；`skipped` 表示该节点不适用或前序未通过。坐标节点带原点、截图和画布尺寸、裁剪、缩放、padding、输入坐标空间和落点。日志不保存截图、原始模型回复或输入正文。

- 观察首次取得后绑定建议和转换。窗口、DPI、尺寸或观察 ID 变化时拒绝执行，不能把旧坐标直接用于新画面。DPI 只是物理像素观察元数据，换算后不应再乘一次 DPI。
- 模拟协议是严格单动作 JSON，只接受 `click` 或 `type_text`。隔离表单使用单独的 best-v6 输出解析，只接受单条 `Click at coordinates (x, y)`，按本次送入模型的画布解释，不沿用模拟 JSON。输入内容来自任务参数，不由模型输出决定。
- 最终状态由新的界面快照验证，要求目标字段和完整文本一致。执行返回成功但未读到独立证据时，不报成功。
- `demo --runs 20` 的 P50/P95 仅反映当前 Python 模拟链路；失败任务计入总体耗时，观察到建议只统计已产生建议的样本并显示样本数。不代表真实推理速度。
