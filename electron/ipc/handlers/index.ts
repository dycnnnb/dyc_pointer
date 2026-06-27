import { registerCoreHandlers, prepareAIMode } from './core';
import { broadcastGhostCommand, broadcastGhostStop, broadcastGhostPause, broadcastCursorPosition } from '../broadcast';
import { registerLLMHandlers } from './llm';
import { registerGhostHandlers } from './ghost';
import { registerToolHandlers } from './tools';
import { registerAlbumHandlers } from './album';
import { registerPhotoHandlers } from './photo';
import { registerNotebookHandlers } from './notebook';

export function registerIPCHandlers(): void {
  registerCoreHandlers();
  registerLLMHandlers();
  registerGhostHandlers();
  registerToolHandlers();
  registerAlbumHandlers();
  registerPhotoHandlers();
  registerNotebookHandlers();
}

export {
  prepareAIMode,
  broadcastGhostCommand,
  broadcastGhostStop,
  broadcastGhostPause,
  broadcastCursorPosition,
};
