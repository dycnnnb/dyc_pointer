/**
 * Skills 系统 — 基于 CLI-Anything 的 SKILL.md 格式
 *
 * 每个 Skill 是一个 YAML/Markdown 定义文件，描述：
 * - 软件名称、可执行路径
 * - 可用操作（命令、快捷键、菜单路径）
 * - 参数定义
 *
 * AI 检测到用户在用某个软件时，自动加载对应的 Skill，
 * 知道如何操作该软件。
 */

import { createLogger } from '../log/logger';
import { mcpRegistry, type McpToolDefinition, type McpToolResult } from '../mcp/registry';

const log = createLogger('skills');

// ============================================================
// 类型定义
// ============================================================

export type SkillAction = {
  name: string;           // 操作名，如 "new_tab"
  description: string;    // 描述，如 "新建标签页"
  shortcut?: string;      // 快捷键，如 "ctrl+t"
  menuPath?: string;      // 菜单路径，如 "File > New Tab"
  command?: string;       // CLI 命令（如有）
  params?: Array<{
    name: string;
    type: 'string' | 'number' | 'boolean';
    description: string;
    required?: boolean;
  }>;
};

export type Skill = {
  id: string;             // 唯一标识，如 "chrome"
  name: string;           // 显示名，如 "Google Chrome"
  processNames: string[]; // 进程名匹配，如 ["chrome", "google chrome"]
  description: string;    // 简短描述
  category: string;       // 分类：browser, editor, office, dev, social, finance
  actions: SkillAction[];
};

// ============================================================
// 内置 Skills
// ============================================================

