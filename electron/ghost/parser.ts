import type { GhostCommand } from '../types';
import { getCalibration } from '../calibration/calibrator';
import { createLogger } from '../log/logger';

const log = createLogger('parser');

/** 预处理 JSON 行：移除尾随逗号和 JS 风格注释（LLM 常见错误） */
function cleanJsonLine(line: string): string {
  return line.trim()
    .replace(/,\s*$/, '')           // 尾随逗号
    .replace(/\/\/.*$/, '')         // 行尾注释
    .replace(/\/\*[\s\S]*?\*\//g, ''); // 块注释
}

export type GridInfo = {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  cursorX: number;       // logical screen coords
  cursorY: number;
  cropOffsetX: number;   // physical pixel offset (in thumbnail coords)
  cropOffsetY: number;
  scaleFactor?: number;  // DPI scale factor (logical -> physical)
  imageScale?: number;   // 从缩放后图片坐标到逻辑屏幕坐标的转换比例
  displayX?: number;     // display bounds x (logical)
  displayY?: number;     // display bounds y (logical)
};

// Parse ghost commands from LLM response text
// Looks for [GHOST]...[/GHOST] blocks containing JSON commands

export function parseGhostCommands(text: string, gridInfo?: GridInfo): GhostCommand[] {
  log.info('Parsing ghost commands from response, length:', text.length);

  // Collect all [GHOST]...[/GHOST] blocks — LLM may emit one per command
  const ghostBlocks: string[] = [];
  const ghostRegex = /\[GHOST\]([\s\S]*?)\[\/GHOST\]/gi;
  let m: RegExpExecArray | null;
  while ((m = ghostRegex.exec(text)) !== null) {
    ghostBlocks.push(m[1].trim());
  }

  // Fallback: LLM sometimes wraps commands in ```json code fences instead of [GHOST] blocks.
  if (ghostBlocks.length === 0) {
    const codeFenceMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)```/i);
    if (codeFenceMatch) {
      const fenceContent = codeFenceMatch[1].trim();
      const lines = fenceContent.split('\n').filter(l => l.trim());
      const hasGhostCommands = lines.some(l => {
        try {
          const cleaned = cleanJsonLine(l);
          if (!cleaned) return false;
          const parsed = JSON.parse(cleaned);
          return parsed && typeof parsed.action === 'string';
        } catch { return false; }
      });
      if (hasGhostCommands) {
        log.info('Found ghost commands in code fence (no [GHOST] tags)');
        ghostBlocks.push(fenceContent);
      }
    }
  }

  // Fallback 2: LLM sometimes outputs JSON commands without any wrapper at all
  // Look for consecutive lines that look like ghost commands
  if (ghostBlocks.length === 0) {
    const lines = text.split('\n').filter(l => l.trim());
    const jsonCommandLines: string[] = [];
    let consecutiveCount = 0;
    for (const line of lines) {
      try {
        const cleanedLine = cleanJsonLine(line);
        if (!cleanedLine) continue;

        const parsed = JSON.parse(cleanedLine);
        if (parsed && typeof parsed.action === 'string' && isValidGhostCommand(parsed)) {
          jsonCommandLines.push(line.trim());
          consecutiveCount++;
        } else {
          if (consecutiveCount >= 3) break; // 已经找到足够的连续命令
          consecutiveCount = 0;
          jsonCommandLines.length = 0;
        }
      } catch {
        if (consecutiveCount >= 3) break;
        consecutiveCount = 0;
        jsonCommandLines.length = 0;
      }
    }
    if (jsonCommandLines.length >= 3) {
      log.info('Found ghost commands as bare JSON lines (no wrapper tags)');
      ghostBlocks.push(jsonCommandLines.join('\n'));
    }
  }

  if (ghostBlocks.length === 0) {
    // Check for common LLM formatting mistakes
    const hasGhostTag = /\[GHOST\]/i.test(text);
    const hasGhostCloseTag = /\[\/GHOST\]/i.test(text);
    const hasJsonAction = /"action"\s*:/.test(text);
    log.info('No [GHOST] block found. hasOpenTag:', hasGhostTag, 'hasCloseTag:', hasGhostCloseTag, 'hasJsonAction:', hasJsonAction);
    if (hasGhostTag && !hasGhostCloseTag) {
      log.warn('Found [GHOST] but no [/GHOST] — LLM may have truncated the block');
    }
    if (hasJsonAction && !hasGhostTag) {
      log.warn('Found JSON action but no [GHOST] tags — LLM used wrong format');
    }
    return [];
  }

  log.info('Found', ghostBlocks.length, '[GHOST] block(s)');
  const commands: GhostCommand[] = [];

  for (const block of ghostBlocks) {
    const lines = block.split('\n').filter(l => l.trim());
    for (const line of lines) {
      try {
        const cleanedLine = cleanJsonLine(line);
        if (!cleanedLine) continue;

        const parsed = JSON.parse(cleanedLine);
        if (isValidGhostCommand(parsed)) {
          // Normalize drag field aliases — LLM sometimes uses start/end instead of grid/endGrid
          const anyParsed = parsed as Record<string, unknown>;
          if (anyParsed.action === 'drag') {
            if (anyParsed.start && !anyParsed.grid) anyParsed.grid = anyParsed.start;
            if (anyParsed.end && !anyParsed.endGrid) anyParsed.endGrid = anyParsed.end;
          }

          // Normalize grid format — LLM sometimes outputs malformed grids
          const normalizedGrid = anyParsed.grid ? normalizeGrid(anyParsed.grid as string) : undefined;
          const normalizedEndGrid = anyParsed.endGrid ? normalizeGrid(anyParsed.endGrid as string) : undefined;

          // Skip commands with unfixable grid (e.g., "center", "Q7:3C")
          if ((anyParsed.grid && normalizedGrid === null) || (anyParsed.endGrid && normalizedEndGrid === null)) {
            log.info('Skipping command with unfixable grid:', line.trim());
            continue;
          }

          anyParsed.grid = normalizedGrid ?? undefined;
          anyParsed.endGrid = normalizedEndGrid ?? undefined;

          // Convert grid/image coordinates to logical screen coordinates
          // gridToScreen returns image pixel coords; LLM x,y are also image pixel coords
          // Both need the same imageScale conversion to logical screen coords
          if (parsed.grid && gridInfo && (parsed.x == null || parsed.y == null)) {
            const imgPos = gridToScreen(parsed.grid, gridInfo);
            if (imgPos) {
              parsed.x = imgPos.x;
              parsed.y = imgPos.y;
              log.info('Grid', parsed.grid, '-> image pixel', parsed.x, parsed.y);
            } else {
              // grid 超范围，无法转换坐标，跳过此命令
              log.info('Skipping command with out-of-range grid:', parsed.grid);
              continue;
            }
          }
          // Convert image pixel coords → logical screen coords
          if (gridInfo && parsed.x != null && parsed.y != null && gridInfo.imageScale) {
            const imgX = parsed.x;
            const imgY = parsed.y;
            parsed.x = Math.round(imgX / gridInfo.imageScale + (gridInfo.displayX || 0));
            parsed.y = Math.round(imgY / gridInfo.imageScale + (gridInfo.displayY || 0));
            log.info('Image pixel', imgX, imgY, '-> logical screen', parsed.x, parsed.y);
          }
          if (parsed.endGrid && gridInfo && (parsed.endX == null || parsed.endY == null)) {
            const endImgPos = gridToScreen(parsed.endGrid, gridInfo);
            if (endImgPos) {
              parsed.endX = endImgPos.x;
              parsed.endY = endImgPos.y;
            } else {
              log.info('Skipping command with out-of-range endGrid:', parsed.endGrid);
              continue;
            }
          }
          if (gridInfo && parsed.endX != null && parsed.endY != null && gridInfo.imageScale) {
            parsed.endX = Math.round(parsed.endX / gridInfo.imageScale + (gridInfo.displayX || 0));
            parsed.endY = Math.round(parsed.endY / gridInfo.imageScale + (gridInfo.displayY || 0));
          }

          // Apply calibration correction if available
          const calibration = getCalibration();
          if (calibration && calibration.scaleX !== 0 && calibration.scaleY !== 0) {
            if (parsed.x != null && parsed.y != null) {
              parsed.x = Math.round((parsed.x - calibration.offsetX) / calibration.scaleX);
              parsed.y = Math.round((parsed.y - calibration.offsetY) / calibration.scaleY);
            }
            if (parsed.endX != null && parsed.endY != null) {
              parsed.endX = Math.round((parsed.endX - calibration.offsetX) / calibration.scaleX);
              parsed.endY = Math.round((parsed.endY - calibration.offsetY) / calibration.scaleY);
            }
          }
          commands.push(parsed);
          log.info('Valid command:', JSON.stringify(parsed));
        } else {
          log.info('Invalid command format:', line.trim());
        }
      } catch (e) {
        log.info('Failed to parse JSON line:', line.trim(), (e as Error).message);
      }
    }
  }

  log.info('Total commands parsed:', commands.length);
  return commands;
}

// Normalize grid format — fix common LLM mistakes
// Supports two formats:
//   New (preferred): "col,row" where col=1-32, row=1-24 (e.g., "16,12")
//   Old (backward):  "Q{n}:col,row" where n=1-4, col=1-8, row=A-F (e.g., "Q2:4,C")
// Returns null for unfixable formats like "center"
function normalizeGrid(grid: string): string | null {
  // New format: "col,row" (numeric) — validate reasonable range only
  // Precise range validation is done in gridToScreen with actual gridInfo
  const newFormat = grid.match(/^(\d{1,2}),\s*(\d{1,2})$/);
  if (newFormat) {
    const col = parseInt(newFormat[1], 10);
    const row = parseInt(newFormat[2], 10);
    // Sanity check: col 1-64, row 1-48 (covers any reasonable grid size)
    if (col >= 1 && col <= 64 && row >= 1 && row <= 48) {
      return `${col},${row}`;
    }
    log.info('New format grid out of range:', grid);
    return null;
  }

  // Old quadrant format: "Q{n}:col,row" or "Q{n}:colrow"
  const alreadyCorrect = grid.match(/^Q([1-4]):([1-8]),?\s*([A-F])$/i);
  if (alreadyCorrect) return `Q${alreadyCorrect[1]}:${alreadyCorrect[2]},${alreadyCorrect[3].toUpperCase()}`;

  // Try to fix: "Q{n}:col,row" where row has extra chars
  const fixMatch = grid.match(/^Q([1-4]):([1-8]),?\s*([A-F]).*$/i);
  if (fixMatch) {
    const fixed = `Q${fixMatch[1]}:${fixMatch[2]},${fixMatch[3].toUpperCase()}`;
    log.info('Normalized grid:', grid, '->', fixed);
    return fixed;
  }

  // Can't fix — return null
  log.info('Unfixable grid format:', grid);
  return null;
}

// Convert grid coordinate to image pixel position (in the screenshot image)
// Returns { x, y } in image pixel coordinates, or null if invalid.
// The caller (parseGhostCommands) will convert image pixel coords to logical screen coords.
function gridToScreen(grid: string, info: GridInfo): { x: number; y: number } | null {
  let col: number;
  let row: number;
  let isOldFormat = false;

  // New flat format: "col,row" (numeric)
  const newFormatMatch = grid.match(/^(\d{1,2}),\s*(\d{1,2})$/);
  if (newFormatMatch) {
    col = parseInt(newFormatMatch[1], 10);
    row = parseInt(newFormatMatch[2], 10);
    if (col < 1 || col > info.cols || row < 1 || row > info.rows) {
      log.info('Grid out of range:', grid, `(${info.cols}x${info.rows})`);
      return null;
    }
  } else {
    // Old quadrant format: Q{n}:col,row
    const quadrantMatch = grid.match(/^Q(\d):(\d),?\s*([A-Za-z])$/);
    if (quadrantMatch) {
      const quadrant = parseInt(quadrantMatch[1], 10);
      const subCol = parseInt(quadrantMatch[2], 10);
      const subRow = (subRowLetter: string) => subRowLetter.toUpperCase().charCodeAt(0) - 64;
      const subRowNum = subRow(quadrantMatch[3]);

      if (subCol < 1 || subCol > 8 || subRowNum < 1 || subRowNum > 6) {
        log.info('Sub-cell out of range:', grid);
        return null;
      }

      const quadrantOffsets: Record<number, { colBase: number; rowBase: number }> = {
        1: { colBase: 0, rowBase: 0 },
        2: { colBase: 8, rowBase: 0 },
        3: { colBase: 0, rowBase: 6 },
        4: { colBase: 8, rowBase: 6 },
      };
      const offset = quadrantOffsets[quadrant];
      if (!offset) return null;

      col = offset.colBase + subCol;
      row = offset.rowBase + subRowNum;
      isOldFormat = true;
    } else {
      // Old flat format: "col,row" with letter rows
      const flatMatch = grid.match(/^(\d+),\s*([A-Za-z])$/);
      if (!flatMatch) return null;

      col = parseInt(flatMatch[1], 10);
      row = flatMatch[2].toUpperCase().charCodeAt(0) - 64;
      isOldFormat = true;
    }
  }

  // Scale old 16×12 coordinates to current grid dimensions
  if (isOldFormat) {
    col = col * 2 - 0.5;
    row = row * 2 - 0.5;
  }

  if (col < 1 || col > info.cols || row < 1 || row > info.rows) {
    return null;
  }

  // Grid cell center → image pixel offset
  const pixelX = (col - 0.5) * info.cellW;
  const pixelY = (row - 0.5) * info.cellH;

  log.info('Grid', grid, '-> image pixel:', pixelX, pixelY);
  return { x: pixelX, y: pixelY };
}

function isValidGhostCommand(obj: unknown): obj is GhostCommand {
  if (typeof obj !== 'object' || obj === null) return false;
  const cmd = obj as Record<string, unknown>;
  const validActions = ['move', 'click', 'realClick', 'wait', 'stop', 'tooltip', 'pause', 'drag', 'keyPress'];
  return typeof cmd.action === 'string' && validActions.includes(cmd.action);
}


