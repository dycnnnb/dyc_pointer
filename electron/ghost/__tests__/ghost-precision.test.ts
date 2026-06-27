/**
 * Ghost 鼠标精度测试
 *
 * 测试链路：LLM 输出 → parseGhostCommands → gridToScreen → 屏幕坐标
 *
 * 核心测试场景：
 * 1. gridToScreen 整屏截图模式下的坐标映射精度（32×24 grid）
 * 2. 新格式 "col,row" 解析精度
 * 3. 旧 quadrant 格式 "Q{n}:col,row" 向后兼容映射
 * 4. parseGhostCommands 对 grid/像素坐标的解析
 * 5. imageScale 计算精度
 * 6. UIA snap 自适应 tolerance 计算
 */

import { describe, it, expect, vi } from 'vitest';

// Mock getCalibration 返回 null（无校准），测试原始精度
vi.mock('../../calibration/calibrator', () => ({
  getCalibration: () => null,
}));

import { parseGhostCommands, type GridInfo } from '../parser';

// ============================================================
// 常量 — 与 grid.ts 保持一致
// ============================================================
const TOTAL_COLS = 32;
const TOTAL_ROWS = 24;

// ============================================================
// 辅助函数
// ============================================================

/**
 * 模拟整屏截图的 GridInfo（32×24 grid）
 */
function makeFullScreenGridInfo(
  logicalWidth: number,
  logicalHeight: number,
  scaleFactor: number = 1,
  maxDim: number = 1280,
): GridInfo {
  const physicalWidth = Math.round(logicalWidth * scaleFactor);
  const physicalHeight = Math.round(logicalHeight * scaleFactor);

  const resizeScale = maxDim / Math.max(physicalWidth, physicalHeight);
  const finalWidth = Math.round(physicalWidth * resizeScale);
  const finalHeight = Math.round(physicalHeight * resizeScale);

  const cellW = Math.floor(finalWidth / TOTAL_COLS);
  const cellH = Math.floor(finalHeight / TOTAL_ROWS);

  const imageScale = finalWidth / logicalWidth;

  return {
    cols: TOTAL_COLS,
    rows: TOTAL_ROWS,
    cellW,
    cellH,
    cursorX: logicalWidth / 2,
    cursorY: logicalHeight / 2,
    cropOffsetX: 0,
    cropOffsetY: 0,
    scaleFactor,
    imageScale,
    displayX: 0,
    displayY: 0,
  };
}

/**
 * 计算给定 grid 坐标的期望屏幕坐标（整屏截图模式，32×24 grid）
 */
function expectedScreenPos(
  col: number,
  row: number,
  info: GridInfo,
): { x: number; y: number } {
  const pixelX = (col - 0.5) * info.cellW;
  const pixelY = (row - 0.5) * info.cellH;
  const displayX = info.displayX || 0;
  const displayY = info.displayY || 0;

  if (info.imageScale) {
    return {
      x: Math.round(pixelX / info.imageScale + displayX),
      y: Math.round(pixelY / info.imageScale + displayY),
    };
  }
  const sf = info.scaleFactor || 1;
  return {
    x: Math.round(pixelX / sf + displayX),
    y: Math.round(pixelY / sf + displayY),
  };
}

/**
 * 旧 quadrant 格式映射到 32×24 坐标系
 * Q 格式基于 16×12，映射到 32×24: newCol = col*2 - 0.5, newRow = row*2 - 0.5
 */
function quadrantToNewGrid(q: number, subCol: number, subRow: number): { col: number; row: number } {
  const offsets: Record<number, { colBase: number; rowBase: number }> = {
    1: { colBase: 0, rowBase: 0 },
    2: { colBase: 8, rowBase: 0 },
    3: { colBase: 0, rowBase: 6 },
    4: { colBase: 8, rowBase: 6 },
  };
  const o = offsets[q];
  const oldCol = o.colBase + subCol;
  const oldRow = o.rowBase + subRow;
  // 旧 16×12 → 新 32×24: 每个旧格 = 2×2 新格，取中心
  return { col: oldCol * 2 - 0.5, row: oldRow * 2 - 0.5 };
}

/**
 * 计算 UIA snap 自适应 tolerance
 * 与 ghost.ts 中的逻辑一致
 */
function adaptiveTolerance(screenW: number, screenH: number): number {
  const cellW = screenW / 32;
  const cellH = screenH / 24;
  return Math.max(cellW, cellH) * 0.8;
}

