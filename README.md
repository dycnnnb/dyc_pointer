# DYC Pointer

DYC Pointer is a Windows desktop AI assistant for operating graphical applications through text or voice. It combines screen understanding, UI automation, application discovery, and optional local visual grounding to carry out multi-step computer tasks while keeping the action path visible to the user.

> The project is designed for assistance, not unattended control. Login, MFA, payments, sending messages, deletion, and other sensitive operations should remain under the user's confirmation and review.

## Highlights

- **Text and voice control**: enter a task in the chat window or use speech input.
- **Visual UI automation**: capture the current screen, reason about visible controls, move the pointer, click, type, scroll, and wait for UI changes.
- **Application discovery**: resolve installed applications from Windows Start-menu and desktop shortcuts instead of relying on a fixed application list.
- **Browser tasks**: interpret search-oriented requests and work with the user's normal browser workflow rather than hard-coding websites.
- **Grounded actions**: visual actions are expected to refer to visible controls; unsafe bare-coordinate clicks and modifier-key shortcuts are guarded against.
- **Multi-window desktop experience**: chat, settings, voice, album, skills, notebook, splash, and overlay windows.
- **Optional local visual model**: supports a separate local Qwen3-VL / `llama-server` process for visual grounding, so it can be configured independently from LLM, ASR, and TTS services.
- **Extensible workflow**: skills, MCP integration, local SQLite data, notebook memory, optional data collection, and model-training utilities are included.

## Architecture

```text
Renderer windows (React + Vite)
        |
        | preload / IPC
        v
Electron main process
  |-- task orchestration and LLM planner
  |-- screen capture, DPI calibration, UI Automation
  |-- ghost pointer and native mouse/keyboard delivery
  |-- application resolver and browser helpers
  |-- ASR, TTS, MCP, skills, notebook, SQLite
  `-- optional local llama-server + Qwen3-VL grounding service
```

The renderer is intentionally separated from native automation. The main process owns desktop input, screenshot capture, process lifecycle, local services, and safety checks.

## Requirements

- Windows 10 or Windows 11, x64
- Node.js 20+ and npm
- A supported LLM endpoint configured in the app settings
- Optional: ASR and TTS endpoints, configured separately
- Optional for local visual grounding: Python 3.10+, `llama-server.exe`, and a compatible Qwen3-VL GGUF model
- For native-module installation failures: Visual Studio Build Tools with the C++ desktop workload may be required

## Quick Start

```powershell
git clone <your-repository-url>
cd win-app
npm install
npm run dev
```

Vite normally uses port `5173`. If that port is already occupied, this project is configured to select another available development port.

Open **Settings** after startup and configure the services you actually use:

| Setting group | Purpose |
| --- | --- |
| LLM | Task planning and natural-language reasoning through an OpenAI-compatible endpoint. |
| ASR | Speech recognition endpoint and model, independent from the planner. |
| TTS | Optional speech output endpoint/model; it can be disabled to conserve hardware resources. |
| Visual grounding | Local Qwen3-VL / `llama-server` configuration for screen-based UI understanding. |
| Automation | Assistance mode, cursor speed, maximum steps, and related execution controls. |

### Optional Local Visual Grounding

The application expects local-model resources beside the app workspace when this feature is enabled:

```text
D:\ai_pointer\
  win-app\
  model\
    llama.cpp\llama-server.exe
    model\gguf_model\<your-qwen3-vl-model>.gguf
```

Model binaries, checkpoints, datasets, and generated training output are ignored by Git. Keep them on the local machine or obtain them through your own model-distribution process; do not commit them to the application repository.

## Development Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Electron/Vite development environment. |
| `npm run build` | Build renderer and Electron bundles. |
| `npm run build:strict` | Build and type-check the Electron Node configuration. |
| `npm run typecheck` | Run TypeScript checks for renderer and Electron code. |
| `npm run verify` | Run the delivery end-to-end verification test. |
| `npm run rebuild` | Rebuild native dependencies for Electron. |
| `npm run dist:win` | Build the Windows NSIS installer. |
| `npm run train:sft` | Run supervised fine-tuning utilities for the local model workspace. |
| `npm run train:rl` | Run reinforcement-learning training utilities. |
| `npm run train:distill` | Run distillation utilities. |
| `npm run grounding:start` | Start the local grounding service helper. |
| `npm run grounding:health` | Check the local grounding service. |

Run commands from `win-app`.

## Typical Use

1. Start the app with `npm run dev`.
2. Open the assistant with the configured trigger, such as holding `Right Ctrl` briefly or double-clicking the middle mouse button.
3. Describe the outcome you want in the chat window, for example: `Open a browser and search for today's weather`.
4. Watch the pointer and the active application while the agent works. The overlay and task state show progress.
5. Take over for login, CAPTCHA, MFA, permissions, payment approval, or any action where the target or result is ambiguous.

