import { execFile, spawn, type ChildProcess } from 'child_process';
import { promisify } from 'util';
import { screen } from 'electron';
import { uIOhook, type UiohookKeyboardEvent, type UiohookMouseEvent } from 'uiohook-napi';
import { broadcastGhostCommand, broadcastGhostStop, broadcastGhostPause, broadcast } from '../ipc/broadcast';
import { CHANNELS } from '../ipc/channels';
import { getSettings } from '../store/settings';
import { snapToElementCenter } from '../accessibility/uia';
import { hideAllOverlays, showAllOverlays, setOverlayInteractive, getAllOverlayDisplayIds, getOverlayForDisplay } from '../windows/overlay';
import { createLogger } from '../log/logger';
import { GHOST_DELAY, GRID_COLS, GRID_ROWS } from '../constants';
import type { GhostCommand } from '../types';

const log = createLogger('ghost');

const execFileAsync = promisify(execFile);

// 引导期间 chat 窗口透明度控制
const { app: electronApp } = require('electron') as typeof import('electron');

function setChatWindowOpacity(opacity: number): void {
  try {
    electronApp.emit('chat-set-opacity', opacity);
  } catch { /* ignore */ }
}

/** 确保 overlay 窗口处于 interactive 模式（opacity 1.0），让 ghost 光标可见 */
function ensureOverlayInteractive(): void {
  for (const displayId of getAllOverlayDisplayIds()) {
    setOverlayInteractive(displayId, true);
  }
  // 确保 overlay 在 chat 窗口之上（chat 窗口已设为透明，不会遮挡）
  // 延迟 50ms 再 moveTop，因为 setOverlayInteractive 中的 moveTop 可能被 chat 窗口的 focus 覆盖
  setTimeout(() => {
    for (const displayId of getAllOverlayDisplayIds()) {
      const win = getOverlayForDisplay(displayId);
      if (win && !win.isDestroyed()) {
        try { win.moveTop(); } catch { /* ignore */ }
      }
    }
  }, 50);
}

/** 恢复 overlay 到 ambient 模式（opacity 0.1） */
function restoreOverlayAmbient(): void {
  for (const displayId of getAllOverlayDisplayIds()) {
    setOverlayInteractive(displayId, false);
  }
}

// Ghost cursor controller — manages a sequence of commands
// Supports: visual ghost, real mouse clicks, pause for user input

let ghostSequence: GhostCommand[] = [];
let ghostIndex = 0;
let ghostRunning = false;
let ghostPaused = false;
let ghostTimer: NodeJS.Timeout | null = null;
let ghostCompleteCallback: (() => void) | null = null;
let ghostCancelled = false;

// ── Persistent PowerShell process for fast mouse/keyboard simulation ──
// Instead of spawning a new powershell.exe for every click (~500ms startup),
// we keep a persistent process that listens for commands on stdin.
let psProcess: ChildProcess | null = null;
let psReady = false;
// ── psExec 串行化队列 — 防止多命令并行时 stdout 输出错乱 ──
let psQueue: Promise<void> = Promise.resolve();
// ── PowerShell 崩溃时 reject 待处理的 Promise ──
let pendingPsReject: ((reason: Error) => void)[] = [];

function ensurePowerShell(): Promise<void> {
  if (psProcess && psReady) return Promise.resolve();

  return new Promise((resolve, reject) => {
    log.info('[ghost] Starting persistent PowerShell process');
    psProcess = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let buffer = '';
    const readyMarker = '___PS_READY___';

    // Pre-compile the C# type once, then signal ready
    const initScript = `
Add-Type -TypeDefinition '
using System;
using System.Runtime.InteropServices;
public class MouseOps {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, IntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, IntPtr dwExtraInfo);
}
';
Write-Output '${readyMarker}';
`.trim();

    psProcess.stdout?.on('data', (data: Buffer) => {
      buffer += data.toString();
      if (buffer.includes(readyMarker)) {
        psReady = true;
        log.info('[ghost] PowerShell ready (Add-Type pre-compiled)');
        resolve();
      }
    });

    psProcess.stderr?.on('data', (data: Buffer) => {
      log.debug('[ghost] PS stderr:', data.toString().trim());
    });

    psProcess.on('error', (err) => {
      log.error('[ghost] PowerShell process error:', err);
      psReady = false;
      reject(err);
    });

    psProcess.on('exit', (code) => {
      log.info('[ghost] PowerShell process exited, code:', code);
      psProcess = null;
      psReady = false;
      // Reject 所有待处理的 psExec Promise
      const err = new Error(`PowerShell process exited unexpectedly (code: ${code})`);
      for (const rejectFn of pendingPsReject) {
        try { rejectFn(err); } catch { /* ignore */ }
      }
      pendingPsReject = [];
    });

    // Send init script
    psProcess.stdin?.write(initScript + '\n');
  });
}

