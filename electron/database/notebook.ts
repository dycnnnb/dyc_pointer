/**
 * Notebook LM — 本地知识库
 *
 * 支持创建知识库集合（notebooks）和知识条目（notes），
 * 通过 FTS5 全文搜索实现 AI 驱动的知识检索。
 *
 * 直接接入现有 observations.db，不新建数据库。
 */

import Database from 'better-sqlite3';
import { app } from 'electron';
import { join } from 'path';
import { statSync } from 'fs';
import { createLogger } from '../log/logger';
import { getDb } from './memory-observations';

const log = createLogger('notebook');

/** 标记 notebook 表是否已初始化 */
let notebookTablesReady = false;

/**
 * 确保 notebooks/notes/notes_fts 表存在（在共享的 observations.db 中）
 */
function ensureNotebookTables(): Database.Database {
  const database = getDb();
  if (notebookTablesReady) return database;

  database.exec(`
    CREATE TABLE IF NOT EXISTS notebooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notebook_id INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      tags TEXT DEFAULT '',
      source TEXT DEFAULT 'manual',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_notes_notebook ON notes(notebook_id);
    CREATE INDEX IF NOT EXISTS idx_notes_created ON notes(created_at);

    CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
      title, content, tags,
      content='notes', content_rowid='id'
    );
  `);

  database.pragma('foreign_keys = ON');
  notebookTablesReady = true;
  log.info('Notebook tables initialized in shared observations.db');
  return database;
}

// ============================================================
// Types
// ============================================================

export type Notebook = {
  id?: number;
  name: string;
  description: string;
  created_at?: string;
  updated_at?: string;
};

export type Note = {
  id?: number;
  notebook_id: number;
  title: string;
  content: string;
  tags: string;
  source: string; // 'manual' | 'import' | 'ai-generated'
  created_at?: string;
  updated_at?: string;
};

// ============================================================
// Database lifecycle
// ============================================================

export function initNotebookDb(): void {
  ensureNotebookTables();
}

/**
 * 关闭 Notebook DB — 共享连接由 closeObservationsDb() 统一管理，
 * 此处仅重置内部标记。
 */
export function closeNotebookDb(): void {
  notebookTablesReady = false;
  log.info('Notebook tables flag reset (shared DB closed by closeObservationsDb)');
}

// ============================================================
// Notebook CRUD
// ============================================================

export function createNotebook(name: string, description: string = ''): Notebook {
  const database = ensureNotebookTables();
  const result = database.prepare(
    "INSERT INTO notebooks (name, description) VALUES (?, ?)"
  ).run(name, description);
  log.info('Created notebook:', result.lastInsertRowid, name);
  return {
    id: Number(result.lastInsertRowid),
    name,
    description,
  } as Notebook;
}

export function getNotebooks(): Notebook[] {
  const database = ensureNotebookTables();
  const list = database.prepare(
    'SELECT * FROM notebooks ORDER BY updated_at DESC'
  ).all() as Notebook[];
  log.info('Get notebooks:', list.length);
  return list;
}

