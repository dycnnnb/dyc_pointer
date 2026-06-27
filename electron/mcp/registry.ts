/**
 * MCP (Model Context Protocol) Server
 *
 * 提供统一的 Tool 注册、发现和调用框架。
 * AI 可以通过 [TOOL]{"name":"xueqiu_stock","params":{"code":"SH600519"}}[/TOOL]
 * 调用任何注册的 tool。
 *
 * 架构：
 * - McpRegistry: 全局 tool 注册中心
 * - McpTool: tool 定义（name, description, parameters, handler）
 * - 内置 tools: web_search, stock_query, memory_search, skill_execute
 * - 外部 MCP servers: 通过 stdio/SSE 连接的第三方 MCP server
 */

import { createLogger } from '../log/logger';

const log = createLogger('mcp');

// ============================================================
// 类型定义
// ============================================================

export type McpToolParameter = {
  name: string;
  type: 'string' | 'number' | 'boolean';
  description: string;
  required?: boolean;
  enum?: string[];
};

export type McpToolDefinition = {
  name: string;
  description: string;
  category: 'web' | 'system' | 'memory' | 'skill' | 'custom';
  parameters: McpToolParameter[];
};

export type McpToolHandler = (params: Record<string, unknown>) => Promise<McpToolResult>;

export type McpToolResult = {
  success: boolean;
  data?: unknown;
  error?: string;
  display?: string; // 给用户看的摘要
};

export type McpRegisteredTool = McpToolDefinition & {
  handler: McpToolHandler;
};

// ============================================================
// MCP Registry — 全局 tool 注册中心
// ============================================================

class McpRegistry {
  private tools = new Map<string, McpRegisteredTool>();
  private externalServers = new Map<string, ExternalMcpServer>();

  /** 注册一个 tool */
  register(tool: McpToolDefinition, handler: McpToolHandler): void {
    if (this.tools.has(tool.name)) {
      log.warn('Tool already registered, overwriting:', tool.name);
    }
    this.tools.set(tool.name, { ...tool, handler });
    log.info('Registered tool:', tool.name, '(' + tool.category + ')');
  }

  /** 批量注册 */
  registerAll(tools: Array<{ definition: McpToolDefinition; handler: McpToolHandler }>): void {
    for (const { definition, handler } of tools) {
      this.register(definition, handler);
    }
  }

  /** 注销一个 tool */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  /** 获取所有已注册的 tool 定义（不含 handler） */
  listTools(): McpToolDefinition[] {
    return Array.from(this.tools.values()).map(({ handler, ...def }) => def);
  }

  /** 获取指定分类的 tools */
  listToolsByCategory(category: McpToolDefinition['category']): McpToolDefinition[] {
    return this.listTools().filter(t => t.category === category);
  }

