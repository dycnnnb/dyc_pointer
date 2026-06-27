/**
 * 本地 AI 数据库 — 提升对话质量的语义记忆系统
 *
 * 核心功能：
 * 1. 对话记忆：自动保存对话摘要 + BM25 关键词索引，语义召回相关历史
 * 2. 用户偏好：记录用户常用软件、操作习惯、语言偏好
 * 3. 知识扩展：可动态添加软件知识，比硬编码 knowledge.ts 更灵活
 *
 * 技术选型：
 * - better-sqlite3：纯本地 SQLite，零外部依赖，同步 API 高性能
 * - BM25 全文检索：无需向量模型，纯关键词匹配 + TF-IDF 排序
 * - 中文分词：简单 n-gram + 空格分词，覆盖中英文
 */

import Database from 'better-sqlite3';
import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { createLogger } from '../log/logger';

const log = createLogger('database');

// ─── 数据库路径 ───────────────────────────────────────────
// 使用 temp 目录避免 userData 目录的 SQLITE_CANTOPEN 问题
// （Electron sandbox 限制 userData 目录的文件写入）
const DB_DIR = path.join(app.getPath('temp'), 'dyc-pointer-ai-db');
const DB_PATH = path.join(DB_DIR, 'memory.db');

let db: Database.Database | null = null;

// ─── 类型定义 ─────────────────────────────────────────────
export type ConversationMemory = {
  id: number;
  timestamp: number;
  prompt: string;
  response: string;
  summary: string;
  software: string;
  keywords: string;
  category: string;
};

export type UserPreference = {
  id: number;
  key: string;
  value: string;
  confidence: number;
  updated_at: number;
};

export type SoftwareKnowledgeEntry = {
  id: number;
  name: string;
  aliases: string;
  description: string;
  common_actions: string;
  shortcuts: string;
  tips: string;
  source: 'builtin' | 'user' | 'learned' | 'crawled' | 'curated';
};

// ─── SQLite 查询结果行类型 ──────────────────────────────────

type CountRow = { c: number };
type PreferenceRow = { value: string; confidence: number };
type KnowledgeRow = { source: string };
type ConversationRow = {
  id: number;
  timestamp: number;
  prompt: string;
  response: string;
  summary: string;
  software: string;
  keywords: string;
  category: string;
  bm25_score?: number;
};

// ─── 内置知识数据（纯对象，避免 JSON.stringify 内联解析问题） ──
type RawKnowledge = {
  name: string;
  aliases: string[];
  description: string;
  commonActions: string[];
  shortcuts: Record<string, string>;
  tips: string[];
};