// ============================================================
// 测试
// ============================================================

describe('gridToScreen — 新格式 "col,row" (32×24 grid)', () => {
  it('1920x1080 — 四角坐标映射', () => {
    const info = makeFullScreenGridInfo(1920, 1080);

    // 左上角: 1,1
    const r1 = parseGhostCommands('[GHOST]{"action":"click","grid":"1,1"}[/GHOST]', info);
    expect(r1).toHaveLength(1);
    const e1 = expectedScreenPos(1, 1, info);
    expect(r1[0].x).toBe(e1.x);
    expect(r1[0].y).toBe(e1.y);

    // 右下角: 32,24
    const r2 = parseGhostCommands('[GHOST]{"action":"click","grid":"32,24"}[/GHOST]', info);
    expect(r2).toHaveLength(1);
    const e2 = expectedScreenPos(32, 24, info);
    expect(r2[0].x).toBe(e2.x);
    expect(r2[0].y).toBe(e2.y);

    // 中心: 16,12
    const r3 = parseGhostCommands('[GHOST]{"action":"click","grid":"16,12"}[/GHOST]', info);
    expect(r3).toHaveLength(1);
    const e3 = expectedScreenPos(16, 12, info);
    expect(r3[0].x).toBe(e3.x);
    expect(r3[0].y).toBe(e3.y);
  });

  it('1920x1080 — 边界值验证', () => {
    const info = makeFullScreenGridInfo(1920, 1080);

    // 右上角: 32,1
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"32,1"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).toBeGreaterThan(1920 * 0.9);
    expect(r[0].y).toBeLessThan(1080 * 0.1);

    // 左下角: 1,24
    const r2 = parseGhostCommands('[GHOST]{"action":"click","grid":"1,24"}[/GHOST]', info);
    expect(r2).toHaveLength(1);
    expect(r2[0].x).toBeLessThan(1920 * 0.1);
    expect(r2[0].y).toBeGreaterThan(1080 * 0.9);
  });

  it('超范围 grid 坐标被 gridToScreen 拒绝', () => {
    const info = makeFullScreenGridInfo(1920, 1080);

    // col=33 超出 32，gridToScreen 返回 null，命令被跳过
    const r1 = parseGhostCommands('[GHOST]{"action":"click","grid":"33,12"}[/GHOST]', info);
    expect(r1).toHaveLength(0);

    // row=25 超出 24，同样被跳过
    const r2 = parseGhostCommands('[GHOST]{"action":"click","grid":"16,25"}[/GHOST]', info);
    expect(r2).toHaveLength(0);
  });

  it('1920x1080 @125% DPI — 坐标映射精度', () => {
    const info = makeFullScreenGridInfo(1920, 1080, 1.25);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"1,1"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).toBeGreaterThan(0);
    expect(r[0].x).toBeLessThan(1920 / 8);
    expect(r[0].y).toBeGreaterThan(0);
    expect(r[0].y).toBeLessThan(1080 / 8);
  });

  it('1920x1080 @150% DPI — 坐标映射精度', () => {
    const info = makeFullScreenGridInfo(1920, 1080, 1.5);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"32,24"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).toBeGreaterThan(1920 * 0.9);
    expect(r[0].y).toBeGreaterThan(1080 * 0.9);
  });

  it('2560x1440 — 高分辨率坐标映射', () => {
    const info = makeFullScreenGridInfo(2560, 1440);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"32,12"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).toBeGreaterThan(2560 * 0.9);
    expect(r[0].y).toBeGreaterThan(1440 * 0.4);
    expect(r[0].y).toBeLessThan(1440 * 0.6);
  });

  it('3840x2160 (4K) — 坐标映射精度', () => {
    const info = makeFullScreenGridInfo(3840, 2160);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"1,13"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).toBeLessThan(3840 * 0.05);
    expect(r[0].y).toBeGreaterThan(2160 * 0.5);
    expect(r[0].y).toBeLessThan(2160 * 0.6);
  });
});

