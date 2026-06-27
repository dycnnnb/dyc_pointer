import { app, screen, Tray, Menu, nativeImage, dialog } from 'electron';
import { join, dirname } from 'node:path';
import { createOverlayForAllDisplays, destroyAllOverlays } from './windows/overlay';
import { registerIPCHandlers, prepareAIMode } from './ipc/handlers';
import { startGlobalHook, stopGlobalHook } from './input/global-hook';
import { startTriggerDetection, stopTriggerDetection } from './input/trigger';
import { startCursorTracking, stopCursorTracking } from './input/cursor';
import { getSettings } from './store/settings';
import { closeDatabase } from './database/memory';
import { closeObservationsDb } from './database/memory-observations';
import { closeNotebookDb } from './database/notebook';
import { closePhotoDatabase } from './database/photo-album';
import { initMcp } from './mcp';
import { cleanupGhost } from './ghost/ghost';
// Calibration disabled — creates fullscreen window on startup, confusing users.
// import { startCalibration, applyCalibration } from './calibration/calibrator';
import { createLogger, initFileLogging } from './log/logger';
import type { CursorPosition } from './types';

const log = createLogger('main');

// 禁用 sandbox — 避免 Electron sandbox 文件监控 userData 目录中的
// LevelDB/Session Storage .tmp 文件导致溢出崩溃 (exit code 134 SIGABRT)
app.commandLine.appendSwitch('no-sandbox');
// 禁用各种 Chromium 后台服务，减少文件 I/O
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-ipc-flooding-protection');
// Windows 上 Electron 透明窗口需要此 flag 才能正常渲染
// 否则 transparent: true 的窗口会显示为不透明黑色
// 禁用 GPU 硬件加速，避免沙箱环境下访问 .icm/NVIDIA 缓存导致崩溃
// Chromium 会自动回退到软件渲染（SwiftShader）
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
}
// 将 Session Storage 等临时数据移到 temp 目录，避免 userData 目录 .tmp 文件堆积
// 注意：app.getPath('temp') 需要在 app.whenReady() 之后调用

// Suppress EPIPE errors from broken stdout pipe
process.on('uncaughtException', (err: Error) => {
  if ((err as NodeJS.ErrnoException).code === 'EPIPE') {
    if (!app.isPackaged) return;
    log.warn('EPIPE error (suppressed):', err.message);
    return;
  }
  log.error('Uncaught exception:', err);
  // 不退出进程，记录日志后继续运行
});

process.on('unhandledRejection', (reason: unknown) => {
  log.error('Unhandled promise rejection:', reason);
  // 不退出进程，记录日志后继续运行
});

let tray: Tray | null = null;
let settingsWindow: Electron.BrowserWindow | null = null;
let albumWindow: Electron.BrowserWindow | null = null;
let chatWindow: Electron.BrowserWindow | null = null;
let skillsWindow: Electron.BrowserWindow | null = null;
let notebookWindow: Electron.BrowserWindow | null = null;
// 当 AI 模式触发时暂存光标位置，等 chat 窗口加载后发送
let pendingTriggerPosition: CursorPosition | null = null;
// 跟踪 chatWindow 是否已完成首次加载
let chatWindowLoaded: boolean = false;
// 标记应用是否正在退出，用于区分关闭窗口与隐藏窗口
let isQuitting = false;

function createTray(): void {
  log.info('Creating system tray');
  let iconPath: string;
  if (app.isPackaged) {
    iconPath = join(process.resourcesPath, 'mimi.jpg');
  } else {
    // 开发模式：vite-plugin-electron 通过 electron . 启动，__dirname 指向
    // node_modules/electron/dist/resources/，所以直接从该目录读取 mimi.jpg
    // （需要在 dev 启动前复制到 dist-electron/）
    iconPath = join(__dirname, 'mimi.jpg');
  }
  log.info('Tray icon path:', iconPath);
  let icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    log.warn('Tray icon not found at', iconPath, ', using empty icon');
    icon = nativeImage.createEmpty();
  } else {
    icon = icon.resize({ width: 16, height: 16 });
  }
  tray = new Tray(icon);
  tray.setToolTip('DYC Pointer');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'AI 相册...',
      click: () => {
        openAlbumWindow();
      },
    },
    {
      label: 'Skills 市场...',
      click: () => {
        openSkillsWindow();
      },
    },
    {
      label: 'Notebook LM...',
      click: () => {
        openNotebookWindow();
      },
    },
    {
      label: 'Settings...',
      click: () => {
        openSettingsDialog();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  log.info('System tray created');
}

function openSettingsDialog(): void {
  log.info('Opening settings window');
  // 如果设置窗口已存在，聚焦它
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    settingsWindow.show();
    return;
  }

  const { BrowserWindow } = require('electron') as typeof import('electron');
  settingsWindow = new BrowserWindow({
    width: 520,
    height: 640,
    resizable: true,
    minimizable: true,
    maximizable: false,
    title: 'DYC Pointer — 设置',
    titleBarStyle: 'default',
    backgroundColor: '#0e1025',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  settingsWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      settingsWindow!.hide();
    }
  });
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });

  const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
  if (VITE_DEV_SERVER_URL) {
    settingsWindow.loadURL(`${VITE_DEV_SERVER_URL}settings.html`);
  } else {
    settingsWindow.loadFile(join(__dirname, '../dist/settings.html'));
  }
}

