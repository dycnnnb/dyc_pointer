/**
 * 内置 MCP Tools — Web 数据适配器
 *
 * 基于 bb-sites 的适配器模式，提供网站数据查询能力。
 * 每个适配器是一个纯函数：fetch → parse → JSON
 */

import { createLogger } from '../log/logger';
import { mcpRegistry, type McpToolDefinition, type McpToolResult } from './registry';

const log = createLogger('mcp-web');

// ============================================================
// 通用 HTTP 请求
// ============================================================

async function fetchJSON(url: string, headers: Record<string, string> = {}): Promise<any> {
  const resp = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      ...headers,
    },
    signal: AbortSignal.timeout(15_000), // 15s 超时，防止网络请求永远挂起
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
  const text = await resp.text();
  // 尝试 JSON 解析，失败则返回原始文本
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ============================================================
// 雪球股票查询
// ============================================================

const xueqiuStockDef: McpToolDefinition = {
  name: 'xueqiu_stock',
  description: '查询雪球股票实时行情（A股/港股/美股）',
  category: 'web',
  parameters: [
    { name: 'code', type: 'string', description: '股票代码，如 SH600519、SZ000001、HK00700', required: true },
  ],
};

async function handleXueqiuStock(params: Record<string, unknown>): Promise<McpToolResult> {
  const code = String(params.code).toUpperCase();
  try {
    const data = await fetchJSON(`https://stock.xueqiu.com/v5/stock/quote.json?symbol=${code}&extend=detail`, {
      Cookie: 'xq_a_token=test', // 雪球需要 token，公开 API 可能受限
    });
    const quote = data?.data?.quote;
    if (!quote) {
      return { success: false, error: '未找到股票数据，可能代码无效或 API 受限' };
    }
    const result = {
      name: quote.name,
      code: quote.symbol,
      price: quote.current,
      change: quote.change,
      changePercent: quote.chg,
      high: quote.high,
      low: quote.low,
      open: quote.open,
      volume: quote.volume,
      marketCap: quote.market_capital,
    };
    return {
      success: true,
      data: result,
      display: `${result.name}(${result.code}): ¥${result.price} ${result.changePercent >= 0 ? '+' : ''}${result.changePercent}%`,
    };
  } catch (err) {
    return { success: false, error: `雪球查询失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 知乎热搜
// ============================================================

const zhihuHotDef: McpToolDefinition = {
  name: 'zhihu_hot',
  description: '获取知乎热榜 Top N',
  category: 'web',
  parameters: [
    { name: 'count', type: 'number', description: '返回条数，默认10', required: false },
  ],
};

async function handleZhihuHot(params: Record<string, unknown>): Promise<McpToolResult> {
  const count = Number(params.count) || 10;
  try {
    const data = await fetchJSON('https://www.zhihu.com/api/v3/feed/topstory/hot-lists/total?limit=50');
    const items = data?.data?.slice(0, count) || [];
    const result = items.map((item: any, i: number) => ({
      rank: i + 1,
      title: item.target?.title,
      hot: item.detail_text,
      url: `https://www.zhihu.com/question/${item.target?.id}`,
    }));
    return {
      success: true,
      data: result,
      display: result.map((r: any) => `${r.rank}. ${r.title} (${r.hot})`).join('\n'),
    };
  } catch (err) {
    return { success: false, error: `知乎热榜获取失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 微博热搜
// ============================================================

const weiboHotDef: McpToolDefinition = {
  name: 'weibo_hot',
  description: '获取微博热搜 Top N',
  category: 'web',
  parameters: [
    { name: 'count', type: 'number', description: '返回条数，默认10', required: false },
  ],
};

async function handleWeiboHot(params: Record<string, unknown>): Promise<McpToolResult> {
  const count = Number(params.count) || 10;
  try {
    const data = await fetchJSON('https://weibo.com/ajax/side/hotSearch');
    const items = data?.data?.realtime?.slice(0, count) || [];
    const result = items.map((item: any, i: number) => ({
      rank: i + 1,
      title: item.note || item.word,
      hot: item.num,
      category: item.category,
    }));
    return {
      success: true,
      data: result,
      display: result.map((r: any) => `${r.rank}. ${r.title} (${r.hot || ''})`).join('\n'),
    };
  } catch (err) {
    return { success: false, error: `微博热搜获取失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// GitHub 仓库查询
// ============================================================

const githubRepoDef: McpToolDefinition = {
  name: 'github_repo',
  description: '查询 GitHub 仓库信息（星标、语言、描述等）',
  category: 'web',
  parameters: [
    { name: 'owner', type: 'string', description: '仓库所有者', required: true },
    { name: 'repo', type: 'string', description: '仓库名称', required: true },
  ],
};

async function handleGithubRepo(params: Record<string, unknown>): Promise<McpToolResult> {
  const owner = String(params.owner);
  const repo = String(params.repo);
  try {
    const data = await fetchJSON(`https://api.github.com/repos/${owner}/${repo}`);
    const result = {
      name: data.full_name,
      description: data.description,
      stars: data.stargazers_count,
      forks: data.forks_count,
      language: data.language,
      license: data.license?.spdx_id,
      topics: data.topics,
      updatedAt: data.updated_at,
      url: data.html_url,
    };
    return {
      success: true,
      data: result,
      display: `${result.name} ⭐${result.stars} 🍴${result.forks} [${result.language}] — ${result.description}`,
    };
  } catch (err) {
    return { success: false, error: `GitHub 查询失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 通用网页搜索（DuckDuckGo Instant Answer API）
// ============================================================

const webSearchDef: McpToolDefinition = {
  name: 'web_search',
  description: '通用网页搜索（DuckDuckGo Instant Answer）',
  category: 'web',
  parameters: [
    { name: 'query', type: 'string', description: '搜索关键词', required: true },
  ],
};

async function handleWebSearch(params: Record<string, unknown>): Promise<McpToolResult> {
  const query = String(params.query);
  try {
    const data = await fetchJSON(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1`);
    const abstract = data.Abstract;
    const relatedTopics = (data.RelatedTopics || [])
      .filter((t: any) => t.Text)
      .slice(0, 5)
      .map((t: any) => ({ text: t.Text, url: t.FirstURL }));

    if (!abstract && relatedTopics.length === 0) {
      return { success: false, error: `未找到 "${query}" 的相关结果` };
    }

    return {
      success: true,
      data: { abstract, relatedTopics },
      display: abstract
        ? `${abstract}\n${relatedTopics.map((t: any) => `- ${t.text}`).join('\n')}`
        : relatedTopics.map((t: any) => `- ${t.text}`).join('\n'),
    };
  } catch (err) {
    return { success: false, error: `搜索失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 天气查询（wttr.in）
// ============================================================

const weatherDef: McpToolDefinition = {
  name: 'weather',
  description: '查询城市天气（wttr.in）',
  category: 'web',
  parameters: [
    { name: 'city', type: 'string', description: '城市名（英文或中文），如 Beijing、上海', required: true },
  ],
};

async function handleWeather(params: Record<string, unknown>): Promise<McpToolResult> {
  const city = String(params.city);
  try {
    const resp = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`);
    const data = await resp.json();
    const current = data.current_condition?.[0];
    if (!current) {
      return { success: false, error: '未找到天气数据' };
    }
    const result = {
      city: data.nearest_area?.[0]?.areaName?.[0]?.value || city,
      temp: `${current.temp_C}°C`,
      feelsLike: `${current.FeelsLikeC}°C`,
      humidity: `${current.humidity}%`,
      description: current.weatherDesc?.[0]?.value || '',
      wind: `${current.windspeedKmph} km/h ${current.winddir16Point}`,
    };
    return {
      success: true,
      data: result,
      display: `${result.city}: ${result.description} ${result.temp} (体感 ${result.feelsLike}) 湿度 ${result.humidity} 风 ${result.wind}`,
    };
  } catch (err) {
    return { success: false, error: `天气查询失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================
// 注册所有内置 Web Tools
// ============================================================

export function registerWebTools(): void {
  log.info('Registering built-in web tools');
  mcpRegistry.register(xueqiuStockDef, handleXueqiuStock);
  mcpRegistry.register(zhihuHotDef, handleZhihuHot);
  mcpRegistry.register(weiboHotDef, handleWeiboHot);
  mcpRegistry.register(githubRepoDef, handleGithubRepo);
  mcpRegistry.register(webSearchDef, handleWebSearch);
  mcpRegistry.register(weatherDef, handleWeather);
  log.info('Registered', 6, 'web tools');
}
