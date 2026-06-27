import { screen, desktopCapturer, BrowserWindow } from 'electron';
import { join } from 'path';
import { createLogger } from '../log/logger';

const log = createLogger('calibration');

export type CalibrationResult = {
  offsetX: number; // correction offset X
  offsetY: number; // correction offset Y
  scaleX: number;  // scale factor X
  scaleY: number;  // scale factor Y
  timestamp: number;
};

let calibrationData: CalibrationResult | null = null;
let calibrationWindow: BrowserWindow | null = null;

// Known calibration points (normalized 0-1 coordinates)
const CALIBRATION_POINTS = [
  { x: 0.1, y: 0.1, label: 'Top-Left' },
  { x: 0.9, y: 0.1, label: 'Top-Right' },
  { x: 0.1, y: 0.9, label: 'Bottom-Left' },
  { x: 0.9, y: 0.9, label: 'Bottom-Right' },
  { x: 0.5, y: 0.5, label: 'Center' },
];

// Start automated calibration
export async function startCalibration(): Promise<CalibrationResult> {
  log.info('Starting automated calibration');

  const display = screen.getPrimaryDisplay();
  const { width, height } = display.size;
  const scaleFactor = display.scaleFactor || 1;
  const bounds = display.bounds;

  // Create a fullscreen calibration window with markers
  calibrationWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width,
    height,
    fullscreen: true,
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: join(__dirname, '../../preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  calibrationWindow.on('closed', () => { calibrationWindow = null; });

  // Generate calibration page with markers
  const markersHtml = generateCalibrationPage(CALIBRATION_POINTS, width, height);
  await calibrationWindow.loadURL(`data:text/html,${encodeURIComponent(markersHtml)}`);

  // Wait for markers to render
  await new Promise(r => setTimeout(r, 1000));

  // Take screenshot and analyze — 使用物理分辨率截图
  const physicalWidth = Math.round(width * scaleFactor);
  const physicalHeight = Math.round(height * scaleFactor);
  const results = await analyzeCalibrationPoints(physicalWidth, physicalHeight, scaleFactor);

  // Calculate correction factors
  const correction = calculateCorrection(results, width, height);

  // Close calibration window
  if (calibrationWindow && !calibrationWindow.isDestroyed()) {
    calibrationWindow.close();
    calibrationWindow = null;
  }

  calibrationData = correction;
  log.info('Calibration complete:', correction);
  return correction;
}

// Generate calibration page with markers
function generateCalibrationPage(
  points: Array<{ x: number; y: number; label: string }>,
  width: number,
  height: number,
): string {
  const markers = points.map(p => `
    <div style="
      position: absolute;
      left: ${p.x * 100}%;
      top: ${p.y * 100}%;
      transform: translate(-50%, -50%);
      width: 40px;
      height: 40px;
      border: 3px solid #00ff00;
      border-radius: 50%;
      background: rgba(0, 255, 0, 0.3);
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      font-size: 12px;
      font-family: Arial;
    ">
      <div style="
        width: 8px;
        height: 8px;
        background: #00ff00;
        border-radius: 50%;
      "></div>
    </div>
  `).join('');

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        * { margin: 0; padding: 0; }
        body {
          width: 100vw;
          height: 100vh;
          background: #000;
          overflow: hidden;
        }
      </style>
    </head>
    <body>
      ${markers}
      <script>
        // Auto-close after 3 seconds
        setTimeout(() => window.close(), 3000);
      </script>
    </body>
    </html>
  `;
}

// Analyze calibration points from screenshot
// 注意：width/height 现在是物理像素尺寸，expectedX/Y 也需要用物理坐标
async function analyzeCalibrationPoints(
  physicalWidth: number,
  physicalHeight: number,
  scaleFactor: number = 1,
): Promise<Array<{ expected: { x: number; y: number }; detected: { x: number; y: number } }>> {
  const results: Array<{ expected: { x: number; y: number }; detected: { x: number; y: number } }> = [];

  // Take screenshot — 使用物理分辨率
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: physicalWidth, height: physicalHeight },
  });

  if (sources.length === 0) {
    log.warn('No screen sources');
    return results;
  }

  const source = sources[0];
  const thumbnail = source.thumbnail;

  if (thumbnail.isEmpty()) {
    log.warn('Empty thumbnail');
    return results;
  }

  // For each calibration point, crop around expected position and find the marker
  for (const point of CALIBRATION_POINTS) {
    // 使用物理坐标（与截图分辨率一致）
    const expectedX = Math.round(point.x * physicalWidth);
    const expectedY = Math.round(point.y * physicalHeight);

    // Crop a region around the expected position — 使用更大的裁剪区域适配高 DPI
    const cropSize = Math.round(100 * scaleFactor);
    const cropLeft = Math.max(0, expectedX - cropSize / 2);
    const cropTop = Math.max(0, expectedY - cropSize / 2);

    const cropped = thumbnail.crop({
      x: cropLeft,
      y: cropTop,
      width: Math.min(cropSize, physicalWidth - cropLeft),
      height: Math.min(cropSize, physicalHeight - cropTop),
    });

    // Find the green marker in the cropped image
    const bitmap = cropped.toBitmap();
    const cropW = cropped.getSize().width;
    const cropH = cropped.getSize().height;

    let sumX = 0;
    let sumY = 0;
    let count = 0;

    // Scan for green pixels (marker)
    for (let y = 0; y < cropH; y++) {
      for (let x = 0; x < cropW; x++) {
        const offset = (y * cropW + x) * 4;
        const b = bitmap[offset];     // Blue
        const g = bitmap[offset + 1]; // Green
        const r = bitmap[offset + 2]; // Red

        // Green marker: high green, low red and blue
        if (g > 150 && r < 100 && b < 100) {
          sumX += x;
          sumY += y;
          count++;
        }
      }
    }

    if (count > 10) {
      const detectedX = cropLeft + sumX / count;
      const detectedY = cropTop + sumY / count;
      results.push({
        expected: { x: expectedX, y: expectedY },
        detected: { x: Math.round(detectedX), y: Math.round(detectedY) },
      });
      log.info(`Point ${point.label}: expected (${expectedX}, ${expectedY}), detected (${Math.round(detectedX)}, ${Math.round(detectedY)})`);
    } else {
      log.warn(`Point ${point.label}: marker not found`);
    }
  }

  return results;
}

// Calculate correction factors from calibration results
function calculateCorrection(
  results: Array<{ expected: { x: number; y: number }; detected: { x: number; y: number } }>,
  screenWidth: number,
  screenHeight: number,
): CalibrationResult {
  if (results.length < 2) {
    // Not enough data, return identity correction
    return { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, timestamp: Date.now() };
  }

  // Calculate average offset
  let totalOffsetX = 0;
  let totalOffsetY = 0;
  for (const r of results) {
    totalOffsetX += r.detected.x - r.expected.x;
    totalOffsetY += r.detected.y - r.expected.y;
  }
  const avgOffsetX = totalOffsetX / results.length;
  const avgOffsetY = totalOffsetY / results.length;

  // Calculate scale factors (using corner points)
  const cornerResults = results.filter(r =>
    (r.expected.x < screenWidth * 0.2 || r.expected.x > screenWidth * 0.8) &&
    (r.expected.y < screenHeight * 0.2 || r.expected.y > screenHeight * 0.8)
  );

  let scaleX = 1;
  let scaleY = 1;

  if (cornerResults.length >= 2) {
    // Find leftmost and rightmost points
    const sorted = [...cornerResults].sort((a, b) => a.expected.x - b.expected.x);
    const left = sorted[0];
    const right = sorted[sorted.length - 1];

    const expectedWidth = right.expected.x - left.expected.x;
    const detectedWidth = right.detected.x - left.detected.x;
    if (expectedWidth > 0) {
      scaleX = detectedWidth / expectedWidth;
    }

    // Find topmost and bottommost points
    const sortedY = [...cornerResults].sort((a, b) => a.expected.y - b.expected.y);
    const top = sortedY[0];
    const bottom = sortedY[sortedY.length - 1];

    const expectedHeight = bottom.expected.y - top.expected.y;
    const detectedHeight = bottom.detected.y - top.detected.y;
    if (expectedHeight > 0) {
      scaleY = detectedHeight / expectedHeight;
    }
  }

  return {
    offsetX: avgOffsetX,
    offsetY: avgOffsetY,
    scaleX,
    scaleY,
    timestamp: Date.now(),
  };
}

// Get current calibration data
export function getCalibration(): CalibrationResult | null {
  return calibrationData;
}

// NOTE: applyCalibration removed — calibration is now applied in parser.ts
// after imageScale conversion, using getCalibration() directly.
