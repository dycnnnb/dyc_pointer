import { ipcMain } from 'electron';
import { createLogger } from '../../log/logger';
import { CHANNELS } from '../channels';
import { resumeGhostSequence } from '../../ghost/ghost';

const log = createLogger('handlers');

export function registerGhostHandlers(): void {
  ipcMain.handle(CHANNELS.GHOST_RESUME, () => {
    log.info('Ghost resume requested');
    try {
      resumeGhostSequence();
      return { success: true };
    } catch (err) {
      log.error('GHOST_RESUME failed:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
