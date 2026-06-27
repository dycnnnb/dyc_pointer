import { ipcMain } from 'electron';
import { createLogger } from '../../log/logger';
import { CHANNELS } from '../channels';
import { setOverlayInteractive, getOverlayForDisplay, getAllOverlayDisplayIds } from '../../windows/overlay';
import { captureAroundCursor } from '../../capture/screenshot';
import { getSettings, setSettings } from '../../store/settings';
import { endAIMode, setActiveAIMode } from '../../input/trigger';
import { stopGhostSequence } from '../../ghost/ghost';
import { clearHistory, getRecentConversations, startSession, endSession } from '../../store/history';
import { clearKnowledgeCache } from '../../llm/context';
import { skillRegistry } from '../../skills/skill-registry';
import { mcpRegistry } from '../../mcp/registry';
import {
  getMarketCategories,
  getFeaturedSkills,
  fetchAllMarketSkills,
  searchMarketSkills,
  browseMarketCategory,
  installMarketSkill,
  installOnlineSkill,
  uninstallMarketSkill,
  verifySkillInstalled,
} from '../../skills/skills-market';
import type { CursorPosition } from '../../types';
import {
  setCurrentDisplayId,
  setCurrentScreenshotBase64,
  setCurrentCursorX,
  setCurrentCursorY,
  setCurrentGridInfo,
  setAbortController,
  setCurrentSessionMessages,
  setCachedScreenElements,
  setCachedScreenElementsTimer,
  abortController,
  cachedScreenElementsTimer,
} from '../state';
import { broadcastAIModeStart, broadcastAIModeEnd } from '../broadcast';

const { BrowserWindow, app: electronApp } = require('electron') as typeof import('electron');

const log = createLogger('handlers');

// ── Core IPC handlers ──

