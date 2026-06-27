import { contextBridge, ipcRenderer } from 'electron';
import type { CursorPosition, GhostCommand, LLMChunk, LLMError, Settings, DycPointerAPI, ASRTranscribeRequest, ASRTranscribeResult, TTSRequest, TTSResult, DatabaseStats, HistoryEntry, CrawlAllResult, CrawlTargetInfo, PhotoEntry, AlbumScanResult, AlbumTagProgress, Notebook, Note } from './types';
import { CHANNELS } from './ipc/channels';

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// BUG-13 fix: runtime shape validators for IPC return values.
// `as` assertions provide zero runtime safety; these guards reject malformed
// payloads from the main process (e.g. after a refactor mismatch) instead of
// silently letting undefined creep into renderer state.
function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function assertSettings(v: unknown): Settings {
  if (!isObject(v)) {
    throw new Error('[preload] Invalid Settings payload: not an object');
  }
  // 对缺失的新字段填默认值（兼容旧配置文件升级）
  const defaults: Record<string, unknown> = {
    apiKey: '', apiBase: '', modelName: '', asrModelName: '', ttsModelName: '',
    assistanceMode: 'auto-click', language: 'zh-CN',
    ttsEnabled: true, volume: 80, notebookEnabled: false,
  };
  for (const [key, defVal] of Object.entries(defaults)) {
    if (!(key in v)) {
      (v as Record<string, unknown>)[key] = defVal;
    }
  }
  return v as unknown as Settings;
}

function assertASRResult(v: unknown): ASRTranscribeResult {
  if (!isObject(v) || !isString(v.text)) {
    throw new Error('[preload] Invalid ASRTranscribeResult payload');
  }
  return v as unknown as ASRTranscribeResult;
}

function assertTTSResult(v: unknown): TTSResult {
  if (!isObject(v) || !isString(v.audioBase64)) {
    throw new Error('[preload] Invalid TTSResult payload');
  }
  return v as unknown as TTSResult;
}

