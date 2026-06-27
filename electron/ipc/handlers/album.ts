import { ipcMain, app } from 'electron';
import { existsSync } from 'node:fs';
import { createLogger } from '../../log/logger';
import { CHANNELS } from '../channels';
import { broadcast } from '../broadcast';
import { getSettings } from '../../store/settings';
import {
  importPhotosFromDirectory,
  getPhotos,
  getPhotoStats,
  type PhotoEntry,
} from '../../database/photo-album';
import { batchAnalyzePhotos } from '../../services/photo-analysis';
import { generateThumbnailBase64 } from '../../services/thumbnail';

const log = createLogger('album-handler');

export function registerAlbumHandlers(): void {
  // 扫描入库 — 使用新版 photo-album.ts 的 importPhotosFromDirectory
  ipcMain.handle(CHANNELS.ALBUM_SCAN, async (_e, dirPath?: string) => {
    log.info('Album scan requested, dirPath:', dirPath);
    try {
      const targetDir = dirPath || app.getPath('pictures');
      if (!existsSync(targetDir)) {
        log.warn('扫描目录不存在:', targetDir);
        return { added: 0, total: 0, success: false, error: `目录不存在: ${targetDir}` };
      }
      const result = importPhotosFromDirectory(targetDir);
      log.info(`扫描完成: imported=${result.imported} skipped=${result.skipped}`);

      // 检查是否有未分析的照片，有则后台启动 AI 分析
      const stats = getPhotoStats();
      const unanalyzed = stats.totalPhotos - stats.analyzedPhotos;
      if (unanalyzed > 0) {
        log.info('Found', unanalyzed, 'unanalyzed photos, starting batch analysis');
        batchAnalyzePhotos().catch(err => log.error('Batch analyze failed:', err));
      } else {
        log.info('All photos already analyzed, no need to start batch analysis');
      }

      return { added: result.imported, total: result.imported + result.skipped };
    } catch (err) {
      log.error('ALBUM_SCAN 失败:', err);
      return { added: 0, total: 0, success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 获取缩略图
  ipcMain.handle(CHANNELS.ALBUM_GET_THUMBNAIL, (_e, filePath: string) => {
    try {
      const base64 = generateThumbnailBase64(filePath);
      return { base64 };
    } catch (err) {
      log.error('ALBUM_GET_THUMBNAIL 失败:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  log.info('Album IPC handlers registered (using photo-album.ts)');
}
