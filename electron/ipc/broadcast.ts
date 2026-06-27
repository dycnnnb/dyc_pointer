import { screen } from 'electron';
import { createLogger } from '../log/logger';
import { CHANNELS } from './channels';
import type { CursorPosition, GhostCommand } from '../types';
import { setCurrentDisplayId } from './state';

const { BrowserWindow, app: electronApp } = require('electron') as typeof import('electron');

const log = createLogger('handlers');

// ── Broadcast helpers ──

export function broadcast(channel: string, data?: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      try { win.webContents.send(channel, data); } catch { /* window may be closing */ }
    }
  }
}

export function broadcastCursorPosition(): void {
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  setCurrentDisplayId(display.id);
}

export function broadcastAIModeStart(pos: CursorPosition): void {
  log.info('Broadcasting AI mode start at position:', pos.x, pos.y);
  broadcast(CHANNELS.AI_MODE_START, pos);
  // 同时打开独立对话窗口，传递光标位置
  electronApp.emit('open-chat-window', pos);
}

export function broadcastAIModeEnd(): void {
  log.info('Broadcasting AI mode end');
  broadcast(CHANNELS.AI_MODE_END);
}

export function broadcastLLMChunk(text: string): void {
  broadcast(CHANNELS.LLM_CHUNK, { text });
}

export function broadcastLLMDone(): void {
  log.info('LLM done');
  broadcast(CHANNELS.LLM_DONE);
}

export function broadcastLLMError(message: string): void {
  log.warn('LLM error:', message);
  broadcast(CHANNELS.LLM_ERROR, { message });
}

export function broadcastGhostCommand(cmd: GhostCommand): void {
  log.debug('Broadcasting ghost command:', cmd.action, cmd.grid || `(${cmd.x},${cmd.y})`);
  broadcast(CHANNELS.GHOST_COMMAND, cmd);
}

export function broadcastGhostStop(): void {
  log.info('Broadcasting ghost stop');
  broadcast(CHANNELS.GHOST_STOP);
}

export function broadcastGhostPause(message: string, step?: number): void {
  log.info('Broadcasting ghost pause:', message);
  broadcast(CHANNELS.GHOST_PAUSE, { message, step });
}

export function broadcastTTSAudio(audioBase64: string): void {
  log.info('Broadcasting TTS audio, size:', audioBase64.length);
  broadcast(CHANNELS.TTS_AUDIO, { audioBase64 });
}
