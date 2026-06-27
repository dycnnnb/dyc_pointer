import { ipcMain, dialog } from 'electron';
import { createLogger } from '../../log/logger';
import { CHANNELS } from '../channels';
import { getSettings } from '../../store/settings';
import { getDatabaseStats, pruneOldData, addSoftwareKnowledge, exportDatabase, importDatabase } from '../../database/memory';
import { searchMemory, getRecentObservations, addObservation, deleteObservation, getObservationStats } from '../../database/memory-observations';
import { crawlAllSoftware, crawlCustomUrl, getCrawlTargets } from '../../database/crawler';
import { transcribeAudio } from '../../asr/client';
import { synthesizeSpeech } from '../../tts/client';
import type { ASRTranscribeRequest, TTSRequest } from '../../types';

const log = createLogger('handlers');

export function registerToolHandlers(): void {
  ipcMain.handle(CHANNELS.ASR_TRANSCRIBE, async (_e, request: ASRTranscribeRequest) => {
    log.info('ASR transcribe request received');
    try {
      const settings = getSettings();
      if (!settings.apiKey) {
        throw new Error('API key not configured');
      }
      return await transcribeAudio(settings, request);
    } catch (err) {
      log.error('ASR_TRANSCRIBE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.TTS_SYNTHESIZE, async (_e, request: TTSRequest) => {
    log.info('TTS synthesize request received');
    try {
      const settings = getSettings();
      if (!settings.apiKey) {
        throw new Error('API key not configured');
      }
      return await synthesizeSpeech(settings, request);
    } catch (err) {
      log.error('TTS_SYNTHESIZE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // AI 记忆数据库 IPC
  ipcMain.handle(CHANNELS.DB_STATS, () => {
    log.info('Database stats requested');
    try {
      return getDatabaseStats();
    } catch (err) {
      log.error('DB_STATS failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.DB_PRUNE, () => {
    log.info('Database prune requested');
    try {
      pruneOldData();
      return getDatabaseStats();
    } catch (err) {
      log.error('DB_PRUNE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 数据库导出
  ipcMain.handle(CHANNELS.DB_EXPORT, async () => {
    log.info('Database export requested');
    try {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: '导出数据库备份',
        defaultPath: `dyc-pointer-backup-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (canceled || !filePath) return { success: false, error: '用户取消' };
      return exportDatabase(filePath);
    } catch (err) {
      log.error('DB_EXPORT failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 数据库导入
  ipcMain.handle(CHANNELS.DB_IMPORT, async (_e, mode: 'replace' | 'merge' = 'merge') => {
    log.info('Database import requested, mode:', mode);
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: '导入数据库备份',
        filters: [{ name: 'JSON', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (canceled || filePaths.length === 0) return { success: false, error: '用户取消' };
      return importDatabase(filePaths[0], mode);
    } catch (err) {
      log.error('DB_IMPORT failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 观察记忆 IPC
  ipcMain.handle(CHANNELS.OBS_SEARCH, async (_e, query: string, limit?: number) => {
    log.info('Observation search requested, query:', query);
    try {
      return await searchMemory(query, limit);
    } catch (err) {
      log.error('OBS_SEARCH failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.OBS_RECENT, async (_e, limit?: number) => {
    log.info('Recent observations requested, limit:', limit);
    try {
      return await getRecentObservations(limit);
    } catch (err) {
      log.error('OBS_RECENT failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.OBS_ADD, async (_e, params: { content: string; type?: string; tags?: string[]; source?: string }) => {
    log.info('Observation add requested');
    try {
      return await addObservation(params.content, params.type, params.tags, params.source);
    } catch (err) {
      log.error('OBS_ADD failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.OBS_DELETE, async (_e, id: number) => {
    log.info('Observation delete requested, id:', id);
    try {
      return await deleteObservation(id);
    } catch (err) {
      log.error('OBS_DELETE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.OBS_STATS, () => {
    log.info('Observation stats requested');
    try {
      return getObservationStats();
    } catch (err) {
      log.error('OBS_STATS failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 知识爬虫 IPC
  ipcMain.handle(CHANNELS.CRAWL_ALL, async () => {
    log.info('Crawl all software requested');
    try {
      return await crawlAllSoftware();
    } catch (err) {
      log.error('CRAWL_ALL failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.CRAWL_CUSTOM, async (_e, params: { name: string; aliases: string[]; url: string; description?: string }) => {
    log.info('Custom crawl requested:', params.name, params.url);
    try {
      const result = await crawlCustomUrl(params.name, params.aliases, params.url, params.description);
      // P-12 fix: 使用 INSERT OR IGNORE 避免重复写入覆盖已有知识
      // addSoftwareKnowledge 内部已检查 builtin 保护，这里只处理非 builtin 的情况
      addSoftwareKnowledge({
        name: result.name,
        aliases: JSON.stringify(result.aliases),
        description: result.description,
        common_actions: JSON.stringify(result.commonActions),
        shortcuts: JSON.stringify(result.shortcuts),
        tips: JSON.stringify(result.tips),
        source: result.source,
      });
      return result;
    } catch (err) {
      log.error('CRAWL_CUSTOM failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.CRAWL_TARGETS, () => {
    log.info('Crawl targets requested');
    try {
      return getCrawlTargets();
    } catch (err) {
      log.error('CRAWL_TARGETS failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
