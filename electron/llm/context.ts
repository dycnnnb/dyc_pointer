/**
 * 场景智能分析 — 综合软件状态 + UIA 元素 + 窗口标题推断用户当前场景
 *
 * 场景分类：
 * - 图片编辑：Photoshop/GIMP/Paint 等图片处理软件
 * - 3D建模：Blender/3ds Max/Maya 等三维软件
 * - 办公文档：Word/Excel/PPT/PDF 等
 * - 代码开发：VSCode/IDEA/终端 等
 * - 浏览器：Chrome/Edge/Firefox 等
 * - 文件管理：资源管理器
 * - 系统设置：设置/控制面板
 * - 桌面：桌面空闲状态
 * - 通讯聊天：微信/QQ/钉钉 等
 * - 媒体播放：视频/音乐播放器
 * - 游戏：游戏窗口
 * - 其他
 *
 * 每种场景提供：
 * - 场景描述（给 LLM 的上下文）
 * - 推荐操作（LLM 可以建议的下一步）
 * - 工具状态（当前选中的工具/模式，从 UIA 推断）
 * - 场景特定提示（让 LLM 更精准地回答）
 */

import type { UIAElement } from '../accessibility/uia';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createLogger } from '../log/logger';

const execFileAsync = promisify(execFile);
const log = createLogger('context');

// ═══════════════════════════════════════════════════════════
// 第一部分：场景分析（原 sceneAnalyzer.ts）
// ═══════════════════════════════════════════════════════════

// ─── 场景类型 ─────────────────────────────────────────────
export type SceneCategory =
  | 'image_editing'
  | '3d_modeling'
  | 'office_doc'
  | 'code_dev'
  | 'browser'
  | 'file_manager'
  | 'system_settings'
  | 'desktop'
  | 'communication'
  | 'media_playback'
  | 'gaming'
  | 'education'
  | 'other';

export type SceneAnalysis = {
  category: SceneCategory;
  confidence: number;       // 0-1
  softwareName: string;     // 检测到的软件名
  windowTitle: string;      // 窗口标题
  toolState?: string;       // 当前工具/模式状态
  sceneDescription: string; // 给 LLM 的场景描述
  suggestedActions: string[];// LLM 可建议的操作
  expertTips: string[];     // 场景专业提示
};

// ─── 软件场景映射 ─────────────────────────────────────────
type SceneRule = {
  category: SceneCategory;
  keywords: string[];        // 进程名/标题关键词
  toolStatePatterns: Record<string, string>; // UIA 元素名 → 工具状态
  suggestedActions: string[];
  expertTips: string[];
};