/** Execute a PowerShell command in the persistent process, return output */
function psExec(script: string, timeoutMs = 5000): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    // 注册 reject，以便 PowerShell 崩溃时能通知此 Promise
    const rejectRef = reject;
    pendingPsReject.push(rejectRef);
    const cleanup = () => {
      const idx = pendingPsReject.indexOf(rejectRef);
      if (idx >= 0) pendingPsReject.splice(idx, 1);
    };

    psQueue = psQueue.then(() => {
      return executePsCommand(
        script,
        timeoutMs,
        (value) => { cleanup(); resolve(value); },
        (reason) => { cleanup(); reject(reason); },
      );
    });
  });
}

/** 实际执行 PowerShell 命令（由 psExec 队列调度） */
function executePsCommand(
  script: string,
  timeoutMs: number,
  resolve: (value: string) => void,
  reject: (reason: Error) => void,
): Promise<void> {
  return new Promise((queueResolve) => {
    if (!psProcess || !psReady) {
      reject(new Error('PowerShell not ready'));
      queueResolve();
      return;
    }

    const marker = `___CMD_END_${Date.now()}_${Math.random().toString(36).slice(2)}___`;
    let output = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`PS command timeout: ${script.substring(0, 80)}`));
      queueResolve();
    }, timeoutMs);

    const onData = (data: Buffer) => {
      output += data.toString();
      if (output.includes(marker)) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        psProcess?.stdout?.off('data', onData);
        const result = output.replace(marker, '').trim();
        resolve(result);
        queueResolve();
      }
    };

    psProcess?.stdout?.on('data', onData);
    psProcess?.stdin?.write(script + `\nWrite-Output '${marker}'\n`);
  });
}

// Validate that a coordinate is a safe integer (prevents PowerShell injection)
function safeCoord(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const rounded = Math.round(v);
  if (rounded < -10000 || rounded > 10000) return null; // sanity bounds (8K 显示器约 7680x4320)
  return rounded;
}

export function startGhostSequence(commands: GhostCommand[], onComplete?: () => void): void {
  log.info('[ghost] Starting sequence with', commands.length, 'commands');
  log.info('[ghost] Commands:', commands.map(c => `${c.action}(${c.grid || ''})`).join(' -> '));
  // 清理之前的序列（不广播 AI_MODE_END，因为马上要启动新序列）
  cleanupGhostState();
  ghostSequence = commands;
  ghostIndex = 0;
  ghostRunning = true;
  ghostPaused = false;
  ghostCancelled = false;
  ghostCompleteCallback = onComplete ?? null;
  // 确保 overlay 处于 interactive 模式（opacity 1.0），让 ghost 光标可见
  ensureOverlayInteractive();
  // 引导期间 chat 窗口全透明，让用户看清屏幕上的引导光标
  setChatWindowOpacity(0.05);
  // 广播 AI 模式启动到所有窗口（让 overlay 的 MouseGhost 组件渲染）
  // 注意：不使用 broadcastAIModeStart，因为它会触发 open-chat-window
  broadcast(CHANNELS.AI_MODE_START, { x: 0, y: 0, displayId: -1 });
  // 延迟 500ms 再执行第一条命令，给 MouseGhost 组件足够时间挂载和注册 IPC 监听器
  ghostTimer = setTimeout(() => {
    executeNextGhostCommand();
  }, 500);
}

/** 清理 ghost 内部状态（不广播事件，不恢复 overlay） */
function cleanupGhostState(): void {
  ghostRunning = false;
  ghostPaused = false;
  ghostCancelled = true;
  ghostSequence = [];
  ghostIndex = 0;
  ghostCompleteCallback = null;
  stopTutorialActionWatcher();
  if (ghostTimer) {
    clearTimeout(ghostTimer);
    ghostTimer = null;
  }
}

