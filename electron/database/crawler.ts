/**
 * 软件知识爬虫 — 从官方文档抓取快捷键和使用技巧
 *
 * 策略：
 * 1. 对可抓取的静态页面（Unity 文档等）使用 HTTP 爬取 + HTML 解析
 * 2. 对 JS 渲染的页面（Figma/Microsoft 等）使用预置策展知识
 * 3. 支持用户自定义 URL 爬取
 * 4. 提取结果存入 software_knowledge 表（source='crawled' 或 'curated'）
 */

import * as https from 'https';
import * as http from 'http';
import { addSoftwareKnowledge } from './memory';
import { createLogger } from '../log/logger';

const log = createLogger('crawler');

// ─── 类型定义 ─────────────────────────────────────────────
// P-11 fix: 重命名为 CrawledSoftware，避免与 types.ts 的 CrawlResult 混淆
export type CrawledSoftware = {
  name: string;
  aliases: string[];
  description: string;
  commonActions: string[];
  shortcuts: Record<string, string>;
  tips: string[];
  source: 'crawled' | 'curated';
};

type CrawlTarget = {
  name: string;
  aliases: string[];
  description: string;
  urls: string[];
  // 预置知识（当爬取失败时使用，或 JS 渲染页面直接使用）
  curated: {
    commonActions: string[];
    shortcuts: Record<string, string>;
    tips: string[];
  };
};