const SCENE_RULES: SceneRule[] = [
  // ── 图片编辑 ──
  {
    category: 'image_editing',
    keywords: ['photoshop', 'ps', 'gimp', 'paint', 'krita', 'affinity photo', 'lightroom', 'snapseed', '美图', '醒图'],
    toolStatePatterns: {
      'Move Tool': '移动工具',
      'Brush Tool': '画笔工具',
      'Eraser': '橡皮擦',
      'Crop': '裁剪工具',
      'Text': '文字工具',
      'Eyedropper': '吸管工具',
      'Gradient': '渐变工具',
      'Clone Stamp': '仿制图章',
      'Healing': '修复画笔',
      'Lasso': '套索工具',
      'Marquee': '选框工具',
      'Pen': '钢笔工具',
      'Shape': '形状工具',
    },
    suggestedActions: [
      '调整图片亮度/对比度', '裁剪图片', '添加文字水印', '去除瑕疵/红眼',
      '调整色彩饱和度', '添加滤镜效果', '图层混合模式', '导出为不同格式',
    ],
    expertTips: [
      '使用 Ctrl+J 复制图层做非破坏性编辑',
      '调整图层比直接编辑更灵活',
      '蒙版可以精确控制编辑区域',
      'Ctrl+Shift+N 快速新建图层',
    ],
  },
  // ── 3D 建模 ──
  {
    category: '3d_modeling',
    keywords: ['blender', '3ds max', '3dmax', 'maya', 'cinema4d', 'c4d', 'zbrush', 'houdini', 'substance'],
    toolStatePatterns: {
      'Edit Mode': '编辑模式',
      'Object Mode': '物体模式',
      'Sculpt Mode': '雕刻模式',
      'Texture Paint': '纹理绘制',
      'Weight Paint': '权重绘制',
      'Vertex Paint': '顶点绘制',
      'Move': '移动工具',
      'Rotate': '旋转工具',
      'Scale': '缩放工具',
    },
    suggestedActions: [
      '创建基础几何体', '切换编辑模式', '应用修改器', '设置材质',
      '调整灯光', '渲染预览', '导出模型', '添加关键帧动画',
    ],
    expertTips: [
      'Tab 键快速切换物体/编辑模式',
      'G/R/S 快速移动/旋转/缩放',
      '修改器堆栈可以非破坏性编辑',
      'Ctrl+Z 撤销，Ctrl+Shift+Z 重做',
    ],
  },
  // ── 办公文档 ──
  {
    category: 'office_doc',
    keywords: ['word', 'excel', 'powerpoint', 'ppt', 'wps', 'libreoffice', 'notion', 'obsidian', 'typora', 'markdown'],
    toolStatePatterns: {
      'Bold': '加粗',
      'Italic': '斜体',
      'Underline': '下划线',
      'Align Left': '左对齐',
      'Align Center': '居中',
      'Insert Table': '插入表格',
    },
    suggestedActions: [
      '调整字体/字号', '插入图片/表格', '设置页边距', '添加页眉页脚',
      '插入目录', '设置段落格式', '拼写检查', '导出PDF',
    ],
    expertTips: [
      'Ctrl+S 频繁保存是好习惯',
      '使用样式统一文档格式',
      'Ctrl+Z 撤销误操作',
      '双击格式刷可以连续应用格式',
    ],
  },
  // ── 代码开发 ──
  {
    category: 'code_dev',
    keywords: ['visual studio code', 'vscode', 'intellij', 'idea', 'pycharm', 'webstorm', 'terminal', 'cmd', 'powershell', 'git', 'cursor', 'sublime', 'vim', 'neovim', 'eclipse'],
    toolStatePatterns: {
      'Debug': '调试模式',
      'Run': '运行模式',
      'Terminal': '终端',
      'Search': '搜索',
      'Git': '版本控制',
    },
    suggestedActions: [
      '运行代码', '调试断点', '搜索文件/内容', 'Git 提交/拉取',
      '安装扩展/插件', '格式化代码', '重构变量名', '查看错误列表',
    ],
    expertTips: [
      'Ctrl+P 快速打开文件',
      'Ctrl+Shift+F 全局搜索',
      'Ctrl+` 打开终端',
      'F5 开始调试',
    ],
  },
  // ── 浏览器 ──
  {
    category: 'browser',
    keywords: ['chrome', 'firefox', 'edge', 'safari', 'opera', 'brave', 'vivaldi', '浏览器'],
    toolStatePatterns: {
      'Address bar': '地址栏',
      'Search': '搜索',
      'Bookmark': '书签',
      'Download': '下载',
    },
    suggestedActions: [
      '打开新标签页', '搜索内容', '添加书签', '清除浏览数据',
      '打开开发者工具', '缩放页面', '翻译页面', '打印页面',
    ],
    expertTips: [
      'Ctrl+T 新建标签页',
      'Ctrl+W 关闭当前标签',
      'Ctrl+Shift+T 恢复关闭的标签',
      'Ctrl+L 聚焦地址栏',
    ],
  },
  // ── 文件管理 ──
  {
    category: 'file_manager',
    keywords: ['explorer', '资源管理器', '文件管理', 'total commander', 'directory opus', 'everything'],
    toolStatePatterns: {},
    suggestedActions: [
      '新建文件夹', '复制/移动文件', '重命名文件', '删除文件',
      '搜索文件', '查看文件属性', '压缩/解压', '更改视图模式',
    ],
    expertTips: [
      'Ctrl+C/V 复制粘贴文件',
      'F2 重命名',
      'Ctrl+Shift+N 新建文件夹',
      'Alt+Enter 查看属性',
    ],
  },
  // ── 系统设置 ──
  {
    category: 'system_settings',
    keywords: ['设置', '控制面板', 'settings', 'control panel', '系统设置', '设备管理器', '注册表', 'regedit', 'taskmgr', '任务管理器'],
    toolStatePatterns: {},
    suggestedActions: [
      '修改显示设置', '调整音量', '管理启动项', '卸载程序',
      '更改默认应用', '更新系统', '查看系统信息', '网络设置',
    ],
    expertTips: [
      'Win+I 快速打开设置',
      'Win+X 高级用户菜单',
      '任务管理器 Ctrl+Shift+Esc',
    ],
  },
  // ── 通讯聊天 ──
  {
    category: 'communication',
    keywords: ['微信', 'qq', '钉钉', '飞书', 'telegram', 'discord', 'slack', 'teams', 'skype', 'zoom', '腾讯会议', '新东方云教室'],
    toolStatePatterns: {
      'Chat': '聊天',
      'Call': '通话',
      'Video': '视频',
      'Screen Share': '屏幕共享',
    },
    suggestedActions: [
      '发送消息', '发起通话/视频', '共享屏幕', '查找聊天记录',
      '创建群组', '发送文件', '静音/取消静音', '录制会议',
    ],
    expertTips: [
      'Ctrl+Enter 发送消息',
      'Ctrl+F 搜索聊天记录',
      '静音快捷键避免尴尬',
    ],
  },
  // ── 媒体播放 ──
  {
    category: 'media_playback',
    keywords: ['vlc', 'potplayer', 'mpv', 'spotify', 'netease', 'cloudmusic', 'qqmusic', 'kugou', 'bilibili', 'youtube', '爱奇艺', '优酷', '腾讯视频'],
    toolStatePatterns: {
      'Play': '播放',
      'Pause': '暂停',
      'Volume': '音量',
      'Fullscreen': '全屏',
    },
    suggestedActions: [
      '播放/暂停', '调整音量', '快进/快退', '全屏/退出全屏',
      '切换字幕', '调整播放速度', '截图', '添加到播放列表',
    ],
    expertTips: [
      '空格键 播放/暂停',
      '左右箭头 快进/快退',
      'F 全屏切换',
      'M 静音切换',
    ],
  },
  // ── 教育 ──
  {
    category: 'education',
    keywords: ['新东方', '学而思', '猿辅导', '作业帮', 'coursera', 'udemy', '慕课', '课堂', '教室', '学习'],
    toolStatePatterns: {
      'Whiteboard': '白板',
      'Hand Raise': '举手',
      'Chat': '聊天',
      'Screen Share': '屏幕共享',
    },
    suggestedActions: [
      '举手发言', '发送消息提问', '共享屏幕', '查看课程资料',
      '录制课程', '调整音视频设置', '查看参与者列表', '退出课堂',
    ],
    expertTips: [
      '保持麦克风静音除非发言',
      '使用聊天功能不打断课堂',
      '提前测试音视频设备',
    ],
  },
  // ── 桌面 ──
  {
    category: 'desktop',
    keywords: ['program manager', '桌面'],
    toolStatePatterns: {},
    suggestedActions: [
      '打开应用程序', '整理桌面图标', '更改壁纸', '查看系统信息',
      '打开文件管理器', '打开设置', '创建快捷方式', '清空回收站',
    ],
    expertTips: [
      'Win+D 显示桌面',
      '右键桌面可以刷新/新建/显示设置',
      'Win+E 打开文件管理器',
    ],
  },
  // ── 游戏 ──
  {
    category: 'gaming',
    keywords: ['steam', 'epic games', 'minecraft', 'league', '原神', 'csgo', 'valorant', 'overwatch', 'unity', 'unreal'],
    toolStatePatterns: {
      'Settings': '游戏设置',
      'Inventory': '背包',
      'Map': '地图',
    },
    suggestedActions: [
      '调整游戏设置', '查看背包/物品', '打开地图', '保存游戏',
      '调整画质', '截图', '录制', '切换全屏',
    ],
    expertTips: [
      'Alt+Enter 切换全屏/窗口',
      'Win+G 打开游戏栏',
      'F12 Steam 截图',
    ],
  },
];