export function stopGhostSequence(): void {
  const wasRunning = ghostRunning;
  log.info('[ghost] Stopping sequence, wasRunning:', wasRunning);
  // 清理内部状态
  cleanupGhostState();
  // 引导结束，恢复 chat 窗口
  setChatWindowOpacity(1.0);
  // 恢复 overlay 到 ambient 模式
  restoreOverlayAmbient();
  broadcastGhostStop();
  // 注意：不广播 AI_MODE_END，由调用者负责
  // （cancelAIMode 和序列正常完成都需要广播，但时机不同）
}

export function resumeGhostSequence(): void {
  if (!ghostPaused) {
    log.info('[ghost] No paused sequence to resume');
    return;
  }
  log.info('[ghost] Resuming sequence from index', ghostIndex);
  ghostPaused = false;
  stopTutorialActionWatcher();
  executeNextGhostCommand();
}

export function isGhostRunning(): boolean {
  return ghostRunning;
}

export function isGhostCancelled(): boolean {
  return ghostCancelled;
}

function executeNextGhostCommand(): void {
  if (!ghostRunning || ghostIndex >= ghostSequence.length) {
    log.info('[ghost] Sequence complete or stopped');
    const cb = ghostCompleteCallback;
    const wasCancelled = ghostCancelled;
    stopGhostSequence();
    if (cb && !wasCancelled) {
      try {
        cb();
      } catch (err) {
        log.error('[ghost] onComplete callback error:', err);
      }
    }
    // 注意：不广播 AI_MODE_END，因为多步任务可能有后续序列
    // AI_MODE_END 由 cancelAIMode 或最终结束时广播
    return;
  }

  const cmd = ghostSequence[ghostIndex];
  ghostIndex++;
  const settings = getSettings();
  const isTutorialMode = settings.assistanceMode === 'tutorial';
  log.info('[ghost] Executing', cmd.action, 'grid:', cmd.grid, 'x:', cmd.x, 'y:', cmd.y, 'msg:', cmd.message, 'mode:', settings.assistanceMode);

  // Broadcast visual command to renderer (for tooltip, cursor movement)
  if (cmd.action === 'tooltip' || cmd.action === 'move' || cmd.action === 'click' || cmd.action === 'stop') {
    broadcastGhostCommand(cmd);
  }

  // Handle actions
  switch (cmd.action) {
    case 'realClick':
      if (isTutorialMode) {
        // Tutorial mode: show ghost cursor MOVING to target, then tooltip, then PAUSE
        // 1. 先让光标移动到目标位置（动画效果）
        if (cmd.x != null && cmd.y != null) {
          broadcastGhostCommand({ action: 'move', x: cmd.x, y: cmd.y });
        }
        // 2. 延迟后显示 tooltip + click 动画
        ghostTimer = setTimeout(() => {
          broadcastGhostCommand({ action: 'click', x: cmd.x, y: cmd.y });
          if (cmd.message) {
            broadcastGhostCommand({ action: 'tooltip', x: cmd.x, y: cmd.y, message: cmd.message, step: cmd.step });
          }
          handlePause({ ...cmd, message: cmd.message || '请点击此位置', action: 'pause' });
        }, GHOST_DELAY.MOVE);
      } else {
        // Auto mode: perform actual click
        handleRealClick(cmd)
          .then(() => scheduleNext(GHOST_DELAY.REAL_CLICK_AUTO))
          .catch((err) => {
            log.error('[ghost] realClick failed, continuing sequence:', err);
            scheduleNext(GHOST_DELAY.ERROR_FALLBACK);
          });
      }
      return;

    case 'drag':
      if (isTutorialMode) {
        // Tutorial mode: show ghost cursor moving along drag path, then PAUSE
        broadcastGhostCommand({ action: 'move', x: cmd.x, y: cmd.y });
        ghostTimer = setTimeout(() => {
          broadcastGhostCommand({ action: 'move', x: cmd.endX, y: cmd.endY });
          handlePause({ ...cmd, message: cmd.message || '请从此位置拖动到目标位置', action: 'pause' });
        }, GHOST_DELAY.DRAG_TUTORIAL_MOVE);
      } else {
        // Auto mode: perform actual drag
        handleDrag(cmd)
          .then(() => scheduleNext(GHOST_DELAY.DRAG_AUTO))
          .catch((err) => {
            log.error('[ghost] drag failed, continuing sequence:', err);
            scheduleNext(GHOST_DELAY.ERROR_FALLBACK);
          });
      }
      return;

    case 'keyPress':
      if (isTutorialMode) {
        // Tutorial mode: show ghost cursor moving to tooltip position, then show key hint, then PAUSE
        const keyLabel = cmd.keys?.toUpperCase() || '按键';
        const primaryDisplay = screen.getPrimaryDisplay();
        const tipX = cmd.x ?? Math.round(primaryDisplay.size.width / 2);
        const tipY = cmd.y ?? Math.round(primaryDisplay.size.height / 2);
        // 1. 先移动光标到提示位置
        broadcastGhostCommand({ action: 'move', x: tipX, y: tipY });
        // 2. 延迟后显示按键提示
        ghostTimer = setTimeout(() => {
          broadcastGhostCommand({ action: 'tooltip', x: tipX, y: tipY, message: `按下 ${keyLabel}`, step: cmd.step });
          handlePause({ ...cmd, message: cmd.message || `请按下 ${keyLabel}`, action: 'pause' });
        }, GHOST_DELAY.MOVE);
      } else {
        // Auto mode: perform actual key press
        handleKeyPress(cmd)
          .then(() => scheduleNext(GHOST_DELAY.KEY_PRESS))
          .catch((err) => {
            log.error('[ghost] keyPress failed, continuing sequence:', err);
            scheduleNext(GHOST_DELAY.ERROR_FALLBACK);
          });
      }
      return;

    case 'pause':
      handlePause(cmd);
      return; // don't schedule next — wait for resume

    case 'wait':
      scheduleNext(cmd.ms ?? GHOST_DELAY.WAIT_DEFAULT);
      return;

    case 'tooltip':
      scheduleNext(GHOST_DELAY.TOOLTIP);
      return;

    case 'move':
      scheduleNext(GHOST_DELAY.MOVE);
      return;

    case 'click':
      scheduleNext(GHOST_DELAY.CLICK);
      return;

    default:
      scheduleNext(GHOST_DELAY.DEFAULT);
  }
}

