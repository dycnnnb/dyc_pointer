/**
 * 相册数据库 — 个人照片管理 + AI 分析结果存储
 *
 * 核心功能：
 * 1. 照片元数据管理：路径、缩略图、EXIF、标签
 * 2. AI 分析结果：场景描述、物体检测、情感标签、智能分类
 * 3. 相册管理：创建/删除相册、照片分组
 * 4. FTS5 全文搜索：按描述、标签、场景搜索照片
 */

import Database from 'better-sqlite3';
import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { createLogger } from '../log/logger';

const log = createLogger('photo-album');

const DB_DIR = path.join(app.getPath('temp'), 'dyc-pointer-ai-db');
const DB_PATH = path.join(DB_DIR, 'photos.db');

let db: Database.Database | null = null;

// ─── 类型定义 ─────────────────────────────────────────────

export type PhotoEntry = {
  id: number;
  /** 原始文件路径 */
  filePath: string;
  /** 缩略图 base64（小图，用于快速预览） */
  thumbnail: string;
  /** 文件名 */
  fileName: string;
  /** 文件大小（字节） */
  fileSize: number;
  /** 图片宽度 */
  width: number;
  /** 图片高度 */
  height: number;
  /** 拍摄时间（EXIF 或文件修改时间） */
  takenAt: number;
  /** 导入时间 */
  importedAt: number;
  /** AI 场景描述 */
  aiDescription: string;
  /** AI 物体标签（JSON 数组） */
  aiTags: string;
  /** AI 情感标签 */
  aiMood: string;
  /** AI 场景分类（风景/人像/美食/建筑/动物/其他） */
  aiCategory: string;
  /** 用户自定义标签（逗号分隔） */
  userTags: string;
  /** 所属相册 ID（0 = 未分类） */
  albumId: number;
  /** 是否收藏 */
  favorite: number;
};

export type AlbumEntry = {
  id: number;
  name: string;
  description: string;
  coverPhotoId: number;
  createdAt: number;
  photoCount: number;
};

// ─── SQLite 查询结果行类型 ──────────────────────────────────

type CountRow = { c: number };
type CategoryRow = { aiCategory: string; c: number };

// ─── 数据库初始化 ─────────────────────────────────────────

function getDb(): Database.Database | null {
  if (db) return db;
  if (!app.isReady()) return null;
  try {
    initPhotoDatabase();
  } catch (err) {
    log.error('Failed to lazy-init photo database:', err);
    return null;
  }
  return db;
}

/** 导出 getDb 供 photo-analysis.ts 直接查询未分析照片 */
export { getDb };

export function initPhotoDatabase(): void {
  if (db) return;
  if (!app.isReady()) throw new Error('Cannot init photo DB before app is ready');

  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  createTables();
  log.info('Photo album database initialized at:', DB_PATH);
}

