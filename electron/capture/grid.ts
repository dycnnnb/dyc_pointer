import { NativeImage, nativeImage } from 'electron';
import { createLogger } from '../log/logger';

const log = createLogger('grid');

// High-resolution flat grid: 32×24 = 768 cells (was 16×12 = 192)
const TOTAL_COLS = 32;
const TOTAL_ROWS = 24;

// Alpha-blend a single pixel in BGRA bitmap
function blendPixel(bitmap: Buffer, offset: number, r: number, g: number, b: number, alpha: number): void {
  bitmap[offset] = Math.round(b * alpha + bitmap[offset] * (1 - alpha));         // B
  bitmap[offset + 1] = Math.round(g * alpha + bitmap[offset + 1] * (1 - alpha)); // G
  bitmap[offset + 2] = Math.round(r * alpha + bitmap[offset + 2] * (1 - alpha)); // R
  bitmap[offset + 3] = 255; // A
}

// Draw a grid overlay on a nativeImage (directly on bitmap buffer)
export function drawGridOnImage(img: NativeImage): { image: NativeImage; cols: number; rows: number; cellW: number; cellH: number } {
  const { width, height } = img.getSize();
  const bitmap = img.toBitmap();

  const cellW = Math.floor(width / TOTAL_COLS);
  const cellH = Math.floor(height / TOTAL_ROWS);

  const drawHLine = (x1: number, x2: number, y0: number, r: number, g: number, b: number, thickness: number, alpha: number) => {
    const startX = Math.max(0, Math.min(x1, x2));
    const endX = Math.min(width - 1, Math.max(x1, x2));
    for (let dy = 0; dy < thickness; dy++) {
      const y = y0 + dy;
      if (y < 0 || y >= height) continue;
      for (let x = startX; x <= endX; x++) {
        blendPixel(bitmap, (y * width + x) * 4, r, g, b, alpha);
      }
    }
  };

  const drawVLine = (y1: number, y2: number, x0: number, r: number, g: number, b: number, thickness: number, alpha: number) => {
    const startY = Math.max(0, Math.min(y1, y2));
    const endY = Math.min(height - 1, Math.max(y1, y2));
    for (let dx = 0; dx < thickness; dx++) {
      const x = x0 + dx;
      if (x < 0 || x >= width) continue;
      for (let y = startY; y <= endY; y++) {
        blendPixel(bitmap, (y * width + x) * 4, r, g, b, alpha);
      }
    }
  };

  // Major grid lines every 8 cols / 6 rows (2px, cyan, 50% opacity)
  for (let c = 0; c <= TOTAL_COLS; c += 8) {
    drawVLine(0, height - 1, c * cellW, 0, 200, 255, 2, 0.5);
  }
  for (let r = 0; r <= TOTAL_ROWS; r += 6) {
    drawHLine(0, width - 1, r * cellH, 0, 200, 255, 2, 0.5);
  }

  // Minor grid lines (1px, light cyan, 25% opacity)
  for (let c = 1; c < TOTAL_COLS; c++) {
    if (c % 8 === 0) continue;
    drawVLine(0, height - 1, c * cellW, 0, 180, 255, 1, 0.25);
  }
  for (let r = 1; r < TOTAL_ROWS; r++) {
    if (r % 6 === 0) continue;
    drawHLine(0, width - 1, r * cellH, 0, 180, 255, 1, 0.25);
  }

  const resultImg = nativeImage.createFromBitmap(bitmap, { width, height });
  log.info(`Drawn ${TOTAL_COLS}x${TOTAL_ROWS} grid (${cellW}x${cellH}px cells) on ${width}x${height} image`);
  return { image: resultImg, cols: TOTAL_COLS, rows: TOTAL_ROWS, cellW, cellH };
}