function openAlbumWindow(): void {
  log.info('Opening album window');
  // 如果相册窗口已存在，聚焦它
  if (albumWindow && !albumWindow.isDestroyed()) {
    albumWindow.focus();
    albumWindow.show();
    return;
  }

  const { BrowserWindow } = require('electron') as typeof import('electron');
  albumWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    resizable: true,
    minimizable: true,
    maximizable: true,
    title: 'DYC Pointer — AI 相册',
    titleBarStyle: 'default',
    backgroundColor: '#0e1025',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  albumWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      albumWindow!.hide();
    }
  });
  albumWindow.on('closed', () => {
    albumWindow = null;
  });

  const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
  if (VITE_DEV_SERVER_URL) {
    albumWindow.loadURL(`${VITE_DEV_SERVER_URL}album.html`);
  } else {
    albumWindow.loadFile(join(__dirname, '../dist/album.html'));
  }
}

function openSkillsWindow(): void {
  log.info('Opening skills market window');
  if (skillsWindow && !skillsWindow.isDestroyed()) {
    skillsWindow.focus();
    skillsWindow.show();
    return;
  }

  const { BrowserWindow } = require('electron') as typeof import('electron');
  skillsWindow = new BrowserWindow({
    width: 560,
    height: 720,
    resizable: true,
    minimizable: true,
    maximizable: true,
    title: 'DYC Pointer — Skills 市场',
    titleBarStyle: 'default',
    backgroundColor: '#0e1025',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  skillsWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      skillsWindow!.hide();
    }
  });
  skillsWindow.on('closed', () => {
    skillsWindow = null;
  });

  const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
  if (VITE_DEV_SERVER_URL) {
    skillsWindow.loadURL(`${VITE_DEV_SERVER_URL}skills.html`);
  } else {
    skillsWindow.loadFile(join(__dirname, '../dist/skills.html'));
  }
}

function openNotebookWindow(): void {
  // 检查 Notebook LM 是否启用
  const settings = getSettings();
  if (!settings.notebookEnabled) {
    log.info('Notebook LM is disabled, not opening window');
    return;
  }
  log.info('Opening notebook window');
  if (notebookWindow && !notebookWindow.isDestroyed()) {
    notebookWindow.focus();
    notebookWindow.show();
    return;
  }

  const { BrowserWindow } = require('electron') as typeof import('electron');
  notebookWindow = new BrowserWindow({
    width: 900,
    height: 700,
    resizable: true,
    minimizable: true,
    maximizable: true,
    title: 'DYC Pointer — Notebook LM',
    titleBarStyle: 'default',
    backgroundColor: '#0e1025',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  notebookWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      notebookWindow!.hide();
    }
  });
  notebookWindow.on('closed', () => {
    notebookWindow = null;
  });

  const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
  if (VITE_DEV_SERVER_URL) {
    notebookWindow.loadURL(`${VITE_DEV_SERVER_URL}notebook.html`);
  } else {
    notebookWindow.loadFile(join(__dirname, '../dist/notebook.html'));
  }
}

/**
 * 计算对话窗口位置 — 让窗口出现在鼠标右上方，带屏幕边界裁剪
 * @param cursorX 鼠标 X（屏幕坐标）
 * @param cursorY 鼠标 Y（屏幕坐标）
 * @param displayX 显示器原点 X
 * @param displayY 显示器原点 Y
 * @param displayWidth 显示器宽度（逻辑像素）
 * @param displayHeight 显示器高度（逻辑像素）
 * @param windowWidth 窗口宽度
 * @param windowHeight 窗口高度
 * @returns 窗口左上角坐标 { x, y }
 */