function createTables(): void {
  if (!db) return;

  db.exec(`
    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filePath TEXT NOT NULL UNIQUE,
      thumbnail TEXT NOT NULL DEFAULT '',
      fileName TEXT NOT NULL DEFAULT '',
      fileSize INTEGER NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      takenAt INTEGER NOT NULL DEFAULT 0,
      importedAt INTEGER NOT NULL DEFAULT 0,
      aiDescription TEXT NOT NULL DEFAULT '',
      aiTags TEXT NOT NULL DEFAULT '[]',
      aiMood TEXT NOT NULL DEFAULT '',
      aiCategory TEXT NOT NULL DEFAULT '',
      userTags TEXT NOT NULL DEFAULT '',
      albumId INTEGER NOT NULL DEFAULT 0,
      favorite INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS albums (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      coverPhotoId INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL DEFAULT 0
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS photos_fts USING fts5(
      fileName,
      aiDescription,
      aiTags,
      aiMood,
      aiCategory,
      userTags,
      content='photos',
      content_rowid='id',
      tokenize='unicode61'
    );

    CREATE INDEX IF NOT EXISTS idx_photos_album ON photos(albumId);
    CREATE INDEX IF NOT EXISTS idx_photos_taken ON photos(takenAt);
    CREATE INDEX IF NOT EXISTS idx_photos_category ON photos(aiCategory);
    CREATE INDEX IF NOT EXISTS idx_photos_favorite ON photos(favorite);
  `);

  // FTS 触发器
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS photos_ai AFTER INSERT ON photos BEGIN
      INSERT INTO photos_fts(rowid, fileName, aiDescription, aiTags, aiMood, aiCategory, userTags)
        VALUES (new.id, new.fileName, new.aiDescription, new.aiTags, new.aiMood, new.aiCategory, new.userTags);
    END;
    CREATE TRIGGER IF NOT EXISTS photos_ad AFTER DELETE ON photos BEGIN
      INSERT INTO photos_fts(photos_fts, rowid, fileName, aiDescription, aiTags, aiMood, aiCategory, userTags)
        VALUES ('delete', old.id, old.fileName, old.aiDescription, old.aiTags, old.aiMood, old.aiCategory, old.userTags);
    END;
    CREATE TRIGGER IF NOT EXISTS photos_au AFTER UPDATE ON photos BEGIN
      INSERT INTO photos_fts(photos_fts, rowid, fileName, aiDescription, aiTags, aiMood, aiCategory, userTags)
        VALUES ('delete', old.id, old.fileName, old.aiDescription, old.aiTags, old.aiMood, old.aiCategory, old.userTags);
      INSERT INTO photos_fts(rowid, fileName, aiDescription, aiTags, aiMood, aiCategory, userTags)
        VALUES (new.id, new.fileName, new.aiDescription, new.aiTags, new.aiMood, new.aiCategory, new.userTags);
    END;
  `);
}

// ─── 照片管理 ─────────────────────────────────────────────

/** 导入照片（单张） */
export function importPhoto(filePath: string): PhotoEntry | null {
  const database = getDb();
  if (!database) return null;

  if (!fs.existsSync(filePath)) {
    log.error('File not found:', filePath);
    return null;
  }

  // 检查是否已导入
  const existing = database.prepare('SELECT * FROM photos WHERE filePath = ?').get(filePath) as PhotoEntry | undefined;
  if (existing) return existing;

  const stat = fs.statSync(filePath);
  const fileName = path.basename(filePath);

  // 生成缩略图（简化版：直接读取文件为 base64）
  let thumbnail = '';
  try {
    const buffer = fs.readFileSync(filePath);
    // 限制缩略图大小，避免数据库过大
    if (buffer.length < 2 * 1024 * 1024) { // < 2MB
      thumbnail = `data:image/jpeg;base64,${buffer.toString('base64')}`;
    }
  } catch {
    log.warn('Failed to read photo for thumbnail:', filePath);
  }

  try {
    const result = database.prepare(`
      INSERT INTO photos (filePath, thumbnail, fileName, fileSize, takenAt, importedAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(filePath, thumbnail, fileName, stat.size, stat.mtimeMs, Date.now());

    return database.prepare('SELECT * FROM photos WHERE id = ?').get(result.lastInsertRowid) as PhotoEntry;
  } catch (err) {
    log.error('Failed to import photo:', err);
    return null;
  }
}

/** 批量导入目录下的照片 */
export function importPhotosFromDirectory(dirPath: string, recursive: boolean = true): { imported: number; skipped: number; errors: string[] } {
  const database = getDb();
  if (!database) return { imported: 0, skipped: 0, errors: ['数据库未初始化'] };

  const imageExts = new Set(['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.tiff', '.svg']);
  const errors: string[] = [];
  let imported = 0;
  let skipped = 0;

  function scanDir(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      errors.push(`无法读取目录: ${dir}`);
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && recursive) {
        scanDir(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (imageExts.has(ext)) {
          const result = importPhoto(fullPath);
          if (result) imported++;
          else skipped++;
        }
      }
    }
  }

  scanDir(dirPath);
  log.info('Directory import complete:', dirPath, 'imported:', imported, 'skipped:', skipped);
  return { imported, skipped, errors };
}