export function updateNotebook(id: number, name: string, description: string): boolean {
  const database = ensureNotebookTables();
  const result = database.prepare(
    `UPDATE notebooks SET name = ?, description = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(name, description, id);
  log.info('Update notebook:', id, 'changed:', result.changes);
  return result.changes > 0;
}

export function deleteNotebook(id: number): boolean {
  const database = ensureNotebookTables();
  // 显式删除关联的 notes 和 FTS 索引（双重保障：foreign key cascade + 手动删除）
  try {
    const notes = database.prepare('SELECT id FROM notes WHERE notebook_id = ?').all(id) as { id: number }[];
    for (const note of notes) {
      try { database.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(note.id); } catch { /* ignore */ }
    }
    database.prepare('DELETE FROM notes WHERE notebook_id = ?').run(id);
  } catch { /* ignore — foreign key cascade may handle this */ }
  const result = database.prepare('DELETE FROM notebooks WHERE id = ?').run(id);
  log.info('Delete notebook:', id, 'changed:', result.changes);
  return result.changes > 0;
}

// ============================================================
// Note CRUD
// ============================================================

export function createNote(notebookId: number, title: string, content: string, tags: string = '', source: string = 'manual'): Note {
  const database = ensureNotebookTables();
  const result = database.prepare(
    'INSERT INTO notes (notebook_id, title, content, tags, source) VALUES (?, ?, ?, ?, ?)'
  ).run(notebookId, title, content, tags, source);

  const noteId = Number(result.lastInsertRowid);
  log.info('Created note:', noteId, 'notebook:', notebookId, 'title:', title.substring(0, 30));

  // 同步到 FTS
  try {
    database.prepare('INSERT INTO notes_fts (rowid, title, content, tags) VALUES (?, ?, ?, ?)').run(
      noteId, title, content, tags
    );
  } catch (err) {
    log.warn('FTS sync failed for note:', noteId, err);
  }

  // 更新 notebook 的 updated_at
  try {
    database.prepare("UPDATE notebooks SET updated_at = datetime('now', 'localtime') WHERE id = ?").run(notebookId);
  } catch { /* ignore */ }

  return {
    id: noteId,
    notebook_id: notebookId,
    title,
    content,
    tags,
    source,
  } as Note;
}

export function getNotes(notebookId: number): Note[] {
  const database = ensureNotebookTables();
  const list = database.prepare(
    'SELECT * FROM notes WHERE notebook_id = ? ORDER BY created_at DESC'
  ).all(notebookId) as Note[];
  log.info('Get notes for notebook:', notebookId, 'count:', list.length);
  return list;
}

export function updateNote(id: number, title: string, content: string, tags: string): boolean {
  const database = ensureNotebookTables();
  const result = database.prepare(
    `UPDATE notes SET title = ?, content = ?, tags = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(title, content, tags, id);

  // 同步更新 FTS 索引：先删后插
  if (result.changes > 0) {
    log.info('Update note:', id, 'title:', title.substring(0, 30));
    try {
      database.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(id);
      database.prepare('INSERT INTO notes_fts (rowid, title, content, tags) VALUES (?, ?, ?, ?)').run(
        id, title, content, tags
      );
    } catch (err) {
      log.warn('FTS sync failed for note update:', id, err);
    }
  } else {
    log.warn('Update note: no changes for id:', id);
  }

  return result.changes > 0;
}

export function deleteNote(id: number): boolean {
  const database = ensureNotebookTables();
  const result = database.prepare('DELETE FROM notes WHERE id = ?').run(id);
  log.info('Delete note:', id, 'changed:', result.changes);
  try {
    database.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(id);
  } catch { /* ignore */ }
  return result.changes > 0;
}

// ============================================================
// Search
// ============================================================

export function searchNotes(query: string, limit: number = 10): Note[] {
  const database = ensureNotebookTables();
  try {
    const safeQuery = query.replace(/[*"'():^#{}\\]/g, '').trim();
    if (!safeQuery) return [];

    const ftsResults = database.prepare(
      `SELECT n.* FROM notes n JOIN notes_fts f ON n.id = f.rowid
       WHERE notes_fts MATCH ? ORDER BY rank LIMIT ?`
    ).all(safeQuery, limit) as Note[];

    if (ftsResults.length > 0) {
      log.info('Search notes (FTS):', query, '→', ftsResults.length, 'results');
      return ftsResults;
    }
  } catch {
    // FTS 搜索失败，回退到 LIKE
  }

  // LIKE 回退
  const results = database.prepare(
    "SELECT * FROM notes WHERE title LIKE ? OR content LIKE ? OR tags LIKE ? ORDER BY created_at DESC LIMIT ?"
  ).all(`%${query}%`, `%${query}%`, `%${query}%`, limit) as Note[];
  log.info('Search notes (LIKE fallback):', query, '→', results.length, 'results');
  return results;
}

export function searchAllNotes(query: string, limit: number = 10): Note[] {
  return searchNotes(query, limit);
}

// ============================================================
// Stats & Context
// ============================================================

export function getNotebookStats(): { totalNotebooks: number; totalNotes: number; dbSizeKB: number } {
  const database = ensureNotebookTables();

  const nbTotal = database.prepare('SELECT COUNT(*) AS cnt FROM notebooks').get() as { cnt: number };
  const noteTotal = database.prepare('SELECT COUNT(*) AS cnt FROM notes').get() as { cnt: number };

  let dbSizeKB = 0;
  try {
    const dbDir = join(app.getPath('temp'), 'dyc-pointer-ai-db');
    const dbPath = join(dbDir, 'observations.db');
    const stat = statSync(dbPath);
    dbSizeKB = Math.round(stat.size / 1024);
  } catch {
    // 文件状态获取失败，返回 0
  }

  return {
    totalNotebooks: nbTotal.cnt,
    totalNotes: noteTotal.cnt,
    dbSizeKB,
  };
}

export function buildNotebookContext(prompt: string): string {
  const database = ensureNotebookTables();
  try {
    const safeQuery = prompt.replace(/[*"'():^#{}\\]/g, '').trim();
    if (!safeQuery) return '';

    let notes: Note[] = [];
    try {
      notes = database.prepare(
        `SELECT n.* FROM notes n JOIN notes_fts f ON n.id = f.rowid
         WHERE notes_fts MATCH ? ORDER BY rank LIMIT 5`
      ).all(safeQuery) as Note[];
    } catch {
      // FTS 失败，回退到 LIKE
      notes = database.prepare(
        "SELECT * FROM notes WHERE title LIKE ? OR content LIKE ? OR tags LIKE ? ORDER BY created_at DESC LIMIT 5"
      ).all(`%${prompt}%`, `%${prompt}%`, `%${prompt}%`) as Note[];
    }

    if (notes.length === 0) return '';

    log.info('Notebook context: found', notes.length, 'relevant notes for prompt:', prompt.substring(0, 50));
    let context = '\n\n--- Notebook LM Knowledge ---\n';
    for (const note of notes) {
      const title = note.title ? `[${note.title}] ` : '';
      context += `- ${title}${note.content.substring(0, 200)}${note.content.length > 200 ? '...' : ''}\n`;
    }
    context += '--- End of Notebook LM Knowledge ---\n';
    return context;
  } catch (err) {
    log.warn('buildNotebookContext failed:', err);
    return '';
  }
}
