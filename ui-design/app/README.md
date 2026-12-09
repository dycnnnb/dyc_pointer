# Anywhere 工作区

从 PowerShell 启动，运行时仅依赖 Python 3.11：

```powershell
Set-Location 'D:\P_Anywhere\ui-design\app'
python -B server.py
```

打开 `http://127.0.0.1:8765/`。启动器只监听本机回环，不下载模型、依赖或素材。未指定 `--backend` 时，加载当前项目的 `backend`。如端口已被占用，可加 `--port 8766`。

## 编辑 Vue 界面

Vue 源码在 `frontend/src/`。运行时的 `app.js` 已打包，不需要 Node.js。改动源码后，用 Node.js 24 从本目录执行：

```powershell
npm --prefix frontend ci --legacy-peer-deps
npm --prefix frontend run build
Copy-Item -LiteralPath 'frontend/dist/app.js' -Destination 'app.js'
Copy-Item -Path 'frontend/dist/vue/*' -Destination 'vue'
```

按钮的偏光边缘和按压反馈参考 [Spacious74 的 Realism](https://uiverse.io/Spacious74/helpless-tiger-55)，样式以 Anywhere 组件重新实现。切页、结果、提示使用 Vue Transition；不启用 WebGL 或持续背景动画。系统要求减少动态效果时自动关闭交互动效。

## 可用范围

- **工作区**：编辑任务；选择指导或代操作意向；从示例开始。任务草稿可打开、更新、删除，存于当前浏览器本地存储，最多 40 条。输入后点「运行联调」，当前文本会发送到本机后端，在内存模拟窗口输入并核验，不发送到网络、不加载模型、不操作桌面。联调不自动保存草稿。
- **运行状态**：点击「全部联调」可顺序检查 GGUF、HF + LoRA、任务文本闭环和固定诊断，查看各项状态。真实推理和桌面执行目前会标为跳过，不是测试通过。也可单独选择资产提供方或运行固定诊断，每项诊断最多返回 20 条精简节点日志。
- **HF 基座**：如已在本机准备好完整 HF 基座，可用 `python -B server.py --base-model "D:\本地基座目录"` 启动。只能在本地启动参数配置路径，网页不接受任意文件路径。未配置时报告缺基座，不把 GGUF 冒充 HF 基座。
- **循环保护**：后端桥接限并发 1、无等待队列、单次诊断最多 5 轮、子进程 15 秒总时限并在超时时终止与回收、不自动重试。前端不轮询。当前任何接口都不加载模型，因此不会分配模型显存；接入真实 GPU 后还需独立显存预算、预检和释放机制。

## 模块

| 文件 | 说明 |
| --- | --- |
| `frontend/src/` | Vue 工作区、草稿、运行状态、动效按钮和日志组件 |
| `index.html`、`styles.css`、`motion.css` | 启动页、基础皮肤、按钮和过场反馈 |
| `app.js`、`vue/`、`api.js` | 编译后的 Vue、本地 Vue 运行库和版本化接口模块 |
| `server.py` | 静态白名单、同源本地桥接、进程限制 |
| `test_server.py`、`test_ui.py` | 桥接及浏览器回归测试；浏览器测试可选 Playwright 和 Edge |
| `assets/` | 素材库 Lucide 图标及项目专用玻璃背景；保留旧版 Tabler 素材 |

液态玻璃的边缘高光和半透明工具栏参考素材库里的 `materials/liquid-glass`。静态背景由内置图像生成工具创作，构图为石墨色底上的折叠玻璃带，不使用 WebGL 或持续动画。

## 接口 v1

| 请求 | 用途 |
| --- | --- |
| `GET /api/v1/capabilities` | `api_version`、后端是否可用、是否支持联调或真实执行、忙碌状态和上限 |
| `POST /api/v1/tasks` | `{"instruction":"核对中文输入","mode":"guide","execution":"simulation"}` |
| `POST /api/v1/assets/check` | `{"provider":"gguf"}` 或 `{"provider":"hf-lora"}`；`{}` 保持 GGUF 默认行为 |
| `POST /api/v1/diagnostics` | 使用 `{"runs":1}` 运行固定样例，允许 1–5 次 |

任务请求必须显式选择 `execution`；`mode` 可为 `guide` 或 `assist`，在当前模拟环境中只记录意向，运行同一条闭环，不理解自然语言。输入最多 2000 个 UTF-16 码元。成功响应包含 `run_id`、`status`、`first_issue`、`elapsed_ms`、`mode`、`execution`、`simulation_only`、`nodes` 与实际核验文本的 UTF-8 SHA-256（`verified_text_sha256`）。前端比较本机计算的摘要，验证通过才显示成功。正文不返回、不记入节点日志。

错误响应为 `{"error":"..."}`：非法请求 400、忙碌 409、真实执行未接入 501、后端不可用 503、超时 504。真实请求明确拒绝，不回落到模拟。旧状态/模型检查/诊断路径保持兼容。
