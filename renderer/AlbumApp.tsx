/**
 * AlbumApp — AI 相册主组件
 *
 * 两种视图：
 * 1. 3D 球形照片墙（主视图）— 照片分布在球面上，可拖拽旋转
 * 2. 散落漂浮布局（备选视图）— 照片轻微倾斜 + 阴影 + 重叠深度
 *
 * 功能：
 * - 扫描本地照片 → AI 自动打标签 → 自然语言搜索
 * - 标签打一次后不再变动（由后端 savePhotoTags 保证）
 */
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ipc, getIpcError } from './lib/ipc';
import { useErrorToast } from './hooks/useErrorToast';
import { usePhotoSelection } from './hooks/usePhotoSelection';
import { usePhotoThumbnail } from './hooks/usePhotoThumbnail';
import { PhotoCard3D } from './components/PhotoCard3D';
import { PhotoCardScatter } from './components/PhotoCardScatter';
import { PhotoContextMenu } from './components/PhotoContextMenu';
import { DeleteConfirmDialog } from './components/DeleteConfirmDialog';
import { MultiSelectBar } from './components/MultiSelectBar';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';
import type { PhotoEntry, AlbumTagProgress } from '../electron/types';

type ViewMode = 'sphere' | 'scatter';

// 球面上单个照片的位置（球坐标）
type SpherePos = {
  theta: number; // 方位角（绕 Y 轴）
  phi: number;   // 极角（从 Y 轴算）
};

const SPHERE_RADIUS = 320; // 球体半径 px

// ── 球面均匀分布算法（斐波那契球面分布）──
function fibonacciSphere(count: number): SpherePos[] {
  const positions: SpherePos[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const phi = Math.acos(1 - 2 * (i + 0.5) / count);
    const theta = goldenAngle * i;
    positions.push({ theta, phi });
  }
  return positions;
}

// ── 散落布局位置生成（确定性，基于 id 保证稳定）──
function generateScatterPositions(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const cols = Math.ceil(Math.sqrt(count * 1.3));
    const rows = Math.ceil(count / cols);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const baseX = (col + 0.5) / cols * 100;
    const baseY = (row + 0.5) / rows * 100;
    const seed = (i * 9301 + 49297) % 233280;
    const rand1 = (seed / 233280) - 0.5;
    const rand2 = ((seed * 7) % 233280 / 233280) - 0.5;
    const rand3 = ((seed * 13) % 233280 / 233280) - 0.5;
    return {
      x: baseX + rand1 * (100 / cols * 0.6),
      y: baseY + rand2 * (100 / rows * 0.6),
      rotate: rand3 * 20,
      z: Math.floor(Math.abs(rand3) * 100),
    };
  });
}

