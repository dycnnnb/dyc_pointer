/**
 * 缩略图生成服务 — 使用 Electron nativeImage 生成缩略图 base64
 */

import { nativeImage } from 'electron';
import { existsSync } from 'node:fs';
import { createLogger } from '../log/logger';

const log = createLogger('thumbnail');

const THUMBNAIL_MAX_SIZE = 200;

/**
 * 读取图片并生成 200px 缩略图 base64（JPEG，不含 data: 前缀）
 * 失败返回空字符串
 */
export function generateThumbnailBase64(filePath: string): string {
  try {
    if (!existsSync(filePath)) {
      log.warn('缩略图：文件不存在:', filePath);
      return '';
    }
    const img = nativeImage.createFromPath(filePath);
    if (img.isEmpty()) {
      log.warn('缩略图：图片为空或读取失败:', filePath);
      return '';
    }
    const size = img.getSize();
    const maxDim = Math.max(size.width, size.height);
    let resized = img;
    if (maxDim > THUMBNAIL_MAX_SIZE) {
      const scale = THUMBNAIL_MAX_SIZE / maxDim;
      resized = img.resize({
        width: Math.round(size.width * scale),
        height: Math.round(size.height * scale),
      });
    }
    return resized.toJPEG(75).toString('base64');
  } catch (err) {
    log.error('生成缩略图失败:', filePath, err);
    return '';
  }
}