const BUILTIN_KNOWLEDGE: RawKnowledge[] = [
  {
    name: '3ds Max',
    aliases: ['3dmax', '3dsmax', '3ds max', 'autodesk 3ds max'],
    description: 'Professional 3D modeling, animation, and rendering software by Autodesk',
    commonActions: [
      'Create primitive objects (box, sphere, cylinder)',
      'Modify objects using modifier stack',
      'Apply materials and textures',
      'Set up lighting',
      'Render scenes',
      'Animate objects using keyframes',
      'Use viewport navigation (orbit, pan, zoom)',
    ],
    shortcuts: {
      W: 'Move tool', E: 'Rotate tool', R: 'Scale tool',
      F: 'Front viewport', T: 'Top viewport', L: 'Left viewport',
      P: 'Perspective viewport', Z: 'Zoom Extents All',
      'Alt+W': 'Maximize viewport', M: 'Material Editor',
      F10: 'Render Setup', F9: 'Render Last',
      'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
      G: 'Hide/Show Grid', 'Shift+Drag': 'Clone object',
      'Alt+X': 'See-through mode',
    },
    tips: [
      'Right-click in viewport for quad menu with common tools',
      'Command Panel on right side has Create, Modify, Hierarchy, Motion, Display, Utilities tabs',
      'Modifier Stack shows all applied modifiers - click to edit previous ones',
      'Viewport labels (Top, Front, etc.) can be right-clicked for viewport options',
      'Hold Alt and middle-mouse-button to orbit viewport',
      'Hold middle-mouse-button to pan viewport',
      'Scroll wheel to zoom viewport',
    ],
  },
  {
    name: 'Photoshop',
    aliases: ['ps', 'adobe photoshop'],
    description: 'Image editing and manipulation software by Adobe',
    commonActions: [
      'Open/create images',
      'Use selection tools (marquee, lasso, magic wand)',
      'Apply filters and effects',
      'Work with layers',
      'Adjust colors and tones',
      'Retouch photos',
      'Add text',
    ],
    shortcuts: {
      V: 'Move tool', M: 'Marquee tool', L: 'Lasso tool',
      W: 'Magic Wand', C: 'Crop tool', B: 'Brush tool',
      E: 'Eraser', T: 'Type tool', 'Ctrl+T': 'Free Transform',
      'Ctrl+J': 'Layer via Copy', 'Ctrl+Shift+N': 'New Layer',
      'Ctrl+Z': 'Undo', 'Space+Drag': 'Pan view',
      'Ctrl+0': 'Fit on Screen',
    },
    tips: [
      'Layers panel on bottom-right controls layer visibility and order',
      'Tool options bar at top changes based on selected tool',
      'Double-click layer to open Layer Style dialog',
      'Hold Shift while using brush for straight lines',
    ],
  },
  {
    name: 'AutoCAD',
    aliases: ['autocad', 'auto cad', 'auto-cad'],
    description: '2D/3D CAD design software by Autodesk',
    commonActions: [
      'Draw lines, circles, rectangles',
      'Add dimensions',
      'Create blocks',
      'Apply hatches',
      'Use layers',
      'Print/plot drawings',
    ],
    shortcuts: {
      L: 'Line', C: 'Circle', REC: 'Rectangle',
      M: 'Move', CO: 'Copy', MI: 'Mirror',
      RO: 'Rotate', SC: 'Scale', TR: 'Trim',
      EX: 'Extend', DI: 'Distance', DT: 'Text',
      H: 'Hatch', 'Ctrl+Z': 'Undo',
    },
    tips: [
      'Command line at bottom accepts typed commands',
      'Right-click for context menu',
      'Mouse wheel to zoom, hold wheel to pan',
      'Type command aliases (L for LINE, C for CIRCLE) for faster workflow',
    ],
  },
  {
    name: 'Blender',
    aliases: ['blender 3d'],
    description: 'Free open-source 3D creation suite',
    commonActions: [
      'Model with mesh editing',
      'Sculpt organic shapes',
      'Animate with keyframes',
      'Render with Cycles or Eevee',
      'Composite render passes',
      'Video sequence editing',
    ],
    shortcuts: {
      Tab: 'Toggle Edit Mode', G: 'Grab/Move', R: 'Rotate',
      S: 'Scale', X: 'Delete', 'Shift+A': 'Add menu',
      'Ctrl+Z': 'Undo', 'Numpad 0': 'Camera view',
      'Numpad 1': 'Front view', 'Numpad 3': 'Right view',
      'Numpad 7': 'Top view', 'Numpad 5': 'Perspective/Ortho toggle',
      Space: 'Play animation',
    },
    tips: [
      'Right-click to select objects (default)',
      'Left-click for tools and operators',
      'Properties panel on right has object data, materials, modifiers',
      'Timeline at bottom for animation keyframes',
    ],
  },
  {
    name: 'VSCode',
    aliases: ['vs code', 'visual studio code', 'vscode'],
    description: 'Lightweight code editor by Microsoft',
    commonActions: [
      'Open file/folder',
      'Search across files',
      'Run and debug code',
      'Install extensions',
      'Use integrated terminal',
      'Git version control',
    ],
    shortcuts: {
      'Ctrl+P': 'Quick Open file', 'Ctrl+Shift+P': 'Command Palette',
      'Ctrl+F': 'Find', 'Ctrl+H': 'Find and Replace',
      'Ctrl+Shift+F': 'Search in Files', 'Ctrl+Backtick': 'Toggle Terminal',
      F5: 'Start Debugging', 'Ctrl+B': 'Toggle Sidebar',
      'Ctrl+D': 'Select Next Occurrence', 'Alt+Up': 'Move Line Up',
      'Ctrl+Slash': 'Toggle Comment', 'Ctrl+Space': 'IntelliSense',
    },
    tips: [
      'Command Palette (Ctrl+Shift+P) can do almost anything',
      'Extensions panel on left sidebar for installing add-ons',
      'Integrated terminal at bottom (Ctrl+Backtick)',
      'Split editor by dragging tabs',
    ],
  },
  {
    name: 'Excel',
    aliases: ['microsoft excel', 'excel'],
    description: 'Spreadsheet application by Microsoft',
    commonActions: [
      'Enter and format data',
      'Create formulas and functions',
      'Build charts and graphs',
      'Sort and filter data',
      'Use pivot tables',
      'Conditional formatting',
    ],
    shortcuts: {
      'Ctrl+C': 'Copy', 'Ctrl+V': 'Paste', 'Ctrl+Z': 'Undo',
      'Ctrl+S': 'Save', 'Ctrl+Home': 'Go to A1',
      'Ctrl+End': 'Go to last cell', 'Ctrl+Arrow': 'Jump to edge',
      'Alt+Equal': 'AutoSum', 'Ctrl+1': 'Format Cells',
      F2: 'Edit cell', 'Ctrl+Semicolon': 'Insert date',
    },
    tips: [
      'Formula bar shows the content of the active cell',
      'Right-click column/row headers for insert/delete options',
      'Drag fill handle (bottom-right of cell) to auto-fill',
      'Freeze panes under View tab to keep headers visible',
    ],
  },
  {
    name: 'Word',
    aliases: ['microsoft word', 'word'],
    description: 'Word processor by Microsoft',
    commonActions: [
      'Create and format documents',
      'Insert images and tables',
      'Apply styles and themes',
      'Track changes and comments',
      'Mail merge',
      'Export to PDF',
    ],
    shortcuts: {
      'Ctrl+B': 'Bold', 'Ctrl+I': 'Italic', 'Ctrl+U': 'Underline',
      'Ctrl+S': 'Save', 'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
      'Ctrl+Home': 'Go to start', 'Ctrl+End': 'Go to end',
      'Ctrl+Enter': 'Page break', 'Ctrl+K': 'Insert hyperlink',
    },
    tips: [
      'Styles panel on Home tab for consistent formatting',
      'Insert tab for tables, images, and special elements',
      'Review tab for spell check and track changes',
      'Double-click to select a word, triple-click for paragraph',
    ],
  },
  {
    name: 'Chrome',
    aliases: ['google chrome', 'chrome'],
    description: 'Web browser by Google',
    commonActions: [
      'Navigate to URLs',
      'Manage bookmarks',
      'Use DevTools for debugging',
      'Manage extensions',
      'Clear browsing data',
      'Incognito mode',
    ],
    shortcuts: {
      'Ctrl+T': 'New tab', 'Ctrl+W': 'Close tab',
      'Ctrl+Shift+T': 'Reopen closed tab', 'Ctrl+L': 'Focus address bar',
      'Ctrl+D': 'Bookmark page', 'Ctrl+Shift+N': 'Incognito window',
      F12: 'DevTools', 'Ctrl+Plus': 'Zoom in',
      'Ctrl+Minus': 'Zoom out', 'Ctrl+0': 'Reset zoom',
    },
    tips: [
      'Address bar (Ctrl+L) can search or navigate',
      'Right-click page for context menu with useful options',
      'Ctrl+Shift+T reopens accidentally closed tabs',
      'F12 opens developer tools for web debugging',
    ],
  },
  {
    name: 'PowerPoint',
    aliases: ['ppt', 'powerpoint', 'microsoft powerpoint'],
    description: 'Presentation software by Microsoft',
    commonActions: [
      'Create and design slides',
      'Add text, images, and shapes',
      'Apply transitions and animations',
      'Insert charts and tables',
      'Use slide master for consistent design',
      'Present slideshow',
    ],
    shortcuts: {
      'Ctrl+N': 'New presentation', 'Ctrl+S': 'Save',
      'Ctrl+M': 'New slide', 'Ctrl+D': 'Duplicate slide',
      'F5': 'Start slideshow', 'Shift+F5': 'Start from current slide',
      'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
      'Ctrl+G': 'Group objects', 'Ctrl+Shift+G': 'Ungroup',
      'Ctrl+K': 'Insert hyperlink', 'Delete': 'Delete selected',
    },
    tips: [
      'Slide Master (View > Slide Master) for consistent design across all slides',
      'Use Selection Pane (Home > Select > Selection Pane) to manage overlapping objects',
      'Align objects: select multiple, then Format > Align',
      'Presenter View shows notes on your screen while audience sees slides',
    ],
  },
  {
    name: 'Outlook',
    aliases: ['outlook', 'microsoft outlook'],
    description: 'Email and calendar client by Microsoft',
    commonActions: [
      'Send and receive emails',
      'Manage calendar appointments',
      'Schedule meetings',
      'Organize tasks and notes',
      'Set email rules and filters',
    ],
    shortcuts: {
      'Ctrl+N': 'New email', 'Ctrl+R': 'Reply',
      'Ctrl+Shift+R': 'Reply All', 'Ctrl+F': 'Forward',
      'Ctrl+Enter': 'Send email', 'Ctrl+Shift+M': 'New meeting',
      'Ctrl+1': 'Mail view', 'Ctrl+2': 'Calendar view',
      'Ctrl+3': 'Contacts view', 'Delete': 'Delete email',
    },
    tips: [
      'Quick Steps (Home tab) automate multi-step email actions',
      'Rules (File > Manage Rules) auto-organize incoming emails',
      'Ctrl+Click to select multiple emails for bulk actions',
      'Drag email to Calendar to create appointment from email',
    ],
  },
  {
    name: 'Teams',
    aliases: ['microsoft teams', 'teams'],
    description: 'Collaboration and video conferencing by Microsoft',
    commonActions: [
      'Start or join meetings',
      'Send chat messages',
      'Share screen in meetings',
      'Manage channels and teams',
      'Share files',
    ],
    shortcuts: {
      'Ctrl+Shift+M': 'Toggle mute', 'Ctrl+Shift+O': 'Toggle camera',
      'Ctrl+Shift+E': 'Share screen', 'Ctrl+Shift+K': 'Start meeting',
      'Ctrl+N': 'New chat', 'Ctrl+Shift+N': 'New team',
      'Ctrl+F': 'Search', 'Ctrl+Equal': 'Zoom in',
    },
    tips: [
      'Use /commands in search bar for quick actions (e.g., /dnd, /available)',
      'Pin important channels for quick access',
      'Background effects (More actions > Apply background effects) for video calls',
      'Ctrl+Shift+M to quickly mute/unmute during calls',
    ],
  },
  {
    name: 'Figma',
    aliases: ['figma', 'figma design'],
    description: 'Collaborative interface design tool',
    commonActions: [
      'Create frames and components',
      'Design UI layouts',
      'Create prototypes with interactions',
      'Collaborate in real-time',
      'Export assets',
    ],
    shortcuts: {
      'F': 'Frame tool', 'R': 'Rectangle', 'T': 'Text tool',
      'V': 'Move tool', 'P': 'Pen tool', 'Ctrl+D': 'Duplicate',
      'Ctrl+G': 'Group', 'Ctrl+Shift+G': 'Ungroup',
      'Ctrl+Alt+K': 'Create component', 'Ctrl+Shift+H': 'Show/hide',
      'Ctrl+/': 'Quick actions search',
    },
    tips: [
      'Auto Layout (Shift+A) for responsive designs',
      'Components panel on left for reusable elements',
      'Right panel shows design properties for selected element',
      'Ctrl+/ opens command palette for any action',
    ],
  },
  {
    name: 'IntelliJ IDEA',
    aliases: ['intellij', 'idea', 'jetbrains'],
    description: 'Java IDE by JetBrains',
    commonActions: [
      'Write and refactor Java code',
      'Run and debug applications',
      'Manage Maven/Gradle projects',
      'Use version control',
      'Navigate codebase',
    ],
    shortcuts: {
      'Ctrl+Shift+A': 'Find Action', 'Ctrl+N': 'Find Class',
      'Ctrl+Shift+N': 'Find File', 'Ctrl+Shift+F': 'Search Everywhere',
      'Alt+Enter': 'Show intention actions', 'Ctrl+Space': 'Code completion',
      'Ctrl+B': 'Go to declaration', 'Ctrl+Alt+L': 'Reformat code',
      'Shift+F10': 'Run', 'Shift+F9': 'Debug',
    },
    tips: [
      'Double Shift for Search Everywhere',
      'Alt+Enter shows quick fixes and suggestions',
      'Ctrl+Shift+A to find any IDE action by name',
      'Postfix completion: type "sout" + Tab for System.out.println()',
    ],
  },
  {
    name: 'PyCharm',
    aliases: ['pycharm', 'jetbrains pycharm'],
    description: 'Python IDE by JetBrains',
    commonActions: [
      'Write and refactor Python code',
      'Run and debug Python scripts',
      'Manage virtual environments',
      'Use Jupyter notebooks',
      'Version control integration',
    ],
    shortcuts: {
      'Ctrl+Shift+A': 'Find Action', 'Ctrl+Shift+N': 'Find File',
      'Alt+Enter': 'Show intention actions', 'Ctrl+Space': 'Code completion',
      'Ctrl+B': 'Go to declaration', 'Ctrl+Alt+L': 'Reformat code',
      'Shift+F10': 'Run', 'Shift+F9': 'Debug',
      'Ctrl+Alt+S': 'Settings', 'Ctrl+Slash': 'Toggle comment',
    },
    tips: [
      'Alt+Enter shows quick fixes and import suggestions',
      'Ctrl+Shift+A to find any IDE action by name',
      'Configure Python interpreter in Settings > Project > Interpreter',
      'Use .env file support for environment variables',
    ],
  },
  {
    name: 'Slack',
    aliases: ['slack', 'slack app'],
    description: 'Team communication platform',
    commonActions: [
      'Send messages in channels',
      'Start threads',
      'Share files',
      'Search messages',
      'Set status and notifications',
    ],
    shortcuts: {
      'Ctrl+N': 'New message', 'Ctrl+K': 'Quick switcher',
      'Ctrl+F': 'Search', 'Ctrl+Shift+T': 'Open thread',
      'Ctrl+Shift+M': 'Toggle mute', 'Ctrl+Shift+U': 'Mark unread',
      'Ctrl+\\': 'Toggle sidebar', 'Alt+Up': 'Previous channel',
      'Alt+Down': 'Next channel',
    },
    tips: [
      'Ctrl+K to quickly jump to any channel or DM',
      'Use /remind to set personal reminders',
      'Star important channels for quick access',
      'Thread replies keep channels organized',
    ],
  },
  {
    name: 'Discord',
    aliases: ['discord', 'discord app'],
    description: 'Voice, video, and text communication platform',
    commonActions: [
      'Join voice channels',
      'Send messages',
      'Share screen',
      'Manage servers and channels',
      'Use bots and integrations',
    ],
    shortcuts: {
      'Ctrl+K': 'Quick switcher', 'Ctrl+F': 'Search',
      'Ctrl+Shift+M': 'Toggle mute', 'Ctrl+Shift+D': 'Deafen',
      'Ctrl+Shift+I': 'Open inbox', 'Ctrl+E': 'Open emoji picker',
      'Ctrl+/': 'Keyboard shortcuts', 'Alt+Up': 'Previous channel',
    },
    tips: [
      'Ctrl+K to quickly jump to any server or channel',
      'Ctrl+/ to see all keyboard shortcuts',
      'Server settings for roles, permissions, and moderation',
      'Use threads for organized discussions in busy channels',
    ],
  },
  {
    name: 'Notion',
    aliases: ['notion', 'notion app'],
    description: 'All-in-one workspace for notes, docs, and collaboration',
    commonActions: [
      'Create pages and databases',
      'Write and format notes',
      'Manage tasks with databases',
      'Collaborate with team',
      'Use templates',
    ],
    shortcuts: {
      'Ctrl+N': 'New page', 'Ctrl+P': 'Quick find',
      'Ctrl+Shift+P': 'New page in current page', 'Ctrl+/': 'Command palette',
      'Ctrl+B': 'Bold', 'Ctrl+I': 'Italic',
      'Ctrl+Shift+H': 'Highlight', 'Ctrl+Shift+8': 'Toggle todo',
      'Ctrl+Alt+8': 'Code block',
    },
    tips: [
      'Ctrl+/ opens command palette for any action',
      'Use /slash commands to insert blocks quickly',
      'Databases with views (table, board, calendar, timeline)',
      'Templates button at top of empty pages for quick setup',
    ],
  },
  {
    name: 'Terminal',
    aliases: ['terminal', 'windows terminal', 'powershell', 'cmd', 'command prompt'],
    description: 'Command-line terminal for system operations',
    commonActions: [
      'Execute commands',
      'Navigate file system',
      'Run scripts',
      'Manage processes',
      'Install packages',
    ],
    shortcuts: {
      'Ctrl+Shift+T': 'New tab', 'Ctrl+Shift+W': 'Close tab',
      'Ctrl+Shift+C': 'Copy', 'Ctrl+Shift+V': 'Paste',
      'Ctrl+Shift+F': 'Search', 'Alt+Enter': 'Toggle fullscreen',
      'Tab': 'Auto-complete', 'Up': 'Previous command',
      'Ctrl+C': 'Cancel command', 'Ctrl+L': 'Clear screen',
    },
    tips: [
      'Tab key auto-completes file and directory names',
      'Up/Down arrows navigate command history',
      'Ctrl+C cancels running command',
      'Pipe (|) chains commands together',
    ],
  },
  {
    name: 'Finder',
    aliases: ['finder', 'mac finder'],
    description: 'File manager on macOS',
    commonActions: [
      'Browse files and folders',
      'Search for files',
      'Move and copy files',
      'Preview files with Quick Look',
      'Manage tags',
    ],
    shortcuts: {
      'Cmd+N': 'New Finder window', 'Cmd+Shift+N': 'New folder',
      'Cmd+C': 'Copy', 'Cmd+V': 'Paste', 'Cmd+X': 'Cut',
      'Cmd+Delete': 'Move to trash', 'Cmd+F': 'Search',
      'Space': 'Quick Look preview', 'Cmd+I': 'Get Info',
      'Cmd+Up': 'Go to parent folder', 'Cmd+Shift+G': 'Go to folder',
    },
    tips: [
      'Space bar for Quick Look preview of any file',
      'Cmd+Shift+G to go to a specific path',
      'Column view (Cmd+3) for navigating deep folder structures',
      'Tags (right-click > Tags) for organizing files across folders',
    ],
  },
];