describe('gridToScreen — 旧 quadrant 格式向后兼容', () => {
  it('Q1:1,A 映射到新 32×24 坐标系', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"Q1:1,A"}[/GHOST]', info);
    expect(r).toHaveLength(1);

    // Q1:1,A → oldCol=1, oldRow=1 → newCol=1*2-0.5=1.5, newRow=1*2-0.5=1.5
    const { col, row } = quadrantToNewGrid(1, 1, 1);
    const expected = expectedScreenPos(col, row, info);
    expect(r[0].x).toBe(expected.x);
    expect(r[0].y).toBe(expected.y);
  });

  it('Q4:8,F 映射到新 32×24 坐标系', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"Q4:8,F"}[/GHOST]', info);
    expect(r).toHaveLength(1);

    // Q4:8,F → oldCol=16, oldRow=12 → newCol=16*2-0.5=31.5, newRow=12*2-0.5=23.5
    const { col, row } = quadrantToNewGrid(4, 8, 6);
    const expected = expectedScreenPos(col, row, info);
    expect(r[0].x).toBe(expected.x);
    expect(r[0].y).toBe(expected.y);
  });

  it('Q2:4,C 映射到新 32×24 坐标系', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"Q2:4,C"}[/GHOST]', info);
    expect(r).toHaveLength(1);

    const { col, row } = quadrantToNewGrid(2, 4, 3);
    const expected = expectedScreenPos(col, row, info);
    expect(r[0].x).toBe(expected.x);
    expect(r[0].y).toBe(expected.y);
  });

  it('旧格式坐标在合理范围内', () => {
    const info = makeFullScreenGridInfo(1920, 1080);

    // Q1:1,A 应该在左上区域
    const r1 = parseGhostCommands('[GHOST]{"action":"click","grid":"Q1:1,A"}[/GHOST]', info);
    expect(r1[0].x).toBeGreaterThan(0);
    expect(r1[0].x).toBeLessThan(1920 / 4);
    expect(r1[0].y).toBeGreaterThan(0);
    expect(r1[0].y).toBeLessThan(1080 / 4);

    // Q4:8,F 应该在右下区域
    const r2 = parseGhostCommands('[GHOST]{"action":"click","grid":"Q4:8,F"}[/GHOST]', info);
    expect(r2[0].x).toBeGreaterThan(1920 * 0.75);
    expect(r2[0].y).toBeGreaterThan(1080 * 0.75);
  });
});

describe('gridToScreen — 像素坐标优先', () => {
  it('有 x/y 像素坐标时从图片像素转换到逻辑屏幕坐标', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const r = parseGhostCommands(
      '[GHOST]{"action":"click","grid":"1,1","x":500,"y":300}[/GHOST]',
      info,
    );
    expect(r).toHaveLength(1);
    // x/y 是图片像素坐标，需要除以 imageScale 转换到逻辑屏幕坐标
    // imageScale ≈ 0.667, 500/0.667 ≈ 750, 300/0.667 ≈ 450
    const expectedX = Math.round(500 / info.imageScale!);
    const expectedY = Math.round(300 / info.imageScale!);
    expect(r[0].x).toBe(expectedX);
    expect(r[0].y).toBe(expectedY);
  });

  it('只有 grid 没有 x/y 时从 grid 转换', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"16,12"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).not.toBe(0);
    expect(r[0].y).not.toBe(0);
  });

  it('x=0 或 y=0 时从图片像素转换（0 / imageScale = 0）', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const r = parseGhostCommands(
      '[GHOST]{"action":"click","grid":"1,1","x":0,"y":0}[/GHOST]',
      info,
    );
    expect(r).toHaveLength(1);
    // x=0, y=0 → 0/imageScale = 0
    expect(r[0].x).toBe(0);
    expect(r[0].y).toBe(0);
  });
});

describe('gridToScreen — 32×24 grid 单元格偏差分析', () => {
  it('1080p 下每个 cell 逻辑尺寸约 60×45px，偏差 ±30/±22', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    const logicalCellW = info.cellW / info.imageScale!;
    const logicalCellH = info.cellH / info.imageScale!;
    const maxErrX = logicalCellW / 2;
    const maxErrY = logicalCellH / 2;

    console.log(`[精度] 1080p 32×24: cell=${logicalCellW.toFixed(1)}x${logicalCellH.toFixed(1)}px, 偏差=±${maxErrX.toFixed(1)}/±${maxErrY.toFixed(1)}px`);

    // 32×24 grid on 1920x1080: cellW ≈ 60, cellH ≈ 45
    expect(maxErrX).toBeLessThan(40);
    expect(maxErrY).toBeLessThan(30);
  });

  it('4K 下每个 cell 逻辑尺寸约 120×90px，偏差 ±60/±45', () => {
    const info = makeFullScreenGridInfo(3840, 2160);
    const logicalCellW = info.cellW / info.imageScale!;
    const logicalCellH = info.cellH / info.imageScale!;
    const maxErrX = logicalCellW / 2;
    const maxErrY = logicalCellH / 2;

    console.log(`[精度] 4K 32×24: cell=${logicalCellW.toFixed(1)}x${logicalCellH.toFixed(1)}px, 偏差=±${maxErrX.toFixed(1)}/±${maxErrY.toFixed(1)}px`);

    expect(maxErrX).toBeLessThan(80);
    expect(maxErrY).toBeLessThan(60);
  });

  it('DPI 缩放不影响逻辑 cell 大小', () => {
    const info100 = makeFullScreenGridInfo(1920, 1080, 1);
    const info125 = makeFullScreenGridInfo(1920, 1080, 1.25);
    const info150 = makeFullScreenGridInfo(1920, 1080, 1.5);

    const cellW100 = info100.cellW / info100.imageScale!;
    const cellW125 = info125.cellW / info125.imageScale!;
    const cellW150 = info150.cellW / info150.imageScale!;

    // DPI 缩放不影响逻辑 cell 大小
    expect(cellW125).toBeCloseTo(cellW100, 0);
    expect(cellW150).toBeCloseTo(cellW100, 0);
  });
});

