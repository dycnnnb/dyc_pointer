import { desktopCapturer, screen, nativeImage } from 'electron';
import { drawGridOnImage } from './grid';
import { createLogger } from '../log/logger';
import { MAX_SCREENSHOT_DIMENSION, JPEG_QUALITY } from '../constants';

const log = createLogger('screenshot');

export type CaptureResult = {
  base64: string;           // 无网格的干净截图
  gridCols: number;
  gridRows: number;
  cellW: number;
  cellH: number;
  cropOffsetX: number;
  cropOffsetY: number;
  scaleFactor: number;
  imageScale: number;  // 从缩放后图片坐标到逻辑屏幕坐标的转换比例
  displayX: number;
  displayY: number;
  gridBase64: string;       // 带网格的截图（仅用于 overlay 显示，不发给 LLM）
};

/**
 * 截取所有显示器并拼接成一张全景图
 * 多显示器场景下，AI 可以看到所有屏幕上的窗口
 * 单显示器时行为与之前一致
 */
export async function captureAroundCursor(cursor: { x: number; y: number }): Promise<CaptureResult> {
  const allDisplays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();
  const cursorDisplay = screen.getDisplayNearestPoint(cursor);

  log.info('Capturing all screens, cursor at:', cursor.x, cursor.y);
  log.info('Total displays:', allDisplays.length, 'cursor display:', cursorDisplay.id);

  // 计算全局虚拟桌面边界（包含所有显示器）
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const d of allDisplays) {
    minX = Math.min(minX, d.bounds.x);
    minY = Math.min(minY, d.bounds.y);
    maxX = Math.max(maxX, d.bounds.x + d.bounds.width);
    maxY = Math.max(maxY, d.bounds.y + d.bounds.height);
  }
  const virtualWidth = maxX - minX;
  const virtualHeight = maxY - minY;
  log.info('Virtual desktop bounds:', minX, minY, '→', maxX, maxY, 'size:', virtualWidth, 'x', virtualHeight);

  // 使用主显示器的 scaleFactor 作为基准（多显示器 DPI 可能不同）
  const baseScaleFactor = primaryDisplay.scaleFactor || 1;

  // 请求截取所有屏幕（使用最大物理分辨率）
  const maxPhysicalWidth = Math.max(...allDisplays.map(d => Math.round(d.bounds.width * (d.scaleFactor || 1))));
  const maxPhysicalHeight = Math.max(...allDisplays.map(d => Math.round(d.bounds.height * (d.scaleFactor || 1))));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: maxPhysicalWidth,
      height: maxPhysicalHeight,
    },
  });

  log.info('Got', sources.length, 'screen sources');
  if (sources.length === 0) {
    throw new Error('No screen sources returned.');
  }

  // 单显示器快捷路径：不需要拼接
  if (allDisplays.length === 1) {
    const source = sources.find((s) => s.display_id === String(cursorDisplay.id)) ?? sources[0];
    const thumb = source.thumbnail;
    if (thumb.isEmpty()) {
      throw new Error('Screen capture returned empty.');
    }
    return processSingleDisplay(thumb, cursorDisplay, cursor);
  }

  // ── 多显示器拼接 ──
  // 创建虚拟桌面画布（逻辑像素尺寸）
  const canvasW = virtualWidth;
  const canvasH = virtualHeight;

  // 创建空白画布（BGRA 格式）
  const canvasBuf = Buffer.alloc(canvasW * canvasH * 4, 0);

  // 将每个显示器的截图绘制到画布上
  for (const display of allDisplays) {
    const source = sources.find((s) => s.display_id === String(display.id));
    if (!source) {
      log.warn('No source for display:', display.id);
      continue;
    }

    const thumb = source.thumbnail;
    if (thumb.isEmpty()) {
      log.warn('Empty thumbnail for display:', display.id);
      continue;
    }

    const thumbSize = thumb.getSize();
    const sf = display.scaleFactor || 1;
    const logicalW = display.bounds.width;
    const logicalH = display.bounds.height;

    // 将截图缩放到逻辑像素尺寸（统一 DPI）
    let resized = thumb;
    if (thumbSize.width !== logicalW || thumbSize.height !== logicalH) {
      resized = thumb.resize({ width: logicalW, height: logicalH });
    }

    const resizedBuf = resized.toBitmap();
    const resizedW = logicalW;
    const resizedH = logicalH;

    // 计算在画布上的偏移（相对于虚拟桌面原点）
    const offsetX = display.bounds.x - minX;
    const offsetY = display.bounds.y - minY;

    // 逐行复制像素到画布
    for (let y = 0; y < resizedH; y++) {
      const srcRowStart = y * resizedW * 4;
      const dstY = offsetY + y;
      if (dstY < 0 || dstY >= canvasH) continue;
      const dstRowStart = (dstY * canvasW + offsetX) * 4;
      const copyWidth = Math.min(resizedW, canvasW - offsetX);
      if (copyWidth <= 0) continue;
      resizedBuf.copy(canvasBuf, dstRowStart, srcRowStart, srcRowStart + copyWidth * 4);
    }

    log.info('Stitched display:', display.id, 'at offset:', offsetX, offsetY, 'size:', resizedW, 'x', resizedH);
  }

  // 从画布创建 nativeImage
  let finalImage = nativeImage.createFromBuffer(canvasBuf, {
    width: canvasW,
    height: canvasH,
    scaleFactor: 1.0,
  });

  // 缩放到合理尺寸，避免 base64 过大
  const size = finalImage.getSize();
  const maxDim = Math.max(size.width, size.height);
  if (maxDim > MAX_SCREENSHOT_DIMENSION) {
    const resizeScale = MAX_SCREENSHOT_DIMENSION / maxDim;
    const newW = Math.round(size.width * resizeScale);
    const newH = Math.round(size.height * resizeScale);
    finalImage = finalImage.resize({ width: newW, height: newH });
    log.info('Resized from', size.width, 'x', size.height, 'to', newW, 'x', newH);
  }

  // 计算参数
  const cropOffsetX = 0;
  const cropOffsetY = 0;
  const finalSize = finalImage.getSize();
  // imageScale: 缩放后图片宽度 / 虚拟桌面逻辑宽度
  const imageScale = finalSize.width / virtualWidth;

  log.info('Panorama capture, imageScale:', imageScale, 'finalSize:', finalSize.width, 'x', finalSize.height);

  // 生成带网格的版本（用于 overlay 显示）
  // 注意：多显示器时，网格只绘制在鼠标所在显示器上
  const { image: gridded, cols, rows, cellW, cellH } = drawGridOnImage(finalImage);
  const gridJpegBuf = gridded.toJPEG(JPEG_QUALITY);
  const gridBase64 = gridJpegBuf.toString('base64');

  // 干净截图（无网格）发给 LLM
  const cleanJpegBuf = finalImage.toJPEG(JPEG_QUALITY);
  const base64 = cleanJpegBuf.toString('base64');

  log.info('Panorama screenshot captured, base64 length:', base64.length, 'gridBase64 length:', gridBase64.length);

  return {
    base64,
    gridCols: cols,
    gridRows: rows,
    cellW,
    cellH,
    cropOffsetX,
    cropOffsetY,
    scaleFactor: baseScaleFactor,
    imageScale,
    // 虚拟桌面原点偏移（parser 需要此值将图片坐标转为全局屏幕坐标）
    displayX: minX,
    displayY: minY,
    gridBase64,
  };
}

