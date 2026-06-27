import { uIOhook } from 'uiohook-napi';
import { createLogger } from '../log/logger';

const log = createLogger('global-hook');

let started = false;

export function startGlobalHook(): void {
  if (started) return;
  uIOhook.start();
  started = true;
  log.info('started');
}

export function stopGlobalHook(): void {
  if (!started) return;
  uIOhook.stop();
  started = false;
  log.info('stopped');
}