The assistant should verify state changes rather than blindly repeating a click. UI layouts, browser pages, network delays, application updates, and protected login flows can still require human intervention.

## Safety and Privacy

- Native clicks are delivered through the desktop automation layer; the visual plan is not treated as a direct raw-coordinate command.
- The automation layer rejects unsafe bare click descriptions and blocks global modifier-key shortcuts that can accidentally trigger unrelated system or application actions.
- Application selection is based on dynamic Windows discovery and confidence checks. A weak match should not silently open an unrelated application.
- Screen captures and task content may be sent to any external provider configured in Settings. Use local services when that is required by your privacy policy.
- Runtime logs are written under the Windows temporary directory, typically `%TEMP%\dyc-pointer-logs`. Review or remove them if they may contain sensitive task context.
- Application settings and local data are stored on the machine through Electron storage and SQLite. Do not assume they are encrypted unless you add platform-specific protection.

## Project Layout

```text
win-app/
  electron/                 Electron main process and native integrations
    accessibility/          UI Automation support
    asr/                    Speech recognition integration
    capture/                Screenshot and display capture
    ghost/                  Pointer visualization and input delivery
    ipc/                    Renderer-to-main IPC handlers
    llm/                    Planner, task execution, app resolution
    mcp/                    Model Context Protocol integration
    store/                  Persistent settings
    tts/                    Text-to-speech integration
    vl/                     Visual-language planning and grounding
    windows/                Overlay and application windows
  renderer/                 React renderer windows and UI components
  scripts/                  Build, model, data, and evaluation helpers
  resources/                Packaged application resources
  docs/                     Product and frontend documentation
  electron-builder.yml      Windows packaging configuration
  vite.config.ts            Vite and Electron build configuration
```

## Testing

Before opening a pull request or creating a release, run at least:

```powershell
npm run typecheck
npm run build:strict
npm run verify
```

The focused Electron tests live in `electron/__tests__/`. Add regression coverage when changing task execution, click delivery, visual-plan parsing, shortcut handling, application resolution, or process lifecycle behavior.

## Packaging

Create a Windows installer with:

```powershell
npm run dist:win
```

The NSIS installer is generated in `release/` using the product name **DYC Pointer**. Packaged builds include the renderer bundle, Electron main bundle, production dependencies, and required resources.

## Security Checklist Before Pushing

This matters before making the repository public.

1. **Do not commit API keys, tokens, passwords, cookies, screenshots containing secrets, or personal logs.** The repository should contain only placeholders and configuration instructions.
2. **Rotate any provider key that has ever appeared in source code, logs, commits, screenshots, or terminal output.** Removing it from the latest commit is not enough if Git history has already been pushed.
3. Move secrets to local settings, environment variables, or a secret manager. Keep `.env` and `.env.local` untracked.
4. Inspect staged content before every push:

   ```powershell
   git status
   git diff --cached
   git grep -nEi "api[_-]?key|authorization|bearer|token|password"
   ```

5. Confirm that model files, generated data, `node_modules`, `dist`, `release`, logs, and local databases are excluded from the commit.

## Contributing

Keep changes focused, preserve the separation between renderer UI and native automation, and add tests for behavioral fixes. Never hard-code application names, websites, screen coordinates, user data, or credentials to make one example task succeed; the assistant must generalize through discovery, grounding, and verification.

For UI conventions, see [`docs/FRONTEND_DESIGN.md`](docs/FRONTEND_DESIGN.md).

## License

MIT. See [`package.json`](package.json) for the current package metadata.
