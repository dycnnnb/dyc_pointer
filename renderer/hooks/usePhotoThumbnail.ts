import { useState, useCallback, useRef } from 'react';
import { ipc, getIpcError } from '../lib/ipc';
import { useErrorToast } from './useErrorToast';
import type { PhotoEntry } from '../../electron/types';

export function usePhotoThumbnail() {
  const { showError } = useErrorToast();
  const [thumbnailCache, setThumbnailCache] = useState<Record<number, string>>({});
  const thumbnailCacheRef = useRef<Record<number, string>>({});

  const loadThumbnail = useCallback(async (photo: PhotoEntry) => {
    if (thumbnailCacheRef.current[photo.id]) return;
    try {
      const result = await ipc.getPhotoThumbnail(photo.filePath);
      if (result && 'error' in result) { showError('加载缩略图失败：' + (getIpcError(result) ?? '未知错误')); }
      else if (result && result.base64) {
        thumbnailCacheRef.current[photo.id] = result.base64;
        setThumbnailCache(prev => ({ ...prev, [photo.id]: result.base64 }));
      }
    } catch (err: unknown) {
      showError('加载缩略图失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);

  return { thumbnailCache, loadThumbnail };
}