// ─── 初始化 ───────────────────────────────────────────────
// 懒加载：确保数据库已初始化，未初始化则自动初始化
// 内部函数仍用 if (!db) return 模式 — 这是安全的，因为：
// 1. initDatabase() 在首次 DB 操作前会被调用
// 2. 如果 app 未 ready，initDatabase 会抛异常，getDb 返回 null
function getDb(): Database.Database | null {
  if (db) return db;
  if (!app.isReady()) return null;
  try {
    initDatabase();
  } catch (err) {
    log.warn('Failed to lazy-init database:', err);
    return null;
  }
  return db;
}

export function initDatabase(): void {
  if (db) return;

  // BUG-06 fix: 确保 app 已 ready 再调用 getPath
  if (!app.isReady()) {
    throw new Error('Cannot initialize database before app is ready');
  }

  log.info('Initializing database, DB_DIR:', DB_DIR, 'DB_PATH:', DB_PATH);

  if (!fs.existsSync(DB_DIR)) {
    log.info('Creating database directory:', DB_DIR);
    try {
      fs.mkdirSync(DB_DIR, { recursive: true });
      log.info('Database directory created');
    } catch (mkdirErr) {
      log.error('Failed to create database directory:', mkdirErr);
      throw mkdirErr;
    }
  }

  try {
    db = new Database(DB_PATH);
  } catch (dbErr) {
    log.error('Failed to open database at:', DB_PATH, 'error:', dbErr);
    throw dbErr;
  }
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');

  createTables();

  // 延迟执行数据清理和 FTS rebuild — 不阻塞启动
  // 使用 setImmediate 让当前调用栈先完成，再在后台清理
  setImmediate(() => {
    try {
      pruneOldData();
      log.info('Background data pruning complete');
    } catch (err) {
      log.warn('Background pruning failed (non-critical):', err);
    }
  });

  log.info('AI database initialized at:', DB_PATH);
}

