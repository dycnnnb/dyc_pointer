/**
 * Electron IPC 封装 — websites 介绍页与 Electron 主进程通信
 *
 * 双部署兼容：
 * - Electron 内嵌：window.electronAPI 由 preload.ts 注入，调用 IPC 获取真实数据
 * - 独立网站（Cloudflare Pages）：window.electronAPI 不存在，返回默认值
 *
 * 所有函数均返回 Promise，调用方无需关心运行环境。
 */

export type AboutInfo = {
  version: string;
  buildTime: string;
  groundingStatus: boolean;
  knowledgeBaseCount: number;
};

export type AboutStats = {
  memoryCount: number;
  photoCount: number;
  notebookCount: number;
};

export type AboutShortcuts = {
  triggers: string[];
};

// 默认值（独立网站部署时使用）
const DEFAULT_INFO: AboutInfo = {
  version: '0.0.0',
  buildTime: '',
  groundingStatus: false,
  knowledgeBaseCount: 0,
};

const DEFAULT_STATS: AboutStats = {
  memoryCount: 0,
  photoCount: 0,
  notebookCount: 0,
};

const DEFAULT_SHORTCUTS: AboutShortcuts = {
  triggers: [
    '双击鼠标中键 — 快速召唤 AI 助手',
    '长按右 Ctrl (CtrlRight) 200ms — 释放后触发 AI 模式',
  ],
};

// 判断是否在 Electron 环境中运行
function isElectron(): boolean {
  return typeof window !== 'undefined' && !!(window as any).electronAPI;
}

function getApi(): any | null {
  if (!isElectron()) return null;
  return (window as any).electronAPI;
}

/** 获取版本号、构建时间、grounding 状态、知识库数量 */
export async function getAboutInfo(): Promise<AboutInfo> {
  const api = getApi();
  if (!api) return DEFAULT_INFO;
  try {
    return await api.getAboutInfo();
  } catch {
    return DEFAULT_INFO;
  }
}

/** 获取对话记忆数、照片数、Notebook 笔记数 */
export async function getAboutStats(): Promise<AboutStats> {
  const api = getApi();
  if (!api) return DEFAULT_STATS;
  try {
    return await api.getAboutStats();
  } catch {
    return DEFAULT_STATS;
  }
}

/** 获取触发方式说明数组 */
export async function getShortcuts(): Promise<AboutShortcuts> {
  const api = getApi();
  if (!api) return DEFAULT_SHORTCUTS;
  try {
    return await api.getShortcuts();
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}