// ─── 场景分析主函数 ─────────────────────────────────────
export function analyzeScene(
  processName: string,
  windowTitle: string,
  uiaElement?: UIAElement | null,
): SceneAnalysis {
  const lowerProc = processName.toLowerCase();
  const lowerTitle = windowTitle.toLowerCase();

  // 1. 匹配场景规则
  let bestRule: SceneRule | null = null;
  let bestConfidence = 0;

  for (const rule of SCENE_RULES) {
    for (const keyword of rule.keywords) {
      const lowerKeyword = keyword.toLowerCase();
      if (lowerProc.includes(lowerKeyword) || lowerTitle.includes(lowerKeyword)) {
        // 进程名匹配比标题匹配更可靠
        const confidence = lowerProc.includes(lowerKeyword) ? 0.9 : 0.7;
        if (confidence > bestConfidence) {
          bestConfidence = confidence;
          bestRule = rule;
        }
      }
    }
  }

  // 2. 桌面兜底
  if (!bestRule) {
    if (lowerTitle.includes('program manager') || lowerProc === 'explorer') {
      bestRule = SCENE_RULES.find(r => r.category === 'desktop')!;
      bestConfidence = 0.6;
    } else {
      bestRule = SCENE_RULES.find(r => r.category === 'other')!;
      bestConfidence = 0.3;
    }
  }

  // 3. 从 UIA 元素推断工具状态
  let toolState: string | undefined;
  if (uiaElement && bestRule.toolStatePatterns) {
    const elName = uiaElement.name;
    const elCtrlType = uiaElement.controlType;
    // 先匹配元素名
    for (const [pattern, state] of Object.entries(bestRule.toolStatePatterns)) {
      if (elName.toLowerCase().includes(pattern.toLowerCase())) {
        toolState = state;
        break;
      }
    }
    // 再匹配控件类型
    if (!toolState) {
      for (const [pattern, state] of Object.entries(bestRule.toolStatePatterns)) {
        if (elCtrlType.toLowerCase().includes(pattern.toLowerCase())) {
          toolState = state;
          break;
        }
      }
    }
  }

  // 4. 构建场景描述
  const categoryLabels: Record<SceneCategory, string> = {
    image_editing: '图片编辑',
    '3d_modeling': '3D建模',
    office_doc: '办公文档',
    code_dev: '代码开发',
    browser: '浏览器',
    file_manager: '文件管理',
    system_settings: '系统设置',
    desktop: '桌面',
    communication: '通讯聊天',
    media_playback: '媒体播放',
    gaming: '游戏',
    education: '在线教育',
    other: '通用',
  };

  let sceneDescription = `用户当前在【${categoryLabels[bestRule.category]}】场景`;
  if (windowTitle) {
    sceneDescription += `，窗口标题："${windowTitle}"`;
  }
  if (toolState) {
    sceneDescription += `，当前工具/模式：${toolState}`;
  }

  return {
    category: bestRule.category,
    confidence: bestConfidence,
    softwareName: processName,
    windowTitle,
    toolState,
    sceneDescription,
    suggestedActions: bestRule.suggestedActions,
    expertTips: bestRule.expertTips,
  };
}