export function registerCoreHandlers(): void {
  // 渲染进程请求打开独立设置窗口
  ipcMain.on(CHANNELS.SETTINGS_OPEN_WINDOW, () => {
    try {
      log.info('Settings open window requested from renderer');
      // 通知 main 进程打开设置窗口（通过 app 事件）
      electronApp.emit('open-settings-window');
    } catch (err) {
      log.error('SETTINGS_OPEN_WINDOW failed:', err);
    }
  });

  // 渲染进程请求打开 Skills 市场窗口
  ipcMain.on(CHANNELS.SKILLS_OPEN_WINDOW, () => {
    try {
      log.info('Skills market open window requested from renderer');
      electronApp.emit('open-skills-window');
    } catch (err) {
      log.error('SKILLS_OPEN_WINDOW failed:', err);
    }
  });

  // 渲染进程请求打开 Notebook LM 窗口
  ipcMain.on(CHANNELS.NOTEBOOK_OPEN_WINDOW, () => {
    try {
      log.info('Notebook open window requested from renderer');
      electronApp.emit('open-notebook-window');
    } catch (err) {
      log.error('NOTEBOOK_OPEN_WINDOW failed:', err);
    }
  });

  // Chat 窗口透明度控制
  ipcMain.on(CHANNELS.CHAT_SET_OPACITY, (_e, opacity: number) => {
    try {
      electronApp.emit('chat-set-opacity', opacity);
    } catch (err) {
      log.error('CHAT_SET_OPACITY failed:', err);
    }
  });

  ipcMain.on(CHANNELS.OVERLAY_SET_INTERACTIVE, (_e, interactive: boolean) => {
    try {
      log.info('Set overlay interactive:', interactive);
      // 对所有 overlay 窗口设置交互模式
      for (const displayId of getAllOverlayDisplayIds()) {
        setOverlayInteractive(displayId, interactive);
      }
    } catch (err) {
      log.error('OVERLAY_SET_INTERACTIVE failed:', err);
    }
  });

  ipcMain.handle(CHANNELS.AI_MODE_CANCEL, () => {
    log.info('AI mode cancel requested');
    try {
      if (abortController) {
        abortController.abort();
        setAbortController(null);
      }
      // stopGhostSequence 会广播 GHOST_STOP；如果 ghost 在运行还会广播 AI_MODE_END
      stopGhostSequence();
      // 始终广播 AI_MODE_END，确保 overlay 切回 AmbientDashboard
      broadcastAIModeEnd();
      endAIMode();
      endSession(); // 结束对话会话
      setCurrentScreenshotBase64('');
      setCurrentGridInfo(null);
      setCurrentSessionMessages([]); // 清空会话历史
      return { success: true };
    } catch (err) {
      log.error('AI_MODE_CANCEL failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.SETTINGS_GET, () => {
    log.debug('Get settings');
    try {
      return getSettings();
    } catch (err) {
      log.error('SETTINGS_GET failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.SETTINGS_SET, (_e, patch: Record<string, unknown>) => {
    const apiKeyLen = typeof patch.apiKey === 'string' ? patch.apiKey.length : 'not-string';
    log.info('Set settings: keys=', Object.keys(patch), 'apiKey length=', apiKeyLen);
    try {
      return setSettings(patch);
    } catch (err) {
      log.error('SETTINGS_SET failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 对话历史
  ipcMain.handle(CHANNELS.HISTORY_GET, () => {
    log.info('History get requested');
    try {
      return getRecentConversations(50);
    } catch (err) {
      log.error('HISTORY_GET failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.HISTORY_CLEAR, () => {
    log.info('History clear requested');
    try {
      clearHistory();
      return true;
    } catch (err) {
      log.error('HISTORY_CLEAR failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 列表
  ipcMain.handle(CHANNELS.SKILLS_LIST, () => {
    log.info('Skills list requested');
    try {
      return skillRegistry.listAll().map(s => ({
        id: s.id,
        name: s.name,
        category: s.category,
        processNames: s.processNames,
        actionCount: s.actions.length,
        actions: s.actions.map(a => ({ name: a.name, description: a.description, shortcut: a.shortcut })),
      }));
    } catch (err) {
      log.error('SKILLS_LIST failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // MCP 工具列表
  ipcMain.handle(CHANNELS.MCP_TOOLS_LIST, () => {
    log.info('MCP tools list requested');
    try {
      return mcpRegistry.listTools().map(t => ({
        name: t.name,
        description: t.description,
        category: t.category,
        parameters: t.parameters.map(p => ({ name: p.name, type: p.type, description: p.description, required: p.required })),
      }));
    } catch (err) {
      log.error('MCP_TOOLS_LIST failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // API 连接测试
  ipcMain.handle(CHANNELS.API_TEST, async () => {
    log.info('API connection test requested');
    const settings = getSettings();
    if (!settings.apiKey || !settings.apiBase) {
      return { success: false, error: 'API Key 或 API Base 未配置' };
    }
    try {
      const baseUrl = settings.apiBase.replace(/\/+$/, '');
      // 1. 测试 models 端点（快速验证 API key 有效）
      const modelsUrl = `${baseUrl}/v1/models`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10_000);
      const response = await fetch(modelsUrl, {
        headers: { 'Authorization': `Bearer ${settings.apiKey}` },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (!response.ok) {
        return { success: false, error: `Models 端点失败 HTTP ${response.status}: ${response.statusText}` };
      }
      // 2. 测试 completions 端点（发送极短请求验证模型可用）
      const completionsUrl = `${baseUrl}/v1/chat/completions`;
      const controller2 = new AbortController();
      const timeoutId2 = setTimeout(() => controller2.abort(), 15_000);
      const compResponse = await fetch(completionsUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${settings.apiKey}`,
        },
        body: JSON.stringify({
          model: settings.modelName,
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1,
          stream: false,
        }),
        signal: controller2.signal,
      });
      clearTimeout(timeoutId2);
      if (!compResponse.ok) {
        const errText = await compResponse.text().catch(() => '');
        return { success: false, error: `Completions 端点失败 HTTP ${compResponse.status}: ${errText.substring(0, 100)}` };
      }
      return { success: true, message: '连接成功（models + completions 端点均正常）' };
    } catch (err) {
      log.error('API_TEST failed:', err);
      return { success: false, error: `连接失败: ${err instanceof Error ? err.message : String(err)}` };
    }
  });

  // Skills 市场全量加载（分页爬取）
  ipcMain.handle(CHANNELS.SKILLS_MARKET_FETCH_ALL, async (_e, pageCount?: number) => {
    log.info('Skills market fetch all requested, pages:', pageCount || 3);
    try {
      return await fetchAllMarketSkills(pageCount || 3);
    } catch (err) {
      log.error('SKILLS_MARKET_FETCH_ALL failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场分类
  ipcMain.handle(CHANNELS.SKILLS_MARKET_CATEGORIES, () => {
    log.info('Skills market categories requested');
    try {
      return getMarketCategories();
    } catch (err) {
      log.error('SKILLS_MARKET_CATEGORIES failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场精选
  ipcMain.handle(CHANNELS.SKILLS_MARKET_FEATURED, () => {
    log.info('Skills market featured requested');
    try {
      return getFeaturedSkills();
    } catch (err) {
      log.error('SKILLS_MARKET_FEATURED failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场搜索
  ipcMain.handle(CHANNELS.SKILLS_MARKET_SEARCH, (_e, query: string) => {
    log.info('Skills market search:', query);
    try {
      return searchMarketSkills(query);
    } catch (err) {
      log.error('SKILLS_MARKET_SEARCH failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场分类浏览
  ipcMain.handle(CHANNELS.SKILLS_MARKET_BROWSE, (_e, categoryId: string) => {
    log.info('Skills market browse:', categoryId);
    try {
      return browseMarketCategory(categoryId);
    } catch (err) {
      log.error('SKILLS_MARKET_BROWSE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场安装
  ipcMain.handle(CHANNELS.SKILLS_MARKET_INSTALL, (_e, skillId: string) => {
    log.info('Skills market install:', skillId);
    try {
      return installMarketSkill(skillId);
    } catch (err) {
      log.error('SKILLS_MARKET_INSTALL failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场安装在线 Skill（带完整信息）
  ipcMain.handle(CHANNELS.SKILLS_MARKET_INSTALL_ONLINE, (_e, skill: {
    id: string; name: string; description: string; category: string;
    repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
  }) => {
    log.info('Skills market install online:', skill.id);
    try {
      return installOnlineSkill(skill);
    } catch (err) {
      log.error('SKILLS_MARKET_INSTALL_ONLINE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场卸载
  ipcMain.handle(CHANNELS.SKILLS_MARKET_UNINSTALL, (_e, skillId: string) => {
    log.info('Skills market uninstall:', skillId);
    try {
      return uninstallMarketSkill(skillId);
    } catch (err) {
      log.error('SKILLS_MARKET_UNINSTALL failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Skills 市场验证安装
  ipcMain.handle(CHANNELS.SKILLS_MARKET_VERIFY, (_e, skillId: string) => {
    log.info('Skills market verify:', skillId);
    try {
      return verifySkillInstalled(skillId);
    } catch (err) {
      log.error('SKILLS_MARKET_VERIFY failed:', err);
      return { installed: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

// ── prepareAIMode ──

export async function prepareAIMode(cursor: CursorPosition): Promise<void> {
  try {
  log.info('Preparing AI mode at cursor:', cursor.x, cursor.y, 'display:', cursor.displayId);
  setCurrentDisplayId(cursor.displayId);
  setCurrentCursorX(cursor.x);
  setCurrentCursorY(cursor.y);
  setCurrentScreenshotBase64('');
  setCurrentSessionMessages([]); // 新的 AI 模式，清空会话历史
  setActiveAIMode(true);
  startSession(cursor.x, cursor.y); // 开始新的对话会话

  // Clear knowledge cache to get fresh software context (BUG-04 fix)
  clearKnowledgeCache();

  // 清除 UIA 全屏扫描缓存（新截图 = 新的屏幕内容）
  setCachedScreenElements(null);
  if (cachedScreenElementsTimer) {
    clearTimeout(cachedScreenElementsTimer);
    setCachedScreenElementsTimer(null);
  }

  // ── FAST RESPONSE: Open ChatApp immediately, capture screenshot in background ──
  // 用户在 ~100ms 内看到"正在聆听"，截图在后台进行

  // 先隐藏 overlay 窗口（避免截入画面和闪烁），再广播 AI 模式启动
  const overlayIds = new Set(getAllOverlayDisplayIds());
  const hiddenOverlays: Electron.BrowserWindow[] = [];
  for (const id of overlayIds) {
    const ow = getOverlayForDisplay(id);
    if (ow && !ow.isDestroyed() && ow.isVisible()) {
      hiddenOverlays.push(ow);
      ow.hide();
    }
  }
  const hiddenWindows: Electron.BrowserWindow[] = [];
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && win.isVisible()) {
      // 跳过 overlay 窗口（已单独处理）和 ChatApp 窗口（不能隐藏，否则用户看不到对话）
      if (overlayIds.has(win.id)) continue;
      const title = win.getTitle();
      if (title.includes('对话')) continue;
      hiddenWindows.push(win);
      win.hide();
      log.info('Hid window for clean screenshot:', title);
    }
  }

  // 广播 AI 模式启动（打开 ChatApp、启动 ASR），让用户立即得到反馈
  // 放在窗口隐藏之后，避免 overlay 先显示再隐藏的闪烁
  broadcastAIModeStart(cursor);

  // 等待窗口隐藏生效（Electron 的 hide() 是同步的，50ms 足够刷新帧）
  await new Promise(resolve => setTimeout(resolve, 50));

  // Capture screenshot in background — will be ready by the time LLM query comes in
  captureAroundCursor(cursor).then((result) => {
    setCurrentScreenshotBase64(result.base64);
    setCurrentGridInfo({
      cols: result.gridCols,
      rows: result.gridRows,
      cellW: result.cellW,
      cellH: result.cellH,
      cursorX: cursor.x,
      cursorY: cursor.y,
      cropOffsetX: result.cropOffsetX,
      cropOffsetY: result.cropOffsetY,
      scaleFactor: result.scaleFactor,
      imageScale: result.imageScale,
      displayX: result.displayX,
      displayY: result.displayY,
    });
    log.info('Screenshot ready (captured in background)');

    // 截图完成后恢复所有窗口（检查窗口是否已销毁）
    for (const win of hiddenWindows) {
      if (!win.isDestroyed()) {
        win.show();
        log.info('Restored window after screenshot:', win.getTitle());
      }
    }

    // 恢复其他窗口后，确保对话窗口仍在最前（但不 focus，避免压在 overlay 上面）
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.getTitle().includes('对话')) {
        win.setAlwaysOnTop(true, 'screen-saver');
        // 不调用 win.moveTop() 和 win.focus()，避免 chat 窗口压在 overlay 上面
        // overlay 的 ghost 光标需要显示在 chat 窗口之上
        log.info('Chat window set to screen-saver level (not focused, overlay stays on top)');
        break;
      }
    }

    // 截图完成后恢复 overlay 窗口（使用 setOverlayInteractive 确保状态一致）
    for (const displayId of overlayIds) {
      setOverlayInteractive(displayId, true);
    }
  }).catch((err) => {
    log.error('Screenshot capture failed:', err);
    // Restore hidden windows even on error
    for (const win of hiddenWindows) {
      try { if (!win.isDestroyed()) win.show(); } catch { /* ignore */ }
    }
    // 即使截图失败也恢复 overlay（使用 setOverlayInteractive 确保状态一致）
    for (const displayId of overlayIds) {
      try { setOverlayInteractive(displayId, true); } catch { /* ignore */ }
    }
    // 错误恢复后也确保对话窗口在最前（但不 focus，避免压在 overlay 上面）
    try {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed() && win.getTitle().includes('对话')) {
          win.setAlwaysOnTop(true, 'screen-saver');
          log.info('Chat window set to screen-saver level after error restore');
          break;
        }
      }
    } catch { /* ignore */ }
  });
  } catch (err) {
    log.error('prepareAIMode failed:', err);
    // 确保即使出错也不会崩溃，恢复 AI 模式状态
    setActiveAIMode(false);
  }
}