function scheduleNext(delay: number): void {
  ghostTimer = setTimeout(executeNextGhostCommand, delay);
}

// --- Fast mouse simulation via persistent PowerShell ---

async function simulateClick(x: number, y: number, button: 'left' | 'right' | 'middle' = 'left'): Promise<void> {
  const safeX = safeCoord(x);
  const safeY = safeCoord(y);
  if (safeX === null || safeY === null) {
    log.error('[ghost] Invalid click coordinates:', x, y);
    return;
  }

  await ensurePowerShell();

  const downFlag = button === 'right' ? 8 : button === 'middle' ? 32 : 2;
  const upFlag = button === 'right' ? 16 : button === 'middle' ? 64 : 4;

  // Reuse pre-compiled MouseOps type — no Add-Type overhead!
  const script = `[MouseOps]::SetCursorPos(${safeX}, ${safeY}); Start-Sleep -Milliseconds 30; [MouseOps]::mouse_event(${downFlag}, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 20; [MouseOps]::mouse_event(${upFlag}, 0, 0, 0, [IntPtr]::Zero)`;

  try {
    await psExec(script, 2000);
    log.info('[ghost] Click at', safeX, safeY, button);
  } catch (err) {
    log.error('[ghost] Click failed:', err);
    // Fallback to one-shot PowerShell if persistent process died
    psReady = false;
    await simulateClickFallback(safeX, safeY, downFlag, upFlag);
  }
}