// ─── 爬取目标列表 ─────────────────────────────────────────
const CRAWL_TARGETS: CrawlTarget[] = [
  {
    name: 'PowerPoint',
    aliases: ['ppt', 'powerpoint', 'microsoft powerpoint', '演示文稿'],
    description: 'Presentation software by Microsoft for creating slideshows',
    urls: [
      'https://support.microsoft.com/en-us/office/use-keyboard-shortcuts-to-create-powerpoint-presentations-ebb3d20b-3db3-4e3c-8e4c-27b6b42cda53',
    ],
    curated: {
      commonActions: [
        'Create and design slides',
        'Insert images, charts, and media',
        'Apply transitions and animations',
        'Use Slide Master for consistent design',
        'Present slideshow with speaker notes',
        'Export to PDF or video',
      ],
      shortcuts: {
        'Ctrl+N': 'New presentation', 'Ctrl+M': 'New slide',
        'Ctrl+D': 'Duplicate slide', 'Ctrl+S': 'Save',
        'F5': 'Start slideshow from beginning', 'Shift+F5': 'Start from current slide',
        'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
        'Ctrl+C': 'Copy', 'Ctrl+V': 'Paste', 'Ctrl+X': 'Cut',
        'Ctrl+A': 'Select all', 'Delete': 'Delete selected',
        'Ctrl+G': 'Group objects', 'Ctrl+Shift+G': 'Ungroup',
        'Ctrl+K': 'Insert hyperlink', 'Ctrl+T': 'Open font dialog',
        'Tab': 'Move to next object', 'Shift+Tab': 'Move to previous object',
        'Alt+F5': 'Presenter view', 'Esc': 'End slideshow',
        'Ctrl+P': 'Print', 'Ctrl+Shift+C': 'Copy formatting',
        'Ctrl+Shift+V': 'Paste formatting',
      },
      tips: [
        'Use Slide Master (View > Slide Master) to set consistent fonts and layouts',
        'Press B during slideshow to show black screen, W for white screen',
        'Use Selection Pane (Home > Select > Selection Pane) to manage overlapping objects',
        'Align objects precisely with Align tools under Format tab',
        'Use Ctrl+D to quickly duplicate slides or objects',
      ],
    },
  },
  {
    name: 'Outlook',
    aliases: ['outlook', 'microsoft outlook', '邮件'],
    description: 'Email and calendar management software by Microsoft',
    urls: [
      'https://support.microsoft.com/en-us/office/keyboard-shortcuts-for-outlook-3cdeb221-7ae5-4c6c-b0a1-7b45fc1c6c1b',
    ],
    curated: {
      commonActions: [
        'Send and receive emails',
        'Manage calendar and appointments',
        'Create meeting invitations',
        'Organize emails with folders and rules',
        'Set up automatic replies',
        'Search emails and contacts',
      ],
      shortcuts: {
        'Ctrl+N': 'New email', 'Ctrl+R': 'Reply', 'Ctrl+Shift+R': 'Reply All',
        'Ctrl+F': 'Forward', 'Ctrl+Enter': 'Send email',
        'Ctrl+Shift+M': 'New meeting', 'Ctrl+1': 'Switch to Mail',
        'Ctrl+2': 'Switch to Calendar', 'Ctrl+3': 'Switch to Contacts',
        'Ctrl+E': 'Search', 'F3': 'Find related messages',
        'Ctrl+Shift+I': 'Switch to Inbox', 'Ctrl+Shift+O': 'Switch to Outbox',
        'Delete': 'Delete email', 'Ctrl+D': 'Delete and move to next',
        'Ctrl+Q': 'Mark as read', 'Ctrl+U': 'Mark as unread',
        'Ctrl+Shift+A': 'New appointment', 'Ctrl+G': 'Go to date',
      },
      tips: [
        'Use Quick Steps (Home tab) to automate common multi-step actions',
        'Right-click a message for quick actions like Archive, Move, or Follow Up',
        'Use Rules (File > Manage Rules) to automatically sort incoming emails',
        'Drag an email to Calendar to create an appointment from it',
        'Press Ctrl+Shift+V to quickly move an email to a specific folder',
      ],
    },
  },
  {
    name: 'Figma',
    aliases: ['figma', 'figma design'],
    description: 'Collaborative interface design tool for UI/UX design',
    urls: [
      'https://help.figma.com/hc/en-us/articles/360040514133-Keyboard-shortcuts-in-Figma',
    ],
    curated: {
      commonActions: [
        'Create and edit frames and shapes',
        'Design with auto layout',
        'Use components and variants',
        'Create interactive prototypes',
        'Collaborate in real-time with team',
        'Export assets for development',
      ],
      shortcuts: {
        'V': 'Move tool', 'F': 'Frame tool', 'R': 'Rectangle tool',
        'O': 'Ellipse tool', 'L': 'Line tool', 'T': 'Text tool',
        'P': 'Pen tool', 'Shift+P': 'Pencil tool',
        'Ctrl+D': 'Duplicate', 'Ctrl+G': 'Group selection',
        'Ctrl+Shift+G': 'Ungroup', 'Ctrl+C': 'Copy',
        'Ctrl+V': 'Paste', 'Ctrl+X': 'Cut',
        'Ctrl+Z': 'Undo', 'Ctrl+Shift+Z': 'Redo',
        'Ctrl+A': 'Select all', 'Ctrl+Shift+A': 'Select inverse',
        'Ctrl+\\': 'Toggle UI visibility',
        'Ctrl+Alt+K': 'Component creation',
        'Shift+A': 'Auto layout', 'Ctrl+Alt+L': 'Toggle lock',
        'Space+Drag': 'Pan canvas', 'Ctrl+Plus': 'Zoom in',
        'Ctrl+Minus': 'Zoom out', 'Ctrl+0': 'Zoom to fit',
        'Ctrl+1': 'Zoom to selection', 'Ctrl+2': 'Zoom to fit selection',
        'Ctrl+E': 'Export', 'Ctrl+Shift+E': 'Quick export',
      },
      tips: [
        'Press Ctrl+/ to open the command palette for quick access to any feature',
        'Hold Alt and hover over a component to see its distance from other layers',
        'Use Auto Layout (Shift+A) to create responsive designs that adapt to content',
        'Right-click any layer for quick actions like Copy/Paste properties',
        'Use Ctrl+Alt+Click to deep select nested layers within groups',
      ],
    },
  },
  {
    name: 'Unity',
    aliases: ['unity', 'unity editor', 'unity3d', '游戏引擎'],
    description: 'Cross-platform game engine and development environment',
    urls: [
      'https://docs.unity3d.com/Manual/UnityHotkeys.html',
      'https://docs.unity.cn/2023.3/Documentation/Manual/UnityHotkeys.html',
    ],
    curated: {
      commonActions: [
        'Create and manage game objects',
        'Edit scenes and prefabs',
        'Write C# scripts for game logic',
        'Configure physics and collisions',
        'Set up lighting and materials',
        'Build and deploy to platforms',
      ],
      shortcuts: {
        'W': 'Move tool', 'E': 'Rotate tool', 'R': 'Scale tool',
        'T': 'Rect tool', 'Q': 'View tool', 'Y': 'Transform toggle',
        'F': 'Frame selected', 'Ctrl+F': 'Find object',
        'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
        'Ctrl+D': 'Duplicate', 'Delete': 'Delete selected',
        'Ctrl+N': 'New scene', 'Ctrl+S': 'Save scene',
        'Ctrl+Shift+S': 'Save scene as', 'Ctrl+P': 'Play/Stop',
        'Ctrl+Shift+P': 'Pause', 'Ctrl+Alt+P': 'Step',
        'Ctrl+Shift+N': 'Create empty object',
        'Ctrl+Shift+F': 'Align with view',
        'Shift+Click': 'Select multiple objects',
        'Ctrl+Click': 'Toggle selection',
      },
      tips: [
        'Use the Hierarchy window to organize objects with parent-child relationships',
        'Press F to focus the Scene view camera on the selected object',
        'Use Prefabs to create reusable object templates',
        'The Inspector panel shows all components and properties of the selected object',
        'Use Ctrl+P to quickly test your game in the editor',
      ],
    },
  },
  {
    name: 'SketchUp',
    aliases: ['sketchup', '草图大师'],
    description: '3D modeling software for architectural and interior design',
    urls: [
      'https://help.sketchup.com/en/sketchup/keyboard-shortcuts',
    ],
    curated: {
      commonActions: [
        'Draw lines, rectangles, and circles',
        'Push/pull to create 3D shapes',
        'Apply materials and textures',
        'Create groups and components',
        'Use scenes for different views',
        'Import and export 3D models',
      ],
      shortcuts: {
        'L': 'Line tool', 'R': 'Rectangle tool', 'C': 'Circle tool',
        'A': 'Arc tool', 'P': 'Push/Pull tool', 'M': 'Move tool',
        'S': 'Scale tool', 'Q': 'Rotate tool', 'E': 'Eraser tool',
        'T': 'Tape measure', 'B': 'Paint bucket', 'X': 'X-ray mode',
        'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
        'Ctrl+A': 'Select all', 'Ctrl+C': 'Copy', 'Ctrl+V': 'Paste',
        'Ctrl+S': 'Save', 'G': 'Make group', 'Ctrl+G': 'Make component',
        'H': 'Orbit tool', 'O': 'Offset tool', 'F': 'Follow me tool',
        'Space': 'Select tool', 'K': 'Walk tool',
      },
      tips: [
        'Use the Measurements box (bottom-right) to type exact dimensions while drawing',
        'Press Ctrl+Z immediately after any mistake - SketchUp has unlimited undo',
        'Use Groups (G) to prevent geometry from sticking together',
        'Use Components (Ctrl+G) for repeated objects - editing one edits all instances',
        'Type a number after using Push/Pull to set exact extrusion distance',
      ],
    },
  },
  {
    name: 'Maya',
    aliases: ['autodesk maya', 'maya 3d'],
    description: 'Professional 3D animation and modeling software by Autodesk',
    urls: [
      'https://knowledge.autodesk.com/support/maya/learn-explore/caas/CloudHelp/cloudhelp/2024/ENU/Maya-GettingStarted/files/GUID-9E83B0C1-7B5D-4B3D-9B5D-5B5D5B5D5B5D-htm.html',
    ],
    curated: {
      commonActions: [
        'Model with polygon and NURBS tools',
        'Rig characters with joints and skinning',
        'Animate with keyframes and graph editor',
        'Set up lighting and shading',
        'Render with Arnold',
        'Simulate dynamics and effects',
      ],
      shortcuts: {
        'W': 'Move tool', 'E': 'Rotate tool', 'R': 'Scale tool',
        'Q': 'Select tool', 'T': 'Show manipulators',
        'F': 'Frame selected', 'A': 'Frame all',
        'Ctrl+Z': 'Undo', 'Ctrl+Shift+Z': 'Redo',
        'Ctrl+D': 'Duplicate', 'Ctrl+G': 'Group',
        'Space': 'Toggle viewport panels',
        '4': 'Wireframe mode', '5': 'Shaded mode',
        '6': 'Shaded with textures', '7': 'Lighting mode',
        'Alt+LMB': 'Rotate view', 'Alt+MMB': 'Pan view',
        'Alt+RMB': 'Zoom view', 'S': 'Set keyframe',
      },
      tips: [
        'Press Space to quickly switch between viewport layouts',
        'Use the Outliner (Window > Outliner) to manage scene hierarchy',
        'Middle-mouse-drag in the Channel Box to adjust values interactively',
        'Use Marking Menus (right-click+hold) for context-sensitive tools',
        'Press 4/5/6/7 to quickly switch viewport display modes',
      ],
    },
  },
  // ─── 国产软件 ────────────────────────────────────────────
  {
    name: 'WeChat',
    aliases: ['微信', 'wechat', 'weixin'],
    description: 'Popular Chinese messaging, social media, and payment app by Tencent',
    urls: [],
    curated: {
      commonActions: [
        'Send text, voice, and video messages',
        'Make voice and video calls',
        'Transfer files and documents',
        'Use mini programs',
        'Scan QR codes for payments',
        'Create and manage group chats',
      ],
      shortcuts: {
        'Ctrl+Alt+W': 'Open/Hide WeChat', 'Ctrl+F': 'Search chat',
        'Ctrl+N': 'New chat', 'Ctrl+Shift+N': 'New group chat',
        'Ctrl+Alt+S': 'Screenshot', 'Ctrl+Enter': 'Send message',
        'Alt+A': 'Screenshot area', 'Ctrl+Shift+A': 'Screen recording',
        'Ctrl+1': 'Switch to Chat tab', 'Ctrl+2': 'Switch to Contacts tab',
        'Ctrl+3': 'Switch to Favorites tab', 'Esc': 'Close current window',
      },
      tips: [
        'Double-click a message to mark it with a reaction',
        'Drag a file directly into a chat window to send it',
        'Use Ctrl+Alt+W to quickly show/hide the main window',
        'Right-click a message to quote, forward, or bookmark it',
        'Use Search (Ctrl+F) to find old messages across all chats',
      ],
    },
  },
  {
    name: 'DingTalk',
    aliases: ['钉钉', 'dingding', 'ding talk'],
    description: 'Enterprise communication and collaboration platform by Alibaba',
    urls: [],
    curated: {
      commonActions: [
        'Send messages and make calls',
        'Start video conferences',
        'Submit and approve workflows',
        'Check in/out for attendance',
        'Share and collaborate on documents',
        'Manage tasks and projects',
      ],
      shortcuts: {
        'Ctrl+Alt+D': 'Open/Hide DingTalk', 'Ctrl+F': 'Search',
        'Ctrl+Shift+A': 'Screenshot', 'Ctrl+N': 'New chat',
        'Ctrl+Enter': 'Send message', 'Ctrl+Shift+N': 'New group',
        'Esc': 'Close current window', 'Alt+Enter': 'Full screen video call',
      },
      tips: [
        'Use DING messages for urgent notifications that require acknowledgment',
        'Press Ctrl+Alt+D to quickly show/hide the main window',
        'Use the Schedule feature to organize meetings and invite participants',
        'Swipe right on a chat message for quick actions (reply, forward, etc.)',
        'Use the Approval feature for leave requests, expense claims, etc.',
      ],
    },
  },
  {
    name: 'Feishu',
    aliases: ['飞书', 'feishu', 'lark'],
    description: 'Enterprise collaboration platform by ByteDance with docs, chat, and video',
    urls: [],
    curated: {
      commonActions: [
        'Send messages and make calls',
        'Create and edit documents collaboratively',
        'Manage calendars and meetings',
        'Use OKR for goal tracking',
        'Create and track tasks',
        'Build low-code applications',
      ],
      shortcuts: {
        'Ctrl+Alt+F': 'Open/Hide Feishu', 'Ctrl+K': 'Quick search',
        'Ctrl+N': 'New chat', 'Ctrl+Shift+N': 'New group',
        'Ctrl+Enter': 'Send message', 'Ctrl+Shift+A': 'Screenshot',
        'Ctrl+Shift+M': 'Mute notifications', 'Ctrl+/': 'Keyboard shortcuts help',
        'Ctrl+1': 'Chat', 'Ctrl+2': 'Docs', 'Ctrl+3': 'Calendar',
        'Ctrl+4': 'Contacts', 'Esc': 'Close current window',
      },
      tips: [
        'Use Ctrl+K to quickly search and navigate to any chat, doc, or contact',
        'Feishu Docs support real-time collaboration - multiple people can edit simultaneously',
        'Use Thread replies to keep discussions organized in group chats',
        'Pin important messages in group chats for easy reference',
        'Use the Bot feature to automate notifications and workflows',
      ],
    },
  },
  {
    name: 'WPS Office',
    aliases: ['wps', 'wps office', '金山办公'],
    description: 'Office suite by Kingsoft with Writer, Spreadsheet, and Presentation',
    urls: [],
    curated: {
      commonActions: [
        'Create and edit documents (Writer)',
        'Create and edit spreadsheets (Spreadsheet)',
        'Create and edit presentations (Presentation)',
        'Convert between Office formats',
        'Use cloud storage and sync',
        'Collaborate with team members',
      ],
      shortcuts: {
        'Ctrl+N': 'New document', 'Ctrl+O': 'Open file',
        'Ctrl+S': 'Save', 'Ctrl+Shift+S': 'Save as',
        'Ctrl+P': 'Print', 'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
        'Ctrl+F': 'Find', 'Ctrl+H': 'Find and Replace',
        'Ctrl+C': 'Copy', 'Ctrl+V': 'Paste', 'Ctrl+X': 'Cut',
        'Ctrl+A': 'Select all', 'Ctrl+B': 'Bold',
        'Ctrl+I': 'Italic', 'Ctrl+U': 'Underline',
        'F5': 'Start slideshow (Presentation)', 'Ctrl+Enter': 'Page break (Writer)',
        'Ctrl+;': 'Insert current date (Spreadsheet)',
      },
      tips: [
        'WPS is compatible with Microsoft Office formats (.docx, .xlsx, .pptx)',
        'Use the Tab bar at top to quickly switch between open documents',
        'Use Cloud Documents to sync files across devices',
        'Press F1 to access the help center',
        'Use the Format Painter to quickly copy formatting between objects',
      ],
    },
  },
  {
    name: 'Tencent Meeting',
    aliases: ['腾讯会议', 'tencent meeting', 'voov meeting'],
    description: 'Video conferencing platform by Tencent for online meetings',
    urls: [],
    curated: {
      commonActions: [
        'Start or schedule meetings',
        'Share screen during meetings',
        'Use virtual backgrounds',
        'Record meetings',
        'Manage participants and permissions',
        'Use whiteboard for collaboration',
      ],
      shortcuts: {
        'Ctrl+Alt+V': 'Open/Hide Tencent Meeting',
        'Alt+M': 'Mute/Unmute microphone', 'Alt+V': 'Start/Stop video',
        'Alt+S': 'Share screen', 'Alt+R': 'Start/Stop recording',
        'Alt+T': 'Toggle chat panel', 'Alt+P': 'Toggle participants panel',
        'Ctrl+Shift+F': 'Full screen', 'Esc': 'Exit full screen',
        'Alt+Y': 'Raise hand', 'Alt+L': 'Leave meeting',
      },
      tips: [
        'Use virtual backgrounds to maintain privacy in home environments',
        'Press Alt+M to quickly mute/unmute during meetings',
        'Use the Whiteboard feature for visual collaboration',
        'Schedule meetings in advance and send invitations via calendar',
        'Use the Record feature to capture important meetings for later review',
      ],
    },
  },
  {
    name: 'Windows Explorer',
    aliases: ['文件资源管理器', 'explorer', 'file explorer', '资源管理器'],
    description: 'Windows built-in file management application',
    urls: [],
    curated: {
      commonActions: [
        'Browse files and folders',
        'Copy, move, and delete files',
        'Search for files and folders',
        'Create new folders and files',
        'Change file view and sorting',
        'Compress and extract ZIP files',
      ],
      shortcuts: {
        'Ctrl+N': 'New window', 'Ctrl+W': 'Close window',
        'Ctrl+E': 'Search', 'Ctrl+F': 'Search',
        'Ctrl+C': 'Copy', 'Ctrl+V': 'Paste', 'Ctrl+X': 'Cut',
        'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
        'Ctrl+A': 'Select all', 'Delete': 'Delete to Recycle Bin',
        'Shift+Delete': 'Permanently delete', 'F2': 'Rename',
        'Alt+Enter': 'Properties', 'Alt+Up': 'Go up one folder',
        'Alt+Left': 'Go back', 'Alt+Right': 'Go forward',
        'Ctrl+Shift+N': 'New folder', 'Ctrl+L': 'Address bar',
        'F5': 'Refresh', 'Alt+D': 'Select address bar',
      },
      tips: [
        'Use Ctrl+Shift+N to quickly create a new folder',
        'Press F2 to rename a selected file or folder',
        'Use Alt+Up to navigate to the parent folder',
        'Shift+Delete permanently deletes files (bypasses Recycle Bin)',
        'Use the address bar (Ctrl+L) to type or paste a path directly',
      ],
    },
  },
  {
    name: 'Notepad',
    aliases: ['记事本', 'notepad', 'windows notepad'],
    description: 'Simple text editor built into Windows',
    urls: [],
    curated: {
      commonActions: [
        'Create and edit plain text files',
        'Find and replace text',
        'Change font and encoding',
        'View file with word wrap',
        'Add timestamps to documents',
      ],
      shortcuts: {
        'Ctrl+N': 'New file', 'Ctrl+O': 'Open file',
        'Ctrl+S': 'Save', 'Ctrl+Shift+S': 'Save as',
        'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo',
        'Ctrl+F': 'Find', 'Ctrl+H': 'Replace',
        'Ctrl+A': 'Select all', 'Ctrl+C': 'Copy',
        'Ctrl+V': 'Paste', 'Ctrl+X': 'Cut',
        'F5': 'Insert date and time', 'Ctrl+G': 'Go to line',
        'Ctrl+Plus': 'Zoom in', 'Ctrl+Minus': 'Zoom out',
        'Ctrl+0': 'Reset zoom',
      },
      tips: [
        'Press F5 to quickly insert the current date and time',
        'Use Ctrl+G to jump to a specific line number',
        'Enable Word Wrap (View > Word Wrap) for long lines',
        'Use Ctrl+Shift+S to save with a different encoding',
        'Notepad now supports tabs in Windows 11',
      ],
    },
  },
  {
    name: 'Microsoft Edge',
    aliases: ['edge', 'microsoft edge', 'edge浏览器'],
    description: 'Web browser by Microsoft built on Chromium',
    urls: [],
    curated: {
      commonActions: [
        'Navigate to websites',
        'Manage bookmarks and collections',
        'Use DevTools for web development',
        'Browse with InPrivate mode',
        'Use vertical tabs for organization',
        'Read aloud web pages',
      ],
      shortcuts: {
        'Ctrl+T': 'New tab', 'Ctrl+W': 'Close tab',
        'Ctrl+Shift+T': 'Reopen closed tab', 'Ctrl+L': 'Focus address bar',
        'Ctrl+D': 'Bookmark page', 'Ctrl+Shift+N': 'InPrivate window',
        'F12': 'DevTools', 'Ctrl+Plus': 'Zoom in',
        'Ctrl+Minus': 'Zoom out', 'Ctrl+0': 'Reset zoom',
        'Ctrl+Tab': 'Next tab', 'Ctrl+Shift+Tab': 'Previous tab',
        'Ctrl+Shift+B': 'Toggle bookmarks bar',
        'Ctrl+Shift+O': 'Bookmark manager',
        'Ctrl+J': 'Downloads', 'Ctrl+H': 'History',
        'Ctrl+Shift+Delete': 'Clear browsing data',
        'Ctrl+Shift+I': 'Open DevTools', 'F11': 'Full screen',
      },
      tips: [
        'Use Collections (Ctrl+Shift+Y) to save and organize web content for projects',
        'Press Ctrl+Shift+T to reopen accidentally closed tabs',
        'Use Vertical Tabs (Ctrl+Shift+comma) for better tab management',
        'Right-click a tab to mute, pin, or move it to a new window',
        'Use Read Aloud (Ctrl+Shift+U) to have web pages read to you',
      ],
    },
  },
];

