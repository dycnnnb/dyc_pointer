# Anywhere

Anywhere 是一个面向 Windows 的本地 AI 聊天与桌面操作助手。Qwen 负责生成步骤，best-v6 负责定位屏幕上的控件。你确认计划后，Anywhere 才会实际移动鼠标、点击并核对结果。

**Windows x64 Beta：** [前往 GitHub Releases 下载 `Anywhere.exe`](https://github.com/dycnnnb/dyc_pointer/releases)。这是预发布版，可执行文件未签名，不包含模型权重或推理运行时。

## 开始使用

1. 确认 Windows 已安装 Microsoft Edge WebView2 Runtime。
2. 将 `Anywhere.exe` 放在项目根目录，按下表准备本地依赖。
3. 运行 `Anywhere.exe`，选择 CPU 或 NVIDIA GPU。试试输入「打开 Edge 并搜索 hello」，检查计划后点「开始实机执行」。

| 相对于 `Anywhere.exe` 的路径 | 内容 |
| --- | --- |
| `backend/runtime/llama-cpu/` | [llama.cpp b12858](https://github.com/ggml-org/llama.cpp/releases/tag/b12858) 的 Windows x64 CPU 包解压后的文件 |
| `backend/runtime/llama-vulkan/` | 使用 NVIDIA GPU 时，改用同版本 Windows x64 Vulkan 包解压后的文件 |
| `hf-upload-ready/qwen3-vl-8b-gguf/model-8b-q4_k_m.gguf` | Qwen3-VL-8B 的 Q4_K_M 权重 |
| `hf-upload-ready/qwen3-vl-8b-gguf/mmproj.gguf` | 与权重配套的视觉投影文件 |
| `backend/runtime/models/best-v6-adapter.gguf` | 转换后的 best-v6 LoRA；桌面操作需要此文件 |

如果你已有能运行的 Anywhere 安装，保留原来的 `backend/runtime/` 和 `hf-upload-ready/`，只需替换 EXE。首次加载前需要至少 10 GiB 可用内存。模型校验值和运行时说明见 [Windows 文档](docs/Anywhere-Windows.md#模型与来源)。

## Beta 支持范围

- 无标题栏的磨砂透明浮窗，默认置顶，可以拖动和调整大小。启动时会尝试开启当前用户的 Windows 透明效果；高对比度模式除外。
- 模型在本机推理。桌面操作支持打开一个明确命名的应用，或打开 Edge 并在新标签页搜索纯文本，不支持任意跨应用自动化。
- 计划和定位复用同一个模型进程，定位时不必重复加载权重。已在一台 Windows 机器实测 Edge 的 7 个步骤：首次约 13.6 秒，连续再跑约 8.4 秒，不含等待确认。实际速度取决于硬件和系统负载。
- 出现问题时，在 [Issues](https://github.com/dycnnnb/dyc_pointer/issues) 附上出错步骤、Windows 版本、CPU/GPU 模式和日志编号。请勿上传凭据、私人屏幕截图或模型权重。

## 从源码运行

在装好上述本地依赖后，用 Python 3.11 从仓库根目录运行：

```powershell
python -m pip install -r ui-design/chat/requirements.txt
python Anywhere.pyw
```

打包和实机回归命令见 [聊天界面说明](ui-design/chat/README.md)；后端结构见 [后端说明](backend/README.md)。