/** Fallback: one-shot PowerShell if persistent process is unavailable */
async function simulateClickFallback(safeX: number, safeY: number, downFlag: number, upFlag: number): Promise<void> {
  const psScript = `
Add-Type -TypeDefinition '
using System;
using System.Runtime.InteropServices;
public class MouseOps {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, IntPtr dwExtraInfo);
}
';
[MouseOps]::SetCursorPos(${safeX}, ${safeY});
Start-Sleep -Milliseconds 30;
[MouseOps]::mouse_event(${downFlag}, 0, 0, 0, [IntPtr]::Zero);
Start-Sleep -Milliseconds 20;
[MouseOps]::mouse_event(${upFlag}, 0, 0, 0, [IntPtr]::Zero);
`.trim();

  try {
    await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      timeout: 3000,
      windowsHide: true,
    });
    log.info('[ghost] Fallback click at', safeX, safeY);
  } catch (err) {
    log.error('[ghost] Fallback click also failed:', err);
  }
}

async function handleRealClick(cmd: GhostCommand): Promise<void> {
  if (cmd.x == null || cmd.y == null) {
    log.info('[ghost] realClick missing coordinates');
    return;
  }

  let clickX = cmd.x;
  let clickY = cmd.y;

  // 1. UIA snap — when using grid coords, refine click position to nearest UI element center
  // (pixel coords from LLM are already precise; grid coords need snap refinement)
  if (cmd.grid) {
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: screenW, height: screenH } = primaryDisplay.size;
    const cellW = screenW / GRID_COLS;
    const cellH = screenH / GRID_ROWS;
    const adaptiveTolerance = Math.max(cellW, cellH) * 0.8;

    try {
      const snapped = await snapToElementCenter(clickX, clickY, adaptiveTolerance);
      if (snapped.element) {
        log.info('[ghost] UIA snapped click from', clickX, clickY, 'to', snapped.x, snapped.y);
        clickX = snapped.x;
        clickY = snapped.y;
      }
    } catch (err) {
      log.debug('[ghost] UIA snap failed, using grid coords:', (err as Error).message);
    }
  }

  // 2. Hide overlay, click, restore overlay — fast path
  hideAllOverlays();
  // 等待 overlay 完全隐藏（hide 是异步的，需要短暂延迟）
  await new Promise(r => setTimeout(r, 50));

  // 3. Perform actual click (overlay is hidden, no visual broadcast needed)
  await simulateClick(clickX, clickY, cmd.button ?? 'left');

  // 4. Brief wait for UI response
  await new Promise(r => setTimeout(r, 200));

  // 5. Restore overlay
  showAllOverlays();
}

async function handleDrag(cmd: GhostCommand): Promise<void> {
  const safeX = safeCoord(cmd.x);
  const safeY = safeCoord(cmd.y);
  const safeEndX = safeCoord(cmd.endX);
  const safeEndY = safeCoord(cmd.endY);
  if (safeX === null || safeY === null || safeEndX === null || safeEndY === null) {
    log.info('[ghost] drag missing or invalid coordinates');
    return;
  }

  await ensurePowerShell();

  // Reuse pre-compiled MouseOps
  const dist = Math.sqrt((safeEndX - safeX) ** 2 + (safeEndY - safeY) ** 2);
  const steps = Math.max(5, Math.min(30, Math.round(Math.sqrt(dist) / 8)));
  const script = `
[MouseOps]::SetCursorPos(${safeX}, ${safeY});
Start-Sleep -Milliseconds 50;
[MouseOps]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero);
Start-Sleep -Milliseconds 30;
$steps = ${steps};
for ($i = 1; $i -le $steps; $i++) {
  $cx = [int](${safeX} + (${safeEndX} - ${safeX}) * $i / $steps);
  $cy = [int](${safeY} + (${safeEndY} - ${safeY}) * $i / $steps);
  [MouseOps]::SetCursorPos($cx, $cy);
  Start-Sleep -Milliseconds 15;
}
[MouseOps]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero);
`.trim();

  hideAllOverlays();
  broadcastGhostCommand({ action: 'move', x: cmd.x, y: cmd.y });
  await new Promise(r => setTimeout(r, 100));

  try {
    await psExec(script, 5000);
    log.info('[ghost] Drag from', safeX, safeY, 'to', safeEndX, safeEndY);
    broadcastGhostCommand({ action: 'move', x: cmd.endX, y: cmd.endY });
  } catch (err) {
    log.error('[ghost] Drag failed:', err);
    psReady = false;
  } finally {
    showAllOverlays();
  }
}