function createTables(): void {
  if (!db) throw new Error('Database not initialized');

  db.exec(`
    CREATE TABLE IF NOT EXISTS conversation_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      response TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      software TEXT NOT NULL DEFAULT '',
      keywords TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '其他'
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS conversation_fts USING fts5(
      prompt,
      summary,
      keywords,
      content='conversation_memory',
      content_rowid='id',
      tokenize='unicode61'
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      value TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.5,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS software_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      aliases TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL DEFAULT '',
      common_actions TEXT NOT NULL DEFAULT '[]',
      shortcuts TEXT NOT NULL DEFAULT '{}',
      tips TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'builtin'
    );

    CREATE INDEX IF NOT EXISTS idx_conv_timestamp ON conversation_memory(timestamp);
    CREATE INDEX IF NOT EXISTS idx_conv_software ON conversation_memory(software);
    CREATE INDEX IF NOT EXISTS idx_conv_category ON conversation_memory(category);
    CREATE INDEX IF NOT EXISTS idx_pref_key ON user_preferences(key);
  `);

  // FTS 触发器
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS conv_ai AFTER INSERT ON conversation_memory BEGIN
      INSERT INTO conversation_fts(rowid, prompt, summary, keywords)
        VALUES (new.id, new.prompt, new.summary, new.keywords);
    END;
    CREATE TRIGGER IF NOT EXISTS conv_ad AFTER DELETE ON conversation_memory BEGIN
      INSERT INTO conversation_fts(conversation_fts, rowid, prompt, summary, keywords)
        VALUES ('delete', old.id, old.prompt, old.summary, old.keywords);
    END;
    CREATE TRIGGER IF NOT EXISTS conv_au AFTER UPDATE ON conversation_memory BEGIN
      INSERT INTO conversation_fts(conversation_fts, rowid, prompt, summary, keywords)
        VALUES ('delete', old.id, old.prompt, old.summary, old.keywords);
      INSERT INTO conversation_fts(rowid, prompt, summary, keywords)
        VALUES (new.id, new.prompt, new.summary, new.keywords);
    END;
  `);

  migrateBuiltinKnowledge();
}

// ─── 内置知识迁移 ─────────────────────────────────────────
function migrateBuiltinKnowledge(): void {
  if (!db) return;

  const count = (db.prepare('SELECT COUNT(*) as c FROM software_knowledge WHERE source = ?').get('builtin') as CountRow).c;
  if (count > 0) return;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO software_knowledge (name, aliases, description, common_actions, shortcuts, tips, source)
    VALUES (@name, @aliases, @description, @common_actions, @shortcuts, @tips, 'builtin')
  `);

  const begin = db.prepare('BEGIN');
  const commit = db.prepare('COMMIT');
  begin.run();
  try {
    for (const k of BUILTIN_KNOWLEDGE) {
      insert.run({
        name: k.name,
        aliases: JSON.stringify(k.aliases),
        description: k.description,
        common_actions: JSON.stringify(k.commonActions),
        shortcuts: JSON.stringify(k.shortcuts),
        tips: JSON.stringify(k.tips),
      });
    }
    commit.run();
  } catch {
    try { db.prepare('ROLLBACK').run(); } catch { /* ignore */ }
  }
  log.info('Migrated', BUILTIN_KNOWLEDGE.length, 'builtin knowledge entries');
}