// ─── HTTP 抓取 ────────────────────────────────────────────

/**
 * 抓取 URL 内容（纯文本），支持 HTTP/HTTPS
 * 超时 10 秒，返回 HTML 文本
 * P-05 fix: 添加最大重定向次数限制
 */
function fetchUrl(url: string, maxRedirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const req = protocol.get(url, {
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
      },
    }, (res) => {
      // P-05 fix: 处理重定向，限制最大次数
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (maxRedirects <= 0) {
          reject(new Error('Too many redirects'));
          return;
        }
        fetchUrl(res.headers.location, maxRedirects - 1).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 400)) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      let data = '';
      res.setEncoding('utf-8');
      res.on('data', (chunk: string) => { data += chunk; });
      res.on('end', () => resolve(data));
      res.on('error', reject);
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    req.on('error', reject);
  });
}

/**
 * 从 HTML 中提取纯文本（去除标签）
 */
function stripHtml(html: string): string {
  return html
    // 移除 script 和 style 标签及内容
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<header[\s\S]*?<\/header>/gi, '')
    // 移除 HTML 标签
    .replace(/<[^>]+>/g, ' ')
    // 解码常见 HTML 实体
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    // 合并空白
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 从文本中提取快捷键模式
 * 匹配: Ctrl+X, Alt+X, Shift+X, F1-F12, Ctrl+Shift+X 等
 */