function handlePause(cmd: GhostCommand): void {
  ghostPaused = true;
  const message = cmd.message || 'Click "Continue" to proceed to next step';
  log.info('[ghost] Pausing sequence:', message);
  broadcastGhostPause(message, cmd.step);

  // 在 Tutorial 模式下，自动监听用户操作来判断是否完成引导
  startTutorialActionWatcher(cmd);
}

// ── Tutorial 模式：自动检测用户操作 ──
// 当引导暂停时，监听全局鼠标/键盘事件，
// 如果用户执行了与引导目标匹配的操作，自动继续下一步

/** 当前等待用户完成的引导动作 */
let tutorialWatchTarget: GhostCommand | null = null;

/** 点击位置容差（像素）— 在此范围内视为"点到了"，考虑 DPI 缩放 */
const CLICK_TOLERANCE_PX = 80;

/** 键盘虚拟键码映射 — 统一供 handleKeyPress 和 tutorial 模式使用 */
const VK_MAP: Record<string, number> = {
  'alt': 0x12, 'menu': 0x12,
  'ctrl': 0x11, 'control': 0x11,
  'shift': 0x10,
  'win': 0x5B, 'windows': 0x5B, 'super': 0x5B,
  'tab': 0x09, 'enter': 0x0D, 'return': 0x0D,
  'escape': 0x1B, 'esc': 0x1B,
  'space': 0x20,
  'backspace': 0x08,
  'delete': 0x2E, 'del': 0x2E,
  'up': 0x26, 'down': 0x28, 'left': 0x25, 'right': 0x27,
  'home': 0x24, 'end': 0x23,
  'pageup': 0x21, 'pagedown': 0x22,
  'f1': 0x70, 'f2': 0x71, 'f3': 0x72, 'f4': 0x73,
  'f5': 0x74, 'f6': 0x75, 'f7': 0x76, 'f8': 0x77,
  'f9': 0x78, 'f10': 0x79, 'f11': 0x7A, 'f12': 0x7B,
};
for (let i = 0; i <= 9; i++) VK_MAP[String(i)] = 0x30 + i;
for (let i = 0; i < 26; i++) VK_MAP[String.fromCharCode(65 + i)] = 0x41 + i;

/** uIOhook 键码映射 — 供 Tutorial 模式检测用户按键使用 */
const UIOHOOK_KEY_MAP: Record<string, number> = {
  'alt': 56, 'menu': 56,
  'ctrl': 29, 'control': 29,
  'shift': 42,
  'win': 3675, 'windows': 3675, 'super': 3675,
  'tab': 15, 'enter': 28, 'return': 28,
  'escape': 1, 'esc': 1,
  'space': 57,
  'backspace': 14,
  'delete': 3667, 'del': 3667,
  'up': 57416, 'down': 57424, 'left': 57419, 'right': 57421,
  'home': 3655, 'end': 3663,
  'pageup': 3657, 'pagedown': 3665,
  'f1': 59, 'f2': 60, 'f3': 61, 'f4': 62,
  'f5': 63, 'f6': 64, 'f7': 65, 'f8': 66,
  'f9': 67, 'f10': 68, 'f11': 87, 'f12': 88,
};
// 数字键 — uIOhook 键码
UIOHOOK_KEY_MAP['0'] = 11;
UIOHOOK_KEY_MAP['1'] = 2;
UIOHOOK_KEY_MAP['2'] = 3;
UIOHOOK_KEY_MAP['3'] = 4;
UIOHOOK_KEY_MAP['4'] = 5;
UIOHOOK_KEY_MAP['5'] = 6;
UIOHOOK_KEY_MAP['6'] = 7;
UIOHOOK_KEY_MAP['7'] = 8;
UIOHOOK_KEY_MAP['8'] = 9;
UIOHOOK_KEY_MAP['9'] = 10;
// 字母键 — uIOhook 键码
const letterUiohookCodes: Record<string, number> = {
  'A': 30, 'B': 48, 'C': 46, 'D': 32, 'E': 18, 'F': 33,
  'G': 34, 'H': 35, 'I': 23, 'J': 36, 'K': 37, 'L': 38,
  'M': 50, 'N': 49, 'O': 24, 'P': 25, 'Q': 16, 'R': 19,
  'S': 31, 'T': 20, 'U': 22, 'V': 47, 'W': 17, 'X': 45,
  'Y': 21, 'Z': 44,
};
for (const [letter, code] of Object.entries(letterUiohookCodes)) {
  UIOHOOK_KEY_MAP[letter] = code;
  UIOHOOK_KEY_MAP[letter.toLowerCase()] = code;
}

