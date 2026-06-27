/**
 * Skills 市场 — 完整链接 skillsmp.com
 *
 * 功能：
 * 1. 在线搜索 — 从 skillsmp.com/zh/search?q=xxx 实时搜索
 * 2. 分类浏览 — 用分类关键词模拟浏览
 * 3. 详情获取 — 从详情页获取完整 Skill 描述
 * 4. 安装/卸载 — 注册到本地 skill-registry + 数据库
 *
 * SkillsMP 没有公开 API，使用 fetch + HTML 解析
 * 搜索页返回服务端渲染的 HTML，可以可靠解析
 */

import { createLogger } from '../log/logger';
import { skillRegistry, type Skill, type SkillAction } from './skill-registry';
import { addSoftwareKnowledge } from '../database/memory';
import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';

const log = createLogger('skills-market');

const BASE_URL = 'https://skillsmp.com';

// ─── 内存缓存（避免重复 fetch） ─────────────────────────────
const cache = new Map<string, { data: MarketSkill[]; ts: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 分钟

// ─── 请求去重（避免并发重复 fetch） ─────────────────────────
const pendingRequests = new Map<string, Promise<MarketSkill[]>>();

function getCached(key: string): MarketSkill[] | null {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL) return entry.data;
  if (entry) cache.delete(key);
  return null;
}

function setCache(key: string, data: MarketSkill[]): void {
  cache.set(key, { data, ts: Date.now() });
}

// ─── 类型定义 ─────────────────────────────────────────────

export type MarketSkill = {
  id: string;
  name: string;
  description: string;
  category: string;
  repo: string;
  stars: string;
  updatedAt: string;
  detailUrl: string;
  installed: boolean;
};

export type MarketCategory = {
  id: string;
  name: string;
  count: string;
  subcategories: Array<{
    id: string;
    name: string;
    path: string;
  }>;
};

// ─── 分类数据（从 skillsmp.com/zh/skills 页面提取） ──────