// ─── 构建给 LLM 的场景上下文 ─────────────────────────────
export function buildSceneContext(analysis: SceneAnalysis): string {
  const parts: string[] = [];

  parts.push(`\n\n=== 场景智能分析 ===`);
  parts.push(analysis.sceneDescription);

  if (analysis.toolState) {
    parts.push(`当前工具状态: ${analysis.toolState}`);
  }

  if (analysis.suggestedActions.length > 0) {
    parts.push(`\n该场景下用户可能需要的操作:`);
    for (const action of analysis.suggestedActions.slice(0, 6)) {
      parts.push(`- ${action}`);
    }
  }

  if (analysis.expertTips.length > 0) {
    parts.push(`\n专业提示:`);
    for (const tip of analysis.expertTips.slice(0, 3)) {
      parts.push(`- ${tip}`);
    }
  }

  parts.push(`\n请根据场景分析结果，提供更精准的指导。如果用户的问题与当前场景相关，优先给出场景内的操作建议。`);
  parts.push(`=== 场景分析结束 ===`);

  return parts.join('\n');
}

// ═══════════════════════════════════════════════════════════
// 第二部分：软件情报（原 softwareIntel.ts）
// ═══════════════════════════════════════════════════════════

// LRU cache for detected software knowledge (BUG-04 fix: bounded cache)
const CACHE_MAX_SIZE = 20;
const knowledgeCache = new Map<string, SoftwareKnowledgeIntel>();

