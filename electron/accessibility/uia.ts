/**
 * Windows UI Automation (UIA) integration.
 *
 * Uses PowerShell + UIAutomationClient to inspect the UI element under the
 * cursor. This gives us EXACT element boundaries (vs. grid-based guessing)
 * and lets us snap clicks to element centers for pixel-perfect accuracy.
 *
 * Also exposes the element's name / control type / help text so the LLM
 * can describe what the user is hovering over without relying on the
 * screenshot alone.
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createLogger } from '../log/logger';

const execFileAsync = promisify(execFile);
const log = createLogger('uia');

export type UIAElement = {
  name: string;
  controlType: string;      // e.g. "Button", "MenuItem", "Edit", "ListItem"
  className: string;
  isClickable: boolean;     // true if InvokePattern or similar is available
  isOffscreen: boolean;
  // Bounding rectangle in physical screen coordinates
  rect: { left: number; top: number; right: number; bottom: number };
  // Center point (computed from rect)
  centerX: number;
  centerY: number;
  processName: string;
  helpText: string;
};

// Control types that are typically clickable
const CLICKABLE_TYPES = new Set([
  'Button', 'MenuItem', 'CheckBox', 'RadioButton', 'ComboBox',
  'ListItem', 'TreeItem', 'TabItem', 'Hyperlink', 'SplitButton',
  'Thumb', 'ScrollBar', 'Slider', 'Spinner', 'DataItem',
]);

export type WindowInfo = {
  title: string;
  processName: string;
  processId: number;
  x: number;
  y: number;
  width: number;
  height: number;
  isMinimized: boolean;
  isOnScreen: boolean;   // 是否在截图中可见（没被完全遮挡）
  zIndex: number;        // Z序，0=最前面
};

/**
 * 枚举所有可见窗口（包括被遮挡的），让 AI 知道屏幕上有哪些应用
 * 用 Win32 EnumWindows 而非 UIA，速度更快（~200ms）
 */
export async function enumerateAllWindows(): Promise<WindowInfo[]> {
  if (process.platform !== 'win32') return [];

  const psScript = `
Add-Type -TypeDefinition '
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text;

public class WinEnum {
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);

  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential)]
  struct RECT { public int Left, Top, Right, Bottom; }

  public static string GetWindows() {
    var results = new List<string>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len == 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;

      RECT rect;
      GetWindowRect(hWnd, out rect);
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      bool minimized = IsIconic(hWnd);

      string procName = "";
      try { procName = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch {}

      // 格式: title|procName|pid|x|y|w|h|minimized
      results.Add(title + "|" + procName + "|" + pid + "|" + rect.Left + "|" + rect.Top + "|" + (rect.Right - rect.Left) + "|" + (rect.Bottom - rect.Top) + "|" + minimized);
      return true;
    }, IntPtr.Zero);
    return string.Join("\\n", results);
  }
}
' -Language CSharp
[WinEnum]::GetWindows()
`.trim();

  try {
    const { stdout } = await execFileAsync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 3000, windowsHide: true },
    );

    const windows: WindowInfo[] = [];
    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split('|');
      if (parts.length < 8) continue;

      const [title, procName, pidStr, xStr, yStr, wStr, hStr, minStr] = parts;
      const x = parseInt(xStr, 10);
      const y = parseInt(yStr, 10);
      const w = parseInt(wStr, 10);
      const h = parseInt(hStr, 10);
      const pid = parseInt(pidStr, 10);

      if (isNaN(x) || isNaN(y) || isNaN(w) || isNaN(h)) continue;
      // 过滤掉极小窗口和不可见窗口
      if (w < 10 || h < 10) continue;

      const isMinimized = minStr === 'True';

      windows.push({
        title,
        processName: procName,
        processId: pid,
        x, y, width: w, height: h,
        isMinimized,
        isOnScreen: !isMinimized && w > 50 && h > 50, // 粗略判断
        zIndex: windows.length, // 按枚举顺序，越前面 Z序越高
      });
    }

    return windows;
  } catch (err) {
    log.debug('enumerateAllWindows failed:', (err as Error).message);
    return [];
  }
}

/**
 * 构建窗口列表上下文给 LLM，让 AI 知道屏幕上所有打开的窗口
 * 包括被遮挡的窗口 — AI 可以通过 Alt+Tab 或点击任务栏切换
 */