/** 获取所有照片（分页） */
export function getPhotos(options: {
  albumId?: number;
  category?: string;
  favorite?: boolean;
  limit?: number;
  offset?: number;
  sortBy?: 'takenAt' | 'importedAt' | 'fileName';
  sortOrder?: 'ASC' | 'DESC';
} = {}): PhotoEntry[] {
  const database = getDb();
  if (!database) return [];

  const {
    albumId, category, favorite,
    limit = 50, offset = 0,
    sortBy = 'takenAt', sortOrder = 'DESC',
  } = options;

  const conditions: string[] = [];
  const params: any[] = [];

  if (albumId !== undefined) {
    conditions.push('albumId = ?');
    params.push(albumId);
  }
  if (category) {
    conditions.push('aiCategory = ?');
    params.push(category);
  }
  if (favorite !== undefined) {
    conditions.push('favorite = ?');
    params.push(favorite ? 1 : 0);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const validSortColumns = new Set(['takenAt', 'importedAt', 'fileName']);
  const safeSortBy = validSortColumns.has(sortBy) ? sortBy : 'takenAt';
  const safeOrder = sortOrder === 'ASC' ? 'ASC' : 'DESC';

  return database.prepare(
    `SELECT * FROM photos ${where} ORDER BY ${safeSortBy} ${safeOrder} LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as PhotoEntry[];
}

/** 搜索照片（FTS5 + LIKE 回退） */
export function searchPhotos(query: string, limit: number = 20): PhotoEntry[] {
  const database = getDb();
  if (!database) return [];

  // 过滤 FTS5 特殊字符
  const safeQuery = query.replace(/[*"'():^#{}\\]/g, '').trim();
  if (!safeQuery) return [];

  try {
    return database.prepare(`
      SELECT p.* FROM photos p JOIN photos_fts f ON p.id = f.rowid
      WHERE photos_fts MATCH ?
      ORDER BY rank LIMIT ?
    `).all(safeQuery, limit) as PhotoEntry[];
  } catch {
    // FTS 回退到 LIKE
    return database.prepare(`
      SELECT * FROM photos WHERE
        fileName LIKE ? OR aiDescription LIKE ? OR userTags LIKE ? OR aiTags LIKE ?
      ORDER BY takenAt DESC LIMIT ?
    `).all(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, limit) as PhotoEntry[];
  }
}

/** 更新照片 AI 分析结果 */
export function updatePhotoAnalysis(
  photoId: number,
  analysis: {
    description?: string;
    tags?: string[];
    mood?: string;
    category?: string;
  }
): boolean {
  const database = getDb();
  if (!database) return false;

  try {
    const sets: string[] = [];
    const params: any[] = [];

    if (analysis.description !== undefined) {
      sets.push('aiDescription = ?');
      params.push(analysis.description);
    }
    if (analysis.tags !== undefined) {
      sets.push('aiTags = ?');
      params.push(JSON.stringify(analysis.tags));
    }
    if (analysis.mood !== undefined) {
      sets.push('aiMood = ?');
      params.push(analysis.mood);
    }
    if (analysis.category !== undefined) {
      sets.push('aiCategory = ?');
      params.push(analysis.category);
    }

    if (sets.length === 0) return false;

    params.push(photoId);
    database.prepare(`UPDATE photos SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return true;
  } catch (err) {
    log.error('Failed to update photo analysis:', err);
    return false;
  }
}

/** 更新用户标签 */
export function updatePhotoUserTags(photoId: number, tags: string): boolean {
  const database = getDb();
  if (!database) return false;
  try {
    database.prepare('UPDATE photos SET userTags = ? WHERE id = ?').run(tags, photoId);
    return true;
  } catch (err) {
    log.error('Failed to update user tags:', err);
    return false;
  }
}

/** 切换收藏 */
export function togglePhotoFavorite(photoId: number): boolean {
  const database = getDb();
  if (!database) return false;
  try {
    database.prepare('UPDATE photos SET favorite = CASE WHEN favorite = 1 THEN 0 ELSE 1 END WHERE id = ?').run(photoId);
    return true;
  } catch (err) {
    log.error('Failed to toggle favorite:', err);
    return false;
  }
}

/** 删除照片 */
export function deletePhoto(photoId: number): boolean {
  const database = getDb();
  if (!database) return false;
  try {
    database.prepare('DELETE FROM photos WHERE id = ?').run(photoId);
    return true;
  } catch (err) {
    log.error('Failed to delete photo:', err);
    return false;
  }
}

/** 批量删除照片 */
export function deletePhotos(ids: number[]): { deleted: number; total: number } {
  const database = getDb();
  if (!database) return { deleted: 0, total: ids.length };
  let deleted = 0;
  for (const id of ids) {
    try {
      database.prepare('DELETE FROM photos WHERE id = ?').run(id);
      deleted++;
    } catch (err) {
      log.error('Failed to delete photo id:', id, err);
    }
  }
  return { deleted, total: ids.length };
}

/** 获取照片统计 */
export function getPhotoStats(): {
  totalPhotos: number;
  analyzedPhotos: number;
  favoriteCount: number;
  byCategory: Record<string, number>;
  dbSizeKB: number;
} {
  const database = getDb();
  if (!database) return { totalPhotos: 0, analyzedPhotos: 0, favoriteCount: 0, byCategory: {}, dbSizeKB: 0 };

  const total = (database.prepare('SELECT COUNT(*) as c FROM photos').get() as CountRow).c;
  const analyzed = (database.prepare("SELECT COUNT(*) as c FROM photos WHERE aiDescription != ''").get() as CountRow).c;
  const favs = (database.prepare('SELECT COUNT(*) as c FROM photos WHERE favorite = 1').get() as CountRow).c;

  const categories: Record<string, number> = {};
  const rows = database.prepare('SELECT aiCategory, COUNT(*) as c FROM photos WHERE aiCategory != "" GROUP BY aiCategory').all() as CategoryRow[];
  for (const row of rows) {
    categories[row.aiCategory] = row.c;
  }

  let dbSizeKB = 0;
  try {
    const stat = fs.statSync(DB_PATH);
    dbSizeKB = Math.round(stat.size / 1024);
  } catch { /* ignore */ }

  return { totalPhotos: total, analyzedPhotos: analyzed, favoriteCount: favs, byCategory: categories, dbSizeKB };
}

// ─── 相册管理 ─────────────────────────────────────────────

export function createAlbum(name: string, description: string = ''): AlbumEntry | null {
  const database = getDb();
  if (!database) return null;
  try {
    const result = database.prepare('INSERT INTO albums (name, description, createdAt) VALUES (?, ?, ?)').run(name, description, Date.now());
    return database.prepare('SELECT * FROM albums WHERE id = ?').get(result.lastInsertRowid) as AlbumEntry;
  } catch (err) {
    log.error('Failed to create album:', err);
    return null;
  }
}

export function getAlbums(): AlbumEntry[] {
  const database = getDb();
  if (!database) return [];
  return database.prepare('SELECT * FROM albums ORDER BY createdAt DESC').all() as AlbumEntry[];
}

export function deleteAlbum(albumId: number, movePhotosToUncategorized: boolean = true): boolean {
  const database = getDb();
  if (!database) return false;
  try {
    if (movePhotosToUncategorized) {
      database.prepare('UPDATE photos SET albumId = 0 WHERE albumId = ?').run(albumId);
    }
    database.prepare('DELETE FROM albums WHERE id = ?').run(albumId);
    return true;
  } catch (err) {
    log.error('Failed to delete album:', err);
    return false;
  }
}

export function movePhotoToAlbum(photoId: number, albumId: number): boolean {
  const database = getDb();
  if (!database) return false;
  try {
    database.prepare('UPDATE photos SET albumId = ? WHERE id = ?').run(albumId, photoId);
    return true;
  } catch (err) {
    log.error('Failed to move photo to album:', err);
    return false;
  }
}

export function closePhotoDatabase(): void {
  if (db) {
    db.close();
    db = null;
    log.info('Photo album database closed');
  }
}