const api: DycPointerAPI = {
  onAIModeStart: (cb) => on<CursorPosition>(CHANNELS.AI_MODE_START, cb),
  onAIModeEnd: (cb) => on<void>(CHANNELS.AI_MODE_END, () => cb()),
  onCursorPosition: (cb) => on<CursorPosition>(CHANNELS.CURSOR_POSITION, cb),
  onLLMChunk: (cb) => on<LLMChunk>(CHANNELS.LLM_CHUNK, cb),
  onLLMDone: (cb) => on<void>(CHANNELS.LLM_DONE, () => cb()),
  onLLMError: (cb) => on<LLMError>(CHANNELS.LLM_ERROR, cb),
  onGhostCommand: (cb) => on<GhostCommand>(CHANNELS.GHOST_COMMAND, cb),
  onGhostStop: (cb) => on<void>(CHANNELS.GHOST_STOP, () => cb()),
  onGhostPause: (cb) => on<{ message: string; step?: number }>(CHANNELS.GHOST_PAUSE, cb),

  queryLLM: (prompt: string) => ipcRenderer.invoke(CHANNELS.LLM_QUERY, prompt),
  cancelAIMode: () => ipcRenderer.invoke(CHANNELS.AI_MODE_CANCEL),
  resumeGhost: () => ipcRenderer.invoke(CHANNELS.GHOST_RESUME),
  setInteractive: (interactive: boolean) => {
    ipcRenderer.send(CHANNELS.OVERLAY_SET_INTERACTIVE, interactive);
  },

  // BUG-13 fix: validate return shapes at runtime
  getSettings: async () => assertSettings(await ipcRenderer.invoke(CHANNELS.SETTINGS_GET)),
  setSettings: async (patch) => assertSettings(await ipcRenderer.invoke(CHANNELS.SETTINGS_SET, patch)),

  openSettingsWindow: () => ipcRenderer.send(CHANNELS.SETTINGS_OPEN_WINDOW),

  openSkillsWindow: () => ipcRenderer.send(CHANNELS.SKILLS_OPEN_WINDOW),

  openNotebookWindow: () => ipcRenderer.send(CHANNELS.NOTEBOOK_OPEN_WINDOW),

  setChatOpacity: (opacity: number) => ipcRenderer.send(CHANNELS.CHAT_SET_OPACITY, opacity),

  transcribeAudio: async (req: ASRTranscribeRequest) => assertASRResult(await ipcRenderer.invoke(CHANNELS.ASR_TRANSCRIBE, req)),

  synthesizeSpeech: async (req: TTSRequest) => assertTTSResult(await ipcRenderer.invoke(CHANNELS.TTS_SYNTHESIZE, req)),
  onTTSAudio: (cb: (data: { audioBase64: string }) => void) => on<{ audioBase64: string }>(CHANNELS.TTS_AUDIO, cb),

  onChatTrigger: (cb: (pos: CursorPosition) => void) => on<CursorPosition>(CHANNELS.CHAT_TRIGGER, cb),

  getDatabaseStats: () => ipcRenderer.invoke(CHANNELS.DB_STATS) as Promise<DatabaseStats>,
  pruneDatabase: () => ipcRenderer.invoke(CHANNELS.DB_PRUNE) as Promise<DatabaseStats>,
  exportDatabase: () => ipcRenderer.invoke(CHANNELS.DB_EXPORT),
  importDatabase: (mode?: 'replace' | 'merge') => ipcRenderer.invoke(CHANNELS.DB_IMPORT, mode),

  // 观察记忆
  searchObservations: (query: string, limit?: number) => ipcRenderer.invoke(CHANNELS.OBS_SEARCH, query, limit),
  getRecentObservations: (limit?: number) => ipcRenderer.invoke(CHANNELS.OBS_RECENT, limit),
  addObservation: (params: { content: string; type?: string; tags?: string[]; source?: string }) => ipcRenderer.invoke(CHANNELS.OBS_ADD, params),
  deleteObservation: (id: number) => ipcRenderer.invoke(CHANNELS.OBS_DELETE, id),
  getObservationStats: () => ipcRenderer.invoke(CHANNELS.OBS_STATS),

  // 相册
  importPhoto: () => ipcRenderer.invoke(CHANNELS.PHOTO_IMPORT),
  importPhotoDir: () => ipcRenderer.invoke(CHANNELS.PHOTO_IMPORT_DIR),
  getPhotos: (options?: any) => ipcRenderer.invoke(CHANNELS.PHOTO_GET, options),
  searchPhotos: (query: string, limit?: number) => ipcRenderer.invoke(CHANNELS.PHOTO_SEARCH, query, limit),
  analyzePhoto: (photoId: number, filePath: string) => ipcRenderer.invoke(CHANNELS.PHOTO_ANALYZE, photoId, filePath),
  batchAnalyzePhotos: () => ipcRenderer.invoke(CHANNELS.PHOTO_BATCH_ANALYZE),
  deletePhoto: (photoId: number) => ipcRenderer.invoke(CHANNELS.PHOTO_DELETE, photoId),
  deletePhotos: (photoIds: number[]) => ipcRenderer.invoke(CHANNELS.PHOTO_DELETE_BATCH, photoIds),
  togglePhotoFavorite: (photoId: number) => ipcRenderer.invoke(CHANNELS.PHOTO_FAVORITE, photoId),
  updatePhotoTags: (photoId: number, tags: string) => ipcRenderer.invoke(CHANNELS.PHOTO_UPDATE_TAGS, photoId, tags),
  movePhotoToAlbum: (photoId: number, albumId: number) => ipcRenderer.invoke(CHANNELS.PHOTO_MOVE_ALBUM, photoId, albumId),
  getPhotoStats: () => ipcRenderer.invoke(CHANNELS.PHOTO_STATS),
  createAlbum: (name: string, description?: string) => ipcRenderer.invoke(CHANNELS.ALBUM_CREATE, name, description),
  getAlbums: () => ipcRenderer.invoke(CHANNELS.ALBUM_GET),
  deleteAlbum: (albumId: number) => ipcRenderer.invoke(CHANNELS.ALBUM_DELETE, albumId),

  crawlAllSoftware: () => ipcRenderer.invoke(CHANNELS.CRAWL_ALL) as Promise<CrawlAllResult>,
  crawlCustomUrl: (params) => ipcRenderer.invoke(CHANNELS.CRAWL_CUSTOM, params),
  getCrawlTargets: () => ipcRenderer.invoke(CHANNELS.CRAWL_TARGETS) as Promise<CrawlTargetInfo[]>,

  getHistory: () => ipcRenderer.invoke(CHANNELS.HISTORY_GET) as Promise<HistoryEntry[]>,
  clearHistory: () => ipcRenderer.invoke(CHANNELS.HISTORY_CLEAR) as Promise<boolean>,

  getSkillsList: () => ipcRenderer.invoke(CHANNELS.SKILLS_LIST),
  getMcpToolsList: () => ipcRenderer.invoke(CHANNELS.MCP_TOOLS_LIST),
  testApiConnection: () => ipcRenderer.invoke(CHANNELS.API_TEST),

  // Skills 市场
  fetchAllMarketSkills: (pageCount?: number) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_FETCH_ALL, pageCount),
  getMarketCategories: () => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_CATEGORIES),
  getMarketFeatured: () => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_FEATURED),
  searchMarketSkills: (query: string) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_SEARCH, query),
  browseMarketCategory: (categoryId: string) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_BROWSE, categoryId),
  installMarketSkill: (skillId: string) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_INSTALL, skillId),
  installOnlineSkill: (skill: any) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_INSTALL_ONLINE, skill),
  uninstallMarketSkill: (skillId: string) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_UNINSTALL, skillId),
  verifySkillInstalled: (skillId: string) => ipcRenderer.invoke(CHANNELS.SKILLS_MARKET_VERIFY, skillId),

  // AI 相册
  scanPhotos: (dirPath?: string) => ipcRenderer.invoke(CHANNELS.ALBUM_SCAN, dirPath),
  getPhotoThumbnail: (filePath: string) => ipcRenderer.invoke(CHANNELS.ALBUM_GET_THUMBNAIL, filePath),
  onTagProgress: (cb: (progress: AlbumTagProgress) => void) => on<AlbumTagProgress>(CHANNELS.ALBUM_TAG_PROGRESS, cb),

  // Notebook LM
  getNotebooks: () => ipcRenderer.invoke(CHANNELS.NOTEBOOK_LIST) as Promise<Notebook[]>,
  createNotebook: (name: string, description: string) => ipcRenderer.invoke(CHANNELS.NOTEBOOK_CREATE, name, description) as Promise<Notebook>,
  updateNotebook: (id: number, name: string, description: string) => ipcRenderer.invoke(CHANNELS.NOTEBOOK_UPDATE, id, name, description) as Promise<boolean>,
  deleteNotebook: (id: number) => ipcRenderer.invoke(CHANNELS.NOTEBOOK_DELETE, id) as Promise<boolean>,
  getNotes: (notebookId: number) => ipcRenderer.invoke(CHANNELS.NOTE_LIST, notebookId) as Promise<Note[]>,
  createNote: (notebookId: number, title: string, content: string, tags: string, source: string) => ipcRenderer.invoke(CHANNELS.NOTE_CREATE, notebookId, title, content, tags, source) as Promise<Note>,
  updateNote: (id: number, title: string, content: string, tags: string) => ipcRenderer.invoke(CHANNELS.NOTE_UPDATE, id, title, content, tags) as Promise<boolean>,
  deleteNote: (id: number) => ipcRenderer.invoke(CHANNELS.NOTE_DELETE, id) as Promise<boolean>,
  searchNotes: (query: string, limit?: number) => ipcRenderer.invoke(CHANNELS.NOTE_SEARCH, query, limit) as Promise<Note[]>,
  searchAllNotes: (query: string, limit?: number) => ipcRenderer.invoke(CHANNELS.NOTE_SEARCH_ALL, query, limit) as Promise<Note[]>,
  getNotebookStats: () => ipcRenderer.invoke(CHANNELS.NOTEBOOK_STATS) as Promise<{ totalNotebooks: number; totalNotes: number; dbSizeKB: number }>,

  platform: process.platform,
};

contextBridge.exposeInMainWorld('dycPointer', api);