function cacheGet(key: string): SoftwareKnowledgeIntel | undefined {
  const value = knowledgeCache.get(key);
  if (value !== undefined) {
    // Move to end (most recently used) by re-inserting
    knowledgeCache.delete(key);
    knowledgeCache.set(key, value);
  }
  return value;
}

function cacheSet(key: string, value: SoftwareKnowledgeIntel): void {
  if (knowledgeCache.size >= CACHE_MAX_SIZE) {
    // Evict oldest entry (first item in Map)
    const oldestKey = knowledgeCache.keys().next().value;
    if (oldestKey !== undefined) {
      knowledgeCache.delete(oldestKey);
    }
  }
  knowledgeCache.set(key, value);
}

// Clear cache when AI mode activates (called from handlers)
export function clearKnowledgeCache(): void {
  knowledgeCache.clear();
  log.info('Knowledge cache cleared');
}

export type SoftwareKnowledgeIntel = {
  name: string;
  executable?: string;
  description?: string;
  skills?: string[]; // CLI-Anything skill descriptions
  commonActions?: string[]; // Common actions for this software
};

// Detect active window and gather software intelligence
// Uses execFile with argument array to prevent injection (BUG-03 fix)
export async function detectSoftwareIntel(): Promise<SoftwareKnowledgeIntel | null> {
  try {
    // PowerShell script — no user input interpolated, safe to use as -Command
    const psScript = `
      Add-Type -TypeDefinition '
        using System;
        using System.Runtime.InteropServices;
        public class WinAPI {
          [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
          [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
          [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
        }
      ';
      $hwnd = [WinAPI]::GetForegroundWindow()
      $sb = New-Object System.Text.StringBuilder 256
      [WinAPI]::GetWindowText($hwnd, $sb, 256) | Out-Null
      $pid = 0
      [WinAPI]::GetWindowThreadProcessId($hwnd, [ref]$pid) | Out-Null
      $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
      if ($proc) {
        Write-Output "TITLE=$($sb.ToString())"
        Write-Output "PROC=$($proc.ProcessName)"
        Write-Output "EXE=$($proc.Path)"
      }
    `.trim();

    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      timeout: 3000,
      windowsHide: true,
    });

    const titleMatch = stdout.match(/TITLE=(.+)/);
    const procMatch = stdout.match(/PROC=(.+)/);
    const exeMatch = stdout.match(/EXE=(.+)/);

    const title = titleMatch?.[1]?.trim() || '';
    const procName = procMatch?.[1]?.trim() || '';
    const exePath = exeMatch?.[1]?.trim() || '';

    log.info('Active window:', title, 'process:', procName, 'exe:', exePath);

    if (!procName) {
      log.info('No process name found');
      return null;
    }

    // Skip our own Electron windows — detecting ourselves wastes a PowerShell
    // round-trip and provides useless context to the LLM.
    const ownExe = process.execPath.toLowerCase();
    const ownName = ownExe.split(/[/\\]/).pop()?.replace(/\.exe$/i, '') || '';
    if (
      procName.toLowerCase() === ownName ||
      exePath.toLowerCase() === ownExe ||
      title.toLowerCase().includes('dyc pointer')
    ) {
      log.info('Skipping own window:', title);
      return null;
    }

    // Check cache (LRU)
    const cached = cacheGet(procName);
    if (cached) {
      log.info('Cache hit for:', procName);
      return cached;
    }

    // Build knowledge
    const knowledge: SoftwareKnowledgeIntel = {
      name: procName,
      executable: exePath,
      description: title,
    };

    // Try to find CLI-Anything skills for this software
    const skills = await findCLIAnythingSkills(procName);
    if (skills.length > 0) {
      knowledge.skills = skills;
    }

    // Get common actions for known software (多维度匹配)
    knowledge.commonActions = getCommonActions(procName, title, exePath);

    // Cache the result (LRU bounded)
    cacheSet(procName, knowledge);

    return knowledge;
  } catch (err) {
    log.error('Detection failed:', err);
    return null;
  }
}

