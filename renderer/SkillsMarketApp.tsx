/**
 * SkillsMarketApp — 暗色液态玻璃风格 Skills 市场独立页面
 *
 * 性能优化：
 * 1. 分类标签用普通 button 替代 motion.button（减少 framer-motion 开销）
 * 2. 分类点击先显示本地精选，再异步加载在线结果
 * 3. 初始化时优先加载市场数据，内置 Skills/MCP 延迟加载
 * 4. 恢复 LiquidGlassSVG（液态玻璃折射效果）
 * 5. GlassSection 去掉 motion.div 入场动画
 * 6. Skill 卡片去掉 glass-glow（减少 backdrop-filter 层数）
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { ipc } from './lib/ipc';
import { useErrorToast } from './hooks/useErrorToast';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';

type MarketSkill = {
  id: string; name: string; description: string; category: string;
  repo: string; stars: string; updatedAt: string; detailUrl: string; installed: boolean;
};

type SkillEntry = {
  id: string; name: string; category: string; processNames: string[]; actionCount: number;
  actions: Array<{ name: string; description: string; shortcut?: string }>;
};

type McpTool = {
  name: string; description: string; category: string;
  parameters: Array<{ name: string; type: string; description: string; required?: boolean }>;
};

type MarketCategory = {
  id: string; name: string; count: string;
  subcategories: Array<{ id: string; name: string; path: string }>;
};

export function SkillsMarketApp() {
  const [skillsList, setSkillsList] = useState<SkillEntry[] | null>(null);
  const [mcpToolsList, setMcpToolsList] = useState<McpTool[] | null>(null);
  const [marketSkills, setMarketSkills] = useState<MarketSkill[] | null>(null);
  const [marketSearch, setMarketSearch] = useState('');
  const [marketSearching, setMarketSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadedPages, setLoadedPages] = useState(0);
  const [installing, setInstalling] = useState<string | null>(null);
  const [uninstalling, setUninstalling] = useState<string | null>(null);
  const [marketCategories, setMarketCategories] = useState<MarketCategory[] | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const { showError, showSuccess, toast } = useErrorToast();

  // 优先加载市场数据（全量分页爬取），内置 Skills/MCP 延迟加载
  useEffect(() => {
    setMarketSearching(true);
    ipc.fetchAllMarketSkills(3).then(res => {
      if (res && 'error' in res) { showError('加载市场数据失败：' + res.error); setMarketSkills([]); }
      else { setMarketSkills(res); setLoadedPages(3); }
    }).catch((err: Error) => {
      setMarketSkills([]);
      showError('加载市场数据失败：' + err.message);
    }).finally(() => setMarketSearching(false));
    ipc.getMarketCategories().then(res => {
      if (res && 'error' in res) { showError('加载分类失败：' + res.error); setMarketCategories([]); }
      else setMarketCategories(res);
    }).catch((err: Error) => {
      setMarketCategories([]);
      showError('加载分类失败：' + err.message);
    });
  }, [showError]);

  useEffect(() => {
    const timer = setTimeout(() => {
      ipc.getSkillsList().then(res => {
        if (res && 'error' in res) { showError('加载 Skills 列表失败：' + res.error); setSkillsList([]); }
        else setSkillsList(res);
      }).catch((err: Error) => {
        setSkillsList([]);
        showError('加载 Skills 列表失败：' + err.message);
      });
      ipc.getMcpToolsList().then(res => {
        if (res && 'error' in res) { showError('加载 MCP 工具失败：' + res.error); setMcpToolsList([]); }
        else setMcpToolsList(res);
      }).catch((err: Error) => {
        setMcpToolsList([]);
        showError('加载 MCP 工具失败：' + err.message);
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [showError]);

  // 当前分类的子分类
  const currentSubcategories = useMemo(() => {
    if (!selectedCategory || !marketCategories) return null;
    const cat = marketCategories.find(c => c.id === selectedCategory);
    return cat?.subcategories.length ? cat.subcategories : null;
  }, [selectedCategory, marketCategories]);

  const handleMarketSearch = useCallback(async () => {
    if (!marketSearch.trim()) {
      try {
        const featured = await ipc.getMarketFeatured();
        if (featured && 'error' in featured) { showError('加载市场数据失败：' + featured.error); }
        else setMarketSkills(featured);
      } catch (err: unknown) {
        showError('加载市场数据失败：' + (err instanceof Error ? err.message : String(err)));
      }
      setSelectedCategory(null);
      return;
    }
    setMarketSearching(true);
    try {
      const results = await ipc.searchMarketSkills(marketSearch.trim());
      if (results && 'error' in results) { showError('搜索失败：' + results.error); }
      else setMarketSkills(results);
    } catch (err: unknown) {
      showError('搜索失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setMarketSearching(false);
    }
  }, [marketSearch, showError]);

  // 分类点击：先显示本地精选，再异步加载在线结果
  const handleCategoryClick = useCallback(async (categoryId: string) => {
    if (selectedCategory === categoryId) {
      // 取消选中 → 回到全部
      setSelectedCategory(null);
      try {
        const featured = await ipc.getMarketFeatured();
        if (featured && 'error' in featured) { showError('加载市场数据失败：' + featured.error); }
        else setMarketSkills(featured);
      } catch (err: unknown) {
        showError('加载市场数据失败：' + (err instanceof Error ? err.message : String(err)));
      }
      return;
    }

    setSelectedCategory(categoryId);

    // 先用本地精选立即显示
    try {
      const featured = await ipc.getMarketFeatured();
      if (featured && 'error' in featured) { showError('加载市场数据失败：' + featured.error); }
      else {
        const localFiltered = featured.filter(s => s.category === categoryId);
        if (localFiltered.length > 0) {
          setMarketSkills(localFiltered);
        }
      }
    } catch (err: unknown) {
      showError('加载市场数据失败：' + (err instanceof Error ? err.message : String(err)));
    }

    // 再异步加载在线结果
    setMarketSearching(true);
    try {
      const results = await ipc.browseMarketCategory(categoryId);
      if (results && 'error' in results) { showError('加载分类失败：' + results.error); }
      else setMarketSkills(results);
    } catch (err: unknown) {
      showError('加载分类失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setMarketSearching(false);
    }
  }, [selectedCategory, showError]);

  const handleShowAll = useCallback(async () => {
    setSelectedCategory(null);
    setMarketSearching(true);
    try {
      const results = await ipc.fetchAllMarketSkills(3);
      if (results && 'error' in results) { showError('加载市场数据失败：' + results.error); }
      else { setMarketSkills(results); setLoadedPages(3); }
    } catch (err: unknown) {
      showError('加载市场数据失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setMarketSearching(false);
    }
  }, [showError]);

  const handleLoadMore = useCallback(async () => {
    const nextPage = loadedPages + 3;
    setLoadingMore(true);
    try {
      const results = await ipc.fetchAllMarketSkills(nextPage);
      if (results && 'error' in results) { showError('加载更多失败：' + results.error); }
      else { setMarketSkills(results); setLoadedPages(nextPage); }
    } catch (err: unknown) {
      showError('加载更多失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setLoadingMore(false);
    }
  }, [loadedPages, showError]);

  const handleInstallSkill = useCallback(async (skill: MarketSkill) => {
    setInstalling(skill.id);
    try {
      const result = await ipc.installOnlineSkill(skill);
      if ('error' in result) {
        showError('安装失败：' + result.error);
        return;
      }
      if (!result.success) {
        showError('安装失败：未知错误');
        return;
      }

      // 验证安装是否真正生效
      const verify = await ipc.verifySkillInstalled(skill.id);
      if (verify.installed) {
        setMarketSkills(prev => prev?.map(s =>
          s.id === skill.id ? { ...s, installed: true } : s
        ) || null);
        const actionCount = verify.detail?.actions ?? 0;
        showSuccess(`✓ ${skill.name} 安装成功${actionCount > 0 ? `（${actionCount} 个操作）` : ''}`);
      } else {
        // 安装返回成功但验证失败 — 部分写入
        const reason = !verify.inIndex ? '索引未写入' : !verify.inRegistry ? '注册表未注册' : '未知';
        showError(`安装异常：${reason}，请重试`);
        console.warn('[SkillsMarket] Install verify failed:', skill.id, verify);
      }
    } catch (err: unknown) {
      showError('安装失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setInstalling(null);
    }
  }, [showError, showSuccess]);

  const handleUninstallSkill = useCallback(async (skillId: string) => {
    setUninstalling(skillId);
    try {
      const result = await ipc.uninstallMarketSkill(skillId);
      if ('error' in result) {
        showError('卸载失败：' + result.error);
        return;
      }
      if (!result.success) {
        showError('卸载失败：未知错误');
        return;
      }

      // 验证卸载是否真正生效
      const verify = await ipc.verifySkillInstalled(skillId);
      if (!verify.installed) {
        setMarketSkills(prev => prev?.map(s =>
          s.id === skillId ? { ...s, installed: false } : s
        ) || null);
        showSuccess(`✓ 已卸载 ${skillId}`);
      } else {
        showError('卸载异常：Skill 仍然存在，请重试');
      }
    } catch (err: unknown) {
      showError('卸载失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setUninstalling(null);
    }
  }, [showError, showSuccess]);

  return (
    <div
      className="w-full h-screen overflow-y-auto"
      style={{
        background: 'linear-gradient(180deg, #0e0e12 0%, #0a0a0e 50%, #0e0e12 100%)',
        color: 'white',
      }}
    >
      <LiquidGlassSVG />
      <div className="max-w-lg mx-auto px-6 py-8">
        {/* 头部 */}
        <div className="flex items-center gap-4 mb-8">
          <div
            className="rounded-full overflow-hidden"
            style={{
              width: 48, height: 48,
              boxShadow: '0 0 16px rgba(255,255,255,0.15), 0 2px 8px rgba(0,0,0,0.3)',
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          >
            <img src="/mimi.jpg" alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ color: 'rgba(255,255,255,0.9)' }}>Skills 市场</h1>
            <p className="text-[12px] text-white/30 mt-0.5">发现、安装和管理 Agent Skills</p>
          </div>
        </div>

        {/* ── 在线市场 ── */}
        <Section title="在线市场" color="rgba(255,255,255,0.6)">
          {/* 分类标签 — 用普通 button，不用 motion.button */}
          {marketCategories && marketCategories.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              <button
                onClick={handleShowAll}
                className={`squircle-sm px-2.5 py-1 text-[10px] font-medium rounded-md transition-colors ${!selectedCategory ? 'glass-edge-glow' : ''}`}
                style={{
                  background: !selectedCategory ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.04)',
                  border: !selectedCategory ? '1px solid rgba(255,255,255,0.3)' : '1px solid rgba(255,255,255,0.06)',
                  color: !selectedCategory ? '#ffffff' : 'rgba(255,255,255,0.4)',
                }}
              >
                全部
              </button>
              {marketCategories.map(cat => (
                <button
                  key={cat.id}
                  onClick={() => handleCategoryClick(cat.id)}
                  className="squircle-sm px-2.5 py-1 text-[10px] font-medium rounded-md transition-colors"
                  style={{
                    background: selectedCategory === cat.id ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.04)',
                    border: selectedCategory === cat.id ? '1px solid rgba(255,255,255,0.3)' : '1px solid rgba(255,255,255,0.06)',
                    color: selectedCategory === cat.id ? '#ffffff' : 'rgba(255,255,255,0.4)',
                  }}
                >
                  {cat.name}
                  <span className="ml-1 text-white/20">{cat.count}</span>
                </button>
              ))}
            </div>
          )}

          {/* 搜索栏 */}
          <div className="flex gap-2 mb-3">
            <input
              type="text"
              value={marketSearch}
              onChange={e => setMarketSearch(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleMarketSearch()}
              placeholder="搜索 Skills..."
              className={inputClass}
              style={inputStyle}
            />
            <button
              onClick={handleMarketSearch}
              disabled={marketSearching}
              className="squircle px-4 py-2 text-[12px] font-medium whitespace-nowrap rounded-md disabled:opacity-30 transition-colors"
              style={{
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.08)',
                color: 'rgba(255,255,255,0.7)',
              }}
            >
              {marketSearching ? '...' : '搜索'}
            </button>
          </div>

          {/* 分类子类 */}
          {currentSubcategories && (
            <div className="flex flex-wrap gap-1 mb-3">
              {currentSubcategories.map(sub => (
                <span
                  key={sub.id}
                  className="text-[10px] px-2 py-0.5 rounded"
                  style={{
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: 'rgba(255,255,255,0.6)',
                  }}
                >
                  {sub.name}
                </span>
              ))}
            </div>
          )}

          {/* 加载指示 */}
          {marketSearching && (
            <div className="text-[11px] text-white/30 mb-2">正在从 skillsmp.com 加载...</div>
          )}

          {/* Skills 列表 */}
          {marketSkills === null ? (
            <div className="text-[12px] text-white/30">加载中...</div>
          ) : marketSkills.length === 0 ? (
            <div className="text-[12px] text-white/30">暂无结果</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[600px] overflow-y-auto">
              {marketSkills.map(skill => (
                <div
                  key={skill.id}
                  className="rounded-lg p-3"
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] text-white/80 font-medium">{skill.name}</span>
                        {skill.stars && (
                          <span className="text-[10px] text-white/25">★ {skill.stars}</span>
                        )}
                      </div>
                      <p className="text-[11px] text-white/40 mt-1 line-clamp-2">{skill.description}</p>
                      <div className="flex items-center gap-2 mt-1.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded" style={{
                          background: 'rgba(255,255,255,0.1)',
                          border: '1px solid rgba(255,255,255,0.15)',
                          color: 'rgba(255,255,255,0.7)',
                        }}>{skill.category}</span>
                        {skill.repo && (
                          <span className="text-[10px] text-white/20">{skill.repo}</span>
                        )}
                        {skill.updatedAt && (
                          <span className="text-[10px] text-white/15">{skill.updatedAt}</span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => skill.installed ? handleUninstallSkill(skill.id) : handleInstallSkill(skill)}
                      disabled={installing === skill.id || uninstalling === skill.id}
                      className="px-3 py-1.5 text-[11px] font-medium whitespace-nowrap rounded-md disabled:opacity-30 transition-colors"
                      style={{
                        background: skill.installed ? 'rgba(248,113,113,0.08)' : 'rgba(255,255,255,0.08)',
                        border: skill.installed
                          ? '1px solid rgba(248,113,113,0.2)'
                          : '1px solid rgba(255,255,255,0.2)',
                        color: skill.installed ? 'rgba(248,113,113,0.8)' : 'rgba(255,255,255,0.8)',
                      }}
                    >
                      {installing === skill.id ? '安装中...' : uninstalling === skill.id ? '卸载中...' : skill.installed ? '卸载' : '安装'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="text-[10px] text-white/15 mt-2 text-center">
            {marketSkills ? `${marketSkills.length} 个 Skills — 已加载 ${loadedPages} 页（每页约 100 条）` : ''}
          </div>
          {loadedPages > 0 && loadedPages < 72 && (
            <button
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="w-full mt-2 py-2.5 text-[12px] font-medium rounded-md disabled:opacity-30 transition-colors"
              style={{
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: 'rgba(255,255,255,0.7)',
              }}
            >
              {loadingMore ? '加载中...' : `加载更多（当前 ${loadedPages}/72 页）`}
            </button>
          )}
        </Section>

        {/* ── 内置 Skills ── */}
        <Section title="内置 Skills" color="rgba(251,146,60,0.6)">
          {skillsList === null ? (
            <div className="text-[12px] text-white/30">加载中...</div>
          ) : skillsList.length === 0 ? (
            <div className="text-[12px] text-white/30">暂无内置 Skills</div>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
              {skillsList.map(skill => (
                <div
                  key={skill.id}
                  className="rounded-md flex items-center justify-between px-3 py-2"
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <div>
                    <span className="text-[13px] text-white/80">{skill.name}</span>
                    <span className="text-[11px] text-white/25 ml-2">{skill.category}</span>
                  </div>
                  <div className="text-[11px] text-white/30">
                    {skill.actionCount} 个操作
                    {skill.processNames.length > 0 && (
                      <span className="ml-1">({skill.processNames.join(', ')})</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        {/* ── MCP 工具 ── */}
        <Section title="MCP 工具" color="rgba(255,255,255,0.6)">
          {mcpToolsList === null ? (
            <div className="text-[12px] text-white/30">加载中...</div>
          ) : mcpToolsList.length === 0 ? (
            <div className="text-[12px] text-white/30">暂无 MCP 工具</div>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
              {mcpToolsList.map(tool => (
                <div
                  key={tool.name}
                  className="rounded-md flex items-center justify-between px-3 py-2"
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <div>
                    <span className="text-[13px] text-white/80">{tool.name}</span>
                    <span className="text-[11px] text-white/25 ml-2">{tool.category}</span>
                  </div>
                  <div className="text-[11px] text-white/30 max-w-[200px] truncate">
                    {tool.description}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        {/* 底部虹彩线 */}
        <div className="mt-10 mb-4 h-px" style={{
          background: 'linear-gradient(to right, transparent, rgba(255,255,255,0.1), rgba(255,255,255,0.1), rgba(255,255,255,0.1), transparent)',
        }} />
      </div>
      {toast}
    </div>
  );
}

// 轻量 Section — 不用 motion.div，不用 backdrop-filter
function Section({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h3 className="text-[11px] font-semibold tracking-widest uppercase mb-3" style={{ color }}>
        {title}
      </h3>
      <div
        className="rounded-xl flex flex-col gap-4 p-5"
        style={{
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.06)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

const inputClass = 'squircle w-full px-4 py-3 text-[13px] text-white placeholder-white/20 outline-none rounded-md';
const inputStyle = {
  WebkitAppRegion: 'no-drag' as const,
  userSelect: 'text' as const,
  cursor: 'text' as const,
  background: 'rgba(255,255,255,0.04)',
  border: '1px solid rgba(255,255,255,0.08)',
};