function computeChatWindowPosition(
  cursorX: number,
  cursorY: number,
  displayX: number,
  displayY: number,
  displayWidth: number,
  displayHeight: number,
  windowWidth: number,
  windowHeight: number
): { x: number; y: number } {
  const offset = 24; // 鼠标到窗口的偏移
  // 默认放在鼠标右上方
  let x = cursorX + offset;
  let y = cursorY - windowHeight / 2; // 垂直居中于鼠标

  // 超出右边界 → 改为鼠标左上方
  if (x + windowWidth > displayX + displayWidth) {
    x = cursorX - offset - windowWidth;
  }
  // 超出左边界 → 贴左边
  if (x < displayX) {
    x = displayX + 8;
  }
  // 超出上边界 → 贴上边
  if (y < displayY) {
    y = displayY + 8;
  }
  // 超出下边界 → 贴下边
  if (y + windowHeight > displayY + displayHeight) {
    y = displayY + displayHeight - windowHeight - 8;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

function openChatWindow(hidden: boolean = false): void {
  log.info('Opening chat window, hidden:', hidden);
  // 如果对话窗口已存在且未销毁
  if (chatWindow && !chatWindow.isDestroyed()) {
    // 重新定位到当前鼠标位置
    if (pendingTriggerPosition) {
      const display = screen.getDisplayNearestPoint({ x: pendingTriggerPosition.x, y: pendingTriggerPosition.y });
      const bounds = display.bounds;
      const pos = computeChatWindowPosition(
        pendingTriggerPosition.x,
        pendingTriggerPosition.y,
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        chatWindow.getBounds().width,
        chatWindow.getBounds().height
      );
      chatWindow.setPosition(pos.x, pos.y);
      log.info('Repositioned existing chat window to:', pos.x, pos.y);
    }
    // 窗口隐藏时需要 show + focus
    if (!chatWindow.isVisible()) {
      chatWindow.show();
    } else if (!hidden) {
      chatWindow.show();
    }
    // 始终置顶
    chatWindow.setAlwaysOnTop(true, 'screen-saver');
    // Ghost 序列运行时不 moveTop/focus，避免 chat 窗口压在 overlay（ghost 光标）之上
    const { isGhostRunning } = require('./ghost/ghost') as { isGhostRunning: () => boolean };
    if (!isGhostRunning()) {
      chatWindow.moveTop();
      chatWindow.focus();
    }
    // 如果有待发送的 trigger 数据且窗口已加载完毕，立即发送
    if (pendingTriggerPosition && chatWindowLoaded) {
      chatWindow.webContents.send('chat:trigger', pendingTriggerPosition);
      pendingTriggerPosition = null;
    }
    return;
  }

  // 创建新窗口前重置加载状态
  chatWindowLoaded = false;

  const { BrowserWindow } = require('electron') as typeof import('electron');

  // 计算窗口位置（鼠标右上方，带边界裁剪）
  let windowX: number | undefined;
  let windowY: number | undefined;
  if (pendingTriggerPosition) {
    const display = screen.getDisplayNearestPoint({ x: pendingTriggerPosition.x, y: pendingTriggerPosition.y });
    const bounds = display.bounds;
    const pos = computeChatWindowPosition(
      pendingTriggerPosition.x,
      pendingTriggerPosition.y,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      560,
      720
    );
    windowX = pos.x;
    windowY = pos.y;
    log.info('Chat window position:', windowX, windowY, 'cursor:', pendingTriggerPosition.x, pendingTriggerPosition.y);
  }

  chatWindow = new BrowserWindow({
    width: 560,
    height: 720,
    ...(windowX !== undefined && windowY !== undefined ? { x: windowX, y: windowY } : {}),
    resizable: true,
    minimizable: true,
    maximizable: true,
    title: 'DYC Pointer — 对话',
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    autoHideMenuBar: true,
    alwaysOnTop: true, // 新增：自动置顶
    show: !hidden,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // 立即设置为最高级置顶 + 拉到最前 + 聚焦
  chatWindow.setAlwaysOnTop(true, 'screen-saver');
  chatWindow.moveTop();
  chatWindow.focus();

  // Grant microphone permission for ASR — Electron denies by default
  chatWindow.webContents.session.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      if (permission === 'media') {
        callback(true);
      } else {
        callback(false);
      }
    }
  );

  // 关闭时隐藏而非销毁，除非应用正在退出
  chatWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      chatWindow!.hide();
    }
  });
  chatWindow.on('closed', () => { chatWindow = null; });

  // 窗口加载完成后，如果有待发送的 trigger 数据，发送给渲染进程
  chatWindow.webContents.on('did-finish-load', () => {
    chatWindowLoaded = true;
    if (pendingTriggerPosition) {
      log.info('Sending chat trigger to chat window:', pendingTriggerPosition.x, pendingTriggerPosition.y);
      chatWindow!.webContents.send('chat:trigger', pendingTriggerPosition);
      pendingTriggerPosition = null;
    }
  });

  const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;
  if (VITE_DEV_SERVER_URL) {
    chatWindow.loadURL(`${VITE_DEV_SERVER_URL}chat.html`);
  } else {
    chatWindow.loadFile(join(__dirname, '../dist/chat.html'));
  }
}

