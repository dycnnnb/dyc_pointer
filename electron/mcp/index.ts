/**
 * MCP 初始化入口
 *
 * 在 Electron app ready 时调用 initMcp()，
 * 注册所有内置 tools + 启动外部 MCP server 连接。
 */

import { createLogger } from '../log/logger';
import { mcpRegistry, parseToolCalls, stripToolCalls, type McpToolResult } from './registry';
import { registerWebTools } from './builtin-web';
import { registerMemoryTools } from './builtin-memory';
import { registerSkillTools } from '../skills/skill-registry';

const log = createLogger('mcp-init');

// ============================================================
// 系统 Tools
// ============================================================

import { execFile } from 'child_process';
import { promisify } from 'util';
const execFileAsync = promisify(execFile);

const shellExecDef = {
  name: 'shell_exec',
  description: '执行系统命令（PowerShell）',
  category: 'system' as const,
  parameters: [
    { name: 'command', type: 'string' as const, description: '要执行的命令', required: true },
    { name: 'timeout', type: 'number' as const, description: '超时毫秒数，默认5000', required: false },
  ],
};

async function handleShellExec(params: Record<string, unknown>): Promise<McpToolResult> {
  const command = String(params.command);
  const timeout = Number(params.timeout) || 5000;
  // 安全限制：禁止危险命令
  const dangerous = /\b(rm\s+-rf|format\s+[a-z]:|del\s+\/[sq]|rd\s+\/[sq]|cipher\s+\/w|Remove-Item\s+-Recurse\s+-Force)\b/i;
  if (dangerous.test(command)) {
    return { success: false, error: '安全限制：禁止执行破坏性命令' };
  }
  try {
    const { stdout, stderr } = await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout, windowsHide: true });
    const output = (stdout || '').trim();
    const err = (stderr || '').trim();
    return {
      success: true,
      data: { stdout: output, stderr: err },
      display: output || err || '(无输出)',
    };
  } catch (err: unknown) {
    const e = err instanceof Error ? err : new Error(String(err));
    const execErr = e as { stdout?: string };
    return {
      success: false,
      error: `命令执行失败: ${e.message}`,
      display: execErr.stdout || e.message,
    };
  }
}

const clipboardDef = {
  name: 'clipboard_read',
  description: '读取剪贴板内容',
  category: 'system' as const,
  parameters: [],
};

async function handleClipboardRead(): Promise<McpToolResult> {
  try {
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard'], { timeout: 3000, windowsHide: true });
    return {
      success: true,
      data: { content: stdout.trim() },
      display: stdout.trim() || '(剪贴板为空)',
    };
  } catch (err: unknown) {
    const e = err instanceof Error ? err : new Error(String(err));
    return { success: false, error: `读取剪贴板失败: ${e.message}` };
  }
}

// ============================================================
// 桌面/程序搜索 Tool
// ============================================================

const findProgramDef = {
  name: 'find_program',
  description: '搜索已安装的程序或桌面快捷方式。当用户提到某个程序但截图中看不到时，用此工具搜索。',
  category: 'system' as const,
  parameters: [
    { name: 'keyword', type: 'string' as const, description: '程序名称关键词（如 icat、chrome、photoshop）', required: true },
  ],
};