const BUILT_IN_SKILLS: Skill[] = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    processNames: ['chrome'],
    description: '网页浏览器',
    category: 'browser',
    actions: [
      { name: 'new_tab', description: '新建标签页', shortcut: 'ctrl+t' },
      { name: 'close_tab', description: '关闭当前标签页', shortcut: 'ctrl+w' },
      { name: 'reopen_tab', description: '重新打开关闭的标签页', shortcut: 'ctrl+shift+t' },
      { name: 'next_tab', description: '切换到下一个标签页', shortcut: 'ctrl+tab' },
      { name: 'prev_tab', description: '切换到上一个标签页', shortcut: 'ctrl+shift+tab' },
      { name: 'go_back', description: '后退', shortcut: 'alt+left' },
      { name: 'go_forward', description: '前进', shortcut: 'alt+right' },
      { name: 'find', description: '页面内搜索', shortcut: 'ctrl+f' },
      { name: 'address_bar', description: '聚焦地址栏', shortcut: 'ctrl+l' },
      { name: 'bookmark', description: '收藏当前页面', shortcut: 'ctrl+d' },
      { name: 'devtools', description: '打开开发者工具', shortcut: 'f12' },
      { name: 'refresh', description: '刷新页面', shortcut: 'f5' },
      { name: 'hard_refresh', description: '强制刷新（清除缓存）', shortcut: 'ctrl+shift+r' },
      { name: 'zoom_in', description: '放大', shortcut: 'ctrl+plus' },
      { name: 'zoom_out', description: '缩小', shortcut: 'ctrl+minus' },
      { name: 'zoom_reset', description: '重置缩放', shortcut: 'ctrl+0' },
    ],
  },
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    processNames: ['code', 'vscode'],
    description: '代码编辑器',
    category: 'dev',
    actions: [
      { name: 'command_palette', description: '命令面板', shortcut: 'ctrl+shift+p' },
      { name: 'quick_open', description: '快速打开文件', shortcut: 'ctrl+p' },
      { name: 'terminal', description: '切换终端', shortcut: 'ctrl+`' },
      { name: 'new_terminal', description: '新建终端', shortcut: 'ctrl+shift+`' },
      { name: 'save', description: '保存文件', shortcut: 'ctrl+s' },
      { name: 'save_all', description: '保存所有文件', shortcut: 'ctrl+shift+s' },
      { name: 'find', description: '搜索', shortcut: 'ctrl+f' },
      { name: 'find_replace', description: '搜索替换', shortcut: 'ctrl+h' },
      { name: 'find_in_files', description: '全局搜索', shortcut: 'ctrl+shift+f' },
      { name: 'go_to_line', description: '跳转到行', shortcut: 'ctrl+g' },
      { name: 'toggle_sidebar', description: '切换侧边栏', shortcut: 'ctrl+b' },
      { name: 'split_editor', description: '拆分编辑器', shortcut: 'ctrl+\\' },
      { name: 'format', description: '格式化代码', shortcut: 'shift+alt+f' },
      { name: 'debug_start', description: '开始调试', shortcut: 'f5' },
      { name: 'debug_stop', description: '停止调试', shortcut: 'shift+f5' },
    ],
  },
  {
    id: 'explorer',
    name: 'Windows 文件资源管理器',
    processNames: ['explorer'],
    description: '文件管理器',
    category: 'system',
    actions: [
      { name: 'address_bar', description: '聚焦地址栏', shortcut: 'ctrl+l' },
      { name: 'new_folder', description: '新建文件夹', shortcut: 'ctrl+shift+n' },
      { name: 'copy', description: '复制', shortcut: 'ctrl+c' },
      { name: 'paste', description: '粘贴', shortcut: 'ctrl+v' },
      { name: 'cut', description: '剪切', shortcut: 'ctrl+x' },
      { name: 'delete', description: '删除', shortcut: 'delete' },
      { name: 'rename', description: '重命名', shortcut: 'f2' },
      { name: 'properties', description: '属性', shortcut: 'alt+enter' },
      { name: 'up', description: '上级目录', shortcut: 'alt+up' },
      { name: 'refresh', description: '刷新', shortcut: 'f5' },
    ],
  },
  {
    id: 'wechat',
    name: '微信',
    processNames: ['wechat', 'wechatapp'],
    description: '即时通讯',
    category: 'social',
    actions: [
      { name: 'search', description: '搜索联系人/消息', shortcut: 'ctrl+f' },
      { name: 'new_chat', description: '新建聊天', shortcut: 'ctrl+n' },
      { name: 'screenshot', description: '截图', shortcut: 'alt+a' },
      { name: 'send_file', description: '发送文件', shortcut: '' },
      { name: 'switch_chat', description: '切换聊天窗口', shortcut: 'ctrl+tab' },
    ],
  },
  {
    id: 'excel',
    name: 'Microsoft Excel',
    processNames: ['excel'],
    description: '电子表格',
    category: 'office',
    actions: [
      { name: 'save', description: '保存', shortcut: 'ctrl+s' },
      { name: 'new_workbook', description: '新建工作簿', shortcut: 'ctrl+n' },
      { name: 'find', description: '查找', shortcut: 'ctrl+f' },
      { name: 'replace', description: '替换', shortcut: 'ctrl+h' },
      { name: 'bold', description: '加粗', shortcut: 'ctrl+b' },
      { name: 'italic', description: '斜体', shortcut: 'ctrl+i' },
      { name: 'filter', description: '筛选', shortcut: 'ctrl+shift+l' },
      { name: 'insert_row', description: '插入行', shortcut: 'ctrl+shift+plus' },
      { name: 'delete_row', description: '删除行', shortcut: 'ctrl+minus' },
      { name: 'auto_sum', description: '自动求和', shortcut: 'alt+=' },
    ],
  },
  {
    id: 'word',
    name: 'Microsoft Word',
    processNames: ['winword'],
    description: '文字处理',
    category: 'office',
    actions: [
      { name: 'save', description: '保存', shortcut: 'ctrl+s' },
      { name: 'new_doc', description: '新建文档', shortcut: 'ctrl+n' },
      { name: 'find', description: '查找', shortcut: 'ctrl+f' },
      { name: 'replace', description: '替换', shortcut: 'ctrl+h' },
      { name: 'bold', description: '加粗', shortcut: 'ctrl+b' },
      { name: 'italic', description: '斜体', shortcut: 'ctrl+i' },
      { name: 'underline', description: '下划线', shortcut: 'ctrl+u' },
      { name: 'heading1', description: '标题1', shortcut: 'ctrl+shift+1' },
      { name: 'heading2', description: '标题2', shortcut: 'ctrl+shift+2' },
    ],
  },
  {
    id: 'terminal',
    name: 'Windows Terminal / PowerShell',
    processNames: ['windowsterminal', 'powershell', 'cmd'],
    description: '命令行终端',
    category: 'dev',
    actions: [
      { name: 'new_tab', description: '新建标签页', shortcut: 'ctrl+shift+t' },
      { name: 'close_tab', description: '关闭标签页', shortcut: 'ctrl+shift+w' },
      { name: 'copy', description: '复制选中内容', shortcut: 'ctrl+shift+c' },
      { name: 'paste', description: '粘贴', shortcut: 'ctrl+shift+v' },
      { name: 'clear', description: '清屏', command: 'clear' },
      { name: 'search', description: '搜索历史', shortcut: 'ctrl+shift+f' },
    ],
  },
  {
    id: 'notion',
    name: 'Notion',
    processNames: ['notion'],
    description: '笔记与知识管理',
    category: 'office',
    actions: [
      { name: 'new_page', description: '新建页面', shortcut: 'ctrl+n' },
      { name: 'search', description: '快速搜索', shortcut: 'ctrl+p' },
      { name: 'bold', description: '加粗', shortcut: 'ctrl+b' },
      { name: 'italic', description: '斜体', shortcut: 'ctrl+i' },
      { name: 'heading1', description: '标题1', shortcut: 'ctrl+shift+1' },
      { name: 'heading2', description: '标题2', shortcut: 'ctrl+shift+2' },
      { name: 'todo', description: '待办事项', shortcut: 'ctrl+shift+8' },
      { name: 'code_block', description: '代码块', shortcut: 'ctrl+alt+8' },
    ],
  },
  {
    id: 'figma',
    name: 'Figma',
    processNames: ['figma'],
    description: 'UI 设计与原型工具',
    category: 'design',
    actions: [
      { name: 'zoom_in', description: '放大', shortcut: 'ctrl+plus' },
      { name: 'zoom_out', description: '缩小', shortcut: 'ctrl+minus' },
      { name: 'zoom_fit', description: '适应画布', shortcut: 'shift+1' },
      { name: 'zoom_selection', description: '缩放到选中', shortcut: 'shift+2' },
      { name: 'group', description: '编组', shortcut: 'ctrl+g' },
      { name: 'ungroup', description: '取消编组', shortcut: 'ctrl+shift+g' },
      { name: 'frame', description: '新建画框', shortcut: 'f' },
      { name: 'rectangle', description: '矩形工具', shortcut: 'r' },
      { name: 'ellipse', description: '椭圆工具', shortcut: 'o' },
      { name: 'text', description: '文字工具', shortcut: 't' },
      { name: 'pen', description: '钢笔工具', shortcut: 'p' },
      { name: 'hand', description: '手型工具', shortcut: 'h' },
      { name: 'move', description: '移动工具', shortcut: 'v' },
      { name: 'copy', description: '复制', shortcut: 'ctrl+c' },
      { name: 'paste', description: '粘贴', shortcut: 'ctrl+v' },
      { name: 'duplicate', description: '原地复制', shortcut: 'ctrl+d' },
      { name: 'delete', description: '删除', shortcut: 'delete' },
      { name: 'undo', description: '撤销', shortcut: 'ctrl+z' },
      { name: 'redo', description: '重做', shortcut: 'ctrl+shift+z' },
      { name: 'search', description: '快速搜索', shortcut: 'ctrl+f' },
      { name: 'export', description: '导出', shortcut: 'ctrl+shift+e' },
      { name: 'components', description: '组件面板', shortcut: 'ctrl+shift+o' },
      { name: 'layers', description: '图层面板', shortcut: 'ctrl+shift+l' },
      { name: 'align_left', description: '左对齐', shortcut: 'ctrl+alt+l' },
      { name: 'align_center', description: '居中对齐', shortcut: 'ctrl+alt+c' },
      { name: 'align_right', description: '右对齐', shortcut: 'ctrl+alt+r' },
    ],
  },
  {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    processNames: ['idea64', 'idea', 'intellij'],
    description: 'Java/ Kotlin IDE',
    category: 'dev',
    actions: [
      { name: 'search_everywhere', description: '全局搜索', shortcut: 'shift+shift' },
      { name: 'action_search', description: '动作搜索', shortcut: 'ctrl+shift+a' },
      { name: 'navigate_class', description: '跳转到类', shortcut: 'ctrl+n' },
      { name: 'navigate_file', description: '跳转到文件', shortcut: 'ctrl+shift+n' },
      { name: 'navigate_symbol', description: '跳转到符号', shortcut: 'ctrl+alt+shift+n' },
      { name: 'find_usages', description: '查找用法', shortcut: 'alt+f7' },
      { name: 'go_to_implementation', description: '跳转到实现', shortcut: 'ctrl+alt+b' },
      { name: 'go_to_declaration', description: '跳转到声明', shortcut: 'ctrl+b' },
      { name: 'rename', description: '重命名', shortcut: 'shift+f6' },
      { name: 'quick_fix', description: '快速修复', shortcut: 'alt+enter' },
      { name: 'format_code', description: '格式化代码', shortcut: 'ctrl+alt+l' },
      { name: 'optimize_imports', description: '优化导入', shortcut: 'ctrl+alt+o' },
      { name: 'run', description: '运行', shortcut: 'shift+f10' },
      { name: 'debug', description: '调试', shortcut: 'shift+f9' },
      { name: 'terminal', description: '终端', shortcut: 'alt+f12' },
      { name: 'version_control', description: '版本控制', shortcut: 'alt+9' },
      { name: 'commit', description: '提交', shortcut: 'ctrl+k' },
      { name: 'push', description: '推送', shortcut: 'ctrl+shift+k' },
    ],
  },
  {
    id: 'pycharm',
    name: 'PyCharm',
    processNames: ['pycharm64', 'pycharm'],
    description: 'Python IDE',
    category: 'dev',
    actions: [
      { name: 'search_everywhere', description: '全局搜索', shortcut: 'shift+shift' },
      { name: 'action_search', description: '动作搜索', shortcut: 'ctrl+shift+a' },
      { name: 'navigate_class', description: '跳转到类', shortcut: 'ctrl+n' },
      { name: 'navigate_file', description: '跳转到文件', shortcut: 'ctrl+shift+n' },
      { name: 'navigate_symbol', description: '跳转到符号', shortcut: 'ctrl+alt+shift+n' },
      { name: 'find_usages', description: '查找用法', shortcut: 'alt+f7' },
      { name: 'rename', description: '重命名', shortcut: 'shift+f6' },
      { name: 'quick_fix', description: '快速修复', shortcut: 'alt+enter' },
      { name: 'format_code', description: '格式化代码', shortcut: 'ctrl+alt+l' },
      { name: 'run', description: '运行', shortcut: 'shift+f10' },
      { name: 'debug', description: '调试', shortcut: 'shift+f9' },
      { name: 'terminal', description: '终端', shortcut: 'alt+f12' },
    ],
  },
  {
    id: 'slack',
    name: 'Slack',
    processNames: ['slack'],
    description: '团队协作通讯',
    category: 'social',
    actions: [
      { name: 'search', description: '搜索', shortcut: 'ctrl+k' },
      { name: 'new_message', description: '新消息', shortcut: 'ctrl+n' },
      { name: 'channel_browser', description: '频道浏览', shortcut: 'ctrl+shift+l' },
      { name: 'dm_browser', description: '私信浏览', shortcut: 'ctrl+shift+k' },
      { name: 'unread', description: '未读消息', shortcut: 'ctrl+shift+a' },
      { name: 'star', description: '星标消息', shortcut: 'ctrl+shift+s' },
      { name: 'emoji_picker', description: '表情选择', shortcut: 'ctrl+shift+\\' },
      { name: 'bold', description: '加粗', shortcut: 'ctrl+b' },
      { name: 'italic', description: '斜体', shortcut: 'ctrl+i' },
      { name: 'code', description: '代码格式', shortcut: 'ctrl+shift+e' },
    ],
  },
  {
    id: 'discord',
    name: 'Discord',
    processNames: ['discord'],
    description: '语音与文字社区',
    category: 'social',
    actions: [
      { name: 'search', description: '搜索', shortcut: 'ctrl+f' },
      { name: 'mute', description: '静音切换', shortcut: 'ctrl+shift+m' },
      { name: 'deafen', description: '耳机切换', shortcut: 'ctrl+shift+d' },
      { name: 'channel_up', description: '上一个频道', shortcut: 'alt+up' },
      { name: 'channel_down', description: '下一个频道', shortcut: 'alt+down' },
      { name: 'mark_read', description: '标记已读', shortcut: 'escape' },
      { name: 'emoji_picker', description: '表情选择', shortcut: 'ctrl+e' },
      { name: 'gif_picker', description: 'GIF 选择', shortcut: 'ctrl+g' },
      { name: 'pin_messages', description: '固定消息', shortcut: '' },
    ],
  },
  {
    id: 'powerpoint',
    name: 'Microsoft PowerPoint',
    processNames: ['powerpnt', 'powerpoint'],
    description: '演示文稿',
    category: 'office',
    actions: [
      { name: 'new_slide', description: '新建幻灯片', shortcut: 'ctrl+m' },
      { name: 'save', description: '保存', shortcut: 'ctrl+s' },
      { name: 'find', description: '查找', shortcut: 'ctrl+f' },
      { name: 'replace', description: '替换', shortcut: 'ctrl+h' },
      { name: 'slideshow_start', description: '从头开始放映', shortcut: 'f5' },
      { name: 'slideshow_current', description: '从当前页放映', shortcut: 'shift+f5' },
      { name: 'slideshow_end', description: '结束放映', shortcut: 'escape' },
      { name: 'duplicate_slide', description: '复制幻灯片', shortcut: 'ctrl+d' },
      { name: 'bold', description: '加粗', shortcut: 'ctrl+b' },
      { name: 'italic', description: '斜体', shortcut: 'ctrl+i' },
      { name: 'underline', description: '下划线', shortcut: 'ctrl+u' },
      { name: 'insert_image', description: '插入图片', shortcut: '' },
      { name: 'insert_table', description: '插入表格', shortcut: '' },
    ],
  },
  {
    id: 'outlook',
    name: 'Microsoft Outlook',
    processNames: ['outlook'],
    description: '邮件与日程管理',
    category: 'office',
    actions: [
      { name: 'new_email', description: '新邮件', shortcut: 'ctrl+n' },
      { name: 'reply', description: '回复', shortcut: 'ctrl+r' },
      { name: 'reply_all', description: '全部回复', shortcut: 'ctrl+shift+r' },
      { name: 'forward', description: '转发', shortcut: 'ctrl+f' },
      { name: 'send', description: '发送', shortcut: 'ctrl+enter' },
      { name: 'search', description: '搜索', shortcut: 'ctrl+e' },
      { name: 'calendar', description: '日历视图', shortcut: 'ctrl+2' },
      { name: 'mail', description: '邮件视图', shortcut: 'ctrl+1' },
      { name: 'contacts', description: '联系人视图', shortcut: 'ctrl+3' },
      { name: 'tasks', description: '任务视图', shortcut: 'ctrl+4' },
    ],
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    processNames: ['msteams', 'teams'],
    description: '团队协作与视频会议',
    category: 'social',
    actions: [
      { name: 'search', description: '搜索', shortcut: 'ctrl+e' },
      { name: 'new_chat', description: '新聊天', shortcut: 'ctrl+n' },
      { name: 'mute', description: '静音切换', shortcut: 'ctrl+shift+m' },
      { name: 'video_toggle', description: '视频切换', shortcut: 'ctrl+shift+o' },
      { name: 'screen_share', description: '共享屏幕', shortcut: 'ctrl+shift+e' },
      { name: 'raise_hand', description: '举手', shortcut: 'ctrl+shift+l' },
      { name: 'chat_panel', description: '聊天面板', shortcut: 'ctrl+shift+c' },
      { name: 'teams_panel', description: '团队面板', shortcut: 'ctrl+shift+t' },
    ],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    processNames: ['cursor'],
    description: 'AI 代码编辑器',
    category: 'dev',
    actions: [
      { name: 'command_palette', description: '命令面板', shortcut: 'ctrl+shift+p' },
      { name: 'quick_open', description: '快速打开文件', shortcut: 'ctrl+p' },
      { name: 'ai_chat', description: 'AI 对话', shortcut: 'ctrl+l' },
      { name: 'ai_edit', description: 'AI 编辑', shortcut: 'ctrl+k' },
      { name: 'ai_inline', description: 'AI 内联编辑', shortcut: 'ctrl+i' },
      { name: 'terminal', description: '切换终端', shortcut: 'ctrl+`' },
      { name: 'save', description: '保存文件', shortcut: 'ctrl+s' },
      { name: 'find', description: '搜索', shortcut: 'ctrl+f' },
      { name: 'find_in_files', description: '全局搜索', shortcut: 'ctrl+shift+f' },
      { name: 'format', description: '格式化代码', shortcut: 'shift+alt+f' },
      { name: 'debug_start', description: '开始调试', shortcut: 'f5' },
    ],
  },
  {
    id: 'finder',
    name: 'macOS Finder',
    processNames: ['finder'],
    description: 'macOS 文件管理器',
    category: 'system',
    actions: [
      { name: 'new_finder_window', description: '新 Finder 窗口', shortcut: 'cmd+n' },
      { name: 'new_folder', description: '新建文件夹', shortcut: 'cmd+shift+n' },
      { name: 'get_info', description: '显示简介', shortcut: 'cmd+i' },
      { name: 'copy', description: '复制', shortcut: 'cmd+c' },
      { name: 'paste', description: '粘贴', shortcut: 'cmd+v' },
      { name: 'move_to_trash', description: '移到废纸篓', shortcut: 'cmd+delete' },
      { name: 'go_to_folder', description: '前往文件夹', shortcut: 'cmd+shift+g' },
      { name: 'search', description: '搜索', shortcut: 'cmd+f' },
      { name: 'column_view', description: '分栏视图', shortcut: 'cmd+3' },
      { name: 'icon_view', description: '图标视图', shortcut: 'cmd+1' },
      { name: 'list_view', description: '列表视图', shortcut: 'cmd+2' },
    ],
  },
];

