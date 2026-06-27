/** 统一 IPC 错误返回类型 */
export type IpcError = { success: false; error: string };
export type IpcResult<T> = T | IpcError;

export type CursorPosition = {
  x: number;
  y: number;
  displayId: number;
  displayX: number;
  displayY: number;
};

export type Settings = {
  apiKey: string;
  apiBase: string;
  modelName: string;
  asrModelName: string;
  ttsModelName: string;
  assistanceMode: 'auto-click' | 'tutorial';
  language: string;
  /** 是否启用 TTS 语音合成 */
  ttsEnabled: boolean;
  /** 总音量 0-100 */
  volume: number;
  /** 是否启用 Notebook LM 本地知识库 */
  notebookEnabled: boolean;
};

export type ASRTranscribeRequest = {
  audioBase64: string;
  mimeType: string;
  language?: string;
};

export type ASRTranscribeResult = {
  text: string;
};

export type TTSRequest = {
  text: string;
  voice?: string;
};

export type TTSResult = {
  audioBase64: string;
};

export type GhostCommand = {
  action: 'move' | 'click' | 'realClick' | 'wait' | 'stop' | 'tooltip' | 'pause' | 'drag' | 'keyPress';
  x?: number;
  y?: number;
  endX?: number;     // for drag: end position
  endY?: number;
  grid?: string;     // Grid coordinate like "3,B" (col=row)
  endGrid?: string;  // for drag: end grid coordinate
  ms?: number;
  message?: string;  // Tooltip message to display
  button?: 'left' | 'right' | 'middle'; // mouse button (default: left)
  step?: number;     // Step number for multi-step guidance
  keys?: string;     // for keyPress: key combination like "alt+tab", "win+1"
};

export type LLMChunk = {
  text: string;
};

export type LLMError = {
  message: string;
};

export type DatabaseStats = {
  totalConversations: number;
  totalPreferences: number;
  totalKnowledge: number;
  dbSizeKB: number;
};

export type HistoryTurn = {
  id: string;
  prompt: string;
  response: string;
  timestamp: number;
};

export type HistoryEntry = {
  id: string;
  turns: HistoryTurn[];
  startTime: number;
  endTime: number;
  cursorX: number;
  cursorY: number;
};

// P-11 fix: 重命名为 CrawlAllResult，与 crawler.ts 的 CrawledSoftware 区分
export type CrawlAllResult = {
  total: number;
  crawled: number;
  curated: number;
  errors: string[];
};

export type CrawlTargetInfo = {
  name: string;
  aliases: string[];
  urlCount: number;
};

// AI 相册
export type PhotoEntry = {
  id: number;
  /** 原始文件路径 */
  filePath: string;
  /** 缩略图 base64（小图，用于快速预览） */
  thumbnail: string;
  /** 文件名 */
  fileName: string;
  /** 文件大小（字节） */
  fileSize: number;
  /** 图片宽度 */
  width: number;
  /** 图片高度 */
  height: number;
  /** 拍摄时间（EXIF 或文件修改时间） */
  takenAt: number;
  /** 导入时间 */
  importedAt: number;
  /** AI 场景描述 */
  aiDescription: string;
  /** AI 物体标签（JSON 数组） */
  aiTags: string;
  /** AI 情感标签 */
  aiMood: string;
  /** AI 场景分类（风景/人像/美食/建筑/动物/其他） */
  aiCategory: string;
  /** 用户自定义标签（逗号分隔） */
  userTags: string;
  /** 所属相册 ID（0 = 未分类） */
  albumId: number;
  /** 是否收藏 */
  favorite: number;
};

export type PhotoStats = {
  totalPhotos: number;
  analyzedPhotos: number;
  favoriteCount: number;
  byCategory: Record<string, number>;
  dbSizeKB: number;
};

export type AlbumEntry = {
  id: number;
  name: string;
  description: string;
  coverPhotoId: number;
  createdAt: number;
  photoCount: number;
};