/** 将 keyPress 的 keys 字符串解析为 uIOhook 键码集合（用于 Tutorial 模式检测） */
function parseUiohookKeyCodes(keys: string): Set<number> {
  const parts = keys.toLowerCase().split('+').map(k => k.trim());
  const codes = new Set<number>();
  for (const p of parts) {
    const code = UIOHOOK_KEY_MAP[p];
    if (code !== undefined) codes.add(code);
    else log.warn('[ghost-tutorial] Unknown key in UIOHOOK_KEY_MAP:', p);
  }
  return codes;
}

/** 将 keyPress 的 keys 字符串解析为虚拟键码集合（用于 handleKeyPress） */
function parseKeyCodes(keys: string): Set<number> {
  const parts = keys.toLowerCase().split('+').map(k => k.trim());
  const codes = new Set<number>();
  for (const p of parts) {
    const vk = VK_MAP[p];
    if (vk !== undefined) codes.add(vk);
  }
  return codes;
}

/** 当前按下的修饰键集合 */
let heldModifiers = new Set<number>();

function onTutorialKeyDown(e: UiohookKeyboardEvent): void {
  if (!tutorialWatchTarget) return;

  // uIOhook 的 keycode 是 libuiohook 自己的键码，不是 Windows 虚拟键码
  const uiohookCode = e.keycode;

  // 记录按下的键
  heldModifiers.add(uiohookCode);

  // 检查是否匹配 keyPress 引导
  if (tutorialWatchTarget.action === 'pause' && tutorialWatchTarget.keys) {
    const targetCodes = parseUiohookKeyCodes(tutorialWatchTarget.keys);
    // 检查当前按下的键是否包含所有目标键
    let allMatched = true;
    for (const code of targetCodes) {
      if (!heldModifiers.has(code)) {
        allMatched = false;
        break;
      }
    }
    if (allMatched) {
      log.info('[ghost-tutorial] User pressed correct keys:', tutorialWatchTarget.keys);
      onTutorialActionCompleted();
    }
  }
}

function onTutorialKeyUp(e: UiohookKeyboardEvent): void {
  heldModifiers.delete(e.keycode);
}

function onTutorialMouseClick(e: UiohookMouseEvent): void {
  if (!tutorialWatchTarget) return;

  // 检查是否匹配 realClick 引导
  if (tutorialWatchTarget.action === 'pause' &&
      tutorialWatchTarget.x != null && tutorialWatchTarget.y != null) {
    // uIOhook 的坐标可能是物理像素或逻辑像素（取决于 DPI 感知状态）
    // tutorialWatchTarget 是逻辑屏幕坐标
    // 尝试两种坐标系统，取距离更小的那个
    const distLogical = Math.sqrt(
      (e.x - tutorialWatchTarget.x) ** 2 +
      (e.y - tutorialWatchTarget.y) ** 2
    );
    const targetPhysical = logicalToPhysical(tutorialWatchTarget.x, tutorialWatchTarget.y);
    const distPhysical = Math.sqrt(
      (e.x - targetPhysical.x) ** 2 +
      (e.y - targetPhysical.y) ** 2
    );
    const dist = Math.min(distLogical, distPhysical);
    if (dist <= CLICK_TOLERANCE_PX) {
      log.info('[ghost-tutorial] User clicked near target:', e.x, e.y, 'target:', tutorialWatchTarget.x, tutorialWatchTarget.y, 'dist:', Math.round(dist));
      onTutorialActionCompleted();
    }
  }
}

/** 逻辑屏幕坐标 → 物理像素坐标（uIOhook 使用物理坐标） */
function logicalToPhysical(logicalX: number, logicalY: number): { x: number; y: number } {
  try {
    const display = screen.getDisplayNearestPoint({ x: logicalX, y: logicalY });
    const scaleFactor = display.scaleFactor;
    return {
      x: Math.round(logicalX * scaleFactor),
      y: Math.round(logicalY * scaleFactor),
    };
  } catch {
    // fallback: 假设 scale=1
    return { x: logicalX, y: logicalY };
  }
}

