/**
 * SlashCommandPanel — "/" 快捷指令弹出面板
 *
 * 当用户在输入框开头输入 "/" 时弹出，提供：
 * 1. 内置快捷指令（/skills, /mcp, /market, /settings 等）
 * 2. Skills 列表 — 快速查看和激活
 * 3. MCP 工具列表 — 快速查看和调用
 * 4. 市场 Skills — 搜索和安装
 *
 * 支持键盘导航（上下箭头 + Enter 选择）
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ipc } from '../lib/ipc';

// ─── 类型 ─────────────────────────────────────────────

type CommandType = 'builtin' | 'skill' | 'mcp' | 'market';

export type CommandItem = {
  id: string;
  type: CommandType;
  name: string;
  description: string;
  icon: string;
  /** 选择后的行为 */
  action: 'prompt' | 'navigate' | 'install';
  /** 如果是 prompt 类型，插入的文本 */
  promptText?: string;
  /** 额外数据 */
  extra?: Record<string, string>;
};

// ─── 内置指令 ─────────────────────────────────────────

const BUILTIN_COMMANDS: CommandItem[] = [
  {
    id: 'cmd-skills',
    type: 'builtin',
    name: '/skills',
    description: '查看已安装的 Skills',
    icon: '🧩',
    action: 'prompt',
    promptText: '列出我所有可用的 Skills 和它们的功能',
  },
  {
    id: 'cmd-mcp',
    type: 'builtin',
    name: '/mcp',
    description: '查看 MCP 工具',
    icon: '🔌',
    action: 'prompt',
    promptText: '列出我所有可用的 MCP 工具和它们的用途',
  },
  {
    id: 'cmd-market',
    type: 'builtin',
    name: '/market',
    description: '打开 Skills 市场',
    icon: '🏪',
    action: 'navigate',
  },
  {
    id: 'cmd-settings',
    type: 'builtin',
    name: '/settings',
    description: '打开设置',
    icon: '⚙️',
    action: 'navigate',
  },
  {
    id: 'cmd-screen',
    type: 'builtin',
    name: '/screen',
    description: '看看屏幕上有什么',
    icon: '👀',
    action: 'prompt',
    promptText: '帮我看看屏幕上有什么，我该怎么操作',
  },
  {
    id: 'cmd-help',
    type: 'builtin',
    name: '/help',
    description: '查看所有快捷指令',
    icon: '❓',
    action: 'prompt',
    promptText: '介绍你自己的功能和可用的快捷指令',
  },
];

// ─── 组件 ─────────────────────────────────────────────

type SlashCommandPanelProps = {
  /** 当前输入文本（用于过滤） */
  query: string;
  /** 选择指令后的回调 */
  onSelect: (item: CommandItem) => void;
  /** 关闭面板 */
  onClose: () => void;
};