/** 单显示器处理逻辑（从原 captureAroundCursor 提取） */
function processSingleDisplay(
  thumb: Electron.NativeImage,
  display: Electron.Display,
  cursor: { x: number; y: number },
): CaptureResult {
  const scaleFactor = display.scaleFactor || 1;

  const size = thumb.getSize();
  log.info('Thumbnail actual size:', size.width, 'x', size.height);

  // 缩放到合理尺寸
  let finalImage = thumb;
  const maxDim = Math.max(size.width, size.height);
  if (maxDim > MAX_SCREENSHOT_DIMENSION) {
    const resizeScale = MAX_SCREENSHOT_DIMENSION / maxDim;
    const newW = Math.round(size.width * resizeScale);
    const newH = Math.round(size.height * resizeScale);
    finalImage = thumb.resize({ width: newW, height: newH });
    log.info('Resized from', size.width, 'x', size.height, 'to', newW, 'x', newH);
  }

  const cropOffsetX = 0;
  const cropOffsetY = 0;

  // 生成带网格的版本
  const { image: gridded, cols, rows, cellW, cellH } = drawGridOnImage(finalImage);
  const gridJpegBuf = gridded.toJPEG(JPEG_QUALITY);
  const gridBase64 = gridJpegBuf.toString('base64');

  // 干净截图
  const cleanJpegBuf = finalImage.toJPEG(JPEG_QUALITY);
  const base64 = cleanJpegBuf.toString('base64');

  const finalSize = finalImage.getSize();
  const imageScale = finalSize.width / display.size.width;

  log.info('Single display screenshot captured, imageScale:', imageScale);

  return {
    base64,
    gridCols: cols,
    gridRows: rows,
    cellW,
    cellH,
    cropOffsetX,
    cropOffsetY,
    scaleFactor,
    imageScale,
    displayX: display.bounds.x,
    displayY: display.bounds.y,
    gridBase64,
  };
}
