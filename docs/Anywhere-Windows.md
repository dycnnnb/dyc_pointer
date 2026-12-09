# Anywhere Windows 桌面版

从项目根目录双击 `Anywhere.exe`。界面采用 Figma 的 [ai-chat-ui](https://www.figma.com/design/zycukSc7ZZfv3x3yOF4xCJ/ai-chat-ui?node-id=0-1)，使用 Windows 的 Edge WebView2 和 Anywhere 本地推理，不需要打开浏览器或启动 Ollama。源码运行和打包见 [聊天界面说明](../ui-design/chat/README.md)。

默认「桌面操作」模式支持打开一个明确命名的应用，或在打开 Edge 后继续搜索纯文本（例如「打开 Edge 并搜索 hello」）。Qwen 生成计划；点击「开始实机执行」后，表格更新真实执行结果：用 Windows 搜索找到应用、让 best-v6 定位并实际点击、核验前台窗口。Edge 搜索还会新建标签页，核对搜索词再提交，并核验结果地址和页面是否出现。未核验到结果页时不会报完成，也不会重复提交。没有虚拟卡片或直接启动命令。关闭指针按钮即可切换到普通聊天：

1. 模型保留默认的 **best-v6 微调**。设备可选择 **NVIDIA GPU** 或 **CPU**。
2. 填写指令，需要视觉识别时选择一张本地 PNG、JPEG 或 WebP。
3. 点 **发送**。推理时可点 **停止生成**，结束后可在设置中选择 **释放模型**。模型输出只用于查看，不会触发点击、按键或系统操作。

以下链路、光标和单击按钮属于旧诊断窗口，可从 `backend` 运行 `python -B -m anywhere.desktop` 打开。独立全链路诊断也可通过项目根目录的 `Anywhere-Chain.exe` 打开。

## 链路测试

选择 **best-v6 微调**，点 **链路测试**，输入要写入的文字。程序生成隔离测试表单，把画面交给本地模型定位，解析单条坐标，换算裁剪和留边，再在内存表单里执行。只有定位到正确字段，才填入用户给定的文字；独立读取最终字段并核对全文后才报通过。

文字不发给模型，测试只进行一次视觉推理，不保存截图或回复，不自动重试。真实应用与桌面输入不在这个模式内。模型命中失败时，窗口显示首个未通过节点；换位是诊断用例，不代表模型已通过泛化测试。

```powershell
cd D:\P_Anywhere\backend
python -B -m anywhere.desktop --chain-test "Anywhere" --model best-v6 --accelerator gpu
python -B -m anywhere.desktop --chain-test "Anywhere" --swap-fields --model best-v6 --accelerator gpu
```

## 光标测试

点 **光标测试 → 移动光标**。这会在 Anywhere 自己的测试窗口内移动真实的 Windows 光标，不发送按下、抬起或点击，也不加载模型。光标必须从测试窗口内出发。按 Esc 或点 **停止** 可中止；手动移动光标、按住鼠标键、切换窗口、目标移动或被遮挡时也会停止。

Win32 适配层通过 [SetPhysicalCursorPos](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setphysicalcursorpos) 移动，并重新读取物理位置，用 [WindowFromPhysicalPoint](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-windowfromphysicalpoint) 核对目标控件。坐标已经是物理像素，不再乘 DPI。在日志中查找 `plan_cursor_path`、`cursor_precheck`、`move_cursor`、`verify_cursor_landing` 和 `cursor_result`。**落点已验证并不代表已点击，也不授权稍后点击。** 隔离表单模型坐标不会进入这条链路。

点 **光标测试 → 单击目标**，程序移动到同一个测试目标，及时复核所有权、前台窗口、遮挡和鼠标状态，再通过 [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) 发送一对真实的左键按下、抬起事件。程序同时检查目标收到本次带标记的原生按下事件，以及 Tk 转交给同一控件的抬起事件，再显示「单击已验证」。发送成功但回执缺失时显示未验证，不重试；按停止也无法撤回已发出的点击。日志节点为 `click_precheck`、`send_click`、`verify_click`、`click_result`。此入口只开放给用户主动触发的测试控件，不开放给模型或其他软件。

## 全链路测试

从 `backend` 运行 `python -B -m scripts.dev.full_chain --accelerator gpu`，在打开的窗口点 **Run one test**。测试只捕获这个隔离表单的区域，用本地 best-v6 输出一个位置，换算到物理像素，执行一次真实单击，再核对焦点、写入测试文本并独立读回目标和对照字段。文本写入是测试窗口内的控件调用，不发送系统键盘输入。

测试要求窗口保持前台，移动鼠标或切换窗口会拦截，而不会改点已知目标中心。截图、模型原始输出和测试文字不写日志，结果记录在 `backend/runtime/logs/` 的 `full_chain_result`。可加 `--swap-fields` 对调布局做定位压力测试。

## 模型与来源

- 使用项目原有的 `hf-upload-ready/qwen3-vl-8b-gguf/` 主权重和视觉投影，不改写模型文件。
- 使用 [llama.cpp b12858](https://github.com/ggml-org/llama.cpp/releases/tag/b12858) 官方 Windows x64 CPU 包和同版本转换脚本。校验后的 CPU ZIP SHA-256：`6be1a0b1e55219299935126468fe50f5b9b74656bbb940492627574dc1c77f31`。
- GPU 模式使用同版本官方 Vulkan x64 包，位于 `backend/runtime/llama-vulkan/`；原始 ZIP SHA-256：`377280d58527a80449248cdacbdd556f4f92e735e3b0de375dc60adf7380f0ed`。不要求替换现有 CUDA Toolkit 或升级驱动。
- 将项目原有的 PEFT LoRA 用同版本转换器输出到 `backend/runtime/models/best-v6-adapter.gguf`，保留原始 safetensors。转换使用 [Qwen 对应配置](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct/blob/0c351dd01ed87e9c1b53cbc748cba10e6187ff3b/config.json)，下载的是运行软件、转换源码和小型配置，不是基座权重。转换结果 SHA-256：`08b905cf399527cd834d85b21c238a8a992c3833622c461dbbf69ea5a3413bcf`。
- 桌面版核对运行器报告的适配器路径和应用倍率。显式选了 best-v6 时，缺失或不生效就报错，不会悄悄切回基线。也可以手动选基线作对照。
- 可执行文件不内嵌模型；请保留项目目录内的 `backend/runtime/` 和 `hf-upload-ready/`，不要单独把 EXE 拿离项目根目录。

## 预算与诊断

同一 Windows 会话中只允许一个 Anywhere 推理进程，包括模型待命期间。启动前至少要求 10 GiB 可用 RAM，限 2048 上下文、128 个生成 token、最多一张图。图片边长最多 960 像素；原图文件和像素数量也有限制。运行器内部使用有校验密钥的 127.0.0.1 连接，不启用网页 UI。

窗口一次只接收一个任务；同模型、同设备且同为纯文本或同为带图时，可以复用已加载的权重。每次只发送当前指令和图片，不传前序对话，不复用提示缓存。只有运行器确认清除上下文后，才保留模型。空闲 45 秒、切换模型/设备/输入类型、停止、失败、超时或关闭窗口时会释放进程，不自动重试。复用前重新检查至少 2 GiB 可用 RAM，GPU 模式另要求至少 512 MiB 剩余显存。命令行单次推理仍在结束时立即释放。

安装 Vulkan 运行器后，新版默认选择 NVIDIA GPU。它按设备名称将 Vulkan 设备与 `nvidia-smi` 的显存数据匹配，按空闲显存分档设置 GPU 层。图片请求优先为视觉投影预留显存，显存较紧时减少加载到显卡的语言模型层。低于 3200 MiB 则不启动 GPU 模型。应用会核对运行器实际报告的 GPU 层数并在窗口显示，失败时不自动切换到 CPU。这是显存预检，不是对其他程序突增显存占用的绝对保证。

日志位于 `backend/runtime/logs/`，不写指令、图片或模型正文。分开记录加载时间、推理请求耗时、总时间，以及 [llama.cpp 报告的提示处理和解码时间](https://github.com/ggml-org/llama.cpp/blob/b12858/tools/server/README.md#openai-compatible-api-endpoints)。提示处理不是独立的视觉编码指标，也不是首 token 延迟；运行器未报告的指标留空。窗口结束后会显示本次耗时和日志名。命令行可走与窗口相同的模型接口：

```powershell
cd D:\P_Anywhere\backend
python -B -m anywhere.desktop --model best-v6 --accelerator gpu --prompt "请给出一个下一步建议"
python -B -m scripts.dev.measure_desktop --accelerator gpu --check-idle
python -B -m unittest discover -s tests -v
```

CPU 模式适用于先验证模型，速度会因硬件和图片变化。建议模式的坐标不代表已通过独立标注验证；链路测试的验证范围仅限隔离表单。