export function SlashCommandPanel({ query, onSelect, onClose }: SlashCommandPanelProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [skillsList, setSkillsList] = useState<CommandItem[]>([]);
  const [mcpToolsList, setMcpToolsList] = useState<CommandItem[]>([]);
  const [marketSkills, setMarketSkills] = useState<CommandItem[]>([]);
  const [activeTab, setActiveTab] = useState<CommandType>('builtin');
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // 解析查询：/xxx 中的 xxx
  const searchTerm = query.startsWith('/') ? query.slice(1).toLowerCase() : '';

  // 延迟加载 skills/mcp/market 数据
  useEffect(() => {
    if (activeTab === 'skill' && skillsList.length === 0) {
      setLoading(true);
      ipc.getSkillsList().then(list => {
        setSkillsList(list.map(s => ({
          id: `skill-${s.id}`,
          type: 'skill' as CommandType,
          name: s.name,
          description: `${s.category} · ${s.actionCount} 个操作`,
          icon: '🧩',
          action: 'prompt' as const,
          promptText: `使用 ${s.name} Skill：帮我${s.actions[0]?.description || '完成操作'}`,
          extra: { skillId: s.id, category: s.category },
        })));
      }).catch(() => {}).finally(() => setLoading(false));
    }
    if (activeTab === 'mcp' && mcpToolsList.length === 0) {
      setLoading(true);
      ipc.getMcpToolsList().then(list => {
        setMcpToolsList(list.map(t => ({
          id: `mcp-${t.name}`,
          type: 'mcp' as CommandType,
          name: t.name,
          description: t.description || t.category,
          icon: '🔌',
          action: 'prompt' as const,
          promptText: `使用 MCP 工具 ${t.name}：${t.description}`,
          extra: { category: t.category },
        })));
      }).catch(() => {}).finally(() => setLoading(false));
    }
    if (activeTab === 'market' && marketSkills.length === 0) {
      setLoading(true);
      ipc.getMarketFeatured().then(list => {
        setMarketSkills(list.map(s => ({
          id: `market-${s.id}`,
          type: 'market' as CommandType,
          name: s.name,
          description: s.description,
          icon: '🏪',
          action: 'install' as const,
          extra: {
            skillId: s.id,
            category: s.category,
            stars: s.stars,
            installed: s.installed ? 'true' : 'false',
          },
        })));
      }).catch(() => {}).finally(() => setLoading(false));
    }
  }, [activeTab, skillsList.length, mcpToolsList.length, marketSkills.length]);

  // 当前 tab 的列表
  const currentList = useMemo(() => {
    let list: CommandItem[];
    switch (activeTab) {
      case 'builtin': list = BUILTIN_COMMANDS; break;
      case 'skill': list = skillsList; break;
      case 'mcp': list = mcpToolsList; break;
      case 'market': list = marketSkills; break;
      default: list = BUILTIN_COMMANDS;
    }
    // 按搜索词过滤
    if (searchTerm) {
      list = list.filter(item =>
        item.name.toLowerCase().includes(searchTerm) ||
        item.description.toLowerCase().includes(searchTerm)
      );
    }
    return list;
  }, [activeTab, skillsList, mcpToolsList, marketSkills, searchTerm]);

  // 重置选中索引
  useEffect(() => {
    setSelectedIndex(0);
  }, [activeTab, searchTerm]);

  // 键盘导航
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(i => Math.min(i + 1, currentList.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (currentList[selectedIndex]) {
        onSelect(currentList[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const tabs: CommandType[] = ['builtin', 'skill', 'mcp', 'market'];
      const idx = tabs.indexOf(activeTab);
      setActiveTab(tabs[(idx + 1) % tabs.length]);
    }
  }, [currentList, selectedIndex, onSelect, onClose, activeTab]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // 滚动到选中项
  useEffect(() => {
    if (listRef.current) {
      const selected = listRef.current.children[selectedIndex] as HTMLElement;
      selected?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  const tabs: Array<{ id: CommandType; label: string; icon: string }> = [
    { id: 'builtin', label: '指令', icon: '⚡' },
    { id: 'skill', label: 'Skills', icon: '🧩' },
    { id: 'mcp', label: 'MCP', icon: '🔌' },
    { id: 'market', label: '市场', icon: '🏪' },
  ];

  return (
    <div
      className="absolute bottom-full left-0 right-0 mb-2 rounded-xl overflow-hidden"
      style={{
        background: 'rgba(14,16,37,0.95)',
        border: '1px solid rgba(255,255,255,0.08)',
        boxShadow: '0 -8px 32px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.04)',
        maxHeight: '360px',
        zIndex: 100,
      }}
    >
      {/* Tab 栏 */}
      <div
        className="flex items-center gap-1 px-3 py-2"
        style={{
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          background: 'rgba(255,255,255,0.02)',
        }}
      >
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className="px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors"
            style={{
              background: activeTab === tab.id ? 'rgba(99,102,241,0.2)' : 'transparent',
              border: activeTab === tab.id ? '1px solid rgba(99,102,241,0.3)' : '1px solid transparent',
              color: activeTab === tab.id ? 'rgba(165,180,252,0.95)' : 'rgba(255,255,255,0.35)',
            }}
          >
            <span className="mr-1">{tab.icon}</span>
            {tab.label}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-white/15">Tab 切换 · ↑↓ 选择 · Enter 确认</span>
      </div>

      {/* 列表 */}
      <div
        ref={listRef}
        className="overflow-y-auto py-1"
        style={{ maxHeight: '300px', scrollbarWidth: 'thin' }}
      >
        {loading ? (
          <div className="px-4 py-3 text-[12px] text-white/30">加载中...</div>
        ) : currentList.length === 0 ? (
          <div className="px-4 py-3 text-[12px] text-white/30">
            {searchTerm ? `没有匹配 "${searchTerm}" 的结果` : '暂无数据'}
          </div>
        ) : (
          currentList.map((item, index) => (
            <button
              key={item.id}
              onClick={() => onSelect(item)}
              onMouseEnter={() => setSelectedIndex(index)}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors"
              style={{
                background: index === selectedIndex ? 'rgba(99,102,241,0.1)' : 'transparent',
              }}
            >
              <span className="text-base flex-shrink-0">{item.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] text-white/85 font-medium">{item.name}</span>
                  {item.extra?.stars && (
                    <span className="text-[10px] text-white/25">★ {item.extra.stars}</span>
                  )}
                  {item.extra?.installed === 'true' && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded" style={{
                      background: 'rgba(52,211,153,0.1)',
                      color: 'rgba(52,211,153,0.7)',
                    }}>已安装</span>
                  )}
                </div>
                <div className="text-[11px] text-white/35 truncate">{item.description}</div>
              </div>
              {item.action === 'install' && item.extra?.installed !== 'true' && (
                <span className="text-[10px] px-2 py-0.5 rounded-md flex-shrink-0" style={{
                  background: 'rgba(52,211,153,0.08)',
                  border: '1px solid rgba(52,211,153,0.15)',
                  color: 'rgba(52,211,153,0.7)',
                }}>安装</span>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

// ─── 工具函数 ─────────────────────────────────────────

/** 判断输入是否应该显示快捷指令面板 */
export function shouldShowSlashPanel(input: string): boolean {
  // 输入以 / 开头，且只有 / 或 /xxx（不超过 20 字符）
  return input.startsWith('/') && input.length <= 20;
}