export function AlbumApp() {
  const { showError, toast } = useErrorToast();
  const [photos, setPhotos] = useState<PhotoEntry[]>([]);
  const [filteredPhotos, setFilteredPhotos] = useState<PhotoEntry[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('sphere');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [tagProgress, setTagProgress] = useState<AlbumTagProgress | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<PhotoEntry | null>(null);

  const { thumbnailCache, loadThumbnail } = usePhotoThumbnail();

  const {
    selectedIds, contextMenu, deleteConfirm,
    setContextMenu, setDeleteConfirm,
    handlePhotoClick, handleContextMenu,
    requestDelete, confirmDelete, clearSelection,
  } = usePhotoSelection({ photos: filteredPhotos });

  // 球体旋转状态
  const [rotation, setRotation] = useState({ x: -10, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, rotX: 0, rotY: 0 });
  const autoRotateRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── 加载照片列表 ──
  const loadPhotos = useCallback(async () => {
    try {
      const list = await ipc.getPhotos();
      if (list && 'error' in list) { showError('加载照片失败：' + (getIpcError(list) ?? '未知错误')); setPhotos([]); setFilteredPhotos([]); }
      else { setPhotos(list || []); setFilteredPhotos(list || []); }
    } catch (err: unknown) {
      showError('加载照片失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);

  useEffect(() => { void loadPhotos(); }, [loadPhotos]);

  // ── 监听打标进度 ──
  useEffect(() => {
    const unsub = ipc.onTagProgress((progress) => {
      setTagProgress(progress);
      if (progress.current >= progress.total) {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          setTagProgress(null);
          void loadPhotos();
        }, 1000);
      }
    });
    return () => unsub();
  }, [loadPhotos]);

  // 清理定时器，避免组件卸载后 setState
  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  // ── 扫描照片 ──
  const handleScan = useCallback(async () => {
    setIsScanning(true);
    setScanning(true);
    try {
      const result = await ipc.scanPhotos();
      if (result && 'error' in result) showError('扫描失败：' + (getIpcError(result) ?? '未知错误'));
      else await loadPhotos();
    } catch (err: unknown) {
      showError('扫描失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsScanning(false);
      setScanning(false);
    }
  }, [loadPhotos, showError]);

  // ── 搜索 ──
  const handleSearch = useCallback(async () => {
    const query = searchQuery.trim();
    if (!query) {
      setFilteredPhotos(photos);
      return;
    }
    setIsSearching(true);
    try {
      const results = await ipc.searchPhotos(query);
      if (results && 'error' in results) { showError('搜索失败：' + (getIpcError(results) ?? '未知错误')); setFilteredPhotos([]); }
      else setFilteredPhotos(results || []);
    } catch (err: unknown) {
      showError('搜索失败：' + (err instanceof Error ? err.message : String(err)));
      setFilteredPhotos([]);
    } finally {
      setIsSearching(false);
    }
  }, [searchQuery, photos, showError]);

  const handleSearchKeydown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleSearch();
    }
  }, [handleSearch]);

  // ── 点击照片处理 ──
  const onPhotoClick = useCallback((photo: PhotoEntry, e: React.MouseEvent) => {
    const result = handlePhotoClick(photo, e);
    if (result === 'select') {
      setSelectedPhoto(photo);
    }
    // 'clear' or void: selection was cleared/toggled, no preview needed
  }, [handlePhotoClick]);

  // ── 删除确认 ──
  const handleConfirmDelete = useCallback(async () => {
    const ids = confirmDelete();
    if (!ids) return;
    try {
      const result = await ipc.deletePhotos(ids);
      if (result && 'error' in result) {
        showError('删除失败：' + (getIpcError(result) ?? '未知错误'));
      } else {
        setSelectedPhoto(null);
        await loadPhotos();
      }
    } catch (err: unknown) {
      showError('删除失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [confirmDelete, loadPhotos, showError]);

  // ── 右键菜单项 ──
  const contextMenuItems = useMemo(() => {
    if (!contextMenu) return [];
    const photo = contextMenu.photo;
    return [
      {
        label: '🔍 查看大图',
        onClick: () => { setSelectedPhoto(photo); setContextMenu(null); },
      },
      {
        label: photo.favorite ? '⭐ 取消收藏' : '☆ 收藏',
        onClick: async () => {
          setContextMenu(null);
          try {
            const result = await ipc.togglePhotoFavorite(photo.id);
            if (typeof result === 'object' && result && 'error' in result) showError('操作失败：' + (getIpcError(result) ?? '未知错误'));
            else { if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = setTimeout(() => void loadPhotos(), 300); }
          } catch (err: unknown) {
            showError('操作失败：' + (err instanceof Error ? err.message : String(err)));
          }
        },
      },
      { label: '---', onClick: () => {} },
      {
        label: `🗑️ 删除${selectedIds.size > 1 ? ` (${selectedIds.size}张)` : ''}`,
        danger: true,
        onClick: () => {
          const ids = selectedIds.size > 0 ? [...selectedIds] : [photo.id];
          requestDelete(ids);
          setContextMenu(null);
        },
      },
    ];
  }, [contextMenu, selectedIds, setContextMenu, requestDelete, loadPhotos, showError]);

  // ── 球体拖拽旋转 ──
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (viewMode !== 'sphere') return;
    setIsDragging(true);
    dragStart.current = {
      x: e.clientX,
      y: e.clientY,
      rotX: rotation.x,
      rotY: rotation.y,
    };
  }, [viewMode, rotation]);

  useEffect(() => {
    if (!isDragging) return;
    const handleMove = (e: MouseEvent) => {
      const dx = e.clientX - dragStart.current.x;
      const dy = e.clientY - dragStart.current.y;
      setRotation({
        x: Math.max(-80, Math.min(80, dragStart.current.rotX - dy * 0.4)),
        y: dragStart.current.rotY + dx * 0.4,
      });
    };
    const handleUp = () => setIsDragging(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isDragging]);

  // ── 自动慢旋转（无拖拽时）──
  useEffect(() => {
    if (viewMode !== 'sphere' || isDragging) {
      if (autoRotateRef.current) {
        cancelAnimationFrame(autoRotateRef.current);
        autoRotateRef.current = null;
      }
      return;
    }
    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;
      setRotation(prev => ({ ...prev, y: prev.y + dt * 0.008 }));
      autoRotateRef.current = requestAnimationFrame(tick);
    };
    autoRotateRef.current = requestAnimationFrame(tick);
    return () => {
      if (autoRotateRef.current) cancelAnimationFrame(autoRotateRef.current);
    };
  }, [viewMode, isDragging]);

  // ── 计算球面位置 ──
  const spherePositions = useMemo(() => fibonacciSphere(filteredPhotos.length), [filteredPhotos.length]);

  // ── 计算散落位置 ──
  const scatterPositions = useMemo(() => generateScatterPositions(filteredPhotos.length), [filteredPhotos.length]);

  const hasPhotos = photos.length > 0;
  const hasResults = filteredPhotos.length > 0;

  return (
    <div
      className="w-full h-screen flex flex-col overflow-hidden"
      style={{
        background: 'linear-gradient(135deg, #0e0e12 0%, #0a0a0e 50%, #0e0e12 100%)',
        color: 'white',
      }}
    >
      <LiquidGlassSVG />
      {/* ── 顶部工具栏 ── */}
      <div
        className="liquid-glass glass-edge-glow flex items-center gap-3 px-5 py-3 relative"
        style={{ zIndex: 50, WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        {/* 标题 */}
        <div className="flex items-center gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="3" y="3" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
            <rect x="13" y="3" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
            <rect x="3" y="13" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
            <rect x="13" y="13" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
          </svg>
          <span className="text-[14px] font-medium text-white/80">AI 相册</span>
        </div>

        {/* 搜索栏 */}
        <div className="flex-1 flex items-center gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <div className="flex-1 relative max-w-md">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeydown}
              placeholder="搜索照片（如：风景、截图、表格...）"
              className="input-glass w-full px-4 py-2 text-[13px] text-white placeholder-white/25 outline-none"
              style={{ borderRadius: 12 }}
            />
            {isSearching && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-white/30">搜索中...</span>
            )}
          </div>
        </div>

        {/* 视图切换 */}
        <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <button
            onClick={() => setViewMode('sphere')}
            className="w-8 h-8 flex items-center justify-center rounded-lg transition-all"
            style={{ background: viewMode === 'sphere' ? 'rgba(255,255,255,0.12)' : 'transparent' }}
            title="球形视图"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
              <ellipse cx="12" cy="12" rx="9" ry="4" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
              <ellipse cx="12" cy="12" rx="4" ry="9" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
            </svg>
          </button>
          <button
            onClick={() => setViewMode('scatter')}
            className="w-8 h-8 flex items-center justify-center rounded-lg transition-all"
            style={{ background: viewMode === 'scatter' ? 'rgba(255,255,255,0.12)' : 'transparent' }}
            title="散落视图"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="3" width="7" height="7" rx="1" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" transform="rotate(-8 6.5 6.5)" />
              <rect x="14" y="5" width="7" height="7" rx="1" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" transform="rotate(5 17.5 8.5)" />
              <rect x="5" y="14" width="7" height="7" rx="1" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" transform="rotate(10 8.5 17.5)" />
              <rect x="14" y="14" width="7" height="7" rx="1" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" transform="rotate(-6 17.5 17.5)" />
            </svg>
          </button>
        </div>

        {/* 扫描按钮 */}
        <button
          onClick={() => void handleScan()}
          disabled={scanning}
          className="btn-glass-accent px-4 py-2 text-[12px] font-medium transition-all hover:scale-105 disabled:opacity-50"
          style={{ borderRadius: 12, cursor: scanning ? 'not-allowed' : 'pointer', WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          {scanning ? '扫描中...' : '扫描照片'}
        </button>
      </div>

      {/* ── 打标进度条 ── */}
      <AnimatePresence>
        {tagProgress && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="liquid-glass-thin mx-5 mt-3 px-4 py-2.5 flex items-center gap-3"
            style={{ borderRadius: 12 }}
          >
            <div className="flex-1">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[12px] text-white/70">
                  正在为第 {tagProgress.current}/{tagProgress.total} 张照片生成标签...
                </span>
                <span className="text-[11px] text-white/40">
                  {Math.round(tagProgress.current / tagProgress.total * 100)}%
                </span>
              </div>
              <div className="h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <motion.div
                  className="h-full rounded-full"
                  style={{ background: 'linear-gradient(to right, rgba(255,255,255,0.6), rgba(255,255,255,0.3))' }}
                  animate={{ width: `${(tagProgress.current / tagProgress.total) * 100}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 主内容区 ── */}
      <div className="flex-1 relative overflow-hidden">
        {/* 空状态 */}
        {!hasPhotos && !isScanning && (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
              className="liquid-glass-thin px-8 py-6 flex flex-col items-center gap-3"
              style={{ borderRadius: 20 }}
            >
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
                <rect x="3" y="3" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
                <rect x="13" y="3" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
                <rect x="3" y="13" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
                <rect x="13" y="13" width="8" height="8" rx="2" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
              </svg>
              <p className="text-[14px] text-white/50">还没有照片</p>
              <p className="text-[12px] text-white/30">点击「扫描照片」导入本地图片</p>
            </motion.div>
          </div>
        )}

        {/* 搜索无结果 */}
        {hasPhotos && !hasResults && !isSearching && (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none">
              <circle cx="11" cy="11" r="7" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
              <path d="M21 21l-4.35-4.35" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <p className="text-[14px] text-white/50">没有找到匹配的照片</p>
            <p className="text-[12px] text-white/30">试试其他关键词</p>
          </div>
        )}

        {/* ═══ 3D 球形照片墙 ═══ */}
        <AnimatePresence mode="wait">
          {viewMode === 'sphere' && hasResults && (
            <motion.div
              key="sphere"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4 }}
              className="absolute inset-0 flex items-center justify-center"
              style={{
                perspective: '1200px',
                cursor: isDragging ? 'grabbing' : 'grab',
              }}
              onMouseDown={handleMouseDown}
            >
              <div
                className="relative"
                style={{
                  width: 0,
                  height: 0,
                  transformStyle: 'preserve-3d',
                  transform: `rotateX(${rotation.x}deg) rotateY(${rotation.y}deg)`,
                  transition: isDragging ? 'none' : 'transform 0.1s ease-out',
                }}
              >
                {filteredPhotos.map((photo, i) => {
                  const pos = spherePositions[i];
                  if (!pos) return null;
                  const x = SPHERE_RADIUS * Math.sin(pos.phi) * Math.cos(pos.theta);
                  const y = SPHERE_RADIUS * Math.cos(pos.phi);
                  const z = SPHERE_RADIUS * Math.sin(pos.phi) * Math.sin(pos.theta);
                  const rotY = (pos.theta * 180 / Math.PI) - 90;
                  const rotX = -(pos.phi * 180 / Math.PI) + 90;

                  return (
                    <PhotoCard3D
                      key={photo.id}
                      photo={photo}
                      x={x}
                      y={y}
                      z={z}
                      rotX={rotX}
                      rotY={rotY}
                      thumbnail={thumbnailCache[photo.id]}
                      onVisible={() => loadThumbnail(photo)}
                      onClick={() => setSelectedPhoto(photo)}
                    />
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* ═══ 散落漂浮布局 ═══ */}
          {viewMode === 'scatter' && hasResults && (
            <motion.div
              key="scatter"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4 }}
              className="absolute inset-0 overflow-y-auto p-8"
            >
              <div className="relative w-full" style={{ minHeight: '100%' }}>
                {filteredPhotos.map((photo, i) => {
                  const pos = scatterPositions[i];
                  if (!pos) return null;
                  return (
                    <PhotoCardScatter
                      key={photo.id}
                      photo={photo}
                      position={pos}
                      thumbnail={thumbnailCache[photo.id]}
                      onVisible={() => loadThumbnail(photo)}
                      onClick={(e) => onPhotoClick(photo, e)}
                      onContextMenu={(e) => handleContextMenu(e, photo)}
                      isSelected={selectedIds.has(photo.id)}
                    />
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── 全屏查看模态层 ── */}
      <AnimatePresence>
        {selectedPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.85)', zIndex: 100 }}
            onClick={() => setSelectedPhoto(null)}
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }}
              transition={{ type: 'spring', damping: 20 }}
              className="liquid-glass p-4"
              style={{ borderRadius: 20, maxWidth: '90vw', maxHeight: '90vh' }}
              onClick={(e) => e.stopPropagation()}
            >
              {thumbnailCache[selectedPhoto.id] ? (
                <img
                  src={`data:image/jpeg;base64,${thumbnailCache[selectedPhoto.id]}`}
                  alt={selectedPhoto.fileName}
                  style={{ maxWidth: '85vw', maxHeight: '70vh', borderRadius: 12, display: 'block' }}
                />
              ) : (
                <div style={{ width: 400, height: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span className="text-white/30 text-[13px]">加载中...</span>
                </div>
              )}
              {/* 描述与标签 */}
              <div className="mt-3 px-2">
                {selectedPhoto.aiDescription && (
                  <p className="text-[13px] text-white/80 mb-2">{selectedPhoto.aiDescription}</p>
                )}
                {selectedPhoto.aiTags && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedPhoto.aiTags.split(',').filter(Boolean).map((tag, i) => (
                      <span
                        key={i}
                        className="text-[11px] px-2 py-0.5 rounded-full"
                        style={{ background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.6)' }}
                      >
                        {tag.trim()}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[10px] text-white/20 mt-2">{selectedPhoto.fileName}</p>
              </div>
            </motion.div>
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
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}

      {toast}
    </div>
  );
}