/** 用户完成了引导操作，自动继续下一步 */
function onTutorialActionCompleted(): void {
  if (!ghostPaused) return;
  stopTutorialActionWatcher();
  log.info('[ghost-tutorial] Action completed, auto-resuming');
  ghostPaused = false;
  // 短暂延迟后继续，给 UI 一个反馈时间
  scheduleNext(500);
}

/** 开始监听用户操作 */
function startTutorialActionWatcher(cmd: GhostCommand): void {
  stopTutorialActionWatcher(); // 清理之前的监听
  tutorialWatchTarget = cmd;
  heldModifiers.clear();

  // 只有 Tutorial 模式下才监听
  const settings = getSettings();
  if (settings.assistanceMode !== 'tutorial') return;

  // 判断是否有可检测的操作目标
  const hasClickTarget = cmd.x != null && cmd.y != null;
  const hasKeyTarget = !!cmd.keys;

  if (!hasClickTarget && !hasKeyTarget) {
    log.info('[ghost-tutorial] No detectable action target, waiting for manual continue');
    return;
  }

  log.info('[ghost-tutorial] Starting action watcher, click target:', hasClickTarget, 'key target:', hasKeyTarget);

  uIOhook.on('keydown', onTutorialKeyDown);
  uIOhook.on('keyup', onTutorialKeyUp);
  uIOhook.on('click', onTutorialMouseClick);
}

/** 停止监听用户操作 */
function stopTutorialActionWatcher(): void {
  if (tutorialWatchTarget) {
    uIOhook.off('keydown', onTutorialKeyDown);
    uIOhook.off('keyup', onTutorialKeyUp);
    uIOhook.off('click', onTutorialMouseClick);
  }
  tutorialWatchTarget = null;
  heldModifiers.clear();
}

// 键盘快捷键模拟 — 支持 Alt+Tab, Win+1, Ctrl+C 等
async function handleKeyPress(cmd: GhostCommand): Promise<void> {
  if (!cmd.keys) {
    log.info('[ghost] keyPress missing keys');
    return;
  }

  const keyStr = cmd.keys.toLowerCase().trim();
  log.info('[ghost] Key press:', keyStr);

  const parts = keyStr.split('+').map(k => k.trim());
  if (parts.length === 0 || parts.length > 3) {
    log.info('[ghost] Invalid key combination:', keyStr);
    return;
  }

  const vkCodes: number[] = [];
  const unknownParts: string[] = [];
  for (const p of parts) {
    const vk = VK_MAP[p];
    if (vk !== undefined) {
      vkCodes.push(vk);
    } else {
      unknownParts.push(p);
    }
  }
  if (unknownParts.length > 0) {
    log.info('[ghost] Unknown key in combination:', keyStr, 'unknown parts:', unknownParts);
    // 不再静默跳过：广播 tooltip 提示用户手动按键
    broadcastGhostCommand({ action: 'tooltip', message: `请手动按下: ${cmd.keys}`, step: cmd.step });
    scheduleNext(GHOST_DELAY.TOOLTIP);
    return;
  }

  await ensurePowerShell();

  // Reuse pre-compiled KeyOps (same MouseOps class has keybd_event)
  const pressCmds = vkCodes.map(v => `[MouseOps]::keybd_event(${v}, 0, 0, [IntPtr]::Zero)`).join('; ');
  const releaseCmds = [...vkCodes].reverse().map(v => `[MouseOps]::keybd_event(${v}, 0, 2, [IntPtr]::Zero)`).join('; ');
  const script = `${pressCmds}; Start-Sleep -Milliseconds 30; ${releaseCmds}`;

  hideAllOverlays();
  try {
    await psExec(script, 2000);
    log.info('[ghost] Key press executed:', keyStr);
  } catch (err) {
    log.error('[ghost] Key press failed:', err);
    psReady = false;
  } finally {
    showAllOverlays();
  }
}

/** Cleanup persistent PowerShell process on app exit */
export function cleanupGhost(): void {
  if (psProcess) {
    try {
      psProcess.kill();
    } catch { /* ignore */ }
    psProcess = null;
    psReady = false;
  }
}