// ============================================================
// Skill Registry
// ============================================================

class SkillRegistry {
  private skills = new Map<string, Skill>();
  private processIndex = new Map<string, string>(); // processName → skillId

  constructor() {
    for (const skill of BUILT_IN_SKILLS) {
      this.register(skill);
    }
  }

  register(skill: Skill): void {
    this.skills.set(skill.id, skill);
    for (const proc of skill.processNames) {
      this.processIndex.set(proc.toLowerCase(), skill.id);
    }
    log.info('Registered skill:', skill.id, `(${skill.actions.length} actions)`);
  }

  /** 根据进程名查找 Skill */
  findByProcess(processName: string): Skill | null {
    const id = this.processIndex.get(processName.toLowerCase());
    return id ? this.skills.get(id) || null : null;
  }

  /** 获取所有 Skills */
  listAll(): Skill[] {
    return Array.from(this.skills.values());
  }

  /** 获取指定 Skill */
  get(id: string): Skill | null {
    return this.skills.get(id) || null;
  }

  /** 执行 Skill action（返回快捷键序列） */
  executeAction(skillId: string, actionName: string): string | null {
    const skill = this.skills.get(skillId);
    if (!skill) return null;
    const action = skill.actions.find(a => a.name === actionName);
    if (!action) return null;
    return action.shortcut || action.command || null;
  }

