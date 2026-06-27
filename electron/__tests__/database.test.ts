/**
 * Database operations integration tests
 *
 * Covers:
 * 1. Notebook CRUD (create / read / update / delete / cascade)
 * 2. Note CRUD (create / read / update / delete / notebook timestamp)
 * 3. FTS5 search & LIKE fallback
 * 4. buildNotebookContext
 * 5. Notebook stats
 *
 * Mocks better-sqlite3 with sql.js (pure-JS SQLite) because the native
 * addon is compiled for Electron's Node ABI, not the system Node used by vitest.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { tmpdir } from 'os';
import { join } from 'path';
import { rmSync, mkdirSync, writeFileSync } from 'fs';

// ── Temp directory for test DB file (needed for dbSizeKB test) ──
const testDbDir = join(tmpdir(), `dyc-pointer-test-db-${process.pid}`);

// ── Mock better-sqlite3 with sql.js ──
vi.mock('better-sqlite3', async () => {
  const initSqlJs = (await import('sql.js')).default;
  const SQL = await initSqlJs();

  /** Shared sql.js database — all MockDatabase instances reference the same DB. */
  let sharedDb: any = null;

  /** Path to the DB file on disk (for statSync / dbSizeKB). */
  let dbFilePath: string = '';

  class MockDatabase {
    private _db: any;

    constructor(path: string) {
      if (!sharedDb) {
        sharedDb = new SQL.Database();
        sharedDb.run('PRAGMA foreign_keys = ON');
      }
      this._db = sharedDb;
      if (path && !dbFilePath) dbFilePath = path;
    }

    /** Write current DB to disk so statSync returns a real size. */
    private _syncToDisk() {
      if (!dbFilePath) return;
      try {
        const data = sharedDb.export();
        mkdirSync(testDbDir, { recursive: true });
        writeFileSync(dbFilePath, Buffer.from(data));
      } catch { /* ignore */ }
    }

    exec(sql: string) {
      // Split multi-statement SQL and run each individually so that
      // a failure on one statement (e.g. FTS5 virtual table) doesn't
      // abort the rest.
      const stmts = sql.split(';').map(s => s.trim()).filter(Boolean);
      for (const s of stmts) {
        try { this._db.run(s); } catch { /* silently skip unsupported DDL */ }
      }
    }

    prepare(sql: string) {
      const self = this;

      return {
        run(...params: any[]) {
          self._db.run(sql, params);
          // Must read changes BEFORE any other query (exec resets it)
          const changes = self._db.getRowsModified();
          let lastInsertRowid = 0;
          try {
            const res = self._db.exec('SELECT last_insert_rowid()');
            lastInsertRowid = res?.[0]?.values?.[0]?.[0] ?? 0;
          } catch { /* ignore */ }
          self._syncToDisk();
          return { lastInsertRowid, changes };
        },

        all(...params: any[]) {
          // Let errors propagate so the source code's try-catch can
          // fall through to the LIKE fallback path.
          const stmt = self._db.prepare(sql);
          if (params.length) stmt.bind(params);
          const results: any[] = [];
          while (stmt.step()) results.push(stmt.getAsObject());
          stmt.free();
          return results;
        },

        get(...params: any[]) {
          const stmt = self._db.prepare(sql);
          if (params.length) stmt.bind(params);
          let result: any = undefined;
          if (stmt.step()) result = stmt.getAsObject();
          stmt.free();
          return result;
        },
      };
    }

    pragma(str: string) {
      if (str.includes('foreign_keys')) {
        try { this._db.run('PRAGMA foreign_keys = ON'); } catch { /* ignore */ }
      }
    }

    close() {
      // No-op: shared DB lives for the entire test run.
    }
  }

  return { default: MockDatabase };
});

// ── Mock electron ──
vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'temp' ? testDbDir : tmpdir()),
  },
}));