// ─── 对话记忆 ─────────────────────────────────────────────

export function saveConversationMemory(params: {
  prompt: string;
  response: string;
  software?: string;
}): void {
  if (!db) return;

  const { prompt, response, software = '' } = params;
  const summary = response.substring(0, 200).replace(/\n/g, ' ').trim();
  const keywords = extractKeywords(prompt + ' ' + summary);
  const category = classifyConversation(prompt);

  try {
    db.prepare(`
      INSERT INTO conversation_memory (timestamp, prompt, response, summary, software, keywords, category)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(Date.now(), prompt, response, summary, software, keywords, category);
    log.info('Saved conversation memory, category:', category, 'software:', software);
  } catch (err) {
    log.error('Failed to save conversation memory:', err);
  }

  // P-10 fix: 偏好学习延迟执行，避免在 saveConversationMemory 内同步阻塞
  setImmediate(() => {
    learnFromConversation(prompt, software);
  });
}

export function recallRelevantConversations(
  query: string,
  options: {
    limit?: number;
    software?: string;
    category?: string;
    minScore?: number;
  } = {}
): ConversationMemory[] {
  if (!db) return [];

  const { limit = 5, software, category } = options;
  const queryKeywords = extractKeywords(query);
  if (!queryKeywords.trim()) return [];

  // P-02 fix: 过滤 FTS5 特殊字符，防止 MATCH 语法错误
  // FTS5 特殊字符: * " ' ( ) : ^ # { }
  const safeKeywords = queryKeywords
    .replace(/[*"'():^#{}\\]/g, '')
    .replace(/,/g, ' OR ');

  if (!safeKeywords.trim()) return [];

  try {
    let sql = `
      SELECT cm.*, fts.rank as bm25_score
      FROM conversation_fts fts
      JOIN conversation_memory cm ON cm.id = fts.rowid
      WHERE conversation_fts MATCH ?
    `;
    const params: any[] = [safeKeywords];

    if (software) {
      sql += ' AND cm.software = ?';
      params.push(software);
    }
    if (category) {
      sql += ' AND cm.category = ?';
      params.push(category);
    }

    sql += `
      ORDER BY (fts.rank * CASE
        WHEN cm.timestamp > ? THEN 1.0
        WHEN cm.timestamp > ? THEN 0.7
        ELSE 0.4
      END) DESC
      LIMIT ?
    `;
    const now = Date.now();
    params.push(now - 7 * 86400000, now - 30 * 86400000, limit);

    const rows = db.prepare(sql).all(...params) as ConversationRow[];
    return rows.map(row => ({
      id: row.id,
      timestamp: row.timestamp,
      prompt: row.prompt,
      response: row.response,
      summary: row.summary,
      software: row.software,
      keywords: row.keywords,
      category: row.category,
    }));
  } catch (err) {
    log.debug('FTS search failed, falling back to LIKE search:', err);
    return fallbackSearch(query, software, limit);
  }
}

function fallbackSearch(query: string, software?: string, limit = 5): ConversationMemory[] {
  if (!db) return [];

  const words = query.split(/\s+/).filter(w => w.length > 1).slice(0, 5);
  if (words.length === 0) return [];

  const conditions = words.map(() => '(prompt LIKE ? OR summary LIKE ?)').join(' OR ');
  const params: any[] = [];
  for (const w of words) {
    params.push(`%${w}%`, `%${w}%`);
  }

  let sql = `SELECT * FROM conversation_memory WHERE (${conditions})`;
  if (software) {
    sql += ' AND software = ?';
    params.push(software);
  }
  sql += ' ORDER BY timestamp DESC LIMIT ?';
  params.push(limit);

  return db.prepare(sql).all(...params) as ConversationMemory[];
}

// ─── 用户偏好 ─────────────────────────────────────────────

export function getUserPreference(key: string): string | null {
  if (!db) return null;
  const row = db.prepare('SELECT value FROM user_preferences WHERE key = ?').get(key) as PreferenceRow | undefined;
  return row?.value ?? null;
}

export function getAllPreferences(): UserPreference[] {
  if (!db) return [];
  return db.prepare('SELECT * FROM user_preferences ORDER BY confidence DESC').all() as UserPreference[];
}

export function setUserPreference(key: string, value: string, confidenceDelta = 0.1): void {
  if (!db) return;

  const existing = db.prepare('SELECT confidence FROM user_preferences WHERE key = ?').get(key) as PreferenceRow | undefined;
  if (existing) {
    const newConfidence = Math.min(1.0, existing.confidence + confidenceDelta);
    db.prepare('UPDATE user_preferences SET value = ?, confidence = ?, updated_at = ? WHERE key = ?')
      .run(value, newConfidence, Date.now(), key);
  } else {
    db.prepare('INSERT INTO user_preferences (key, value, confidence, updated_at) VALUES (?, ?, ?, ?)')
      .run(key, value, Math.min(1.0, confidenceDelta * 3), Date.now());
  }
}

function learnFromConversation(prompt: string, software: string): void {
  if (software) {
    const current = getUserPreference('frequent_software') ?? '';
    const softwares = current ? current.split(',') : [];
    if (!softwares.includes(software)) {
      softwares.push(software);
      if (softwares.length > 10) softwares.shift();
      setUserPreference('frequent_software', softwares.join(','), 0.05);
    } else {
      setUserPreference('frequent_software', current, 0.02);
    }
  }

  const hasChinese = /[\u4e00-\u9fff]/.test(prompt);
  const hasEnglish = /[a-zA-Z]{3,}/.test(prompt);
  if (hasChinese && !hasEnglish) {
    setUserPreference('language', 'chinese', 0.05);
  } else if (hasEnglish && !hasChinese) {
    setUserPreference('language', 'english', 0.05);
  }

  if (/帮我|教我|怎么|如何|怎样/.test(prompt)) {
    setUserPreference('interaction_style', 'tutorial', 0.03);
  } else if (/点击|打开|运行|执行/.test(prompt)) {
    setUserPreference('interaction_style', 'auto_click', 0.03);
  }
}

export function buildPreferenceContext(): string {
  if (!db) return '';

  const prefs = getAllPreferences();
  if (prefs.length === 0) return '';

  const parts: string[] = ['\n\n--- User Profile (learned from interactions) ---'];

  for (const pref of prefs) {
    if (pref.confidence < 0.2) continue;
    switch (pref.key) {
      case 'frequent_software':
        parts.push(`Frequently used software: ${pref.value}`);
        break;
      case 'language':
        parts.push(`Preferred language: ${pref.value}`);
        break;
      case 'interaction_style':
        parts.push(`Preferred interaction: ${pref.value}`);
        break;
      default:
        parts.push(`${pref.key}: ${pref.value}`);
    }
  }

  parts.push('--- End of User Profile ---\n');
  return parts.join('\n');
}

// ─── 软件知识库（扩展版） ─────────────────────────────────

export function findSoftwareKnowledgeDB(softwareName: string): SoftwareKnowledgeEntry | null {
  if (!db) return null;

  const lower = softwareName.toLowerCase();

  const exact = db.prepare('SELECT * FROM software_knowledge WHERE LOWER(name) = ?').get(lower) as SoftwareKnowledgeEntry | undefined;
  if (exact) return exact;

  const all = db.prepare('SELECT * FROM software_knowledge').all() as SoftwareKnowledgeEntry[];
  for (const entry of all) {
    try {
      const aliases: string[] = JSON.parse(entry.aliases);
      if (aliases.some(a => lower.includes(a.toLowerCase()) || a.toLowerCase().includes(lower))) {
        return entry;
      }
    } catch { /* skip */ }
  }

  return null;
}

export function addSoftwareKnowledge(entry: Omit<SoftwareKnowledgeEntry, 'id'>): void {
  if (!db) return;

  // P-03 fix: 不覆盖已有 builtin 知识
  const existing = db.prepare('SELECT source FROM software_knowledge WHERE name = ?').get(entry.name) as KnowledgeRow | undefined;
  if (existing && existing.source === 'builtin') {
    log.info('Skipping add for builtin knowledge:', entry.name);
    return;
  }

  db.prepare(`
    INSERT OR REPLACE INTO software_knowledge (name, aliases, description, common_actions, shortcuts, tips, source)
    VALUES (@name, @aliases, @description, @common_actions, @shortcuts, @tips, @source)
  `).run(entry);
  log.info('Added software knowledge:', entry.name);
}

export function buildKnowledgeContextDB(detectedSoftware: string): string {
  const knowledge = findSoftwareKnowledgeDB(detectedSoftware);
  if (!knowledge) return '';

  let context = `\n\n--- Detected Software: ${knowledge.name} ---\n`;
  context += `${knowledge.description}\n\n`;

  try {
    const actions: string[] = JSON.parse(knowledge.common_actions);
    if (actions.length > 0) {
      context += 'Common Actions:\n';
      actions.forEach(a => { context += `- ${a}\n`; });
    }
  } catch { /* skip */ }

  try {
    const shortcuts: Record<string, string> = JSON.parse(knowledge.shortcuts);
    if (Object.keys(shortcuts).length > 0) {
      context += '\nKeyboard Shortcuts:\n';
      for (const [key, desc] of Object.entries(shortcuts)) {
        context += `- ${key}: ${desc}\n`;
      }
    }
  } catch { /* skip */ }

  try {
    const tips: string[] = JSON.parse(knowledge.tips);
    if (tips.length > 0) {
      context += '\nTips:\n';
      tips.forEach(t => { context += `- ${t}\n`; });
    }
  } catch { /* skip */ }

  context += '\nUse this knowledge to provide accurate, software-specific guidance.\n';
  context += '--- End of Software Context ---\n';

  return context;
}

// ─── 辅助函数 ─────────────────────────────────────────────

/**
 * 提取关键词：中英文混合分词
 * - 英文：空格分词，去停用词
 * - 中文：2-gram + 3-gram 分词 + 常见词组词典
 *
 * BUG-04 fix: 增强中文分词
 * - 添加常见软件操作词组词典，优先匹配
 * - FTS5 的 MATCH 查询使用 OR 连接关键词
 * - 同时将关键词用逗号分隔存入 keywords 字段，供 LIKE 降级搜索
 */
function extractKeywords(text: string): string {
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been',
    'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will',
    'would', 'could', 'should', 'may', 'might', 'can', 'shall',
    'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
    'it', 'its', 'this', 'that', 'these', 'those', 'and', 'or',
    'but', 'not', 'no', 'if', 'then', 'than', 'so', 'as', 'up',
    'out', 'about', 'into', 'over', 'after', 'how', 'what', 'when',
    'where', 'which', 'who', 'why', 'all', 'each', 'every', 'both',
    'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own',
    'same', 'too', 'very', 'just', 'because', 'also',
  ]);

  const cnStopWords = new Set([
    '的', '了', '在', '是', '我', '有', '和', '就', '不', '人',
    '都', '一', '上', '也', '很', '到', '说', '要', '去',
    '你', '会', '着', '没有', '看', '好', '自己', '这', '他', '她',
    '吗', '吧', '呢', '啊', '哦', '嗯', '那', '什么', '怎么', '如何',
    '可以', '能', '让', '把', '被', '从', '对', '与', '而', '但',
  ]);

  // BUG-04 fix: 常见软件操作词组词典，优先提取完整词组
  const cnPhrases = [
    '快捷键', '工具栏', '菜单栏', '状态栏', '标题栏', '选项卡',
    '对话框', '下拉菜单', '右键菜单', '属性面板', '命令面板',
    '材质编辑', '渲染设置', '动画关键帧', '修改器堆栈',
    '图层面板', '画笔工具', '选区工具', '滤镜效果',
    '命令行', '布局空间', '标注尺寸', '块定义',
    '编辑模式', '物体模式', '雕刻模式', '渲染引擎',
    '代码补全', '终端面板', '扩展安装', '版本控制',
    '数据透视', '条件格式', '公式编辑', '单元格',
    '页面布局', '样式设置', '修订模式', '目录生成',
    '开发者工具', '书签管理', '无痕模式', '扩展程序',
    '保存文件', '打开文件', '新建文件', '关闭窗口',
    '复制粘贴', '撤销重做', '全选删除', '查找替换',
    '缩放平移', '旋转移动', '对齐分布', '锁定解锁',
  ];

  const keywords: string[] = [];
  const usedRanges = new Set<number>(); // 标记已匹配的字符位置，避免重复

  // 第一步：优先匹配中文词组词典
  for (const phrase of cnPhrases) {
    let idx = text.indexOf(phrase);
    while (idx !== -1) {
      keywords.push(phrase);
      for (let i = idx; i < idx + phrase.length; i++) {
        usedRanges.add(i);
      }
      idx = text.indexOf(phrase, idx + 1);
    }
  }

  // 第二步：英文分词
  const englishWords = text.match(/[a-zA-Z]{2,}/g) || [];
  for (const word of englishWords) {
    const lower = word.toLowerCase();
    if (!stopWords.has(lower)) {
      keywords.push(lower);
    }
  }

  // 第三步：中文 n-gram（跳过已被词组匹配的字符）
  // P-09 fix: 使用 matchAll 获取精确位置，避免 indexOf 偏移
  const chineseRegex = /[\u4e00-\u9fff]+/g;
  let cnMatch: RegExpExecArray | null;
  while ((cnMatch = chineseRegex.exec(text)) !== null) {
    const segment = cnMatch[0];
    const segStart = cnMatch.index;
    for (let i = 0; i < segment.length; i++) {
      const globalIdx = segStart + i;
      if (usedRanges.has(globalIdx)) continue;

      const ch = segment[i];
      if (!cnStopWords.has(ch)) {
        keywords.push(ch);
      }

      // 2-gram
      if (i < segment.length - 1 && !usedRanges.has(globalIdx + 1)) {
        const gram = segment.substring(i, i + 2);
        if (!cnStopWords.has(gram)) {
          keywords.push(gram);
        }
      }

      // 3-gram
      if (i < segment.length - 2 && !usedRanges.has(globalIdx + 1) && !usedRanges.has(globalIdx + 2)) {
        keywords.push(segment.substring(i, i + 3));
      }
    }
  }

  return [...new Set(keywords)].slice(0, 25).join(',');
}

function classifyConversation(prompt: string): string {
  const lower = prompt.toLowerCase();

  if (/怎么|如何|怎样|怎么用|怎么操作|how to|how do|步骤|教程|教我|帮我/.test(lower)) {
    return '操作指导';
  }
  if (/报错|错误|无法|不能|失败|崩溃|卡住|error|fail|crash|bug|问题|不行|打不开/.test(lower)) {
    return '故障排查';
  }
  if (/是什么|什么是|区别|概念|原理|定义|what is|difference|meaning/.test(lower)) {
    return '知识问答';
  }
  if (/快捷键|shortcut|快捷|热键/.test(lower)) {
    return '快捷键查询';
  }

  return '其他';
}

export function buildMemoryContext(
  currentPrompt: string,
  software?: string,
): string {
  if (!db) return '';

  const relevant = recallRelevantConversations(currentPrompt, {
    limit: 3,
    software,
    minScore: 0.05,
  });

  if (relevant.length === 0) return '';

  const parts: string[] = ['\n\n--- Relevant Past Conversations (semantic recall) ---'];

  for (let i = 0; i < relevant.length; i++) {
    const conv = relevant[i];
    const timeAgo = formatTimeAgo(conv.timestamp);
    parts.push(`[${timeAgo}, ${conv.category}] User: "${conv.prompt.substring(0, 100)}"`);
    parts.push(`-> Assistant: "${conv.summary.substring(0, 150)}"`);
    if (i < relevant.length - 1) parts.push('');
  }

  parts.push('--- End of Relevant Past Conversations ---\n');
  return parts.join('\n');
}

function formatTimeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前`;
  const months = Math.floor(days / 30);
  return `${months}个月前`;
}

// ─── 数据维护 ─────────────────────────────────────────────

export function pruneOldData(): void {
  if (!db) return;
  const sixMonthsAgo = Date.now() - 180 * 86400000;
  const result = db.prepare('DELETE FROM conversation_memory WHERE timestamp < ?').run(sixMonthsAgo);
  if (result.changes > 0) {
    log.info('Pruned', result.changes, 'old conversation entries');
    // P-16 fix: 重建 FTS 索引，确保与主表一致
    try {
      db.exec("INSERT INTO conversation_fts(conversation_fts) VALUES('rebuild')");
      log.info('FTS index rebuilt after pruning');
    } catch (err) {
      log.warn('FTS rebuild failed (non-critical):', err);
    }
  }
}

export function getDatabaseStats(): {
  totalConversations: number;
  totalPreferences: number;
  totalKnowledge: number;
  dbSizeKB: number;
} {
  if (!db) return { totalConversations: 0, totalPreferences: 0, totalKnowledge: 0, dbSizeKB: 0 };

  const conv = (db.prepare('SELECT COUNT(*) as c FROM conversation_memory').get() as CountRow).c;
  const pref = (db.prepare('SELECT COUNT(*) as c FROM user_preferences').get() as CountRow).c;
  const know = (db.prepare('SELECT COUNT(*) as c FROM software_knowledge').get() as CountRow).c;

  let dbSizeKB = 0;
  try {
    const stat = fs.statSync(DB_PATH);
    dbSizeKB = Math.round(stat.size / 1024);
  } catch { /* ignore */ }

  return { totalConversations: conv, totalPreferences: pref, totalKnowledge: know, dbSizeKB };
}

export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
    log.info('AI database closed');
  }
}