async function findCLIAnythingSkills(_processName: string): Promise<string[]> {
  // CLI-Anything skills directory removed — no external skill data available
  return [];
}

// Get common actions for known software
// 多维度匹配：进程名、窗口标题关键词、exe路径关键词
// 提取为模块级常量，避免每次调用都创建对象
const SOFTWARE_ACTIONS: Record<string, { keywords: string[]; actions: string[] }> = {
  'blender': {
      keywords: ['blender'],
      actions: ['Create mesh', 'Edit mode', 'Add modifier', 'Render', 'Export'],
    },
    'photoshop': {
      keywords: ['photoshop', 'adobe photoshop'],
      actions: ['Open file', 'Select tool', 'Apply filter', 'Save as', 'Export'],
    },
    'excel': {
      keywords: ['excel', 'microsoft excel'],
      actions: ['Create spreadsheet', 'Insert formula', 'Format cells', 'Create chart', 'Print'],
    },
    'word': {
      keywords: ['word', 'microsoft word'],
      actions: ['Create document', 'Insert image', 'Format text', 'Add table', 'Save'],
    },
    'powerpoint': {
      keywords: ['powerpoint', 'microsoft powerpoint', 'ppt'],
      actions: ['Create slide', 'Add image', 'Apply theme', 'Start slideshow', 'Export'],
    },
    'chrome': {
      keywords: ['chrome', 'google chrome'],
      actions: ['Open tab', 'Navigate to URL', 'Bookmark page', 'Download file', 'Clear history'],
    },
    'vscode': {
      keywords: ['vscode', 'visual studio code', 'code'],
      actions: ['Open file', 'Search in files', 'Run code', 'Debug', 'Install extension'],
    },
    '3dsmax': {
      keywords: ['3dsmax', '3ds max', '3dmax', 'autodesk 3ds'],
      actions: ['Create geometry', 'Apply modifier', 'Set materials', 'Render scene', 'Export model'],
    },
    'autocad': {
      keywords: ['autocad', 'auto cad', 'autodesk autocad'],
      actions: ['Draw line', 'Add dimension', 'Create layer', 'Plot drawing', 'Export PDF'],
    },
    'illustrator': {
      keywords: ['illustrator', 'adobe illustrator', 'ai'],
      actions: ['Create shape', 'Apply effect', 'Export artboard', 'Use pen tool', 'Group objects'],
    },
    'premiere': {
      keywords: ['premiere', 'adobe premiere', 'pr'],
      actions: ['Import media', 'Cut clip', 'Add transition', 'Export video', 'Add text'],
    },
    'aftereffects': {
      keywords: ['after effects', 'aftereffects', 'ae'],
      actions: ['Create composition', 'Add effect', 'Keyframe animation', 'Render', 'Pre-compose'],
    },
    'maya': {
      keywords: ['maya', 'autodesk maya'],
      actions: ['Create polygon', 'Apply shader', 'Set keyframe', 'Render', 'Export'],
    },
    'substance': {
      keywords: ['substance painter', 'substance designer', 'substance'],
      actions: ['Paint texture', 'Add layer', 'Apply material', 'Export maps', 'Bake textures'],
    },
    'unity': {
      keywords: ['unity', 'unity editor'],
      actions: ['Create game object', 'Add component', 'Play mode', 'Build project', 'Import asset'],
    },
    'unreal': {
      keywords: ['unreal', 'unreal engine', 'ue5', 'ue4'],
      actions: ['Create actor', 'Add blueprint', 'Play simulation', 'Build lighting', 'Package project'],
    },
    'figma': {
      keywords: ['figma'],
      actions: ['Create frame', 'Add component', 'Auto layout', 'Prototype', 'Export design'],
    },
    'notepad': {
      keywords: ['notepad', 'notepad++'],
      actions: ['Open file', 'Find text', 'Replace text', 'Save file'],
    },
    'terminal': {
      keywords: ['terminal', 'cmd', 'powershell', 'windowsterminal', 'git bash'],
      actions: ['Run command', 'Navigate directory', 'List files', 'Kill process'],
    },
    'explorer': {
      keywords: ['explorer', 'file explorer'],
      actions: ['Navigate folder', 'Create file', 'Copy/Paste', 'Search files', 'Properties'],
    },
    'edge': {
      keywords: ['msedge', 'microsoft edge', 'edge'],
      actions: ['Open tab', 'Navigate to URL', 'Bookmark page', 'Download file', 'Collections'],
    },
    'firefox': {
      keywords: ['firefox', 'mozilla firefox'],
      actions: ['Open tab', 'Navigate to URL', 'Bookmark page', 'Download file', 'Container tab'],
    },
    'wechat': {
      keywords: ['wechat', 'weixin', '微信'],
      actions: ['Send message', 'Open chat', 'Send file', 'Video call'],
    },
    'dingtalk': {
      keywords: ['dingtalk', '钉钉'],
      actions: ['Send message', 'Start meeting', 'Send file', 'Approve request'],
    },
    'feishu': {
      keywords: ['feishu', 'lark', '飞书'],
      actions: ['Send message', 'Create doc', 'Start meeting', 'Send file'],
    },
    'trae': {
      keywords: ['trae'],
      actions: ['Open file', 'Search code', 'Run task', 'Edit code', 'Terminal'],
    },
    'cursor': {
      keywords: ['cursor'],
      actions: ['Open file', 'AI chat', 'Run code', 'Edit code', 'Terminal'],
    },
};

