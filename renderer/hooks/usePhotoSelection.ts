import { useState, useCallback, useEffect } from 'react';
import type { PhotoEntry } from '../../electron/types';

export type ContextMenuState = {
  x: number;
  y: number;
  photo: PhotoEntry;
} | null;

export type DeleteConfirmState = {
  ids: number[];
} | null;

type UsePhotoSelectionOptions = {
  /** The list of currently visible photos (for shift-range selection) */
  photos: PhotoEntry[];
};

export function usePhotoSelection({ photos }: UsePhotoSelectionOptions) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>(null);

  // Click handler: Ctrl/Shift/normal
  // Returns 'clear' if user clicked while in multi-select mode (caller should clear selection)
  // Returns 'select' if user clicked to open preview
  const handlePhotoClick = useCallback((photo: PhotoEntry, e: React.MouseEvent): 'clear' | 'select' | void => {
    if (e.ctrlKey || e.metaKey) {
      setSelectedIds(prev => {
        const next = new Set(prev);
        if (next.has(photo.id)) next.delete(photo.id);
        else next.add(photo.id);
        return next;
      });
      return;
    }
    if (e.shiftKey && selectedIds.size > 0) {
      const ids = photos.map(p => p.id);
      const lastSelected = [...selectedIds].pop()!;
      const fromIdx = ids.indexOf(lastSelected);
      const toIdx = ids.indexOf(photo.id);
      if (fromIdx >= 0 && toIdx >= 0) {
        const [lo, hi] = [Math.min(fromIdx, toIdx), Math.max(fromIdx, toIdx)];
        const rangeIds = ids.slice(lo, hi + 1);
        setSelectedIds(prev => new Set([...prev, ...rangeIds]));
      }
      return;
    }
    if (selectedIds.size > 0) {
      setSelectedIds(new Set());
      return 'clear' as const;
    }
    return 'select' as const;
  }, [selectedIds, photos]);

  // Context menu
  const handleContextMenu = useCallback((e: React.MouseEvent, photo: PhotoEntry) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedIds.has(photo.id)) {
      setSelectedIds(new Set([photo.id]));
    }
    setContextMenu({ x: e.clientX, y: e.clientY, photo });
  }, [selectedIds]);

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [contextMenu]);

  // Request delete — opens confirmation dialog
  const requestDelete = useCallback((ids: number[]) => {
    if (ids.length > 0) setDeleteConfirm({ ids });
  }, []);

  // Confirm delete — returns the IDs to delete, caller handles IPC + refresh
  const confirmDelete = useCallback((): number[] | null => {
    if (!deleteConfirm) return null;
    const ids = deleteConfirm.ids;
    setSelectedIds(new Set());
    setDeleteConfirm(null);
    return ids;
  }, [deleteConfirm]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deleteConfirm) { setDeleteConfirm(null); return; }
        if (contextMenu) { setContextMenu(null); return; }
        if (selectedIds.size > 0) { setSelectedIds(new Set()); return; }
      }
      if (e.key === 'Delete' && selectedIds.size > 0) {
        requestDelete([...selectedIds]);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selectedIds, contextMenu, deleteConfirm, requestDelete]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  return {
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
  };
}