// ─── 数据备份与恢复 ─────────────────────────────────────

export function exportDatabase(exportPath: string): { success: boolean; error?: string; recordCount?: number } {
  const database = getDb();
  if (!database) return { success: false, error: '数据库未初始化' };

  try {
    const conversations = database.prepare('SELECT * FROM conversation_memory').all();
    const preferences = database.prepare('SELECT * FROM user_preferences').all();
    const knowledge = database.prepare('SELECT * FROM software_knowledge').all();

    const exportData = {
      version: 1,
      exportedAt: new Date().toISOString(),
      conversations,
      preferences,
      knowledge,
    };

    fs.writeFileSync(exportPath, JSON.stringify(exportData, null, 2), 'utf-8');
    const total = conversations.length + preferences.length + knowledge.length;
    log.info('Database exported to:', exportPath, 'total records:', total);
    return { success: true, recordCount: total };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error('Database export failed:', err);
    return { success: false, error: msg };
  }
}

export function importDatabase(importPath: string, mode: 'replace' | 'merge' = 'merge'): { success: boolean; error?: string; imported?: number } {
  const database = getDb();
  if (!database) return { success: false, error: '数据库未初始化' };

  try {
    if (!fs.existsSync(importPath)) return { success: false, error: '文件不存在' };

    const raw = fs.readFileSync(importPath, 'utf-8');
    const data = JSON.parse(raw);
    if (!data.version || !data.conversations) {
      return { success: false, error: '无效的备份文件格式' };
    }

    let imported = 0;

    if (mode === 'replace') {
      database.exec('DELETE FROM conversation_memory; DELETE FROM user_preferences; DELETE FROM software_knowledge WHERE source != "builtin"');
      // 重建 FTS 索引
      database.exec("INSERT INTO conversation_fts(conversation_fts) VALUES('rebuild')");
    }

    // 导入对话记忆
    const insertConv = database.prepare(`
      INSERT INTO conversation_memory (timestamp, prompt, response, summary, software, keywords, category)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const conv of data.conversations || []) {
      try {
        insertConv.run(conv.timestamp, conv.prompt, conv.response, conv.summary, conv.software, conv.keywords, conv.category);
        imported++;
      } catch { /* 跳过重复记录 */ }
    }

    // 导入用户偏好（merge 模式下只新增不覆盖）
    const insertPref = database.prepare(`
      INSERT OR IGNORE INTO user_preferences (key, value, confidence, updated_at)
      VALUES (?, ?, ?, ?)
    `);
    for (const pref of data.preferences || []) {
      try {
        insertPref.run(pref.key, pref.value, pref.confidence, pref.updated_at);
        imported++;
      } catch { /* 跳过 */ }
    }

    // 导入软件知识（不覆盖 builtin）
    const insertKnow = database.prepare(`
      INSERT OR IGNORE INTO software_knowledge (name, aliases, description, common_actions, shortcuts, tips, source)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const k of data.knowledge || []) {
      try {
        if (k.source === 'builtin') continue; // 跳过内置知识
        insertKnow.run(k.name, k.aliases, k.description, k.common_actions, k.shortcuts, k.tips, k.source);
        imported++;
      } catch { /* 跳过 */ }
    }

    // 重建 FTS 索引
    database.exec("INSERT INTO conversation_fts(conversation_fts) VALUES('rebuild')");
    log.info('Database imported from:', importPath, 'records imported:', imported, 'mode:', mode);
    return { success: true, imported };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log.error('Database import failed:', err);
    return { success: false, error: msg };
  }
}
