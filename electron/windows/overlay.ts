import { BrowserWindow, app, screen, shell, type Display } from 'electron';
import { join } from 'node:path';
import { createLogger } from '../log/logger';

const log = createLogger('overlay');

const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

const TASKBAR_TRIGGER_GAP_PX = process.platform === 'darwin' ? 0 : 2;

const overlayWindows = new Map<number, BrowserWindow>();
const interactiveState = new Map<number, boolean>();

export function createOverlayForDisplay(display: Display): BrowserWindow {
  log.info('Creating overlay for display:', display.id, display.bounds);
  const win = new BrowserWindow({
    x: display.workArea.x,
    y: display.workArea.y,
    width: display.workArea.width,
    height: Math.max(0, display.workArea.height - TASKBAR_TRIGGER_GAP_PX),
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: true,
    show: false,
    type: process.platform === 'darwin' ? 'panel' : undefined,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false, // 禁用节流，确保 ghost 命令能及时渲染
    },
  });

  // Start visible at low opacity (ambient mode) — only fully shown when AI mode is active
  win.setOpacity(0.1);
  win.setIgnoreMouseEvents(true);

  // When focused, ensure window is on top
  win.on('focus', () => {
    log.debug('Window focused for display:', display.id);
    if (interactiveState.get(display.id)) {
      try {
        win.moveTop();
      } catch { /* ignore */ }
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    const allowed =
      (VITE_DEV_SERVER_URL && url.startsWith(VITE_DEV_SERVER_URL)) ||
      url.startsWith('file://');
    if (allowed) return;
    event.preventDefault();
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
  });

  win.webContents.on('will-redirect', (event, url) => {
    const allowed =
      (VITE_DEV_SERVER_URL && url.startsWith(VITE_DEV_SERVER_URL)) ||
      url.startsWith('file://');
    if (allowed) return;
    event.preventDefault();
  });

  win.once('ready-to-show', () => {
    log.debug('Window ready for display:', display.id);
    // Show at ambient opacity (90% transparent) — liquid glass dashboard visible
    win.show();
    win.setOpacity(0.1);
    win.setIgnoreMouseEvents(true);
  });

  const isPrimary = display.id === screen.getPrimaryDisplay().id ? '1' : '0';
  const query = `?displayId=${display.id}&primary=${isPrimary}`;
  if (VITE_DEV_SERVER_URL) {
    const url = `${VITE_DEV_SERVER_URL}${query}`;
    log.info('Loading dev URL:', url);
    win.loadURL(url);
  } else {
    log.info('Loading production file');
    win.loadFile(join(__dirname, '../dist/index.html'), {
      query: { displayId: String(display.id), primary: isPrimary },
    });
  }

  overlayWindows.set(display.id, win);

  win.on('closed', () => {
    log.debug('Window closed for display:', display.id);
    overlayWindows.delete(display.id);
    interactiveState.delete(display.id);
  });

  return win;
}

export function createOverlayForAllDisplays(): BrowserWindow[] {
  log.info('Creating overlays for all displays');
  return screen.getAllDisplays().map(createOverlayForDisplay);
}

export function getOverlayForDisplay(displayId: number): BrowserWindow | undefined {
  return overlayWindows.get(displayId);
}

export function getAllOverlayDisplayIds(): number[] {
  return Array.from(overlayWindows.keys());
}

export function setOverlayInteractive(displayId: number, interactive: boolean): void {
  const win = overlayWindows.get(displayId);
  if (!win) {
    log.debug('No window found for display:', displayId);
    return;
  }
  interactiveState.set(displayId, interactive);
  if (interactive) {
    // 显示 overlay 窗口（完全可见）
    if (!win.isVisible()) win.show();
    win.setOpacity(1.0);
    // Click-through with forward mode: mouse events pass through to apps behind,
    // but CSS pointer-events:auto elements (dialog) still receive clicks.
    win.setIgnoreMouseEvents(true, { forward: true });
    try {
      win.moveTop();
    } catch { /* ignore */ }
    log.debug('Window fully visible + forward mode (click-through + dialog interactive)');
  } else {
    // 90% 透明（环境模式）— 液态玻璃仪表盘可见但不干扰
    win.setOpacity(0.1);
    win.setIgnoreMouseEvents(true);
    log.debug('Window 90% transparent (ambient mode)');
  }
}

/**
 * 隐藏所有 overlay 窗口（Ghost 执行操作时调用，避免遮挡目标）
 */
export function hideAllOverlays(): void {
  for (const win of overlayWindows.values()) {
    if (!win.isDestroyed() && win.isVisible()) {
      win.hide();
    }
  }
}

/**
 * 恢复所有 overlay 窗口（Ghost 操作完成后调用）
 * 修复：恢复所有窗口，包括 ambient 模式的窗口（opacity 0.1）
 */
export function showAllOverlays(): void {
  for (const [displayId, win] of overlayWindows.entries()) {
    if (!win.isDestroyed() && !win.isVisible()) {
      const isInteractive = interactiveState.get(displayId);
      if (isInteractive) {
        // 交互模式：完全可见 + forward mode
        win.showInactive();
        win.setOpacity(1.0);
        win.setAlwaysOnTop(true, 'screen-saver');
        win.setIgnoreMouseEvents(true, { forward: true });
        win.moveTop();
      } else {
        // Ambient 模式：恢复为低透明度环境状态
        win.showInactive();
        win.setOpacity(0.1);
        win.setIgnoreMouseEvents(true);
      }
    }
  }
}

export function destroyAllOverlays(): void {
  for (const win of overlayWindows.values()) {
    if (!win.isDestroyed()) win.destroy();
  }
  overlayWindows.clear();
}
