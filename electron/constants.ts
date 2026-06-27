/**
 * 应用级常量 — 集中管理硬编码值，避免魔法数字散落各处
 */

// ── API 默认配置 ──
export const DEFAULT_API_BASE = 'https://token-plan-cn.xiaomimimo.com';
export const DEFAULT_MODEL_NAME = 'mimo-v2.5';
export const DEFAULT_ASR_MODEL = 'mimo-v2.5';
export const DEFAULT_TTS_MODEL = 'mimo-v2.5-tts';

// ── 网络超时 ──
export const API_CONNECTION_TIMEOUT_MS = 30_000;
export const API_STREAM_IDLE_TIMEOUT_MS = 15_000;
export const API_REQUEST_TIMEOUT_MS = 60_000;

// ── 截图 ──
export const MAX_SCREENSHOT_DIMENSION = 1280;
export const JPEG_QUALITY = 75;

// ── 网格系统 ──
export const GRID_COLS = 32;
export const GRID_ROWS = 24;

// ── Ghost 延迟（毫秒） ──
export const GHOST_DELAY = {
  TOOLTIP: 2000,
  MOVE: 1500,
  CLICK: 2000,
  REAL_CLICK_TUTORIAL: 2000,
  REAL_CLICK_AUTO: 1200,
  DRAG_TUTORIAL_MOVE: 1000,
  DRAG_AUTO: 1000,
  DRAG_TUTORIAL_NEXT: 1500,
  KEY_PRESS: 1000,
  WAIT_DEFAULT: 500,
  ERROR_FALLBACK: 600,
  DEFAULT: 1000,
} as const;

// ── LLM ──
export const MAX_SYSTEM_CHARS = 12000;
export const MAX_HISTORY_CONTEXT_ENTRIES = 3;
export const MAX_TTS_TEXT_LENGTH = 2000;
export const MAX_HISTORY_SESSIONS = 50;
export const MAX_MULTI_STEP_ITERATIONS = 15;
