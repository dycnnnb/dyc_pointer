import { ipcMain } from 'electron';
import { CHANNELS } from '../channels';
import { createLogger } from '../../log/logger';
import {
  getNotebooks, createNotebook, updateNotebook, deleteNotebook,
  getNotes, createNote, updateNote, deleteNote,
  searchNotes, searchAllNotes, getNotebookStats,
} from '../../database/notebook';

const log = createLogger('notebook-handler');

export function registerNotebookHandlers(): void {
  ipcMain.handle(CHANNELS.NOTEBOOK_LIST, async () => {
    log.info('NOTEBOOK_LIST');
    try {
      return await getNotebooks();
    } catch (err) {
      log.error('NOTEBOOK_LIST failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTEBOOK_CREATE, async (_e, name: string, description: string) => {
    log.info('NOTEBOOK_CREATE:', { name, description });
    try {
      const result = await createNotebook(name, description);
      log.info('NOTEBOOK_CREATE done');
      return result;
    } catch (err) {
      log.error('NOTEBOOK_CREATE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTEBOOK_UPDATE, async (_e, id: number, name: string, description: string) => {
    log.info('NOTEBOOK_UPDATE:', { id, name, description });
    try {
      const result = await updateNotebook(id, name, description);
      log.info('NOTEBOOK_UPDATE done');
      return result;
    } catch (err) {
      log.error('NOTEBOOK_UPDATE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTEBOOK_DELETE, async (_e, id: number) => {
    log.info('NOTEBOOK_DELETE:', { id });
    try {
      const result = await deleteNotebook(id);
      log.info('NOTEBOOK_DELETE done');
      return result;
    } catch (err) {
      log.error('NOTEBOOK_DELETE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTE_LIST, async (_e, notebookId: number) => {
    log.info('NOTE_LIST:', { notebookId });
    try {
      return await getNotes(notebookId);
    } catch (err) {
      log.error('NOTE_LIST failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTE_CREATE, async (_e, notebookId: number, title: string, content: string, tags: string, source: string) => {
    log.info('NOTE_CREATE:', { notebookId, title, tags, source });
    try {
      const result = await createNote(notebookId, title, content, tags, source);
      log.info('NOTE_CREATE done');
      return result;
    } catch (err) {
      log.error('NOTE_CREATE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTE_UPDATE, async (_e, id: number, title: string, content: string, tags: string) => {
    log.info('NOTE_UPDATE:', { id, title, tags });
    try {
      const result = await updateNote(id, title, content, tags);
      log.info('NOTE_UPDATE done');
      return result;
    } catch (err) {
      log.error('NOTE_UPDATE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTE_DELETE, async (_e, id: number) => {
    log.info('NOTE_DELETE:', { id });
    try {
      const result = await deleteNote(id);
      log.info('NOTE_DELETE done');
      return result;
    } catch (err) {
      log.error('NOTE_DELETE failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTE_SEARCH, async (_e, query: string, limit?: number) => {
    log.info('NOTE_SEARCH:', { query, limit });
    try {
      return await searchNotes(query, limit);
    } catch (err) {
      log.error('NOTE_SEARCH failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTE_SEARCH_ALL, async (_e, query: string, limit?: number) => {
    log.info('NOTE_SEARCH_ALL:', { query, limit });
    try {
      return await searchAllNotes(query, limit);
    } catch (err) {
      log.error('NOTE_SEARCH_ALL failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(CHANNELS.NOTEBOOK_STATS, async () => {
    log.info('NOTEBOOK_STATS');
    try {
      return await getNotebookStats();
    } catch (err) {
      log.error('NOTEBOOK_STATS failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  log.info('Notebook LM handlers registered');
}