  /** 调用一个 tool */
  async callTool(name: string, params: Record<string, unknown>): Promise<McpToolResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      // 尝试从外部 MCP server 查找
      for (const [serverName, server] of this.externalServers) {
        try {
          const result = await server.callTool(name, params);
          if (result) return result;
        } catch (err) {
          log.debug('External server', serverName, 'failed for tool', name, err);
        }
      }
      return { success: false, error: `Tool not found: ${name}` };
    }

    try {
      // 参数校验
      const validated = this.validateParams(tool, params);
      log.info('Calling tool:', name, 'params:', JSON.stringify(validated));
      const result = await tool.handler(validated);
      log.info('Tool result:', name, 'success:', result.success);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('Tool error:', name, msg);
      return { success: false, error: msg };
    }
  }

  /** 注册外部 MCP server */
  registerExternalServer(name: string, server: ExternalMcpServer): void {
    this.externalServers.set(name, server);
    log.info('Registered external MCP server:', name);
  }

  /** 获取所有 tool 定义（含外部 server 的） */
  async listAllTools(): Promise<McpToolDefinition[]> {
    const local = this.listTools();
    const external: McpToolDefinition[] = [];
    for (const [name, server] of this.externalServers) {
      try {
        const tools = await server.listTools();
        external.push(...tools);
      } catch (err) {
        log.warn('Failed to list tools from external server:', name, err);
      }
    }
    return [...local, ...external];
  }

  /** 参数校验 */
  private validateParams(tool: McpRegisteredTool, params: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const param of tool.parameters) {
      const value = params[param.name];
      if (value === undefined || value === null) {
        if (param.required) {
          throw new Error(`Missing required parameter: ${param.name}`);
        }
        continue;
      }
      // 类型检查
      if (param.type === 'string' && typeof value !== 'string') {
        result[param.name] = String(value);
      } else if (param.type === 'number' && typeof value !== 'number') {
        result[param.name] = Number(value);
      } else if (param.type === 'boolean' && typeof value !== 'boolean') {
        result[param.name] = Boolean(value);
      } else {
        result[param.name] = value;
      }
      // enum 检查
      if (param.enum && !param.enum.includes(String(result[param.name]))) {
        throw new Error(`Invalid value for ${param.name}: ${result[param.name]}. Must be one of: ${param.enum.join(', ')}`);
      }
    }
    return result;
  }

  /** 生成 tool 描述文本（给 LLM prompt 用） */
  generateToolPrompt(): string {
    const tools = this.listTools();
    if (tools.length === 0) return '';

    const lines = ['\n=== AVAILABLE TOOLS ===', 'You can call tools to get real-time data. Use [TOOL]...[/TOOL] format.', ''];

    // 按分类分组
    const categories: Record<string, McpToolDefinition[]> = {};
    for (const tool of tools) {
      if (!categories[tool.category]) categories[tool.category] = [];
      categories[tool.category].push(tool);
    }

    const categoryLabels: Record<string, string> = {
      web: '🌐 Web Data',
      system: '💻 System',
      memory: '🧠 Memory',
      skill: '⚡ Skills',
      custom: '🔧 Custom',
    };

    for (const [cat, catTools] of Object.entries(categories)) {
      lines.push(`--- ${categoryLabels[cat] || cat} ---`);
      for (const tool of catTools) {
        const params = tool.parameters
          .map(p => `${p.name}${p.required ? '' : '?'}: ${p.type}${p.enum ? ` (${p.enum.join('|')})` : ''}`)
          .join(', ');
        lines.push(`- ${tool.name}(${params}) — ${tool.description}`);
      }
      lines.push('');
    }

    lines.push('Format: [TOOL]{"name":"tool_name","params":{...}}[/TOOL]');
    lines.push('You can call multiple tools. Results will be injected into your context.');
    lines.push('=== END TOOLS ===\n');

    return lines.join('\n');
  }
}

// ============================================================
// External MCP Server 接口
// ============================================================

export type ExternalMcpServer = {
  listTools(): Promise<McpToolDefinition[]>;
  callTool(name: string, params: Record<string, unknown>): Promise<McpToolResult | null>;
};

// ============================================================
// [TOOL] 命令解析器
// ============================================================

const TOOL_TAG_REGEX = /\[TOOL\]([\s\S]*?)\[\/TOOL\]/gi;

export type ParsedToolCall = {
  name: string;
  params: Record<string, unknown>;
};

/** 从 LLM 响应中解析 [TOOL]...[/TOOL] 块 */
export function parseToolCalls(text: string): ParsedToolCall[] {
  const calls: ParsedToolCall[] = [];
  let match: RegExpExecArray | null;

  TOOL_TAG_REGEX.lastIndex = 0;
  while ((match = TOOL_TAG_REGEX.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      if (parsed.name && typeof parsed.name === 'string') {
        calls.push({
          name: parsed.name,
          params: parsed.params || parsed.parameters || {},
        });
      }
    } catch (err) {
      log.warn('Failed to parse TOOL block:', match[1]?.substring(0, 100));
    }
  }

  return calls;
}

/** 从文本中移除 [TOOL] 块（给用户看的时候） */
export function stripToolCalls(text: string): string {
  return text.replace(/\[TOOL\][\s\S]*?\[\/TOOL\]/gi, '').trim();
}

// ============================================================
// 全局单例
// ============================================================

export const mcpRegistry = new McpRegistry();