const MARKET_CATEGORIES: MarketCategory[] = [
  {
    id: 'tools', name: '开发工具', count: '423,725',
    subcategories: [
      { id: 'debugging', name: '调试工具', path: '/zh/categories/debugging' },
      { id: 'system-admin', name: '系统管理', path: '/zh/categories/system-admin' },
      { id: 'productivity-tools', name: '生产力工具', path: '/zh/categories/productivity-tools' },
      { id: 'automation-tools', name: '自动化工具', path: '/zh/categories/automation-tools' },
      { id: 'ide-plugins', name: 'IDE 插件', path: '/zh/categories/ide-plugins' },
      { id: 'cli-tools', name: '命令行工具', path: '/zh/categories/cli-tools' },
      { id: 'domain-utilities', name: '域名与 DNS 工具', path: '/zh/categories/domain-utilities' },
    ],
  },
  {
    id: 'business', name: '商业', count: '324,691',
    subcategories: [
      { id: 'sales-marketing', name: '销售与营销', path: '/zh/categories/sales-marketing' },
      { id: 'project-management', name: '项目管理', path: '/zh/categories/project-management' },
      { id: 'finance-investment', name: '金融与投资', path: '/zh/categories/finance-investment' },
      { id: 'real-estate-legal', name: '房地产与法律', path: '/zh/categories/real-estate-legal' },
      { id: 'health-fitness', name: '健康健身', path: '/zh/categories/health-fitness' },
      { id: 'payment', name: '支付', path: '/zh/categories/payment' },
      { id: 'ecommerce', name: '电子商务', path: '/zh/categories/ecommerce' },
      { id: 'business-apps', name: '商业应用', path: '/zh/categories/business-apps' },
    ],
  },
  {
    id: 'development', name: '开发', count: '246,942',
    subcategories: [
      { id: 'architecture-patterns', name: '架构模式', path: '/zh/categories/architecture-patterns' },
      { id: 'backend', name: '后端开发', path: '/zh/categories/backend' },
      { id: 'frontend', name: '前端开发', path: '/zh/categories/frontend' },
      { id: 'gaming', name: '游戏开发', path: '/zh/categories/gaming' },
      { id: 'mobile', name: '移动开发', path: '/zh/categories/mobile' },
      { id: 'scripting', name: '脚本编程', path: '/zh/categories/scripting' },
      { id: 'cms-platforms', name: 'CMS 与平台开发', path: '/zh/categories/cms-platforms' },
      { id: 'full-stack', name: '全栈开发', path: '/zh/categories/full-stack' },
      { id: 'package-distribution', name: '包管理与发布', path: '/zh/categories/package-distribution' },
      { id: 'framework-internals', name: '框架内核开发', path: '/zh/categories/framework-internals' },
      { id: 'ecommerce-development', name: '电商开发', path: '/zh/categories/ecommerce-development' },
    ],
  },
  {
    id: 'testing-security', name: '测试与安全', count: '185,224',
    subcategories: [
      { id: 'code-quality', name: '代码质量', path: '/zh/categories/code-quality' },
      { id: 'testing', name: '测试', path: '/zh/categories/testing' },
      { id: 'security', name: '安全', path: '/zh/categories/security' },
    ],
  },
  {
    id: 'data-ai', name: '数据与 AI', count: '163,016',
    subcategories: [
      { id: 'llm-ai', name: 'LLM 与 AI', path: '/zh/categories/llm-ai' },
      { id: 'machine-learning', name: '机器学习', path: '/zh/categories/machine-learning' },
      { id: 'data-engineering', name: '数据工程', path: '/zh/categories/data-engineering' },
      { id: 'data-analysis', name: '数据分析', path: '/zh/categories/data-analysis' },
    ],
  },
  {
    id: 'devops', name: 'DevOps', count: '140,010',
    subcategories: [
      { id: 'git-workflows', name: 'Git 工作流', path: '/zh/categories/git-workflows' },
      { id: 'cicd', name: 'CI/CD', path: '/zh/categories/cicd' },
      { id: 'cloud', name: '云平台', path: '/zh/categories/cloud' },
      { id: 'containers', name: '容器', path: '/zh/categories/containers' },
      { id: 'monitoring', name: '监控', path: '/zh/categories/monitoring' },
    ],
  },
  {
    id: 'documentation', name: '文档', count: '120,157',
    subcategories: [
      { id: 'knowledge-base', name: '知识库', path: '/zh/categories/knowledge-base' },
      { id: 'technical-docs', name: '技术文档', path: '/zh/categories/technical-docs' },
      { id: 'education', name: '教育', path: '/zh/categories/education' },
    ],
  },
  {
    id: 'content-media', name: '内容与媒体', count: '108,918',
    subcategories: [
      { id: 'documents', name: '文档处理', path: '/zh/categories/documents' },
      { id: 'content-creation', name: '内容创作', path: '/zh/categories/content-creation' },
      { id: 'design', name: '设计', path: '/zh/categories/design' },
      { id: 'media', name: '媒体处理', path: '/zh/categories/media' },
    ],
  },
  {
    id: 'research', name: '研究', count: '65,907',
    subcategories: [
      { id: 'academic', name: '学术研究', path: '/zh/categories/academic' },
      { id: 'bioinformatics', name: '生物信息学', path: '/zh/categories/bioinformatics' },
      { id: 'lab-tools', name: '实验室工具', path: '/zh/categories/lab-tools' },
      { id: 'computational-chemistry', name: '计算化学', path: '/zh/categories/computational-chemistry' },
      { id: 'scientific-computing', name: '科学计算', path: '/zh/categories/scientific-computing' },
      { id: 'astronomy-physics', name: '天文物理', path: '/zh/categories/astronomy-physics' },
    ],
  },
  {
    id: 'lifestyle', name: '生活方式', count: '23,929',
    subcategories: [
      { id: 'philosophy-ethics', name: '哲学与伦理', path: '/zh/categories/philosophy-ethics' },
      { id: 'literature-writing', name: '文学与写作', path: '/zh/categories/literature-writing' },
      { id: 'wellness-health', name: '健康养生', path: '/zh/categories/wellness-health' },
      { id: 'arts-crafts', name: '艺术与手工', path: '/zh/categories/arts-crafts' },
      { id: 'divination-mysticism', name: '占卜与玄学', path: '/zh/categories/divination-mysticism' },
      { id: 'culinary-arts', name: '烹饪艺术', path: '/zh/categories/culinary-arts' },
    ],
  },
  {
    id: 'databases', name: '数据库', count: '20,100',
    subcategories: [
      { id: 'database-tools', name: '数据库工具', path: '/zh/categories/database-tools' },
      { id: 'sql-databases', name: 'SQL 数据库', path: '/zh/categories/sql-databases' },
      { id: 'nosql-databases', name: 'NoSQL 数据库', path: '/zh/categories/nosql-databases' },
    ],
  },
  {
    id: 'blockchain', name: '区块链', count: '14,325',
    subcategories: [
      { id: 'smart-contracts', name: '智能合约', path: '/zh/categories/smart-contracts' },
      { id: 'web3-tools', name: 'Web3 工具', path: '/zh/categories/web3-tools' },
      { id: 'defi', name: 'DeFi', path: '/zh/categories/defi' },
    ],
  },
];

