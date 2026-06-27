/**
 * 结构化日志模块
 *
 * 统一管理所有模块的日志输出，支持：
 * - 分级日志 (debug/info/warn/error)
 * - 模块标签 ([main], [ghost], [uia], ...)
 * - 时间戳 + 运行时长
 * - 日志级别过滤 (LOG_LEVEL 环境变量)
 * - 文件日志 (可选，写入 userData/logs/)
 */
import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

// 从环境变量读取日志级别，默认 info
const currentLevel: LogLevel = (() => {
  const env = process.env.LOG_LEVEL?.toLowerCase();
  if (env && env in LEVEL_PRIORITY) return env as LogLevel;
  return 'info';
})();

const startTime = Date.now();

// 文件日志 — 写入 userData/logs/
let logStream: fs.WriteStream | null = null;
let logDir: string = '';

function ensureLogStream(): void {
  if (logStream) return;
  try {
    // 使用 temp 目录避免 userData 目录的文件锁问题
    const tempDir = app.getPath('temp');
    logDir = path.join(tempDir, 'dyc-pointer-logs');
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    const dateStr = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const logFile = path.join(logDir, `dyc-pointer-${dateStr}.log`);
    logStream = fs.createWriteStream(logFile, { flags: 'a' });
    // 处理 write stream 的错误，避免 uncaughtException
    logStream.on('error', (err) => {
      console.error('[log] Write stream error:', err.message);
      logStream = null;
    });
    // 保留最近 7 天的日志
    cleanOldLogs(logDir, 7);
  } catch (err) {
    // 日志初始化失败不应阻塞应用
    console.error('[log] Failed to initialize log stream:', err);
  }
}

function cleanOldLogs(dir: string, keepDays: number): void {
  try {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.log')).sort();
    const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
    for (const file of files) {
      const stat = fs.statSync(path.join(dir, file));
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(path.join(dir, file));
      }
    }
  } catch { /* ignore */ }
}

function elapsed(): string {
  const ms = Date.now() - startTime;
  const s = (ms / 1000).toFixed(1);
  return `${s.padStart(8)}s`;
}

function formatMsg(level: LogLevel, tag: string, ...args: unknown[]): string {
  const ts = new Date().toISOString().substring(11, 23); // HH:mm:ss.SSS
  const prefix = `${ts} ${elapsed()} [${level.toUpperCase().padEnd(5)}] [${tag}]`;
  const msg = args.map(a => {
    if (typeof a === 'string') return a;
    try { return JSON.stringify(a); } catch { return String(a); }
  }).join(' ');
  return `${prefix} ${msg}`;
}

export function createLogger(tag: string) {
  const log = (level: LogLevel, ...args: unknown[]) => {
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[currentLevel]) return;

    const formatted = formatMsg(level, tag, ...args);

    // 控制台输出
    switch (level) {
      case 'debug': console.debug(formatted); break;
      case 'info': console.log(formatted); break;
      case 'warn': console.warn(formatted); break;
      case 'error': console.error(formatted); break;
    }

    // 文件输出
    if (logStream) {
      logStream.write(formatted + '\n');
    }
  };

  return {
    debug: (...args: unknown[]) => log('debug', ...args),
    info: (...args: unknown[]) => log('info', ...args),
    warn: (...args: unknown[]) => log('warn', ...args),
    error: (...args: unknown[]) => log('error', ...args),
  };
}

// 初始化文件日志 — 在 app.ready 后调用
export function initFileLogging(): void {
  ensureLogStream();
  const logger = createLogger('log');
  logger.info('File logging initialized, level:', currentLevel, 'dir:', logDir);
}

// 获取日志目录路径
export function getLogDir(): string {
  return logDir;
}