export type AlbumScanResult = {
  added: number;
  total: number;
};

export type AlbumTagProgress = {
  current: number;
  total: number;
  photoId: number;
};

export type Notebook = {
  id?: number;
  name: string;
  description: string;
  created_at?: string;
  updated_at?: string;
};

export type Note = {
  id?: number;
  notebook_id: number;
  title: string;
  content: string;
  tags: string;
  source: string;
  created_at?: string;
  updated_at?: string;
};

export type DycPointerAPI = {
  onAIModeStart: (cb: (pos: CursorPosition) => void) => () => void;
  onAIModeEnd: (cb: () => void) => () => void;
  onCursorPosition: (cb: (pos: CursorPosition) => void) => () => void;
  onLLMChunk: (cb: (chunk: LLMChunk) => void) => () => void;
  onLLMDone: (cb: () => void) => () => void;
  onLLMError: (cb: (error: LLMError) => void) => () => void;
  onGhostCommand: (cb: (cmd: GhostCommand) => void) => () => void;
  onGhostStop: (cb: () => void) => () => void;
  onGhostPause: (cb: (data: { message: string; step?: number }) => void) => () => void;

  queryLLM: (prompt: string) => Promise<void>;
  cancelAIMode: () => Promise<void>;
  resumeGhost: () => Promise<void>;
  setInteractive: (interactive: boolean) => void;

  getSettings: () => Promise<Settings>;
  setSettings: (patch: Partial<Settings>) => Promise<Settings>;
  openSettingsWindow: () => void;
  openSkillsWindow: () => void;
  openNotebookWindow: () => void;
  setChatOpacity: (opacity: number) => void;

  transcribeAudio: (req: ASRTranscribeRequest) => Promise<ASRTranscribeResult>;
  synthesizeSpeech: (req: TTSRequest) => Promise<TTSResult>;
  onTTSAudio: (cb: (data: { audioBase64: string }) => void) => () => void;
  onChatTrigger: (cb: (pos: CursorPosition) => void) => () => void;

  getDatabaseStats: () => Promise<DatabaseStats>;
  pruneDatabase: () => Promise<DatabaseStats>;
  exportDatabase: () => Promise<{ success: boolean; error?: string; recordCount?: number }>;
  importDatabase: (mode?: 'replace' | 'merge') => Promise<{ success: boolean; error?: string; imported?: number }>;

  // 观察记忆
  searchObservations: (query: string, limit?: number) => Promise<any[]>;
  getRecentObservations: (limit?: number) => Promise<any[]>;
  addObservation: (params: { content: string; type?: string; tags?: string[]; source?: string }) => Promise<any>;
  deleteObservation: (id: number) => Promise<boolean>;
  getObservationStats: () => Promise<{ totalObservations: number; byType: Record<string, number>; dbSizeKB: number }>;

  // 相册
  importPhoto: () => Promise<PhotoEntry[]>;
  importPhotoDir: () => Promise<{ imported: number; skipped: number; errors: string[] }>;
  getPhotos: (options?: { albumId?: number; category?: string; favorite?: boolean; limit?: number; offset?: number; sortBy?: 'takenAt' | 'importedAt' | 'fileName'; sortOrder?: 'ASC' | 'DESC' }) => Promise<PhotoEntry[]>;
  searchPhotos: (query: string, limit?: number) => Promise<PhotoEntry[]>;
  analyzePhoto: (photoId: number, filePath: string) => Promise<any>;
  batchAnalyzePhotos: () => Promise<{ analyzed: number; errors: string[] }>;
  deletePhoto: (photoId: number) => Promise<boolean>;
  deletePhotos: (photoIds: number[]) => Promise<{ deleted: number; total: number }>;
  togglePhotoFavorite: (photoId: number) => Promise<boolean>;
  updatePhotoTags: (photoId: number, tags: string) => Promise<boolean>;
  movePhotoToAlbum: (photoId: number, albumId: number) => Promise<boolean>;
  getPhotoStats: () => Promise<PhotoStats>;
  createAlbum: (name: string, description?: string) => Promise<AlbumEntry | null>;
  getAlbums: () => Promise<AlbumEntry[]>;
  deleteAlbum: (albumId: number) => Promise<boolean>;

  crawlAllSoftware: () => Promise<CrawlAllResult>;
  crawlCustomUrl: (params: { name: string; aliases: string[]; url: string; description?: string }) => Promise<any>;
  getCrawlTargets: () => Promise<CrawlTargetInfo[]>;

  getHistory: () => Promise<HistoryEntry[]>;
  clearHistory: () => Promise<boolean>;

  getSkillsList: () => Promise<Array<{
    id: string;
    name: string;
    category: string;
    processNames: string[];
    actionCount: number;
    actions: Array<{ name: string; description: string; shortcut?: string }>;
  }>>;
  getMcpToolsList: () => Promise<Array<{
    name: string;
    description: string;
    category: string;
    parameters: Array<{ name: string; type: string; description: string; required?: boolean }>;
  }>>;
  testApiConnection: () => Promise<{ success: boolean; message?: string; error?: string }>;

  // Skills 市场
  fetchAllMarketSkills: (pageCount?: number) => Promise<Array<{
    id: string; name: string; description: string; category: string;
    repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
  }>>;
  getMarketCategories: () => Promise<Array<{
    id: string; name: string; count: string;
    subcategories: Array<{ id: string; name: string; path: string }>;
  }>>;
  getMarketFeatured: () => Promise<Array<{
    id: string; name: string; description: string; category: string;
    repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
  }>>;
  searchMarketSkills: (query: string) => Promise<Array<{
    id: string; name: string; description: string; category: string;
    repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
  }>>;
  browseMarketCategory: (categoryId: string) => Promise<Array<{
    id: string; name: string; description: string; category: string;
    repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
  }>>;
  installMarketSkill: (skillId: string) => Promise<{ success: boolean; error?: string }>;
  installOnlineSkill: (skill: {
    id: string; name: string; description: string; category: string;
    repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
  }) => Promise<{ success: boolean; error?: string }>;
  uninstallMarketSkill: (skillId: string) => Promise<{ success: boolean; error?: string }>;
  verifySkillInstalled: (skillId: string) => Promise<{
    installed: boolean;
    inIndex: boolean;
    inRegistry: boolean;
    inDatabase: boolean;
    error?: string;
    detail?: { name: string; actions: number; installedAt: number };
  }>;

  // AI 相册
  scanPhotos: (dirPath?: string) => Promise<AlbumScanResult>;
  getPhotoThumbnail: (filePath: string) => Promise<{ base64: string }>;
  onTagProgress: (cb: (progress: AlbumTagProgress) => void) => () => void;

  // Notebook LM
  getNotebooks: () => Promise<Notebook[]>;
  createNotebook: (name: string, description: string) => Promise<Notebook>;
  updateNotebook: (id: number, name: string, description: string) => Promise<boolean>;
  deleteNotebook: (id: number) => Promise<boolean>;
  getNotes: (notebookId: number) => Promise<Note[]>;
  createNote: (notebookId: number, title: string, content: string, tags: string, source: string) => Promise<Note>;
  updateNote: (id: number, title: string, content: string, tags: string) => Promise<boolean>;
  deleteNote: (id: number) => Promise<boolean>;
  searchNotes: (query: string, limit?: number) => Promise<Note[]>;
  searchAllNotes: (query: string, limit?: number) => Promise<Note[]>;
  getNotebookStats: () => Promise<{ totalNotebooks: number; totalNotes: number; dbSizeKB: number }>;

  platform: string;
};

declare global {
  interface Window {
    dycPointer: DycPointerAPI;
  }
}