export function buildWindowListForLLM(
  windows: WindowInfo[],
  screenWidth: number,
  screenHeight: number,
): string {
  if (windows.length === 0) return '';

  const lines: string[] = ['\n\n[ALL OPEN WINDOWS]'];
  lines.push(`Screen resolution: ${screenWidth}x${screenHeight}`);
  lines.push(`Detected ${windows.length} open windows (including hidden/minimized ones):`);
  lines.push('');

  for (let i = 0; i < Math.min(windows.length, 15); i++) {
    const w = windows[i];
    const titleStr = w.title.length > 50 ? w.title.substring(0, 50) + '...' : w.title;
    const state = w.isMinimized ? '[MINIMIZED]' : `[${w.width}x${w.height} at (${w.x},${w.y})]`;
    const visible = w.isOnScreen ? '' : ' (partially hidden/off-screen)';
    lines.push(`${i + 1}. "${titleStr}" — ${w.processName} ${state}${visible}`);
  }

  lines.push('');
  lines.push('To interact with a hidden/minimized window, use Alt+Tab or click its taskbar button.');
  lines.push('[END OF WINDOW LIST]');
  return lines.join('\n');
}

/**
 * Get the UI element under the cursor via Windows UI Automation.
 * Returns null if UIA is unavailable (non-Windows, no .NET, etc.)
 *
 * The PowerShell script loads UIAutomationClient and walks up from the
 * cursor point to find the deepest element, then reports its properties.
 */
export async function getElementUnderCursor(
  cursorX: number,
  cursorY: number,
): Promise<UIAElement | null> {
  if (process.platform !== 'win32') return null;

  // Validate coordinates (BUG-03 style hardening)
  const x = Math.round(cursorX);
  const y = Math.round(cursorY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  const psScript = `
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $pt = New-Object System.Windows.Point(${x}, ${y})
  $el = [System.Windows.Automation.AutomationElement]::FromPoint($pt)
  if ($null -eq $el) { Write-Output 'UIA_NULL'; exit 0 }

  $name = $el.Current.Name
  $ctrl = $el.Current.ControlType.ProgrammaticName
  $cls = $el.Current.ClassName
  $proc = ''
  try { $proc = (Get-Process -Id $el.Current.ProcessId -ErrorAction SilentlyContinue).ProcessName } catch {}
  $help = $el.Current.HelpText
  $off = $el.Current.IsOffscreen
  $rect = $el.Current.BoundingRectangle

  # Check if clickable (InvokePattern available)
  $clickable = 'False'
  try {
    $pat = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    if ($null -ne $pat) { $clickable = 'True' }
  } catch {}
  if ($clickable -eq 'False') {
    try {
      $pat = $el.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
      if ($null -ne $pat) { $clickable = 'True' }
    } catch {}
  }
  if ($clickable -eq 'False') {
    try {
      $pat = $el.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
      if ($null -ne $pat) { $clickable = 'True' }
    } catch {}
  }

  Write-Output "NAME=$name"
  Write-Output "CTRL=$ctrl"
  Write-Output "CLS=$cls"
  Write-Output "PROC=$proc"
  Write-Output "HELP=$help"
  Write-Output "OFF=$off"
  Write-Output "CLICK=$clickable"
  Write-Output "RECT=$($rect.X),$($rect.Y),$($rect.Width),$($rect.Height)"
} catch {
  Write-Output "UIA_ERROR=$($_.Exception.Message)"
}
`.trim();

  try {
    const { stdout } = await execFileAsync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 2500, windowsHide: true },
    );

    if (stdout.includes('UIA_NULL') || stdout.includes('UIA_ERROR=')) {
      return null;
    }

    const get = (key: string): string => {
      // BUG-23 fix: escape regex special chars in key name to prevent
      // malformed regex when key contains special characters.
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = stdout.match(new RegExp(`^${escaped}=(.*)$`, 'm'));
      return m ? m[1].trim() : '';
    };

    const rectStr = get('RECT');
    const parts = rectStr.split(',').map(parseFloat);
    const [rx, ry, rw, rh] = parts;
    // BUG-23 fix: reject zero/negative width/height (invisible element)
    // and NaN/Infinity from malformed output
    if (!Number.isFinite(rx) || !Number.isFinite(ry) ||
        !Number.isFinite(rw) || !Number.isFinite(rh) ||
        rw <= 0 || rh <= 0) {
      return null;
    }

    const controlType = get('CTRL').replace('ControlType.', '');
    const isClickable = get('CLICK') === 'True' || CLICKABLE_TYPES.has(controlType);

    return {
      name: get('NAME'),
      controlType,
      className: get('CLS'),
      isClickable,
      isOffscreen: get('OFF') === 'True',
      rect: {
        left: Math.round(rx),
        top: Math.round(ry),
        right: Math.round(rx + rw),
        bottom: Math.round(ry + rh),
      },
      centerX: Math.round(rx + rw / 2),
      centerY: Math.round(ry + rh / 2),
      processName: get('PROC'),
      helpText: get('HELP'),
    };
  } catch (err) {
    log.debug('getElementUnderCursor failed:', (err as Error).message);
    return null;
  }
}