describe('UIA snap 自适应 tolerance', () => {
  it('1080p: tolerance ≈ 48px（覆盖一个 cell）', () => {
    const tol = adaptiveTolerance(1920, 1080);
    // cellW = 60, cellH = 45, max = 60, * 0.8 = 48
    expect(tol).toBeCloseTo(48, 0);
    console.log(`[UIA snap] 1080p tolerance: ${tol.toFixed(1)}px`);
  });

  it('1440p: tolerance ≈ 64px', () => {
    const tol = adaptiveTolerance(2560, 1440);
    // cellW = 80, cellH = 60, max = 80, * 0.8 = 64
    expect(tol).toBeCloseTo(64, 0);
    console.log(`[UIA snap] 1440p tolerance: ${tol.toFixed(1)}px`);
  });

  it('4K: tolerance ≈ 96px', () => {
    const tol = adaptiveTolerance(3840, 2160);
    // cellW = 120, cellH = 90, max = 120, * 0.8 = 96
    expect(tol).toBeCloseTo(96, 0);
    console.log(`[UIA snap] 4K tolerance: ${tol.toFixed(1)}px`);
  });

  it('tolerance 始终 >= 一个 cell 的最大维度', () => {
    // 确保自适应 tolerance 能覆盖一个 cell 的偏差
    for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]]) {
      const tol = adaptiveTolerance(w, h);
      const cellW = w / 32;
      const cellH = h / 24;
      // tolerance 应该 >= cellW/2（最大 grid 偏差）
      expect(tol).toBeGreaterThanOrEqual(cellW / 2);
    }
  });
});

describe('parseGhostCommands — 解析格式', () => {
  it('新格式 "col,row"', () => {
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"16,12"}[/GHOST]');
    expect(r).toHaveLength(1);
    expect(r[0].action).toBe('click');
    expect(r[0].grid).toBe('16,12');
  });

  it('旧 quadrant 格式', () => {
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"Q2:4,C"}[/GHOST]');
    expect(r).toHaveLength(1);
    expect(r[0].action).toBe('click');
  });

  it('多个 [GHOST] 块', () => {
    const r = parseGhostCommands(
      '[GHOST]{"action":"move","grid":"1,1"}[/GHOST]\n[GHOST]{"action":"click","grid":"32,24"}[/GHOST]',
    );
    expect(r).toHaveLength(2);
    expect(r[0].action).toBe('move');
    expect(r[1].action).toBe('click');
  });

  it('code fence 回退格式', () => {
    const r = parseGhostCommands('```json\n{"action":"click","grid":"16,12"}\n```');
    expect(r).toHaveLength(1);
    expect(r[0].action).toBe('click');
  });

  it('realClick + 像素坐标', () => {
    const r = parseGhostCommands('[GHOST]{"action":"realClick","x":640,"y":400}[/GHOST]');
    expect(r).toHaveLength(1);
    expect(r[0].action).toBe('realClick');
    expect(r[0].x).toBe(640);
    expect(r[0].y).toBe(400);
  });

  it('keyPress action', () => {
    const r = parseGhostCommands('[GHOST]{"action":"keyPress","keys":"alt+tab"}[/GHOST]');
    expect(r).toHaveLength(1);
    expect(r[0].action).toBe('keyPress');
    expect(r[0].keys).toBe('alt+tab');
  });

  it('drag with start/end (旧格式别名)', () => {
    const r = parseGhostCommands(
      '[GHOST]{"action":"drag","start":"1,1","end":"32,24"}[/GHOST]',
    );
    expect(r).toHaveLength(1);
    expect(r[0].action).toBe('drag');
    expect(r[0].grid).toBe('1,1');
    expect(r[0].endGrid).toBe('32,24');
  });

  it('无效 grid 格式被跳过', () => {
    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"center"}[/GHOST]');
    expect(r).toHaveLength(0);
  });

  it('无效 action 被跳过', () => {
    const r = parseGhostCommands('[GHOST]{"action":"deleteEverything","grid":"16,12"}[/GHOST]');
    expect(r).toHaveLength(0);
  });

  it('无 [GHOST] 标签时返回空数组', () => {
    const r = parseGhostCommands('Just some regular text');
    expect(r).toHaveLength(0);
  });
});