async function handleFindProgram(params: Record<string, unknown>): Promise<McpToolResult> {
  const keyword = String(params.keyword).trim();
  if (!keyword) return { success: false, error: '请提供搜索关键词' };
  // 安全：过滤 PowerShell 特殊字符，防止注入
  const safeKeyword = keyword.replace(/['"`${};|&<>\\]/g, '');
  if (!safeKeyword) return { success: false, error: '关键词包含非法字符' };

  const results: string[] = [];

  try {
    // 1. 搜索桌面快捷方式
    const desktop = `${process.env.USERPROFILE}\\Desktop`;
    const { stdout: desktopOut } = await execFileAsync(
      'powershell', ['-NoProfile', '-NonInteractive', '-Command',
        `Get-ChildItem "${desktop}" -Filter "*${safeKeyword}*" -ErrorAction SilentlyContinue | Select-Object -First 10 Name | Format-Table -HideTableHeaders`],
      { timeout: 3000, windowsHide: true }
    );
    if (desktopOut.trim()) {
      results.push('桌面快捷方式:');
      results.push(desktopOut.trim().split('\n').map(l => `  ${l.trim()}`).join('\n'));
    }
  } catch { /* ignore */ }

  try {
    // 2. 搜索开始菜单快捷方式
    const startMenu = `${process.env.APPDATA}\\Microsoft\\Windows\\Start Menu\\Programs`;
    const commonStart = `C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs`;
    const { stdout: startOut } = await execFileAsync(
      'powershell', ['-NoProfile', '-NonInteractive', '-Command',
        `Get-ChildItem "${startMenu}","${commonStart}" -Filter "*${safeKeyword}*" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 10 Name,FullName | Format-Table -AutoSize`],
      { timeout: 5000, windowsHide: true }
    );
    if (startOut.trim()) {
      results.push('开始菜单:');
      results.push(startOut.trim().split('\n').map(l => `  ${l.trim()}`).join('\n'));
    }
  } catch { /* ignore */ }

  try {
    // 3. 搜索已安装程序（注册表）
    const { stdout: regOut } = await execFileAsync(
      'powershell', ['-NoProfile', '-NonInteractive', '-Command',
        `Get-ItemProperty "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*","HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*","HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*" -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like "*${safeKeyword}*" } | Select-Object -First 5 DisplayName,InstallLocation,DisplayVersion | Format-Table -AutoSize`],
      { timeout: 5000, windowsHide: true }
    );
    if (regOut.trim()) {
      results.push('已安装程序:');
      results.push(regOut.trim().split('\n').map(l => `  ${l.trim()}`).join('\n'));
    }
  } catch { /* ignore */ }

  try {
    // 4. 搜索 Program Files
    const { stdout: pfOut } = await execFileAsync(
      'powershell', ['-NoProfile', '-NonInteractive', '-Command',
        `Get-ChildItem "C:\\Program Files","C:\\Program Files (x86)" -Filter "*${safeKeyword}*" -Directory -ErrorAction SilentlyContinue | Select-Object -First 5 FullName | Format-Table -HideTableHeaders`],
      { timeout: 5000, windowsHide: true }
    );
    if (pfOut.trim()) {
      results.push('Program Files:');
      results.push(pfOut.trim().split('\n').map(l => `  ${l.trim()}`).join('\n'));
    }
  } catch { /* ignore */ }

  if (results.length === 0) {
    return {
      success: false,
      error: `未找到包含 "${keyword}" 的程序`,
      display: `未找到包含 "${keyword}" 的程序。可能未安装或名称不同。`,
    };
  }

  return {
    success: true,
    data: { keyword, results: results.join('\n') },
    display: results.join('\n'),
  };
}

// ============================================================
// 初始化
// ============================================================

let initialized = false;

export function initMcp(): void {
  if (initialized) return;
  initialized = true;

  log.info('Initializing MCP system');

  // 注册内置 tools
  registerWebTools();
  registerMemoryTools();
  registerSkillTools();

  // 注册系统 tools
  mcpRegistry.register(shellExecDef, handleShellExec);
  mcpRegistry.register(clipboardDef, handleClipboardRead);
  mcpRegistry.register(findProgramDef, handleFindProgram);

  const toolCount = mcpRegistry.listTools().length;
  log.info(`MCP initialized with ${toolCount} tools`);
}

// ============================================================
// Tool 调用执行器 — 供 handlers.ts 调用
// ============================================================

export type ToolExecutionResult = {
  toolResults: Array<{ name: string; result: McpToolResult }>;
  cleanedText: string;
};

/** 从 LLM 响应中提取并执行所有 [TOOL] 调用 */
export async function executeToolCalls(llmResponse: string): Promise<ToolExecutionResult> {
  const calls = parseToolCalls(llmResponse);
  const cleanedText = stripToolCalls(llmResponse);

  if (calls.length === 0) {
    return { toolResults: [], cleanedText };
  }

  log.info(`Executing ${calls.length} tool calls`);

  // 并行执行所有 tool 调用，用 Promise.all 收集结果（避免并发 push 丢失）
  const promises = calls.map(async (call) => {
    const result = await mcpRegistry.callTool(call.name, call.params);
    return { name: call.name, result };
  });

  const toolResults = await Promise.all(promises);

  return { toolResults, cleanedText };
}

/** 将 tool 结果格式化为注入文本（给 LLM 下一轮用） */
export function formatToolResultsForLLM(results: Array<{ name: string; result: McpToolResult }>): string {
  if (results.length === 0) return '';

  const lines = ['\n[TOOL RESULTS]'];
  for (const { name, result } of results) {
    if (result.success) {
      lines.push(`✅ ${name}: ${result.display || JSON.stringify(result.data)}`);
    } else {
      lines.push(`❌ ${name}: ${result.error}`);
    }
  }
  lines.push('[/TOOL RESULTS]\n');

  return lines.join('\n');
}

// Re-export
export { mcpRegistry, parseToolCalls, stripToolCalls } from './registry';