function extractShortcutsFromText(text: string): Record<string, string> {
  const shortcuts: Record<string, string> = {};

  // 匹配快捷键 + 描述的模式
  // 例如: "Ctrl+S  Save" 或 "Ctrl+S - Save the file" 或 "Ctrl+S: Save"
  const patterns = [
    // Ctrl/Alt/Shift 组合键 + 描述
    /((?:Ctrl|Alt|Shift|Ctrl\+Shift|Ctrl\+Alt|Alt\+Shift)\+[A-Z0-9]+)\s*[-:–—]\s*([^\n]{3,60})/gi,
    // F1-F12 + 描述
    /(F\d{1,2})\s*[-:–—]\s*([^\n]{3,60})/gi,
    // 单键 + 描述（仅大写字母，避免误匹配）
    /\b([A-Z])\s*[-:–—]\s*((?:Move|Select|Scale|Rotate|Delete|Undo|Redo|Frame|Zoom|Pan|Draw|Edit|Create|Open|Save|Copy|Paste|Cut|Find|New|Close|Play|Stop|Toggle|Switch|Insert|Format|View|Tool)\s*[^\n]{2,50})/gi,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const key = match[1].trim();
      const desc = match[2].trim().replace(/\s+/g, ' ');
      if (key && desc && !shortcuts[key]) {
        shortcuts[key] = desc;
      }
    }
  }

  return shortcuts;
}