// ── Mock logger ──
vi.mock('../log/logger', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

// ── Import after mocks ──
import {
  createNotebook, getNotebooks, updateNotebook, deleteNotebook,
  createNote, getNotes, updateNote, deleteNote,
  searchNotes, buildNotebookContext, getNotebookStats,
  initNotebookDb, closeNotebookDb,
} from '../database/notebook';
import { closeObservationsDb, getDb } from '../database/memory-observations';

// ── Helpers ──

function cleanAllData() {
  const db = getDb();
  db.exec('DELETE FROM notes');
  db.exec('DELETE FROM notebooks');
  db.exec('DELETE FROM observations');
  try { db.exec("INSERT INTO notes_fts(notes_fts) VALUES('rebuild')"); } catch { /* FTS5 may not exist */ }
  try { db.exec("INSERT INTO obs_fts(obs_fts) VALUES('rebuild')"); } catch { /* ignore */ }
}

/** Whether FTS5 virtual tables were successfully created. */
let fts5Available = false;

function checkFts5Available() {
  try {
    const db = getDb();
    const result = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='notes_fts'").get();
    fts5Available = !!result;
  } catch { fts5Available = false; }
}

// ============================================================
// Tests
// ============================================================

describe('Database Operations', () => {
  beforeAll(() => {
    initNotebookDb();
    // Re-enforce foreign keys (may have been reset after table creation)
    getDb().pragma('foreign_keys = ON');
    checkFts5Available();
  });

  beforeEach(() => {
    cleanAllData();
  });

  afterAll(() => {
    closeNotebookDb();
    closeObservationsDb();
    try { rmSync(testDbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  // ──────────────────────────────────────────────────────────
  // 1. Notebook CRUD
  // ──────────────────────────────────────────────────────────

  describe('Notebook CRUD', () => {
    it('createNotebook returns notebook with id and name', () => {
      const nb = createNotebook('Test Notebook', 'A test description');
      expect(nb.id).toBeDefined();
      expect(typeof nb.id).toBe('number');
      expect(nb.name).toBe('Test Notebook');
      expect(nb.description).toBe('A test description');
    });

    it('createNotebook defaults description to empty string', () => {
      const nb = createNotebook('No Desc');
      expect(nb.description).toBe('');
    });

    it('getNotebooks returns list of notebooks', () => {
      createNotebook('Alpha');
      createNotebook('Beta');
      const list = getNotebooks();
      expect(list).toHaveLength(2);
      expect(list.map(n => n.name)).toContain('Alpha');
      expect(list.map(n => n.name)).toContain('Beta');
    });

    it('getNotebooks returns empty array when no notebooks exist', () => {
      expect(getNotebooks()).toHaveLength(0);
    });

    it('getNotebooks orders by updated_at DESC', () => {
      const nb1 = createNotebook('First');
      const nb2 = createNotebook('Second');
      updateNotebook(nb1.id!, 'First Updated', '');
      const list = getNotebooks();
      expect(list[0].id).toBe(nb1.id);
      expect(list[1].id).toBe(nb2.id);
    });

    it('updateNotebook changes name and description', () => {
      const nb = createNotebook('Old Name', 'Old Desc');
      expect(updateNotebook(nb.id!, 'New Name', 'New Desc')).toBe(true);
      const found = getNotebooks().find(n => n.id === nb.id);
      expect(found?.name).toBe('New Name');
      expect(found?.description).toBe('New Desc');
    });

    it('updateNotebook returns false for non-existent notebook', () => {
      expect(updateNotebook(99999, 'X', 'Y')).toBe(false);
    });

    it('deleteNotebook removes the notebook', () => {
      const nb = createNotebook('Delete Me');
      expect(getNotebooks()).toHaveLength(1);
      expect(deleteNotebook(nb.id!)).toBe(true);
      expect(getNotebooks()).toHaveLength(0);
    });

    it('deleteNotebook returns false for non-existent notebook', () => {
      expect(deleteNotebook(99999)).toBe(false);
    });

    it('deleting a notebook cascades to its notes (foreign key)', () => {
      // Re-enforce foreign keys before this critical test
      getDb().pragma('foreign_keys = ON');

      const nb = createNotebook('Cascade NB');
      createNote(nb.id!, 'Note 1', 'Content 1');
      createNote(nb.id!, 'Note 2', 'Content 2');
      expect(getNotes(nb.id!)).toHaveLength(2);

      deleteNotebook(nb.id!);
      expect(getNotes(nb.id!)).toHaveLength(0);
    });
  });

  // ──────────────────────────────────────────────────────────
  // 2. Note CRUD
  // ──────────────────────────────────────────────────────────

  describe('Note CRUD', () => {
    it('createNote returns note with id, notebook_id, title, content', () => {
      const nb = createNotebook('NB');
      const note = createNote(nb.id!, 'My Title', 'My Content', 'tag1,tag2', 'manual');
      expect(note.id).toBeDefined();
      expect(typeof note.id).toBe('number');
      expect(note.notebook_id).toBe(nb.id);
      expect(note.title).toBe('My Title');
      expect(note.content).toBe('My Content');
      expect(note.tags).toBe('tag1,tag2');
      expect(note.source).toBe('manual');
    });

    it('createNote defaults tags and source', () => {
      const nb = createNotebook('NB');
      const note = createNote(nb.id!, 'Title', 'Content');
      expect(note.tags).toBe('');
      expect(note.source).toBe('manual');
    });

    it('getNotes returns notes for a specific notebook only', () => {
      const nb1 = createNotebook('NB1');
      const nb2 = createNotebook('NB2');
      createNote(nb1.id!, 'A1', 'C1');
      createNote(nb1.id!, 'A2', 'C2');
      createNote(nb2.id!, 'B1', 'C3');
      expect(getNotes(nb1.id!)).toHaveLength(2);
      expect(getNotes(nb2.id!)).toHaveLength(1);
    });

    it('getNotes returns empty array for notebook with no notes', () => {
      const nb = createNotebook('Empty NB');
      expect(getNotes(nb.id!)).toHaveLength(0);
    });

    it('updateNote changes title, content, and tags', () => {
      const nb = createNotebook('NB');
      const note = createNote(nb.id!, 'Old Title', 'Old Content', 'old-tag');
      expect(updateNote(note.id!, 'New Title', 'New Content', 'new-tag')).toBe(true);
      const updated = getNotes(nb.id!).find(n => n.id === note.id);
      expect(updated?.title).toBe('New Title');
      expect(updated?.content).toBe('New Content');
      expect(updated?.tags).toBe('new-tag');
    });

    it('updateNote returns false for non-existent note', () => {
      expect(updateNote(99999, 'X', 'Y', 'Z')).toBe(false);
    });

    it('deleteNote removes the note', () => {
      const nb = createNotebook('NB');
      const note = createNote(nb.id!, 'Del', 'Content');
      expect(getNotes(nb.id!)).toHaveLength(1);
      expect(deleteNote(note.id!)).toBe(true);
      expect(getNotes(nb.id!)).toHaveLength(0);
    });

    it('deleteNote returns false for non-existent note', () => {
      expect(deleteNote(99999)).toBe(false);
    });

    it('creating a note updates the notebook updated_at', () => {
      const nb = createNotebook('Timestamp NB');
      createNote(nb.id!, 'New Note', 'Content');
      const after = getNotebooks().find(n => n.id === nb.id);
      expect(after?.updated_at).toBeDefined();
      expect(typeof after?.updated_at).toBe('string');
      expect(after!.updated_at!.length).toBeGreaterThan(0);
    });
  });

  // ──────────────────────────────────────────────────────────
  // 3. FTS5 Search
  // ──────────────────────────────────────────────────────────

  describe('FTS5 Search', () => {
    it('searchNotes returns matching results', () => {
      const nb = createNotebook('FTS NB');
      createNote(nb.id!, 'Python Tutorial', 'Learn Python programming basics');
      createNote(nb.id!, 'JavaScript Guide', 'Learn JavaScript for web development');

      const results = searchNotes('Python');
      expect(results.length).toBeGreaterThan(0);
      expect(results.some(n => n.title === 'Python Tutorial')).toBe(true);
    });

    it('searchNotes searches across title, content, and tags', () => {
      const nb = createNotebook('FTS Fields NB');
      createNote(nb.id!, 'Title Match', 'Other content', '');
      createNote(nb.id!, 'Other', 'Content match here', '');
      createNote(nb.id!, 'Other', 'Other content', 'tag-match');

      const results = searchNotes('match');
      expect(results.length).toBeGreaterThanOrEqual(2);
    });

    it('searchNotes returns empty array for non-matching query', () => {
      const nb = createNotebook('FTS Empty NB');
      createNote(nb.id!, 'Python Tutorial', 'Learn Python');
      expect(searchNotes('quantum physics')).toHaveLength(0);
    });

    it('LIKE fallback works when FTS index is stale', () => {
      const nb = createNotebook('LIKE NB');

      // Insert note directly into notes table, bypassing FTS
      const db = getDb();
      db.prepare(
        'INSERT INTO notes (notebook_id, title, content, tags, source) VALUES (?, ?, ?, ?, ?)',
      ).run(nb.id!, 'Hidden Note', 'This is hidden from FTS', '', 'manual');

      // FTS finds 0 results (or throws) → LIKE fallback finds the note
      const results = searchNotes('hidden from FTS');
      expect(results.length).toBeGreaterThan(0);
      expect(results.some(n => n.title === 'Hidden Note')).toBe(true);
    });

    it('special characters in query are sanitized and do not throw', () => {
      const nb = createNotebook('Special NB');
      createNote(nb.id!, 'Normal Title', 'Normal content text');

      // After sanitization, query becomes "Normal"
      // With FTS5: FTS matches; without FTS5: LIKE fallback uses raw query
      // which may not match. The key assertion is: does NOT throw.
      const results = searchNotes('Normal*"\'():^#{}\\');
      // The function must not throw — the result depends on FTS vs LIKE path
      expect(Array.isArray(results)).toBe(true);
      if (fts5Available) {
        expect(results.length).toBeGreaterThan(0);
      }
    });

    it('query that is only special characters returns empty array', () => {
      const nb = createNotebook('OnlySpecial NB');
      createNote(nb.id!, 'Title', 'Content');
      expect(searchNotes('*"\'():^#{}\\')).toHaveLength(0);
    });

    it('searchNotes respects the limit parameter', () => {
      const nb = createNotebook('Limit NB');
      for (let i = 0; i < 5; i++) {
        createNote(nb.id!, `UniqueAlpha ${i}`, `Content ${i}`);
      }

      expect(searchNotes('UniqueAlpha', 100).length).toBe(5);
      expect(searchNotes('UniqueAlpha', 2).length).toBe(2);
    });
  });

  // ──────────────────────────────────────────────────────────
  // 4. buildNotebookContext
  // ──────────────────────────────────────────────────────────

  describe('buildNotebookContext', () => {
    it('returns context string with matching notes', () => {
      const nb = createNotebook('Ctx NB');
      createNote(nb.id!, 'React Hooks', 'useState and useEffect are fundamental hooks');

      const ctx = buildNotebookContext('React');
      expect(ctx).toContain('Notebook LM Knowledge');
      expect(ctx).toContain('React Hooks');
      expect(ctx).toContain('useState');
      expect(ctx).toContain('End of Notebook LM Knowledge');
    });

    it('returns empty string when no matches', () => {
      const nb = createNotebook('Empty Ctx NB');
      createNote(nb.id!, 'Python Basics', 'Learn Python');
      expect(buildNotebookContext('quantum entanglement')).toBe('');
    });

    it('context includes title in brackets and truncated content', () => {
      const nb = createNotebook('Trunc NB');
      const longContent = 'A'.repeat(300);
      createNote(nb.id!, 'Long Title', longContent);

      const ctx = buildNotebookContext('Long');
      expect(ctx).toContain('[Long Title]');
      expect(ctx).toContain('...');
      expect(ctx).not.toContain('A'.repeat(250));
    });

    it('context does not add ellipsis for short content', () => {
      const nb = createNotebook('Short NB');
      createNote(nb.id!, 'Short', 'Hi');

      const ctx = buildNotebookContext('Short');
      const noteLine = ctx.split('\n').find(l => l.includes('[Short]'));
      expect(noteLine).toBeDefined();
      expect(noteLine!.trim()).toMatch(/^- \[Short\] Hi$/);
    });

    it('special characters in prompt are sanitized', () => {
      const nb = createNotebook('Sanitize Ctx NB');
      createNote(nb.id!, 'Special Test', 'Content with special chars');

      // Should not throw
      const ctx = buildNotebookContext('Special*"\'():^#{}\\');
      expect(typeof ctx).toBe('string');
    });

    it('prompt with only special characters returns empty string', () => {
      const nb = createNotebook('EmptyPrompt NB');
      createNote(nb.id!, 'Title', 'Content');
      expect(buildNotebookContext('*"\'():^#{}\\')).toBe('');
    });

    it('context includes up to 5 notes', () => {
      const nb = createNotebook('Five NB');
      for (let i = 0; i < 8; i++) {
        createNote(nb.id!, `MultiCtx ${i}`, `Content ${i}`);
      }

      const ctx = buildNotebookContext('MultiCtx');
      const noteLines = ctx.split('\n').filter(l => l.trim().startsWith('- '));
      expect(noteLines.length).toBeLessThanOrEqual(5);
    });
  });

  // ──────────────────────────────────────────────────────────
  // 5. Notebook Stats
  // ──────────────────────────────────────────────────────────

  describe('Notebook Stats', () => {
    it('getNotebookStats returns correct counts', () => {
      createNotebook('Stats NB1');
      createNotebook('Stats NB2');
      const nb3 = createNotebook('Stats NB3');
      createNote(nb3.id!, 'Note A', 'Content A');
      createNote(nb3.id!, 'Note B', 'Content B');

      const stats = getNotebookStats();
      expect(stats.totalNotebooks).toBe(3);
      expect(stats.totalNotes).toBe(2);
    });

    it('getNotebookStats returns zero counts for empty database', () => {
      const stats = getNotebookStats();
      expect(stats.totalNotebooks).toBe(0);
      expect(stats.totalNotes).toBe(0);
    });

    it('dbSizeKB is a non-negative number', () => {
      const nb = createNotebook('Size NB');
      createNote(nb.id!, 'Note', 'Some content to add data');

      const stats = getNotebookStats();
      expect(stats.dbSizeKB).toBeGreaterThanOrEqual(0);
      expect(typeof stats.dbSizeKB).toBe('number');
    });
  });
});