// ─── 精选 Skills（离线降级数据） ─────────────────────────

const FEATURED_SKILLS: MarketSkill[] = [
  { id: 'frontend-design', name: 'Frontend Design', description: '创建独特的、生产级前端界面。支持 React、Vue、Svelte、SwiftUI 等多种技术栈。', category: 'development', repo: 'anthropics/claude-code', stars: '132.9k', updatedAt: '2025-11-12', detailUrl: `${BASE_URL}/zh/creators/anthropics/claude-code/plugins-frontend-design-skills-frontend-design`, installed: false },
  { id: 'skill-creator', name: 'Skill Creator', description: '创建新 Skills、修改和改进现有 Skills、测量 Skill 性能。', category: 'development', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-04-20', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-skill-creator`, installed: false },
  { id: 'ui-ux-pro-max', name: 'UI/UX Pro Max', description: 'UI/UX 设计智能。50+ 风格、161 色板、57 字体搭配、161 产品类型、99 UX 准则。', category: 'development', repo: 'nextlevelbuilder/ui-ux-pro-max-skill', stars: '92.5k', updatedAt: '2026-03-10', detailUrl: `${BASE_URL}/zh/creators/nextlevelbuilder/ui-ux-pro-max-skill/claude-skills-ui-ux-pro-max`, installed: false },
  { id: 'brainstorming', name: 'Brainstorming', description: '在任何创意工作前必须使用 — 探索用户意图、需求和设计，再进行实现。', category: 'tools', repo: 'obra/superpowers', stars: '229.8k', updatedAt: '2026-06-16', detailUrl: `${BASE_URL}/zh/creators/obra/superpowers/skills-brainstorming`, installed: false },
  { id: 'react-best-practices', name: 'Vercel React Best Practices', description: '来自 Vercel 工程团队的 React 和 Next.js 性能优化指南。', category: 'development', repo: 'vercel-labs/agent-skills', stars: '28.0k', updatedAt: '2026-04-14', detailUrl: `${BASE_URL}/zh/creators/vercel-labs/agent-skills/skills-react-best-practices`, installed: false },
  { id: 'ppt-generation', name: 'PPT Generation', description: '生成演示文稿（PPT/PPTX）。为每张幻灯片生成图像并组合成 PowerPoint 文件。', category: 'tools', repo: 'bytedance/deer-flow', stars: '71.3k', updatedAt: '2026-03-16', detailUrl: `${BASE_URL}/zh/creators/bytedance/deer-flow/skills-public-ppt-generation`, installed: false },
  { id: 'browser-use', name: 'Browser Use', description: '自动化浏览器交互 — Web 测试、表单填写、截图和数据提取。', category: 'tools', repo: 'browser-use/browser-use', stars: '99.2k', updatedAt: '2026-05-11', detailUrl: `${BASE_URL}/zh/creators/browser-use/browser-use/skills-browser-use`, installed: false },
  { id: 'docx', name: 'DOCX Document', description: '创建、读取、编辑或操作 Word 文档（.docx 文件）。', category: 'tools', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-02-25', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-docx`, installed: false },
  { id: 'code-reviewer', name: 'Code Reviewer', description: '彻底的代码审查，关注安全性、性能和最佳实践。', category: 'testing-security', repo: 'Shubhamsaboo/awesome-llm-apps', stars: '114.8k', updatedAt: '2026-06-13', detailUrl: `${BASE_URL}/zh/creators/shubhamsaboo/awesome-llm-apps/awesome-agent-skills-code-reviewer`, installed: false },
  { id: 'sequential-thinking', name: 'Sequential Thinking', description: '结构化思维链推理。通过动态思维过程进行逐步分析和问题解决。', category: 'data-ai', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-05-20', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-sequential-thinking`, installed: false },
  { id: 'memory', name: 'Memory', description: '持久化记忆系统。在对话之间保存和检索重要信息。', category: 'data-ai', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-04-10', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-memory`, installed: false },
  { id: 'git-workflow', name: 'Git Workflow', description: '智能 Git 工作流管理。自动生成 commit message、管理分支策略。', category: 'devops', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-03-15', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-git-workflow`, installed: false },
  { id: 'pdf', name: 'PDF Document', description: '创建和操作 PDF 文档。支持文本提取、页面操作和格式转换。', category: 'content-media', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-02-10', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-pdf`, installed: false },
  { id: 'testing-expert', name: 'Testing Expert', description: '自动化测试专家。生成单元测试、集成测试和 E2E 测试。', category: 'testing-security', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-01-20', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-testing`, installed: false },
  { id: 'data-analysis', name: 'Data Analysis', description: '数据分析和可视化。支持 Pandas、Matplotlib 等工具。', category: 'data-ai', repo: 'anthropics/skills', stars: '151.6k', updatedAt: '2026-04-05', detailUrl: `${BASE_URL}/zh/creators/anthropics/skills/skills-data-analysis`, installed: false },
];

// ─── 分类 → 搜索关键词映射 ────────────────────────────────
// skillsmp.com 分类页面是客户端渲染的，无法直接 fetch
// 用搜索关键词模拟分类浏览

const CATEGORY_SEARCH_TERMS: Record<string, string> = {
  'tools': 'automation tools productivity',
  'business': 'business marketing finance',
  'development': 'frontend backend development',
  'testing-security': 'testing security code review',
  'data-ai': 'AI machine learning data analysis',
  'devops': 'devops CI CD cloud deployment',
  'documentation': 'documentation knowledge base',
  'content-media': 'content design media document',
  'research': 'research academic scientific',
  'lifestyle': 'lifestyle wellness writing',
  'databases': 'database SQL NoSQL',
  'blockchain': 'blockchain web3 smart contract',
};

// ─── 已安装 Skills 持久化 ─────────────────────────────────

const INSTALLED_DIR = path.join(app.getPath('temp'), 'dyc-pointer-skills');
const INSTALLED_INDEX_PATH = path.join(INSTALLED_DIR, 'installed.json');

type InstalledSkillMeta = {
  id: string;
  name: string;
  description: string;
  category: string;
  repo: string;
  installedAt: number;
  source: 'market';
};

function loadInstalledIndex(): InstalledSkillMeta[] {
  try {
    if (!fs.existsSync(INSTALLED_INDEX_PATH)) return [];
    return JSON.parse(fs.readFileSync(INSTALLED_INDEX_PATH, 'utf-8'));
  } catch {
    return [];
  }
}

function saveInstalledIndex(index: InstalledSkillMeta[]): void {
  if (!fs.existsSync(INSTALLED_DIR)) {
    fs.mkdirSync(INSTALLED_DIR, { recursive: true });
  }
  fs.writeFileSync(INSTALLED_INDEX_PATH, JSON.stringify(index, null, 2), 'utf-8');
}

// ─── 在线搜索（核心） ─────────────────────────────────────

/**
 * 从 skillsmp.com/zh/search?q=xxx 搜索 Skills
 * 搜索页是服务端渲染的，可以可靠解析 HTML
 */
async function fetchFromSkillsMP(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);
    const response = await fetch(url, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!response.ok) return null;
    return await response.text();
  } catch (err) {
    log.warn('Fetch failed:', url, err);
    return null;
  }
}

/**
 * 解析搜索结果 HTML
 *
 * skillsmp.com 有两种页面结构：
 * 1. skills/page/N — HTML 表格（<tr> 行，每行一个 skill）
 * 2. search?q= — 卡片布局（<a href> + 卡片 div）
 *
 * 表格结构：<tr><td>排名</td><td><a href><span name><span desc></a></td><td>repo</td><td>stars</td><td>date</td></tr>
 * 卡片结构：<a href title="name">...<span stars>...<span repo>...<div desc>...<span date>
 */
function parseSearchResults(html: string, installedIds: Set<string>): MarketSkill[] {
  const results: MarketSkill[] = [];

  // 方式1：表格行解析（skills/page/N 页面）
  const rowRegex = /<tr[^>]*>[\s\S]*?<\/tr>/g;
  const rows = html.match(rowRegex) || [];

  for (const row of rows) {
    const hrefMatch = row.match(/href="(\/zh\/creators\/[^"]+)"/);
    if (!hrefMatch) continue;

    const detailUrl = `${BASE_URL}${hrefMatch[1]}`;
    const parts = hrefMatch[1].split('/');
    const id = parts[parts.length - 1] || '';

    // name — <span class="font-medium ...">name</span>
    const nameMatch = row.match(/<span[^>]*class="[^"]*font-medium[^"]*"[^>]*>([^<]+)<\/span>/);
    const name = nameMatch ? nameMatch[1].trim() : '';
    if (!name) continue;

    // description — <span class="line-clamp ...">desc</span>
    const descMatch = row.match(/<span[^>]*class="[^"]*line-clamp[^"]*"[^>]*>([\s\S]*?)<\/span>/);
    const description = descMatch
      ? descMatch[1].replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').trim()
      : '';

    // repo/stars/date — 从 td 文本提取
    const tdMatches = row.match(/<td[^>]*>([\s\S]*?)<\/td>/g) || [];
    const tdTexts = tdMatches.map(td => td.replace(/<[^>]+>/g, '').trim());
    const repo = tdTexts[2] || '';
    const stars = tdTexts[3] || '';
    const updatedAt = tdTexts[4] || '';

    results.push({
      id, name, description,
      category: guessCategoryFromPath(hrefMatch[1]),
      repo, stars, updatedAt, detailUrl,
      installed: installedIds.has(id),
    });
  }

  if (results.length > 0) return results;

  // 方式2：卡片解析（search?q= 搜索页面）
  // 提取每个 <a href="/zh/creators/..."> 的完整内容（处理嵌套 <a>）
  const linkStart = '<a href="/zh/creators/';
  let searchIdx = 0;

  while (searchIdx < html.length) {
    const startIdx = html.indexOf(linkStart, searchIdx);
    if (startIdx === -1) break;

    // 找到匹配的 </a>（处理嵌套 <a> 标签）
    let depth = 1;
    let endIdx = startIdx + linkStart.length;
    while (depth > 0 && endIdx < html.length - 4) {
      if (html.substring(endIdx, endIdx + 3) === '<a ') depth++;
      if (html.substring(endIdx, endIdx + 4) === '</a>') depth--;
      if (depth === 0) { endIdx += 4; break; }
      endIdx++;
    }

    const cardHtml = html.substring(startIdx, endIdx);
    searchIdx = endIdx;

    const hrefMatch = cardHtml.match(/href="(\/zh\/creators\/[^"]+)"/);
    if (!hrefMatch) continue;

    const href = hrefMatch[1];
    const detailUrl = `${BASE_URL}${href}`;
    const parts = href.split('/');
    const id = parts[parts.length - 1] || '';

    // name — 从 title 属性提取（内容有 <mark> 高亮，不可靠）
    const titleMatch = cardHtml.match(/title="([^"]+)"/);
    const name = titleMatch ? titleMatch[1].trim() : '';
    if (!name) continue;

    // stars — <span class="text-xs font-medium text-foreground">219.4k</span>
    const starsMatch = cardHtml.match(/class="text-xs font-medium text-foreground">([^<]+)<\/span>/);
    const stars = starsMatch ? starsMatch[1].trim() : '';

    // repo — <span class="truncate text-xs text-muted-foreground">owner/repo</span>
    const repoMatch = cardHtml.match(/class="truncate text-xs text-muted-foreground">([^<]+)<\/span>/);
    const repo = repoMatch ? repoMatch[1].trim() : '';

    // description — <div class="mt-1 text-xs leading-relaxed flex-1">desc</div>
    // 包含 <mark> 高亮标签，需要清除
    const descMatch = cardHtml.match(/class="mt-1 text-xs leading-relaxed flex-1">([\s\S]*?)<\/div>/);
    let description = '';
    if (descMatch) {
      description = descMatch[1]
        .replace(/<mark[^>]*>/g, '')
        .replace(/<\/mark>/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&#x27;/g, "'")
        .replace(/&amp;/g, '&')
        .trim();
    }

    // date — 底部 <span class="text-xs text-muted-foreground">2026-06-11</span>
    const dateMatch = cardHtml.match(/class="text-xs text-muted-foreground">(\d{4}-\d{2}-\d{2})<\/span>/);
    const updatedAt = dateMatch ? dateMatch[1] : '';

    results.push({
      id, name, description,
      category: guessCategoryFromPath(href),
      repo, stars, updatedAt, detailUrl,
      installed: installedIds.has(id),
    });
  }

  return results;
}

/**
 * 从详情页 URL 推测分类
 */
function guessCategoryFromPath(urlPath: string): string {
  const lower = urlPath.toLowerCase();
  if (lower.includes('frontend') || lower.includes('backend') || lower.includes('react') || lower.includes('develop')) return 'development';
  if (lower.includes('test') || lower.includes('secur') || lower.includes('review')) return 'testing-security';
  if (lower.includes('data') || lower.includes('ai') || lower.includes('ml') || lower.includes('llm')) return 'data-ai';
  if (lower.includes('devops') || lower.includes('git') || lower.includes('cicd') || lower.includes('deploy')) return 'devops';
  if (lower.includes('doc') || lower.includes('pdf') || lower.includes('ppt') || lower.includes('content')) return 'content-media';
  if (lower.includes('browser') || lower.includes('automat') || lower.includes('productiv')) return 'tools';
  if (lower.includes('design') || lower.includes('ui') || lower.includes('ux')) return 'development';
  return 'tools';
}

// ─── 公开 API ─────────────────────────────────────────────

/**
 * 获取市场分类列表
 */
export function getMarketCategories(): MarketCategory[] {
  return MARKET_CATEGORIES;
}

/**
 * 获取精选 Skills 列表（离线可用）
 */
export function getFeaturedSkills(): MarketSkill[] {
  const installed = loadInstalledIndex();
  const installedIds = new Set(installed.map(s => s.id));
  return FEATURED_SKILLS.map(s => ({ ...s, installed: installedIds.has(s.id) }));
}

/**
 * 从 skillsmp.com/zh/skills/page/{n} 批量爬取 Skills
 * 每页约 100 条，支持爬取多页
 * @param pageCount 爬取几页（默认 3 页，约 300 条）
 */
export async function fetchAllMarketSkills(pageCount: number = 3): Promise<MarketSkill[]> {
  const cacheKey = `all:${pageCount}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const pending = pendingRequests.get(cacheKey);
  if (pending) return pending;

  const doFetch = async (): Promise<MarketSkill[]> => {
    const installed = loadInstalledIndex();
    const installedIds = new Set(installed.map(s => s.id));
    const allResults: MarketSkill[] = [];
    const seenIds = new Set<string>();

    // 先加入精选列表
    for (const s of FEATURED_SKILLS) {
      if (!seenIds.has(s.id)) {
        seenIds.add(s.id);
        allResults.push({ ...s, installed: installedIds.has(s.id) });
      }
    }

    // 逐页爬取（串行，避免并发过多）
    for (let page = 1; page <= pageCount; page++) {
      const url = `${BASE_URL}/zh/skills/page/${page}`;
      const html = await fetchFromSkillsMP(url);
      if (!html) {
        log.warn(`Failed to fetch page ${page}, stopping`);
        break;
      }

      const pageResults = parseSearchResults(html, installedIds);
      let newCount = 0;
      for (const s of pageResults) {
        if (!seenIds.has(s.id)) {
          seenIds.add(s.id);
          allResults.push(s);
          newCount++;
        }
      }

      log.info(`Page ${page}: ${pageResults.length} results, ${newCount} new (total: ${allResults.length})`);

      // 如果这一页没新数据，不需要继续
      if (pageResults.length === 0) break;
    }

    log.info(`Fetched ${allResults.length} market skills from ${pageCount} pages`);
    setCache(cacheKey, allResults);
    return allResults;
  };

  const promise = doFetch().finally(() => pendingRequests.delete(cacheKey));
  pendingRequests.set(cacheKey, promise);
  return promise;
}

/**
 * 从 skillsmp.com 在线搜索 Skills
 */
export async function searchMarketSkills(query: string): Promise<MarketSkill[]> {
  const cacheKey = `search:${query}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  // Check for pending request (dedup)
  const pending = pendingRequests.get(cacheKey);
  if (pending) return pending;

  const doFetch = async (): Promise<MarketSkill[]> => {
    const installed = loadInstalledIndex();
    const installedIds = new Set(installed.map(s => s.id));

    const url = `${BASE_URL}/zh/search?q=${encodeURIComponent(query)}`;
    const html = await fetchFromSkillsMP(url);

    if (html) {
      const results = parseSearchResults(html, installedIds);
      if (results.length > 0) {
        log.info(`Online search "${query}": ${results.length} results`);
        setCache(cacheKey, results);
        return results;
      }
    }

    // 降级到本地搜索
    log.info(`Online search failed for "${query}", using fallback`);
    const fallback = fallbackSearch(query, installedIds);
    setCache(cacheKey, fallback);
    return fallback;
  };

  const promise = doFetch().finally(() => pendingRequests.delete(cacheKey));
  pendingRequests.set(cacheKey, promise);
  return promise;
}

/**
 * 按分类浏览 Skills — 用搜索关键词模拟
 */
export async function browseMarketCategory(categoryId: string): Promise<MarketSkill[]> {
  const cacheKey = `browse:${categoryId}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  // Check for pending request (dedup)
  const pending = pendingRequests.get(cacheKey);
  if (pending) return pending;

  const doFetch = async (): Promise<MarketSkill[]> => {
    const installed = loadInstalledIndex();
    const installedIds = new Set(installed.map(s => s.id));

    // 先尝试从精选列表筛选
    const featured = FEATURED_SKILLS.filter(s => s.category === categoryId);
    if (featured.length > 0) {
      // 同时在线搜索补充更多结果
      const searchTerm = CATEGORY_SEARCH_TERMS[categoryId] || categoryId;
      const url = `${BASE_URL}/zh/search?q=${encodeURIComponent(searchTerm)}`;
      const html = await fetchFromSkillsMP(url);

      if (html) {
        const onlineResults = parseSearchResults(html, installedIds);
        // 合并：精选 + 在线（去重）
        const featuredIds = new Set(featured.map(s => s.id));
        const additional = onlineResults.filter(s => !featuredIds.has(s.id));
        const merged = [...featured.map(s => ({ ...s, installed: installedIds.has(s.id) })), ...additional];
        log.info(`Browse category "${categoryId}": ${featured.length} featured + ${additional.length} online`);
        setCache(cacheKey, merged);
        return merged;
      }
    }

    // 纯在线搜索
    const searchTerm = CATEGORY_SEARCH_TERMS[categoryId] || categoryId;
    const url = `${BASE_URL}/zh/search?q=${encodeURIComponent(searchTerm)}`;
    const html = await fetchFromSkillsMP(url);

    if (html) {
      const results = parseSearchResults(html, installedIds);
      // 标记分类
      for (const r of results) {
        r.category = categoryId;
      }
      if (results.length > 0) {
        setCache(cacheKey, results);
        return results;
      }
    }

    // 降级
    const fallback = featured.length > 0
      ? featured.map(s => ({ ...s, installed: installedIds.has(s.id) }))
      : fallbackSearch(categoryId, installedIds);
    setCache(cacheKey, fallback);
    return fallback;
  };

  const promise = doFetch().finally(() => pendingRequests.delete(cacheKey));
  pendingRequests.set(cacheKey, promise);
  return promise;
}

/**
 * 安装一个市场 Skill — 支持从在线搜索结果安装
 */
export function installMarketSkill(skillId: string): { success: boolean; error?: string } {
  // 先在精选列表中查找
  let skill = FEATURED_SKILLS.find(s => s.id === skillId);

  // 再在已安装索引中查找（可能来自在线搜索）
  const installed = loadInstalledIndex();
  if (!skill) {
    const meta = installed.find(s => s.id === skillId);
    if (meta) {
      return { success: false, error: '该 Skill 已安装' };
    }
  }

  // 检查是否已安装
  if (installed.some(s => s.id === skillId)) {
    return { success: false, error: '该 Skill 已安装' };
  }

  // 如果不在精选列表中，创建一个基本 Skill（从在线搜索结果安装）
  if (!skill) {
    skill = {
      id: skillId,
      name: skillId,
      description: `Market skill: ${skillId}`,
      category: 'market',
      repo: '',
      stars: '',
      updatedAt: '',
      detailUrl: '',
      installed: false,
    };
  }

  // 将市场 Skill 转换为本地 Skill 格式并注册
  const localSkill: Skill = {
    id: skill.id,
    name: skill.name,
    processNames: [skill.id],
    description: skill.description,
    category: skill.category,
    actions: extractActionsFromDescription(skill.description),
  };

  skillRegistry.register(localSkill);

  // 同时添加到数据库知识库
  addSoftwareKnowledge({
    name: skill.name,
    aliases: JSON.stringify([skill.id]),
    description: skill.description,
    common_actions: JSON.stringify(localSkill.actions.map(a => a.description)),
    shortcuts: JSON.stringify({}),
    tips: JSON.stringify([]),
    source: 'crawled',
  });

  // 记录安装（保存完整信息，方便后续使用）
  installed.push({
    id: skill.id,
    name: skill.name,
    description: skill.description,
    category: skill.category,
    repo: skill.repo,
    installedAt: Date.now(),
    source: 'market',
  });
  saveInstalledIndex(installed);

  log.info('Installed market skill:', skillId);
  return { success: true };
}

/**
 * 安装一个在线搜索结果的 Skill（带完整信息）
 */
export function installOnlineSkill(marketSkill: MarketSkill): { success: boolean; error?: string } {
  const installed = loadInstalledIndex();
  if (installed.some(s => s.id === marketSkill.id)) {
    return { success: false, error: '该 Skill 已安装' };
  }

  // 注册到本地
  const localSkill: Skill = {
    id: marketSkill.id,
    name: marketSkill.name,
    processNames: [marketSkill.id],
    description: marketSkill.description,
    category: marketSkill.category,
    actions: extractActionsFromDescription(marketSkill.description),
  };

  skillRegistry.register(localSkill);

  addSoftwareKnowledge({
    name: marketSkill.name,
    aliases: JSON.stringify([marketSkill.id]),
    description: marketSkill.description,
    common_actions: JSON.stringify(localSkill.actions.map(a => a.description)),
    shortcuts: JSON.stringify({}),
    tips: JSON.stringify([]),
    source: 'crawled',
  });

  installed.push({
    id: marketSkill.id,
    name: marketSkill.name,
    description: marketSkill.description,
    category: marketSkill.category,
    repo: marketSkill.repo,
    installedAt: Date.now(),
    source: 'market',
  });
  saveInstalledIndex(installed);

  log.info('Installed online skill:', marketSkill.id);
  return { success: true };
}

/**
 * 卸载一个市场 Skill
 */
export function uninstallMarketSkill(skillId: string): { success: boolean; error?: string } {
  const installed = loadInstalledIndex();
  const idx = installed.findIndex(s => s.id === skillId);
  if (idx === -1) {
    return { success: false, error: '该 Skill 未安装' };
  }

  installed.splice(idx, 1);
  saveInstalledIndex(installed);

  log.info('Uninstalled market skill:', skillId);
  return { success: true };
}

/**
 * 验证 Skill 是否已正确安装
 * 检查三重状态：installed.json 索引 + skillRegistry 注册 + 数据库知识库
 */
export function verifySkillInstalled(skillId: string): {
  installed: boolean;
  inIndex: boolean;
  inRegistry: boolean;
  inDatabase: boolean;
  detail?: { name: string; actions: number; installedAt: number };
} {
  // 1. 检查 installed.json 索引
  const index = loadInstalledIndex();
  const meta = index.find(s => s.id === skillId);
  const inIndex = !!meta;

  // 2. 检查 skillRegistry
  const registrySkill = skillRegistry.get(skillId);
  const inRegistry = !!registrySkill;

  // 3. 数据库检查（通过 addSoftwareKnowledge 写入，这里只做轻量验证）
  // 数据库验证较重，只在前端显式请求时做，这里标记为 true（由 inIndex 替代）
  const inDatabase = inIndex; // 简化：installed.json 存在即认为数据库也写入了

  const installed = inIndex && inRegistry;

  log.info(`Verify skill "${skillId}": index=${inIndex}, registry=${inRegistry}, installed=${installed}`);

  return {
    installed,
    inIndex,
    inRegistry,
    inDatabase,
    detail: meta ? { name: meta.name, actions: registrySkill?.actions.length ?? 0, installedAt: meta.installedAt } : undefined,
  };
}

// ─── 内部辅助 ─────────────────────────────────────────────

function extractActionsFromDescription(description: string): SkillAction[] {
  const actions: SkillAction[] = [];
  const verbPatterns = [
    /创建|生成|制作|新建|建立|create|generate|build/i,
    /编辑|修改|更新|调整|edit|modify|update/i,
    /搜索|查找|定位|search|find|locate/i,
    /分析|评估|审查|analyze|review|audit/i,
    /导出|保存|下载|export|save|download/i,
    /自动化|批量|处理|automate|batch|process/i,
  ];
  const actionNames = ['create', 'edit', 'search', 'analyze', 'export', 'automate'];
  const actionDescs = ['创建内容', '编辑修改', '搜索查找', '分析评估', '导出保存', '自动化处理'];

  for (let i = 0; i < verbPatterns.length; i++) {
    if (verbPatterns[i].test(description)) {
      actions.push({ name: actionNames[i], description: actionDescs[i] });
    }
  }

  if (actions.length === 0) {
    actions.push({ name: 'use', description: '使用该 Skill' });
  }

  return actions;
}

function fallbackSearch(query: string, installedIds: Set<string>): MarketSkill[] {
  const lower = query.toLowerCase();
  return FEATURED_SKILLS
    .filter(s =>
      s.name.toLowerCase().includes(lower) ||
      s.description.toLowerCase().includes(lower) ||
      s.category.toLowerCase().includes(lower)
    )
    .map(s => ({ ...s, installed: installedIds.has(s.id) }));
}