function getCommonActions(processName: string, windowTitle?: string, exePath?: string): string[] {
  const lower = processName.toLowerCase().replace(/\.exe$/, '');
  const titleLower = (windowTitle || '').toLowerCase();
  const exeLower = (exePath || '').toLowerCase();

  for (const [, value] of Object.entries(SOFTWARE_ACTIONS)) {
    // 匹配进程名
    if (lower.includes(value.keywords[0]) || value.keywords.some(k => lower.includes(k))) {
      return value.actions;
    }
    // 匹配窗口标题
    if (titleLower && value.keywords.some(k => titleLower.includes(k))) {
      return value.actions;
    }
    // 匹配 exe 路径
    if (exeLower && value.keywords.some(k => exeLower.includes(k))) {
      return value.actions;
    }
  }

  return [];
}

// Build context string from software intelligence data
export function buildSoftwareContext(knowledge: SoftwareKnowledgeIntel): string {
  let context = `\n\n[ACTIVE SOFTWARE: ${knowledge.name}]`;
  if (knowledge.description) {
    context += `\nWindow: ${knowledge.description}`;
  }
  if (knowledge.executable) {
    context += `\nExecutable: ${knowledge.executable}`;
  }
  if (knowledge.commonActions && knowledge.commonActions.length > 0) {
    context += `\nCommon actions: ${knowledge.commonActions.join(', ')}`;
  }
  if (knowledge.skills && knowledge.skills.length > 0) {
    context += `\nKnown capabilities: ${knowledge.skills.join(' | ')}`;
  }
  return context;
}