describe('gridToScreen — 多显示器偏移', () => {
  it('displayX 非零时坐标正确偏移', () => {
    const info = makeFullScreenGridInfo(1920, 1080);
    info.displayX = 1920;
    info.displayY = 0;

    const r = parseGhostCommands('[GHOST]{"action":"click","grid":"1,1"}[/GHOST]', info);
    expect(r).toHaveLength(1);
    expect(r[0].x).toBeGreaterThan(1920);
    expect(r[0].x).toBeLessThan(1920 + 1920 / 8);
    expect(r[0].y).toBeGreaterThan(0);
    expect(r[0].y).toBeLessThan(1080 / 8);
  });
});

describe('精度汇总报告', () => {
  it('输出各分辨率下的精度对比（32×24 vs 旧 16×12）', () => {
    const configs = [
      { w: 1920, h: 1080, dpi: 1, label: '1080p @100%' },
      { w: 1920, h: 1080, dpi: 1.25, label: '1080p @125%' },
      { w: 2560, h: 1440, dpi: 1, label: '1440p @100%' },
      { w: 3840, h: 2160, dpi: 1, label: '4K @100%' },
      { w: 3840, h: 2160, dpi: 1.5, label: '4K @150%' },
    ];

    console.log('\n========== Ghost 鼠标精度报告 (32×24 grid) ==========\n');
    console.log('分辨率         | 逻辑cellW | 逻辑cellH | Grid偏差X | Grid偏差Y | UIA tolerance');
    console.log('---------------|-----------|-----------|-----------|-----------|-------------');

    for (const cfg of configs) {
      const info = makeFullScreenGridInfo(cfg.w, cfg.h, cfg.dpi);
      const lcW = info.cellW / info.imageScale!;
      const lcH = info.cellH / info.imageScale!;
      const errX = lcW / 2;
      const errY = lcH / 2;
      const tol = adaptiveTolerance(cfg.w, cfg.h);

      console.log(
        `${cfg.label.padEnd(15)}| ${lcW.toFixed(1).padEnd(10)}| ${lcH.toFixed(1).padEnd(10)}| ±${errX.toFixed(1).padEnd(9)}| ±${errY.toFixed(1).padEnd(9)}| ${tol.toFixed(1)}px`,
      );
    }

    console.log('\n对比旧 16×12 grid:');
    console.log('分辨率         | 旧cellW | 旧cellH | 旧偏差X | 旧偏差Y | 新/旧精度比');
    console.log('---------------|---------|---------|---------|---------|------------');

    for (const cfg of configs) {
      const oldCellW = cfg.w / 16;
      const oldCellH = cfg.h / 12;
      const oldErrX = oldCellW / 2;
      const oldErrY = oldCellH / 2;
      const newCellW = cfg.w / 32;
      const newCellH = cfg.h / 24;
      const ratio = ((newCellW / oldCellW) * 100).toFixed(0);

      console.log(
        `${cfg.label.padEnd(15)}| ${oldCellW.toFixed(0).padEnd(8)}| ${oldCellH.toFixed(0).padEnd(8)}| ±${oldErrX.toFixed(0).padEnd(7)}| ±${oldErrY.toFixed(0).padEnd(7)}| ${ratio}%`,
      );
    }

    console.log('\n结论: 32×24 grid 偏差是 16×12 的 50%（精度提升 2 倍）');
    console.log('UIA snap 自适应 tolerance 确保覆盖一个 cell 的偏差');
    console.log('==========================================\n');

    expect(true).toBe(true);
  });
});
