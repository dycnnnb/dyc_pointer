import Store from 'electron-store';
import { createLogger } from '../log/logger';
import { MAX_HISTORY_SESSIONS } from '../constants';

const log = createLogger('history');

// 每条 Q&A 记录
export type ConversationTurn = {
  id: string;
  prompt: string;
  response: string;
  timestamp: number;
};

// 一次对话会话（从 AI 模式触发到关闭，包含多轮 Q&A）
export type ConversationSession = {
  id: string;
  turns: ConversationTurn[];
  startTime: number;
  endTime: number;
  cursorX: number;
  cursorY: number;
};

type HistoryStore = {
  sessions: ConversationSession[];
};

// 延迟初始化 store，避免 EPERM 错误导致应用崩溃
let store: Store<HistoryStore> | null = null;

function getStore(): Store<HistoryStore> {
  if (!store) {
    try {
      store = new Store<HistoryStore>({
        name: 'history',
        atomic: false,
        defaults: {
          sessions: [],
        },
      });
      // 迁移旧格式：conversations → sessions
      const raw = (store as unknown as Store<Record<string, unknown>>).store;
      if (raw && 'conversations' in raw && !('sessions' in raw)) {
        log.info('Migrating old history format (conversations → sessions)');
        store.set('sessions', []);
        store.delete('conversations' as keyof HistoryStore);
      }
    } catch (err) {
      log.error('Failed to initialize history store:', err);
      // 创建一个内存 store 作为降级方案
      store = new Store<HistoryStore>({
        name: 'history-fallback',
        atomic: false,
        defaults: { sessions: [] },
      });
    }
  }
  return store;
}


// In-memory buffer — avoids repeated synchronous disk writes that cause
// EPERM errors on Windows. The store is flushed periodically.
let pendingUpdates: Map<string, ConversationSession> = new Map();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

// 当前活跃的会话 ID
let activeSessionId: string | null = null;

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      const s = getStore();
      const sessions = s.get('sessions');
      // Apply pending updates
      for (const [id, session] of pendingUpdates) {
        const idx = sessions.findIndex(si => si.id === id);
        if (idx >= 0) {
          sessions[idx] = session;
        } else {
          sessions.push(session);
        }
      }
      // Trim to max
      if (sessions.length > MAX_HISTORY_SESSIONS) {
        sessions.splice(0, sessions.length - MAX_HISTORY_SESSIONS);
      }
      s.set('sessions', sessions);
      pendingUpdates.clear();
    } catch (err) {
      log.error('Flush failed:', err);
    }
  }, 2000);
}

/** 开始新的对话会话（AI 模式触发时调用） */
export function startSession(cursorX: number, cursorY: number): string {
  activeSessionId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const session: ConversationSession = {
    id: activeSessionId,
    turns: [],
    startTime: Date.now(),
    endTime: Date.now(),
    cursorX,
    cursorY,
  };
  pendingUpdates.set(activeSessionId, session);
  scheduleFlush();
  log.info('Started session:', activeSessionId);
  return activeSessionId;
}

/** 向当前会话添加一轮 Q&A */
export function addConversation(entry: { prompt: string; response: string; cursorX: number; cursorY: number }): void {
  const turn: ConversationTurn = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    prompt: entry.prompt,
    response: entry.response,
    timestamp: Date.now(),
  };

  // 如果没有活跃会话，自动创建一个
  if (!activeSessionId) {
    startSession(entry.cursorX, entry.cursorY);
  }

  // 更新 pending 或 persisted 中的会话
  const pendingSession = pendingUpdates.get(activeSessionId!);
  if (pendingSession) {
    pendingSession.turns.push(turn);
    pendingSession.endTime = Date.now();
  } else {
    // 从 store 中找到并更新
    const sessions = getStore().get('sessions');
    const existing = sessions.find(s => s.id === activeSessionId);
    if (existing) {
      existing.turns.push(turn);
      existing.endTime = Date.now();
      pendingUpdates.set(activeSessionId!, existing);
    } else {
      // 会话不存在，创建新的
      const newSession: ConversationSession = {
        id: activeSessionId!,
        turns: [turn],
        startTime: Date.now(),
        endTime: Date.now(),
        cursorX: entry.cursorX,
        cursorY: entry.cursorY,
      };
      pendingUpdates.set(activeSessionId!, newSession);
    }
  }
  scheduleFlush();
  log.info('Added turn to session:', activeSessionId, 'total turns:', (pendingUpdates.get(activeSessionId!)?.turns.length ?? 0));
}

/** 结束当前会话（AI 模式关闭时调用） */
export function endSession(): void {
  if (!activeSessionId) return;
  log.info('Ended session:', activeSessionId);
  activeSessionId = null;
}

/** 获取最近的对话会话 */
export function getRecentConversations(count: number = 10): ConversationSession[] {
  // Merge pending with persisted
  const sessions = [...getStore().get('sessions')];
  for (const [id, pending] of pendingUpdates) {
    const idx = sessions.findIndex(s => s.id === id);
    if (idx >= 0) {
      sessions[idx] = pending;
    } else {
      sessions.push(pending);
    }
  }
  // Sort by startTime desc
  sessions.sort((a, b) => b.startTime - a.startTime);
  return sessions.slice(0, count);
}

export function clearHistory(): void {
  pendingUpdates.clear();
  activeSessionId = null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  try {
    getStore().set('sessions', []);
  } catch (err) {
    log.error('Clear history failed:', err);
  }
  log.info('History cleared');
}