app.whenReady().then(async () => {
  log.info('App ready, initializing...');

  // 将 Session Storage 等临时数据移到 temp 目录，避免 userData 目录 .tmp 文件堆积
  app.setPath('sessionData', join(app.getPath('temp'), 'dyc-pointer-session'));

  // Initialize file logging
  initFileLogging();
  log.info('File logging initialized');

  // Initialize MCP (tools, skills, web data)
  initMcp();
  log.info('MCP system initialized');

  registerIPCHandlers();
  log.info('IPC handlers registered');

  // 监听渲染进程的打开设置窗口请求
  app.on('open-settings-window', () => {
    openSettingsDialog();
  });

  app.on('open-album-window', () => {
    openAlbumWindow();
  });

  app.on('open-skills-window', () => {
    openSkillsWindow();
  });

  app.on('open-notebook-window', () => {
    openNotebookWindow();
  });

  // Chat 窗口透明度控制 — 引导期间全透明，引导完成后恢复
  app.on('chat-set-opacity', (opacity: number) => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.setOpacity(opacity);
    }
  });

  // 监听 AI 模式触发，打开对话窗口
  app.on('open-chat-window', (pos?: CursorPosition) => {
    log.info('Received open-chat-window event, pos:', pos);
    if (pos) pendingTriggerPosition = pos;
    openChatWindow();
  });

  // Create overlays for all displays
  const displays = screen.getAllDisplays();
  log.info('Creating overlays for', displays.length, 'displays');
  createOverlayForAllDisplays();

  // Start input systems
  log.info('Starting input systems');
  startGlobalHook();
  log.info('Global hook started');

  startTriggerDetection({
    onStart: (cursor: CursorPosition) => {
      log.info('Trigger fired at cursor:', cursor.x, cursor.y, 'display:', cursor.displayId);
      prepareAIMode(cursor);
    },
    onEnd: () => {
      log.info('Trigger released');
    },
  });
  log.info('Trigger detection started');

  startCursorTracking();
  log.info('Cursor tracking started');

  // System tray
  createTray();

  // 延迟创建隐藏的 chat 窗口 — 不阻塞启动流程
  // 首次触发时如果窗口未就绪，openChatWindow 会创建新窗口
  setTimeout(() => openChatWindow(true), 2000);

  log.info('DYC Pointer ready — press CtrlRight (hold 200ms) or middle-mouse double-click to activate');

  // Calibration disabled — it creates a fullscreen window every startup which
  // confuses users, and the results are always identity (0,0,1,1) anyway.
  // If needed, it can be triggered manually from settings in the future.
  // startCalibration().then((result) => {
  //   log.info('Calibration complete:', result);
  // }).catch((err) => {
  //   log.error('Calibration failed:', err);
  // });
});

app.on('before-quit', () => {
  log.info('App quitting, cleaning up...');
  isQuitting = true;

  // 销毁所有隐藏的窗口（它们的 close handler 会阻止关闭）
  // 必须在 isQuitting = true 之后，否则 close handler 仍然会 preventDefault
  const windows = [chatWindow, settingsWindow, albumWindow, skillsWindow, notebookWindow];
  for (const win of windows) {
    if (win && !win.isDestroyed()) {
      win.destroy();
    }
  }

  closeNotebookDb();    // 先重置 notebook 标记（共享连接，不关闭）
  closeDatabase();
  closeObservationsDb(); // 最后关闭共享连接
  closePhotoDatabase();
  stopTriggerDetection();
  stopGlobalHook();
  stopCursorTracking();
  cleanupGhost();
  destroyAllOverlays();
  tray?.destroy();
  tray = null;
  log.info('Cleanup complete');
});

// Keep app running in tray on Windows
app.on('window-all-closed', () => {
  // 不调用 app.quit()，保持托盘运行
});