/**
 * Scan all clickable UI elements on the screen within a region.
 * Returns a list of elements with their names, types, and positions.
 * This gives the LLM a "map" of interactive elements it can reference.
 */
export async function scanScreenElements(
  region?: { x: number; y: number; width: number; height: number },
  maxElements: number = 30,
): Promise<UIAElement[]> {
  if (process.platform !== 'win32') return [];

  // 优化：只用 Invoke 和 ExpandCollapse pattern（最常见的可点击元素）
  // 减少扫描时间从 ~5s 到 ~2s
  // 不在循环内查进程名（太慢），只输出 ProcessId，后续批量查询
  const psScript = `
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $results = @()
  foreach ($pat in @([System.Windows.Automation.InvokePattern]::Pattern, [System.Windows.Automation.ExpandCollapsePattern]::Pattern, [System.Windows.Automation.TogglePattern]::Pattern)) {
    try {
      $found = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $pat)
      foreach ($el in $found) {
        if ($el.Current.IsOffscreen) { continue }
        $rect = $el.Current.BoundingRectangle
        if ($rect.Width -le 0 -or $rect.Height -le 0) { continue }
        $name = $el.Current.Name
        $ctrl = $el.Current.ControlType.ProgrammaticName -replace 'ControlType\\.',''
        $cls = $el.Current.ClassName
        $pid = $el.Current.ProcessId
        Write-Output "$name|$ctrl|$cls|$pid|$([math]::Round($rect.X))|$([math]::Round($rect.Y))|$([math]::Round($rect.Width))|$([math]::Round($rect.Height))"
        if ($results.Count -ge ${maxElements}) { break }
        $results += $el
      }
    } catch {}
    if ($results.Count -ge ${maxElements}) { break }
  }
} catch {
  Write-Output "ERROR=$($_.Exception.Message)"
}
`.trim();

  try {
    const { stdout } = await execFileAsync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 4000, windowsHide: true },  // 从 8s 减到 4s
    );

    if (stdout.includes('ERROR=')) return [];

    const elements: UIAElement[] = [];
    const seen = new Set<string>();

    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('ERROR')) continue;

      const parts = trimmed.split('|');
      if (parts.length < 8) continue;

      const [name, ctrl, cls, proc, xStr, yStr, wStr, hStr] = parts;
      const x = parseFloat(xStr);
      const y = parseFloat(yStr);
      const w = parseFloat(wStr);
      const h = parseFloat(hStr);

      if (!Number.isFinite(x) || !Number.isFinite(y) || w <= 0 || h <= 0) continue;

      if (region) {
        const cx = x + w / 2;
        const cy = y + h / 2;
        if (cx < region.x || cx > region.x + region.width ||
            cy < region.y || cy > region.y + region.height) continue;
      }

      const key = `${Math.round(x)},${Math.round(y)},${name}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const isClickable = CLICKABLE_TYPES.has(ctrl);

      elements.push({
        name,
        controlType: ctrl,
        className: cls,
        isClickable,
        isOffscreen: false,
        rect: {
          left: Math.round(x),
          top: Math.round(y),
          right: Math.round(x + w),
          bottom: Math.round(y + h),
        },
        centerX: Math.round(x + w / 2),
        centerY: Math.round(y + h / 2),
        processName: proc || '',
        helpText: '',
      });

      if (elements.length >= maxElements) break;
    }

    return elements;
  } catch (err) {
    log.debug('scanScreenElements failed:', (err as Error).message);
    return [];
  }
}

/**
 * Build a concise element map for the LLM context.
 * Lists clickable elements with their names, types, and positions.
 */
export function buildElementMapForLLM(
  elements: UIAElement[],
  gridInfo?: { cols: number; rows: number; cellW: number; cellH: number; imageScale?: number; displayX?: number; displayY?: number },
  activeProcessName?: string,
): string {
  if (elements.length === 0) return '';

  const clickable = elements.filter(e => e.isClickable && e.name);
  if (clickable.length === 0) return '';

  const lines: string[] = ['\n\n[INTERACTIVE ELEMENTS ON SCREEN]'];
  lines.push('Clickable elements detected across ALL windows on screen:');
  lines.push('');

  // 按 processName(PID) 分组，让 LLM 知道哪些元素属于同一个应用
  const groups = new Map<string, UIAElement[]>();
  for (const el of clickable.slice(0, 30)) {
    const key = el.processName || 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(el);
  }

  for (const [proc, els] of groups) {
    const isActive = proc === activeProcessName;
    const label = isActive ? `${proc} (active)` : proc;
    lines.push(`[${label}]`);
    for (const el of els) {
      // 将逻辑屏幕坐标转换为图片像素坐标（与 LLM 看到的截图一致）
      let dispX = el.centerX;
      let dispY = el.centerY;
      if (gridInfo?.imageScale) {
        dispX = Math.round((el.centerX - (gridInfo.displayX || 0)) * gridInfo.imageScale);
        dispY = Math.round((el.centerY - (gridInfo.displayY || 0)) * gridInfo.imageScale);
      }
      let pos = `(${dispX}, ${dispY})`;
      const nameStr = el.name.length > 40 ? el.name.substring(0, 40) + '...' : el.name;
      lines.push(`  - "${nameStr}" (${el.controlType}) at ${pos}`);
    }
    lines.push('');
  }

  lines.push('Use these element positions for precise [GHOST] commands. Prefer pixel coordinates over grid.');
  lines.push('[END OF ELEMENT MAP]');
  return lines.join('\n');
}

/**
 * Snap a target point to the center of the nearest clickable UI element.
 * If no clickable element is found within `tolerance` pixels, returns the
 * original point unchanged.
 *
 * This is the key accuracy improvement: instead of clicking at a grid cell
 * center (which may be off by half a cell), we click at the exact center of the
 * button/menu item the LLM intended.
 *
 * @param targetX   Target X in logical screen coordinates
 * @param targetY   Target Y in logical screen coordinates
 * @param tolerance Max distance (logical px) to snap. Default 80 — covers
 *                  one 32×24 grid cell on 1080p (~60px) with margin.
 *                  On 4K (~120px/cell), pass a larger value.
 */
export async function snapToElementCenter(
  targetX: number,
  targetY: number,
  tolerance: number = 80,
): Promise<{ x: number; y: number; element: UIAElement | null }> {
  const element = await getElementUnderCursor(targetX, targetY);
  if (!element || !element.isClickable) {
    return { x: targetX, y: targetY, element: null };
  }

  // Check that the element's center is within tolerance of the target
  const dx = Math.abs(element.centerX - targetX);
  const dy = Math.abs(element.centerY - targetY);
  if (dx > tolerance || dy > tolerance) {
    // Element is too far from target — probably wrong element
    return { x: targetX, y: targetY, element: null };
  }

  return { x: element.centerX, y: element.centerY, element };
}

/**
 * Build a human-readable description of the UI element under the cursor
 * for inclusion in the LLM context. This lets the LLM know exactly what
 * the user is hovering over, improving its guidance quality.
 */
export function describeElementForLLM(el: UIAElement): string {
  const parts: string[] = [`[UI ELEMENT UNDER CURSOR]`];
  if (el.name) parts.push(`Name: "${el.name}"`);
  if (el.controlType) parts.push(`Type: ${el.controlType}`);
  if (el.className) parts.push(`Class: ${el.className}`);
  if (el.processName) parts.push(`Process: ${el.processName}`);
  if (el.helpText) parts.push(`Help: ${el.helpText}`);
  parts.push(`Clickable: ${el.isClickable ? 'yes' : 'no'}`);
  parts.push(`Position: center=(${el.centerX}, ${el.centerY}), rect=[${el.rect.left},${el.rect.top},${el.rect.right},${el.rect.bottom}]`);
  return parts.join('\n');
}


