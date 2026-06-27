import Store from 'electron-store';
import type { Settings } from '../types';
import { createLogger } from '../log/logger';
import { DEFAULT_API_BASE, DEFAULT_MODEL_NAME, DEFAULT_ASR_MODEL, DEFAULT_TTS_MODEL } from '../constants';

const log = createLogger('settings');

const defaults: Settings = {
  apiKey: '',
  apiBase: DEFAULT_API_BASE,
  modelName: DEFAULT_MODEL_NAME,
  asrModelName: DEFAULT_ASR_MODEL,
  ttsModelName: DEFAULT_TTS_MODEL,
  assistanceMode: 'auto-click',
  language: 'zh-CN',
  ttsEnabled: true,
  volume: 80,
  notebookEnabled: false,
};

const store = new Store<Settings>({
  name: 'config',
  defaults,
  // Windows 上 atomically 写入临时文件容易 EPERM，禁用原子写入
  atomic: false,
});

// Type validators for each settings field (BUG-06 fix: runtime type validation)
const validators: Record<keyof Settings, (v: unknown) => boolean> = {
  apiKey: (v) => typeof v === 'string',
  apiBase: (v) => typeof v === 'string' && (v === '' || /^https?:\/\/.+/.test(v)),
  modelName: (v) => typeof v === 'string',
  asrModelName: (v) => typeof v === 'string',
  ttsModelName: (v) => typeof v === 'string',
  assistanceMode: (v) => v === 'auto-click' || v === 'tutorial',
  language: (v) => typeof v === 'string',
  ttsEnabled: (v) => typeof v === 'boolean',
  volume: (v) => typeof v === 'number' && v >= 0 && v <= 100,
  notebookEnabled: (v) => typeof v === 'boolean',
};

export function getSettings(): Settings {
  return store.store;
}

export function setSettings(patch: Record<string, unknown>): Settings {
  log.info('setSettings called with keys:', Object.keys(patch));
  for (const [key, value] of Object.entries(patch)) {
    if (key in defaults) {
      const validator = validators[key as keyof Settings];
      const valid = validator && validator(value);
      if (valid) {
        try {
          store.set(key as keyof Settings, value as never);
        } catch (err) {
          log.error(`Failed to set "${key}":`, err);
        }
      } else {
        log.warn(`Invalid value for "${key}": type=${typeof value}, value=${key === 'apiKey' ? '[REDACTED]' : value}`);
      }
    } else {
      log.warn('Unknown setting key:', key);
    }
  }
  return store.store;
}
