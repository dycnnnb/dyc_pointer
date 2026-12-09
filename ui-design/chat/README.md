# Anywhere Chat for Windows

Double-click `Anywhere.exe` from the project root. Keep `backend/runtime/` and `hf-upload-ready/` alongside the executable. The app requires Microsoft Edge WebView2 Runtime; it does not open a browser or require a separately running backend.

The chat window starts at 360 × 328 and stays above other apps. Drag any edge or corner to resize it, down to 280 × 260. Anywhere remembers the last size. Drag the top strip to move it, or use the small close button or `Alt+F4` to close it. If it overlaps the search results during a confirmed action, it moves beside them while staying on top. It temporarily yields the top layer only when there is not enough room, and restores its layer afterward without stealing focus.

The window and composer combine live transparency with a softly blurred view of the desktop behind them. Dragging uses a local Windows pointer tracker, with the blur and edge animation held stable until release. The blur then refreshes once after a short settling interval. It also refreshes when switching foreground windows. It samples only the area beneath the chat and a narrow margin for the blur, processes it in memory, and does not save or send the pixels. At startup, Anywhere enables **Settings > Accessibility > Visual effects > Transparency effects** for the current Windows user if it is off. High contrast leaves that setting alone and uses an opaque surface.

This window follows [ai-chat-ui](https://www.figma.com/design/zycukSc7ZZfv3x3yOF4xCJ/ai-chat-ui?node-id=0-1). The desktop mode supports opening one named app, or opening Microsoft Edge and searching literal text (for example, `Open Edge and search for hello`). Qwen supplies four opening steps that use Windows Search and a real best-v6 mouse click. The Edge search adds three steps: prepare a new tab in search mode, read back and submit the user's actual search words, and verify the result address and visible document. Unsupported requests do not fall back to opening only the first app. There is no direct launch command, URL navigation command, or in-app target. Windows OCR checks the visual Apps category and exact app name locally; screen captures are not saved. Focus and window changes stop the workflow.

Turn off Desktop Action to use chat. Prompts and optional images use the same local `DesktopInferenceService`, not the web simulation endpoint. The latest three successful text turns may be included within the input budget. New Chat clears the in-memory context. Dictation requires on-device support in WebView.

For Desktop Action, planning and pointer grounding share one local model process when memory allows. The runtime verifies that best-v6 is disabled for Qwen planning and enabled for pointer grounding. It clears the inference context between requests and releases the model after 45 seconds of inactivity.

From the project root, to run or rebuild from source:

```powershell
python -m pip install -r ui-design/chat/requirements.txt
python Anywhere.pyw
python -m PyInstaller --noconfirm --distpath temp/anywhere-chat-release --workpath temp/anywhere-chat-build ui-design/chat/Anywhere-Chat.spec
Copy-Item -LiteralPath temp/anywhere-chat-release/Anywhere-Chat.exe -Destination Anywhere.exe
```

The packaging command requires PyInstaller. `pwsh -File ui-design/chat/smoke_packaged.ps1` runs the four real steps on Calculator and checks the recorded foreground-window verification. Add `-EdgeSearch` to search for `hello` in a new tab and require all seven real steps to pass. Add `-Runs 2 -RequireWarm` to measure the first and second runs and require best-v6 to reuse the planning process. It does not run a simulated click.

`pwsh -File ui-design/chat/smoke_glass_windows.ps1 -RequireBlur -DragMove` checks the starting size, topmost behavior, desktop blur, and blur stability during a real drag. Run it with `-DragResize` instead to test an actual corner drag and verify the stored dimensions.
