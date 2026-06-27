/**
 * 记忆观察存储 — 基于 claude-mem 的数据模型
 *
 * 扩展 memory.ts，添加结构化观察（不只是对话记录）。
 * 支持：事实、偏好、任务、笔记
 */

import Database from 'better-sqlite3';
import { app } from 'electron';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { createLogger } from '../log/logger';

const log = createLogger('memory-obs');

let db: Database.Database | null = null;

function getDb(): Database.Database {
  if (db) return db;

  const dbDir = join(app.getPath('temp'), 'dyc-pointer-ai-db');
  mkdirSync(dbDir, { recursive: true });
  const dbPath = join(dbDir, 'observations.db');

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS observations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'note',
      tags TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_obs_type ON observations(type);
    CREATE INDEX IF NOT EXISTS idx_obs_created ON observations(created_at);
    CREATE VIRTUAL TABLE IF NOT EXISTS obs_fts USING fts5(content, tags, type, content='observations', content_rowid='id');
  `);

  log.info('Observations DB initialized at:', dbPath);
  return db;
}

/** 导出 getDb 供 notebook.ts 共享同一数据库连接 */
export { getDb };

// ============================================================
// API
// ============================================================

export type Observation = {
  id?: number;
  content: string;
  type: 'fact' | 'preference' | 'task' | 'note';
  tags?: string;
  created_at?: string;
  updated_at?: string;
};

export async function addObservation(obs: Partial<Observation>): Promise<Observation> {
  const database = getDb();
  const content = obs.content || '';
  const type = obs.type || 'note';
  const tags = obs.tags || '';

  const stmt = database.prepare(
    'INSERT INTO observations (content, type, tags) VALUES (?, ?, ?)'
  );
  const result = stmt.run(content, type, tags);

  // 同步到 FTS
  try {
    database.prepare('INSERT INTO obs_fts (rowid, content, tags, type) VALUES (?, ?, ?, ?)').run(
      result.lastInsertRowid, content, tags, type
    );
  } catch {
    // FTS 同步失败不影响主流程
  }

  return { id: Number(result.lastInsertRowid), content, type, tags } as Observation;
}

export async function searchMemory(query: string, limit: number = 5): Promise<Observation[]> {
  const database = getDb();
  try {
    // 过滤 FTS5 特殊字符，防止 MATCH 语法错误
    const safeQuery = query.replace(/[*"'():^#{}\\]/g, '').trim();
    if (!safeQuery) return [];

    // 先尝试 FTS 全文搜索
    const ftsResults = database.prepare(
      `SELECT o.* FROM observations o JOIN obs_fts f ON o.id = f.rowid
       WHERE obs_fts MATCH ? ORDER BY rank LIMIT ?`
    ).all(safeQuery, limit) as Observation[];

    if (ftsResults.length > 0) return ftsResults;
  } catch {
    // FTS 搜索失败，回退到 LIKE
  }

  // LIKE 回退
  const results = database.prepare(
    'SELECT * FROM observations WHERE content LIKE ? ORDER BY created_at DESC LIMIT ?'
  ).all(`%${query}%`, limit) as Observation[];

  return results;
}

export async function getRecentObservations(limit: number = 10): Promise<Observation[]> {
  const database = getDb();
  return database.prepare(
    'SELECT * FROM observations ORDER BY created_at DESC LIMIT ?'
  ).all(limit) as Observation[];
}

export async function deleteObservation(id: number): Promise<boolean> {
  const database = getDb();
  const result = database.prepare('DELETE FROM observations WHERE id = ?').run(id);
  try {
    database.prepare('DELETE FROM obs_fts WHERE rowid = ?').run(id);
  } catch { /* ignore */ }
  return result.changes > 0;
}

// ============================================================
// 扩展 API
// ============================================================

/**
 * 清空所有观察记录并重建 FTS 索引
 */
export async function clearAllObservations(): Promise<void> {
  const database = getDb();
  database.prepare('DELETE FROM observations').run();
  // 重建 FTS 索引以确保一致性
  try {
    database.exec('INSERT INTO obs_fts(obs_fts) VALUES(\'rebuild\')');
  } catch {
    // FTS 重建失败不影响主流程
  }
  log.info('所有观察记录已清空，FTS 索引已重建');
}

/**
 * 获取观察记录统计信息
 */
export async function getObservationStats(): Promise<{
  totalObservations: number;
  byType: Record<string, number>;
  dbSizeKB: number;
}> {
  const database = getDb();

  // 总数
  const total = database.prepare('SELECT COUNT(*) AS cnt FROM observations').get() as { cnt: number };

  // 按类型分组统计
  const typeRows = database.prepare(
    'SELECT type, COUNT(*) AS cnt FROM observations GROUP BY type'
  ).all() as { type: string; cnt: number }[];

  const byType: Record<string, number> = { fact: 0, preference: 0, task: 0, note: 0 };
  for (const row of typeRows) {
    byType[row.type] = row.cnt;
  }

  // 数据库文件大小（KB）
  let dbSizeKB = 0;
  try {
    const dbDir = join(app.getPath('temp'), 'dyc-pointer-ai-db');
    const dbPath = join(dbDir, 'observations.db');
    const { statSync } = await import('fs');
    const stat = statSync(dbPath);
    dbSizeKB = Math.round(stat.size / 1024);
  } catch {
    // 文件状态获取失败，返回 0
  }

  return {
    totalObservations: total.cnt,
    byType,
    dbSizeKB,
  };
}

/**
 * 更新已有的观察记录
 */
export async function updateObservation(
  id: number,
  content: string,
  type: 'fact' | 'preference' | 'task' | 'note',
  tags: string
): Promise<boolean> {
  const database = getDb();
  const result = database.prepare(
    `UPDATE observations SET content = ?, type = ?, tags = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(content, type, tags, id);

  // 同步更新 FTS 索引：先删后插
  if (result.changes > 0) {
    try {
      database.prepare('DELETE FROM obs_fts WHERE rowid = ?').run(id);
      database.prepare('INSERT INTO obs_fts (rowid, content, tags, type) VALUES (?, ?, ?, ?)').run(
        id, content, tags, type
      );
    } catch {
      // FTS 同步失败不影响主流程
    }
  }

  return result.changes > 0;
}

/**
 * 按类型筛选观察记录
 */
export async function searchObservationsByType(
  type: 'fact' | 'preference' | 'task' | 'note',
  limit: number = 20
): Promise<Observation[]> {
  const database = getDb();
  return database.prepare(
    'SELECT * FROM observations WHERE type = ? ORDER BY created_at DESC LIMIT ?'
  ).all(type, limit) as Observation[];
}

/**
 * 关闭观察数据库连接（应用退出时调用）
 */
export function closeObservationsDb(): void {
  if (db) {
    try {
      db.close();
      log.info('Observations DB 已关闭');
    } catch (e) {
      log.warn('关闭 Observations DB 失败:', e);
    }
    db = null;
  }
}
