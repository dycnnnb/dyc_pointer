/**
 * 相册 IPC Handler — 暴露照片管理 + AI 分析给渲染进程
 */
import { ipcMain, dialog } from 'electron';
import { createLogger } from '../../log/logger';
import { CHANNELS } from '../channels';
import {
  importPhoto, importPhotosFromDirectory, getPhotos, searchPhotos,
  deletePhoto, deletePhotos, togglePhotoFavorite, updatePhotoUserTags, movePhotoToAlbum,
  getPhotoStats, createAlbum, getAlbums, deleteAlbum, initPhotoDatabase,
} from '../../database/photo-album';
import { analyzePhoto, batchAnalyzePhotos } from '../../services/photo-analysis';

const log = createLogger('photo-handler');

export function registerPhotoHandlers(): void {
  // 初始化相册数据库
  initPhotoDatabase();

  // 导入单张照片
  ipcMain.handle(CHANNELS.PHOTO_IMPORT, async () => {
    log.info('PHOTO_IMPORT: start');
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: '选择照片',
        filters: [
          { name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'] },
        ],
        properties: ['openFile', 'multiSelections'],
      });
      if (canceled || filePaths.length === 0) return [];

      const results = filePaths.map(fp => importPhoto(fp)).filter(Boolean);
      log.info('PHOTO_IMPORT done');
      return results;
    } catch (err) {
      log.error('PHOTO_IMPORT failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 导入目录
  ipcMain.handle(CHANNELS.PHOTO_IMPORT_DIR, async () => {
    log.info('PHOTO_IMPORT_DIR: start');
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: '选择照片目录',
        properties: ['openDirectory'],
      });
      if (canceled || filePaths.length === 0) return { imported: 0, skipped: 0, errors: [] };

      const result = importPhotosFromDirectory(filePaths[0]);
      log.info('PHOTO_IMPORT_DIR done');
      return result;
    } catch (err) {
      log.error('PHOTO_IMPORT_DIR failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 获取照片列表
  ipcMain.handle(CHANNELS.PHOTO_GET, async (_e, options?: {
    albumId?: number; category?: string; favorite?: boolean;
    limit?: number; offset?: number; sortBy?: 'takenAt' | 'importedAt' | 'fileName'; sortOrder?: 'ASC' | 'DESC';
  }) => {
    log.info('PHOTO_GET:', { options });
    try {
      return getPhotos(options);
    } catch (err) {
      log.error('PHOTO_GET failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 搜索照片
  ipcMain.handle(CHANNELS.PHOTO_SEARCH, async (_e, query: string, limit?: number) => {
    log.info('PHOTO_SEARCH:', { query, limit });
    try {
      return searchPhotos(query, limit);
    } catch (err) {
      log.error('PHOTO_SEARCH failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // AI 分析单张照片
  ipcMain.handle(CHANNELS.PHOTO_ANALYZE, async (_e, photoId: number, filePath: string) => {
    log.info('PHOTO_ANALYZE:', { photoId, filePath });
    try {
      const result = analyzePhoto(photoId, filePath);
      log.info('PHOTO_ANALYZE done');
      return result;
    } catch (err) {
      log.error('PHOTO_ANALYZE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 批量 AI 分析
  ipcMain.handle(CHANNELS.PHOTO_BATCH_ANALYZE, async () => {
    log.info('PHOTO_BATCH_ANALYZE: start');
    try {
      const result = batchAnalyzePhotos();
      log.info('PHOTO_BATCH_ANALYZE done');
      return result;
    } catch (err) {
      log.error('PHOTO_BATCH_ANALYZE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 删除照片
  ipcMain.handle(CHANNELS.PHOTO_DELETE, async (_e, photoId: number) => {
    log.info('PHOTO_DELETE:', { photoId });
    try {
      const result = deletePhoto(photoId);
      log.info('PHOTO_DELETE done');
      return result;
    } catch (err) {
      log.error('PHOTO_DELETE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 批量删除照片
  ipcMain.handle(CHANNELS.PHOTO_DELETE_BATCH, async (_e, photoIds: number[]) => {
    log.info('PHOTO_DELETE_BATCH:', photoIds.length, 'photos');
    try {
      const result = deletePhotos(photoIds);
      log.info('PHOTO_DELETE_BATCH done:', result.deleted, '/', result.total, 'deleted');
      return result;
    } catch (err) {
      log.error('PHOTO_DELETE_BATCH failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 切换收藏
  ipcMain.handle(CHANNELS.PHOTO_FAVORITE, async (_e, photoId: number) => {
    log.info('PHOTO_FAVORITE:', { photoId });
    try {
      const result = togglePhotoFavorite(photoId);
      log.info('PHOTO_FAVORITE done');
      return result;
    } catch (err) {
      log.error('PHOTO_FAVORITE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 更新用户标签
  ipcMain.handle(CHANNELS.PHOTO_UPDATE_TAGS, async (_e, photoId: number, tags: string) => {
    log.info('PHOTO_UPDATE_TAGS:', { photoId, tags });
    try {
      const result = updatePhotoUserTags(photoId, tags);
      log.info('PHOTO_UPDATE_TAGS done');
      return result;
    } catch (err) {
      log.error('PHOTO_UPDATE_TAGS failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 移动到相册
  ipcMain.handle(CHANNELS.PHOTO_MOVE_ALBUM, async (_e, photoId: number, albumId: number) => {
    log.info('PHOTO_MOVE_ALBUM:', { photoId, albumId });
    try {
      const result = movePhotoToAlbum(photoId, albumId);
      log.info('PHOTO_MOVE_ALBUM done');
      return result;
    } catch (err) {
      log.error('PHOTO_MOVE_ALBUM failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 照片统计
  ipcMain.handle(CHANNELS.PHOTO_STATS, () => {
    log.info('PHOTO_STATS: start');
    try {
      return getPhotoStats();
    } catch (err) {
      log.error('PHOTO_STATS failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 创建相册
  ipcMain.handle(CHANNELS.ALBUM_CREATE, async (_e, name: string, description?: string) => {
    log.info('ALBUM_CREATE:', { name, description });
    try {
      const result = createAlbum(name, description);
      log.info('ALBUM_CREATE done');
      return result;
    } catch (err) {
      log.error('ALBUM_CREATE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 获取相册列表
  ipcMain.handle(CHANNELS.ALBUM_GET, () => {
    log.info('ALBUM_GET: start');
    try {
      return getAlbums();
    } catch (err) {
      log.error('ALBUM_GET failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // 删除相册
  ipcMain.handle(CHANNELS.ALBUM_DELETE, async (_e, albumId: number) => {
    log.info('ALBUM_DELETE:', { albumId });
    try {
      const result = deleteAlbum(albumId);
      log.info('ALBUM_DELETE done');
      return result;
    } catch (err) {
      log.error('ALBUM_DELETE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  log.info('Photo album IPC handlers registered');
}