  /** 生成 Skill 描述文本（给 LLM prompt 用） */
  generateSkillPrompt(activeProcessName?: string): string {
    const lines = ['\n=== SOFTWARE SKILLS ==='];

    // 如果有活跃进程，优先展示对应 Skill
    if (activeProcessName) {
      const activeSkill = this.findByProcess(activeProcessName);
      if (activeSkill) {
        lines.push(`[ACTIVE: ${activeSkill.name}]`);
        for (const action of activeSkill.actions) {
          const shortcut = action.shortcut ? ` → ${action.shortcut}` : '';
          lines.push(`  ${action.name}: ${action.description}${shortcut}`);
        }
        lines.push('');
      }
    }

    // 其他 Skills 简略列出
    lines.push('[OTHER AVAILABLE SKILLS]');
    for (const skill of this.skills.values()) {
      if (activeProcessName && this.findByProcess(activeProcessName)?.id === skill.id) continue;
      lines.push(`- ${skill.id} (${skill.name}): ${skill.actions.length} actions — ${skill.description}`);
    }

    lines.push('');
    lines.push('To execute a skill action, use: [GHOST]{"action":"keyPress","keys":"ctrl+t"}[/GHOST]');
    lines.push('=== END SKILLS ===\n');

    return lines.join('\n');
  }
}