/**
 * 从文本中提取技巧/提示
 * 匹配以 "Tip:", "Note:", "提示:", "注意:" 开头的行
 */
function extractTipsFromText(text: string): string[] {
  const tips: string[] = [];
  const patterns = [
    /(?:Tip|Note|Hint|Tip:|Note:|提示|注意)[:：]\s*([^\n]{10,150})/gi,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const tip = match[1].trim();
      if (tip && !tips.some(t => t.includes(tip.substring(0, 20)))) {
        tips.push(tip);
      }
    }
  }

  return tips.slice(0, 10);
}

// ─── 爬取执行 ─────────────────────────────────────────────

/**
 * 爬取单个目标软件的文档
 * 优先尝试 HTTP 爬取，失败时使用预置策展知识
 */
export async function crawlSoftware(target: CrawlTarget): Promise<CrawledSoftware> {
  log.info('Crawling:', target.name, 'URLs:', target.urls.length);

  let crawledShortcuts: Record<string, string> = {};
  let crawledTips: string[] = [];
  let source: 'crawled' | 'curated' = 'curated';

  // 尝试爬取每个 URL
  for (const url of target.urls) {
    try {
      log.info('Fetching:', url);
      const html = await fetchUrl(url);
      const text = stripHtml(html);

      if (text.length < 200) {
        log.warn('Page too short, possibly JS-rendered:', url);
        continue;
      }

      log.info('Fetched', text.length, 'chars from', url);

      // 提取快捷键和技巧
      const shortcuts = extractShortcutsFromText(text);
      const tips = extractTipsFromText(text);

      // 合并结果（不覆盖已有）
      for (const [key, desc] of Object.entries(shortcuts)) {
        if (!crawledShortcuts[key]) {
          crawledShortcuts[key] = desc;
        }
      }
      for (const tip of tips) {
        if (!crawledTips.some(t => t.includes(tip.substring(0, 20)))) {
          crawledTips.push(tip);
        }
      }

      source = 'crawled';
    } catch (err) {
      log.warn('Failed to fetch:', url, (err as Error).message);
    }
  }

  // 合并爬取结果和预置知识（预置知识作为基础，爬取结果补充）
  const finalShortcuts: Record<string, string> = { ...target.curated.shortcuts };
  for (const [key, desc] of Object.entries(crawledShortcuts)) {
    if (!finalShortcuts[key]) {
      finalShortcuts[key] = desc;
    }
  }

  const finalTips = [...target.curated.tips];
  for (const tip of crawledTips) {
    if (!finalTips.some(t => t.includes(tip.substring(0, 20)))) {
      finalTips.push(tip);
    }
  }

  return {
    name: target.name,
    aliases: target.aliases,
    description: target.description,
    commonActions: target.curated.commonActions,
    shortcuts: finalShortcuts,
    tips: finalTips,
    source,
  };
}

