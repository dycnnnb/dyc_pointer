/**
 * 内置 MCP Tools — 记忆搜索
 *
 * 基于 claude-mem 的记忆系统，增强 AI_pointer 的 memory.ts。
 * 支持观察存储、记忆搜索、上下文注入。
 */

import { createLogger } from '../log/logger';
import { mcpRegistry, type McpToolDefinition, type McpToolResult } from './registry';
import { searchMemory, addObservation, getRecentObservations } from '../database/memory-observations';

const log = createLogger('mcp-memory');

// ============================================================
// 记忆搜索
// ============================================================

const memorySearchDef: McpToolDefinition = {
  name: 'memory_search',
  description: '搜索历史记忆/对话记录（"上次我查的茅台股价是多少？"）',
  category: 'memory',
  parameters: [
    { name: 'query', type: 'string', description: '搜索关键词', required: true },
    { name: 'limit', type: 'number', description: '返回条数，默认5', required: false },
  ],
};

async function handleMemorySearch(params: Record<string, unknown>): Promise<McpToolResult> {
  const query = String(params.query);
  const limit = Number(params.limit) || 5;
  try {
    const results = await searchMemory(query, limit);
    if (results.length === 0) {
      return { success: false, error: `未找到与 "${query}" 相关的记忆` };
    }
    return {
      success: true,
      data: results,
      display: results.map((r: any, i: number) => `${i + 1}. [${r.timestamp || r.created_at}] ${r.content || r.text}`).join('\n'),
    };
  } catch (err) {
    return { success: false, error: `记忆搜索失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 添加观察
// ============================================================

const memoryObserveDef: McpToolDefinition = {
  name: 'memory_observe',
  description: '记录一条观察/事实到记忆库（重要信息、用户偏好等）',
  category: 'memory',
  parameters: [
    { name: 'content', type: 'string', description: '观察内容', required: true },
    { name: 'type', type: 'string', description: '类型', required: false, enum: ['fact', 'preference', 'task', 'note'] },
  ],
};

async function handleMemoryObserve(params: Record<string, unknown>): Promise<McpToolResult> {
  const content = String(params.content);
  const type = String(params.type || 'note');
  try {
    await addObservation({ content, type });
    return {
      success: true,
      display: `已记录: ${content}`,
    };
  } catch (err) {
    return { success: false, error: `记忆记录失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 最近记忆
// ============================================================

const memoryRecentDef: McpToolDefinition = {
  name: 'memory_recent',
  description: '获取最近的记忆/观察记录',
  category: 'memory',
  parameters: [
    { name: 'limit', type: 'number', description: '返回条数，默认10', required: false },
  ],
};

async function handleMemoryRecent(params: Record<string, unknown>): Promise<McpToolResult> {
  const limit = Number(params.limit) || 10;
  try {
    const results = await getRecentObservations(limit);
    if (results.length === 0) {
      return { success: false, error: '暂无记忆记录' };
    }
    return {
      success: true,
      data: results,
      display: results.map((r: any, i: number) => `${i + 1}. [${r.timestamp || r.created_at}] ${r.content || r.text}`).join('\n'),
    };
  } catch (err) {
    return { success: false, error: `获取记忆失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 注册
// ============================================================

export function registerMemoryTools(): void {
  log.info('Registering memory tools');
  mcpRegistry.register(memorySearchDef, handleMemorySearch);
  mcpRegistry.register(memoryObserveDef, handleMemoryObserve);
  mcpRegistry.register(memoryRecentDef, handleMemoryRecent);
}
