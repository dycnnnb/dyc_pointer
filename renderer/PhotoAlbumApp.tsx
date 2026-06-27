/**
 * PhotoAlbumApp — 个人相册 + AI 智能分析
 *
 * 独立 BrowserWindow 中运行，液态玻璃风格
 * 功能：照片导入、浏览、搜索、AI 分析、相册管理
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { ipc, getIpcError } from './lib/ipc';
import { motion, AnimatePresence } from 'framer-motion';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';
import { useErrorToast } from './hooks/useErrorToast';
import { usePhotoSelection } from './hooks/usePhotoSelection';
import { PhotoContextMenu } from './components/PhotoContextMenu';
import { DeleteConfirmDialog } from './components/DeleteConfirmDialog';
import { MultiSelectBar } from './components/MultiSelectBar';
import { formatSize, formatTime } from './lib/format';
import type { PhotoEntry, PhotoStats, AlbumEntry } from '../electron/types';

// ─── 分类图标 ─────────────────────────────────────────

const CATEGORY_ICONS: Record<string, string> = {
  '风景': '🏔️', '人像': '👤', '美食': '🍜', '建筑': '🏛️',
  '动物': '🐾', '室内': '🏠', '运动': '⚽', '其他': '📷',
};

const CATEGORY_COLORS: Record<string, string> = {
  '风景': 'rgba(255,255,255,0.7)', '人像': 'rgba(255,255,255,0.6)', '美食': 'rgba(255,255,255,0.5)', '建筑': 'rgba(255,255,255,0.4)',
  '动物': 'rgba(255,255,255,0.65)', '室内': 'rgba(255,255,255,0.55)', '运动': 'rgba(255,255,255,0.45)', '其他': 'rgba(255,255,255,0.35)',
};

// ─── 主组件 ─────────────────────────────────────────────

export function PhotoAlbumApp() {
  const [photos, setPhotos] = useState<PhotoEntry[]>([]);
  const [stats, setStats] = useState<PhotoStats | null>(null);
  const [albums, setAlbums] = useState<AlbumEntry[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState<PhotoEntry | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sidebarTab, setSidebarTab] = useState<'albums' | 'stats'>('albums');
  const [newAlbumName, setNewAlbumName] = useState('');
  const { showError, toast } = useErrorToast();

  // ── 多选 & 右键菜单（使用共享 hook） ──
  const {
    selectedIds,
    contextMenu,
    deleteConfirm,
    setContextMenu,
    setDeleteConfirm,
    handlePhotoClick,
    handleContextMenu,
    requestDelete,
    confirmDelete,
    clearSelection,
  } = usePhotoSelection({ photos });

  // 加载照片
  const loadPhotos = useCallback(async () => {
    try {
      const result = await ipc.getPhotos({
        category: filterCategory || undefined,
        favorite: showFavoritesOnly || undefined,
        limit: 200,
        sortBy: 'takenAt',
        sortOrder: 'DESC',
      });
      if (result && 'error' in result) { showError('加载照片失败：' + (getIpcError(result) ?? '未知错误')); setPhotos([]); }
      else setPhotos(result || []);
    } catch (err: unknown) {
      showError('加载照片失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [filterCategory, showFavoritesOnly, showError]);

  // 加载统计
  const loadStats = useCallback(async () => {
    try {
      const s = await ipc.getPhotoStats();
      if (s && 'error' in s) { showError('加载统计失败：' + (getIpcError(s) ?? '未知错误')); }
      else setStats(s);
    } catch (err: unknown) {
      showError('加载统计失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);

  // 加载相册
  const loadAlbums = useCallback(async () => {
    try {
      const a = await ipc.getAlbums();
      if (a && 'error' in a) { showError('加载相册失败：' + (getIpcError(a) ?? '未知错误')); }
      else setAlbums(a || []);
    } catch (err: unknown) {
      showError('加载相册失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);

  useEffect(() => {
    loadPhotos();
    loadStats();
    loadAlbums();
  }, [loadPhotos, loadStats, loadAlbums]);

  // 清理定时器，避免组件卸载后 setState
  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  // 导入照片
  const handleImport = async () => {
    setImporting(true);
    try {
      const result = await ipc.importPhoto();
      if (result && 'error' in result) showError('导入失败：' + (getIpcError(result) ?? '未知错误'));
      else { loadPhotos(); loadStats(); }
    } catch (err: unknown) {
      showError('导入失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setImporting(false);
    }
  };

  // 导入目录
  const handleImportDir = async () => {
    setImporting(true);
    try {
      const result = await ipc.importPhotoDir();
      if (result && 'error' in result) { showError('导入失败：' + (getIpcError(result) ?? '未知错误')); }
      else if (result) {
        setAnalyzeProgress(`导入完成：${result.imported} 张新照片`);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setAnalyzeProgress(''), 3000);
        loadPhotos(); loadStats();
      }
    } catch (err: unknown) {
      showError('导入失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setImporting(false);
    }
  };

  // AI 分析单张
  const handleAnalyze = async (photo: PhotoEntry) => {
    setAnalyzing(true);
    setAnalyzeProgress(`正在分析: ${photo.fileName}`);
    try {
      const result = await ipc.analyzePhoto(photo.id, photo.filePath);
      if (result && 'error' in result) { showError('分析失败：' + (getIpcError(result) ?? '未知错误')); }
      else { setAnalyzeProgress(''); loadPhotos(); loadStats(); }
    } catch (err: unknown) {
      showError('分析失败：' + (err instanceof Error ? err.message : String(err)));
      setAnalyzeProgress('');
    } finally {
      setAnalyzing(false);
    }
  };

  // 批量 AI 分析
  const handleBatchAnalyze = async () => {
    setAnalyzing(true);
    setAnalyzeProgress('正在批量分析照片...');
    try {
      const result = await ipc.batchAnalyzePhotos();
      if (result && 'error' in result) { showError('批量分析失败：' + (getIpcError(result) ?? '未知错误')); setAnalyzeProgress(''); }
      else { setAnalyzeProgress('批量分析完成！'); if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = setTimeout(() => setAnalyzeProgress(''), 3000); loadPhotos(); loadStats(); }
    } catch (err: unknown) {
      showError('批量分析失败：' + (err instanceof Error ? err.message : String(err)));
      setAnalyzeProgress('');
    } finally {
      setAnalyzing(false);
    }
  };

  // 搜索
  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      loadPhotos();
      return;
    }
    try {
      const results = await ipc.searchPhotos(searchQuery);
      if (results && 'error' in results) { showError('搜索失败：' + (getIpcError(results) ?? '未知错误')); setPhotos([]); }
      else setPhotos(results || []);
    } catch (err: unknown) {
      showError('搜索失败：' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // 切换收藏
  const handleToggleFavorite = async (photoId: number) => {
    try {
      const result = await ipc.togglePhotoFavorite(photoId);
      if (typeof result === 'object' && result && 'error' in result) showError('操作失败：' + (getIpcError(result) ?? '未知错误'));
      else { loadPhotos(); loadStats(); }
    } catch (err: unknown) {
      showError('操作失败：' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // 创建相册
  const handleCreateAlbum = async () => {
    if (!newAlbumName.trim()) return;
    try {
      const result = await ipc.createAlbum(newAlbumName.trim());
      if (result && 'error' in result) showError('创建相册失败：' + (getIpcError(result) ?? '未知错误'));
      else { setNewAlbumName(''); loadAlbums(); }
    } catch (err: unknown) {
      showError('创建相册失败：' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // ── 点击照片（使用 hook 返回值决定行为） ──
  const onPhotoClick = (photo: PhotoEntry, e: React.MouseEvent) => {
    const action = handlePhotoClick(photo, e);
    if (action === 'select') {
      setSelectedPhoto(photo);
    }
  };

  // ── 确认删除（hook 返回待删 ID，由调用方执行 IPC + 刷新） ──
  const onConfirmDelete = async () => {
    const ids = confirmDelete();
    if (!ids) return;
    try {
      const result = await ipc.deletePhotos(ids);
      if (result && 'error' in result) showError('删除失败：' + (getIpcError(result) ?? '未知错误'));
      else { setSelectedPhoto(null); loadPhotos(); loadStats(); }
    } catch (err: unknown) {
      showError('删除失败：' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // ESC 关闭详情面板（hook 已处理多选/菜单/删除弹窗的 ESC，这里补充 selectedPhoto）
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedPhoto && selectedIds.size === 0 && !contextMenu && !deleteConfirm) {
        setSelectedPhoto(null);
      }
      if (e.key === 'Enter' && deleteConfirm) {
        void onConfirmDelete();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selectedPhoto, selectedIds, contextMenu, deleteConfirm]);

  // ── 右键菜单项 ──
  const contextMenuItems = contextMenu ? [
    {
      icon: '🔍',
      label: '查看详情',
      onClick: () => { setSelectedPhoto(contextMenu.photo); setContextMenu(null); },
    },
    {
      icon: contextMenu.photo.favorite ? '⭐' : '☆',
      label: contextMenu.photo.favorite ? '取消收藏' : '收藏',
      onClick: () => { void handleToggleFavorite(contextMenu.photo.id); setContextMenu(null); },
    },
    {
      icon: '🤖',
      label: 'AI 分析',
      onClick: () => { void handleAnalyze(contextMenu.photo); setContextMenu(null); },
    },
    { label: '---', onClick: () => {} },
    {
      icon: '🗑️',
      label: `删除${selectedIds.size > 1 ? ` (${selectedIds.size}张)` : ''}`,
      danger: true,
      onClick: () => { const ids = selectedIds.size > 0 ? [...selectedIds] : [contextMenu.photo.id]; requestDelete(ids); setContextMenu(null); },
    },
  ] : [];

  return (
    <div className="w-full h-screen flex" style={{ background: 'linear-gradient(180deg, #0e0e12 0%, #0a0a0e 50%, #0e0e12 100%)', color: '#e0e0e0' }}>
      <LiquidGlassSVG />

      {/* ─── 左侧边栏 ─── */}
      <div className="w-64 flex-shrink-0 flex flex-col liquid-glass-thin" style={{ background: 'rgba(14,14,16,0.85)', borderRight: '1px solid rgba(255,255,255,0.06)' }}>
        {/* Logo */}
        <div className="p-5 border-b border-white/5">
          <h1 className="text-lg font-bold flex items-center gap-2">
            <span style={{ fontSize: '24px' }}>📷</span>
            <span style={{ background: 'linear-gradient(135deg, rgba(255,255,255,0.7), rgba(255,255,255,0.5))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              AI 智能相册
            </span>
          </h1>
          <p className="text-xs mt-1 opacity-40">Mimi Photo Intelligence</p>
        </div>

        {/* 操作按钮 */}
        <div className="p-4 space-y-2">
          <button onClick={handleImport} disabled={importing} className="liquid-glass-thin w-full py-2 px-3 rounded-lg text-sm font-medium flex items-center gap-2 transition-all hover:scale-[1.02] disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, rgba(255,255,255,0.25), rgba(255,255,255,0.15))', color: 'white' }}>
            {importing ? '⏳ 导入中...' : '➕ 导入照片'}
          </button>
          <button onClick={handleImportDir} disabled={importing} className="liquid-glass-thin w-full py-2 px-3 rounded-lg text-sm font-medium flex items-center gap-2 transition-all hover:scale-[1.02] disabled:opacity-50"
            style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.7)' }}>
            {importing ? '⏳ 导入中...' : '📂 导入目录'}
          </button>
          <button onClick={handleBatchAnalyze} disabled={analyzing} className="liquid-glass-thin w-full py-2 px-3 rounded-lg text-sm font-medium flex items-center gap-2 transition-all hover:scale-[1.02] disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, rgba(255,255,255,0.2), rgba(255,255,255,0.1))', color: 'white' }}>
            {analyzing ? '⏳ 分析中...' : '🤖 AI 批量分析'}
          </button>
        </div>

        {/* 侧栏标签 */}
        <div className="flex border-b border-white/5">
          <button onClick={() => setSidebarTab('albums')} className="flex-1 py-2 text-xs font-medium transition-colors"
            style={{ color: sidebarTab === 'albums' ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)', borderBottom: sidebarTab === 'albums' ? '2px solid rgba(255,255,255,0.7)' : '2px solid transparent' }}>
            相册
          </button>
          <button onClick={() => setSidebarTab('stats')} className="flex-1 py-2 text-xs font-medium transition-colors"
            style={{ color: sidebarTab === 'stats' ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)', borderBottom: sidebarTab === 'stats' ? '2px solid rgba(255,255,255,0.7)' : '2px solid transparent' }}>
            统计
          </button>
        </div>

        {/* 相册列表 / 统计 */}
        <div className="flex-1 overflow-y-auto p-3">
          {sidebarTab === 'albums' ? (
            <div className="space-y-1">
              <div onClick={() => { setFilterCategory(''); setShowFavoritesOnly(false); loadPhotos(); }}
                className="py-2 px-3 rounded-lg cursor-pointer text-sm transition-colors hover:bg-white/5"
                style={{ background: !filterCategory && !showFavoritesOnly ? 'rgba(255,255,255,0.1)' : 'transparent', color: !filterCategory && !showFavoritesOnly ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)' }}>
                📷 全部照片 <span className="opacity-50 ml-1">{stats?.totalPhotos || 0}</span>
              </div>
              <div onClick={() => { setShowFavoritesOnly(true); setFilterCategory(''); }}
                className="py-2 px-3 rounded-lg cursor-pointer text-sm transition-colors hover:bg-white/5"
                style={{ background: showFavoritesOnly ? 'rgba(255,255,255,0.1)' : 'transparent', color: showFavoritesOnly ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)' }}>
                ⭐ 收藏 <span className="opacity-50 ml-1">{stats?.favoriteCount || 0}</span>
              </div>

              <div className="pt-2 pb-1 text-xs opacity-30 font-medium">AI 分类</div>
              {stats?.byCategory && Object.entries(stats.byCategory).map(([cat, count]) => (
                <div key={cat} onClick={() => { setFilterCategory(cat); setShowFavoritesOnly(false); }}
                  className="py-2 px-3 rounded-lg cursor-pointer text-sm transition-colors hover:bg-white/5 flex items-center gap-2"
                  style={{ background: filterCategory === cat ? 'rgba(255,255,255,0.08)' : 'transparent', color: filterCategory === cat ? (CATEGORY_COLORS[cat] || 'rgba(255,255,255,0.7)') : 'rgba(255,255,255,0.35)' }}>
                  <span>{CATEGORY_ICONS[cat] || '📷'}</span>
                  {cat} <span className="opacity-50 ml-auto">{count}</span>
                </div>
              ))}

              <div className="pt-3 pb-1 text-xs opacity-30 font-medium">自定义相册</div>
              {albums.map(album => (
                <div key={album.id} className="py-2 px-3 rounded-lg cursor-pointer text-sm transition-colors hover:bg-white/5 text-white/40">
                  📁 {album.name}
                </div>
              ))}

              {/* 新建相册 */}
              <div className="flex gap-1 pt-2">
                <input value={newAlbumName} onChange={e => setNewAlbumName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleCreateAlbum()}
                  placeholder="新建相册..."
                  className="flex-1 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs outline-none focus:border-white/50 placeholder:text-white/20" />
                <button onClick={handleCreateAlbum} className="px-2 py-1 rounded-lg text-xs bg-white/10 text-white/70 hover:bg-white/20">
                  +
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="liquid-glass-thin p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <div className="text-xs opacity-50 mb-2">照片概览</div>
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-2xl font-bold text-white/80">{stats?.totalPhotos || 0}</span><br /><span className="text-xs opacity-50">总照片</span></div>
                  <div><span className="text-2xl font-bold text-white/70">{stats?.analyzedPhotos || 0}</span><br /><span className="text-xs opacity-50">已分析</span></div>
                  <div><span className="text-2xl font-bold text-white/60">{stats?.favoriteCount || 0}</span><br /><span className="text-xs opacity-50">收藏</span></div>
                  <div><span className="text-2xl font-bold text-white/80">{stats?.dbSizeKB || 0}</span><br /><span className="text-xs opacity-50">KB 数据</span></div>
                </div>
              </div>
              {stats?.byCategory && Object.entries(stats.byCategory).length > 0 && (
                <div className="liquid-glass-thin p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.06)' }}>
                  <div className="text-xs opacity-50 mb-2">分类分布</div>
                  {Object.entries(stats.byCategory).map(([cat, count]) => {
                    const pct = stats.totalPhotos > 0 ? Math.round((count / stats.totalPhotos) * 100) : 0;
                    return (
                      <div key={cat} className="mb-2">
                        <div className="flex justify-between text-xs mb-1">
                          <span>{CATEGORY_ICONS[cat] || '📷'} {cat}</span>
                          <span className="opacity-50">{count} ({pct}%)</span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.05)' }}>
                          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: CATEGORY_COLORS[cat] || 'rgba(255,255,255,0.7)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ─── 主内容区 ─── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* 顶部搜索栏 */}
        <div className="liquid-glass-thin h-14 flex items-center gap-3 px-5 border-b border-white/5" style={{ background: 'rgba(14,14,16,0.5)' }}>
          <div className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
            <span className="opacity-30">🔍</span>
            <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch()}
              placeholder="搜索照片（描述、标签、场景）..."
              className="flex-1 bg-transparent outline-none text-sm placeholder:text-white/20" />
            {searchQuery && (
              <button onClick={() => { setSearchQuery(''); loadPhotos(); }} className="text-xs opacity-30 hover:opacity-60">✕</button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setViewMode('grid')} className="p-2 rounded-lg transition-colors"
              style={{ background: viewMode === 'grid' ? 'rgba(255,255,255,0.15)' : 'transparent', color: viewMode === 'grid' ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)' }}>
              ▦
            </button>
            <button onClick={() => setViewMode('list')} className="p-2 rounded-lg transition-colors"
              style={{ background: viewMode === 'list' ? 'rgba(255,255,255,0.15)' : 'transparent', color: viewMode === 'list' ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)' }}>
              ☰
            </button>
          </div>
          {filterCategory && (
            <div className="flex items-center gap-1 px-2 py-1 rounded-full text-xs" style={{ background: 'rgba(255,255,255,0.08)', color: CATEGORY_COLORS[filterCategory] || 'rgba(255,255,255,0.7)' }}>
              {CATEGORY_ICONS[filterCategory]} {filterCategory}
              <button onClick={() => { setFilterCategory(''); loadPhotos(); }} className="ml-1 opacity-50 hover:opacity-100">✕</button>
            </div>
          )}
        </div>

        {/* 进度提示 */}
        <AnimatePresence>
          {analyzeProgress && (
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
              className="px-5 py-2 text-xs flex items-center gap-2" style={{ background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.65)' }}>
              {analyzing && <span className="animate-spin">⟳</span>}
              {analyzeProgress}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 照片网格 */}
        <div className="flex-1 overflow-y-auto p-5">
          {photos.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full opacity-30">
              <span style={{ fontSize: '64px' }}>📷</span>
              <p className="mt-4 text-lg">还没有照片</p>
              <p className="text-sm mt-1">点击"导入照片"或"导入目录"开始</p>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
              {photos.map(photo => (
                <motion.div key={photo.id} layout
                  onClick={(e) => onPhotoClick(photo, e)}
                  onContextMenu={(e) => handleContextMenu(e, photo)}
                  className="group relative rounded-xl overflow-hidden cursor-pointer transition-all hover:scale-[1.03]"
                  style={{
                    background: selectedIds.has(photo.id) ? 'rgba(239,68,68,0.12)' : 'rgba(255,255,255,0.03)',
                    border: selectedIds.has(photo.id)
                      ? '2px solid rgba(239,68,68,0.8)'
                      : '1px solid rgba(255,255,255,0.05)',
                    aspectRatio: '1'
                  }}>
                  {/* 缩略图 */}
                  {photo.thumbnail ? (
                    <img src={photo.thumbnail} alt={photo.fileName} className="w-full h-full object-cover" loading="lazy" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center opacity-20">
                      <span style={{ fontSize: '32px' }}>🖼️</span>
                    </div>
                  )}

                  {/* 悬浮信息 */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-2">
                    <div className="text-xs font-medium truncate">{photo.fileName}</div>
                    {photo.aiCategory && (
                      <div className="flex items-center gap-1 mt-1">
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(255,255,255,0.15)', color: CATEGORY_COLORS[photo.aiCategory] || 'rgba(255,255,255,0.7)' }}>
                          {CATEGORY_ICONS[photo.aiCategory]} {photo.aiCategory}
                        </span>
                      </div>
                    )}
                    {!photo.aiDescription && (
                      <div className="text-[10px] mt-1 px-1.5 py-0.5 rounded-full bg-white/10 text-white/60 w-fit">
                        🤖 未分析
                      </div>
                    )}
                  </div>

                  {/* 收藏标记 */}
                  {photo.favorite === 1 && (
                    <div className="absolute top-2 right-2 text-white/60 text-sm">⭐</div>
                  )}
                </motion.div>
              ))}
            </div>
          ) : (
            /* 列表视图 */
            <div className="space-y-1">
              {photos.map(photo => (
                <div key={photo.id}
                  onClick={(e) => onPhotoClick(photo, e)}
                  onContextMenu={(e) => handleContextMenu(e, photo)}
                  className="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors hover:bg-white/5"
                  style={{
                    background: selectedIds.has(photo.id) ? 'rgba(239,68,68,0.08)' : 'transparent',
                    borderBottom: '1px solid rgba(255,255,255,0.03)',
                  }}>
                  <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0" style={{ background: 'rgba(255,255,255,0.05)' }}>
                    {photo.thumbnail ? <img src={photo.thumbnail} alt="" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center opacity-20">🖼️</div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{photo.fileName}</div>
                    <div className="text-xs opacity-30">{formatSize(photo.fileSize)} · {formatTime(photo.takenAt)}</div>
                  </div>
                  {photo.aiCategory && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(255,255,255,0.08)', color: CATEGORY_COLORS[photo.aiCategory] || 'rgba(255,255,255,0.7)' }}>
                      {CATEGORY_ICONS[photo.aiCategory]} {photo.aiCategory}
                    </span>
                  )}
                  {!photo.aiDescription && <span className="text-[10px] text-white/50">未分析</span>}
                  {photo.favorite === 1 && <span className="text-white/60 text-xs">⭐</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ─── 照片详情面板 ─── */}
      <AnimatePresence>
        {selectedPhoto && (
          <motion.div initial={{ x: 400, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 400, opacity: 0 }}
            className="liquid-glass w-80 flex-shrink-0 flex flex-col border-l border-white/5 overflow-y-auto"
            style={{ background: 'rgba(14,14,16,0.88)' }}>
            {/* 关闭按钮 */}
            <div className="flex items-center justify-between p-4 border-b border-white/5">
              <span className="text-sm font-medium">照片详情</span>
              <button onClick={() => setSelectedPhoto(null)} className="opacity-30 hover:opacity-60 text-lg">✕</button>
            </div>

            {/* 大图预览 */}
            <div className="aspect-square" style={{ background: 'rgba(0,0,0,0.3)' }}>
              {selectedPhoto.thumbnail ? (
                <img src={selectedPhoto.thumbnail} alt="" className="w-full h-full object-contain" />
              ) : (
                <div className="w-full h-full flex items-center justify-center opacity-20"><span style={{ fontSize: '48px' }}>🖼️</span></div>
              )}
            </div>

            {/* 基本信息 */}
            <div className="p-4 space-y-3">
              <div>
                <div className="text-sm font-medium truncate">{selectedPhoto.fileName}</div>
                <div className="text-xs opacity-30 mt-1">
                  {formatSize(selectedPhoto.fileSize)} · {formatTime(selectedPhoto.takenAt)}
                </div>
              </div>

              {/* 操作按钮 */}
              <div className="flex gap-2">
                <button onClick={() => handleToggleFavorite(selectedPhoto.id)}
                  className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors"
                  style={{ background: selectedPhoto.favorite ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.05)', color: selectedPhoto.favorite ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)' }}>
                  {selectedPhoto.favorite ? '⭐ 已收藏' : '☆ 收藏'}
                </button>
                <button onClick={() => handleAnalyze(selectedPhoto)} disabled={analyzing}
                  className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                  style={{ background: 'rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.65)' }}>
                  {analyzing ? '⏳ 分析中...' : '🤖 AI 分析'}
                </button>
                <button onClick={() => { setSelectedPhoto(null); requestDelete([selectedPhoto.id]); }}
                  className="py-1.5 px-3 rounded-lg text-xs font-medium transition-colors"
                  style={{ background: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.7)' }}>
                  🗑️
                </button>
              </div>

              {/* AI 分析结果 */}
              {selectedPhoto.aiDescription ? (
                <div className="space-y-3">
                  <div className="liquid-glass-thin p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.06)' }}>
                    <div className="text-xs font-medium text-white/70 mb-1">🤖 AI 描述</div>
                    <div className="text-xs leading-relaxed opacity-80">{selectedPhoto.aiDescription}</div>
                  </div>

                  {selectedPhoto.aiCategory && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs opacity-50">分类:</span>
                      <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'rgba(255,255,255,0.08)', color: CATEGORY_COLORS[selectedPhoto.aiCategory] || 'rgba(255,255,255,0.7)' }}>
                        {CATEGORY_ICONS[selectedPhoto.aiCategory]} {selectedPhoto.aiCategory}
                      </span>
                    </div>
                  )}

                  {selectedPhoto.aiMood && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs opacity-50">氛围:</span>
                      <span className="text-xs text-white/60">{selectedPhoto.aiMood}</span>
                    </div>
                  )}

                  {selectedPhoto.aiTags && (() => {
                    try {
                      const tags = JSON.parse(selectedPhoto.aiTags);
                      return tags.length > 0 ? (
                        <div>
                          <div className="text-xs opacity-50 mb-1">标签:</div>
                          <div className="flex flex-wrap gap-1">
                            {tags.map((tag: string, i: number) => (
                              <span key={i} className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.7)' }}>
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null;
                    } catch { return null; }
                  })()}
                </div>
              ) : (
                <div className="p-3 rounded-lg text-center" style={{ background: 'rgba(255,255,255,0.03)' }}>
                  <div className="text-xs opacity-30">尚未进行 AI 分析</div>
                  <button onClick={() => handleAnalyze(selectedPhoto)} disabled={analyzing} className="mt-2 text-xs text-white/60 hover:text-white/80 disabled:opacity-50">
                    {analyzing ? '⏳ 分析中...' : '点击开始分析 →'}
                  </button>
                </div>
              )}

              {/* 用户标签 */}
              <div>
                <div className="text-xs opacity-50 mb-1">自定义标签:</div>
                <div className="text-xs opacity-60">{selectedPhoto.userTags || '无'}</div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 右键菜单 ── */}
      <PhotoContextMenu contextMenu={contextMenu} items={contextMenuItems} />

      {/* ── 多选操作栏 ── */}
      <MultiSelectBar
        count={selectedIds.size}
        onDelete={() => requestDelete([...selectedIds])}
        onClear={clearSelection}
      />

      {/* ── 删除确认弹窗 ── */}
      {deleteConfirm && (
        <DeleteConfirmDialog
          count={deleteConfirm.ids.length}
          onConfirm={() => void onConfirmDelete()}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}

      {toast}
    </div>
  );
}