export const skillRegistry = new SkillRegistry();

// ============================================================
// 注册为 MCP Tool — skill_execute
// ============================================================

const skillExecuteDef: McpToolDefinition = {
  name: 'skill_execute',
  description: '执行软件操作技能（查找快捷键、执行操作）',
  category: 'skill',
  parameters: [
    { name: 'software', type: 'string', description: '软件ID，如 chrome、vscode、wechat', required: true },
    { name: 'action', type: 'string', description: '操作名，如 new_tab、save、find', required: true },
  ],
};

async function handleSkillExecute(params: Record<string, unknown>): Promise<McpToolResult> {
  const software = String(params.software);
  const action = String(params.action);
  const skill = skillRegistry.get(software);
  if (!skill) {
    return { success: false, error: `未找到软件: ${software}。可用: ${skillRegistry.listAll().map(s => s.id).join(', ')}` };
  }
  const shortcut = skillRegistry.executeAction(software, action);
  if (!shortcut) {
    const available = skill.actions.map(a => a.name).join(', ');
    return { success: false, error: `未找到操作: ${action}。可用: ${available}` };
  }
  return {
    success: true,
    data: { software, action, shortcut },
    display: `${skill.name} → ${action}: ${shortcut}`,
  };
}

const skillListDef: McpToolDefinition = {
  name: 'skill_list',
  description: '列出所有可用的软件技能',
  category: 'skill',
  parameters: [
    { name: 'software', type: 'string', description: '软件ID（可选，查看特定软件的操作）', required: false },
  ],
};

async function handleSkillList(params: Record<string, unknown>): Promise<McpToolResult> {
  const software = params.software ? String(params.software) : null;
  if (software) {
    const skill = skillRegistry.get(software);
    if (!skill) {
      return { success: false, error: `未找到软件: ${software}` };
    }
    return {
      success: true,
      data: skill.actions,
      display: skill.actions.map(a => `${a.name}: ${a.description}${a.shortcut ? ` (${a.shortcut})` : ''}`).join('\n'),
    };
  }
  const skills = skillRegistry.listAll();
  return {
    success: true,
    data: skills.map(s => ({ id: s.id, name: s.name, actions: s.actions.length })),
    display: skills.map(s => `- ${s.id} (${s.name}): ${s.actions.length} actions`).join('\n'),
  };
}

export function registerSkillTools(): void {
  log.info('Registering skill tools');
  mcpRegistry.register(skillExecuteDef, handleSkillExecute);
  mcpRegistry.register(skillListDef, handleSkillList);
}