/**
 * 爬取所有目标软件并写入数据库
 * P-04 fix: 使用并发控制，3 个一组并行爬取
 */
export async function crawlAllSoftware(): Promise<{
  total: number;
  crawled: number;
  curated: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let crawled = 0;
  let curated = 0;

  // P-04 fix: 并发控制，每次最多 3 个并行
  const CONCURRENCY = 3;
  for (let i = 0; i < CRAWL_TARGETS.length; i += CONCURRENCY) {
    const batch = CRAWL_TARGETS.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async (target) => {
        const result = await crawlSoftware(target);
        addSoftwareKnowledge({
          name: result.name,
          aliases: JSON.stringify(result.aliases),
          description: result.description,
          common_actions: JSON.stringify(result.commonActions),
          shortcuts: JSON.stringify(result.shortcuts),
          tips: JSON.stringify(result.tips),
          source: result.source,
        });
        return result;
      })
    );

    for (let j = 0; j < results.length; j++) {
      const r = results[j];
      if (r.status === 'fulfilled') {
        if (r.value.source === 'crawled') crawled++;
        else curated++;
        log.info('Added knowledge:', r.value.name, 'source:', r.value.source,
          'shortcuts:', Object.keys(r.value.shortcuts).length,
          'tips:', r.value.tips.length);
      } else {
        const msg = `${batch[j].name}: ${r.reason?.message || r.reason}`;
        errors.push(msg);
        log.error('Failed to crawl:', msg);
      }
    }
  }

  log.info('Crawl complete. Total:', CRAWL_TARGETS.length,
    'Crawled:', crawled, 'Curated:', curated, 'Errors:', errors.length);

  return { total: CRAWL_TARGETS.length, crawled, curated, errors };
}

/**
 * 爬取用户自定义 URL
 */
export async function crawlCustomUrl(
  name: string,
  aliases: string[],
  url: string,
  description?: string,
): Promise<CrawledSoftware> {
  log.info('Custom crawl:', name, url);

  const html = await fetchUrl(url);
  const text = stripHtml(html);

  if (text.length < 200) {
    throw new Error('Page content too short - the page may require JavaScript rendering');
  }

  const shortcuts = extractShortcutsFromText(text);
  const tips = extractTipsFromText(text);

  return {
    name,
    aliases,
    description: description || `Software documentation from ${url}`,
    commonActions: [],
    shortcuts,
    tips,
    source: 'crawled',
  };
}

/**
 * 获取所有爬取目标列表（供 UI 展示）
 */
export function getCrawlTargets(): Array<{ name: string; aliases: string[]; urlCount: number }> {
  return CRAWL_TARGETS.map(t => ({
    name: t.name,
    aliases: t.aliases,
    urlCount: t.urls.length,
  }));
}
