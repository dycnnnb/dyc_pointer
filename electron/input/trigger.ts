import { uIOhook, UiohookKey, type UiohookKeyboardEvent, type UiohookMouseEvent } from 'uiohook-napi';
import { screen } from 'electron';
import type { CursorPosition } from '../types';
import { createLogger } from '../log/logger';
import { resumeCursorTracking, pauseCursorTracking } from './cursor';

const log = createLogger('trigger');

const HOLD_KEY_MS = 200;
const DOUBLE_CLICK_MS = 300;

type State = 'idle' | 'pending' | 'active';

type Listeners = {
  onStart: (cursor: CursorPosition) => void;
  onEnd: () => void;
};

let state: State = 'idle';
let pendingTimer: NodeJS.Timeout | null = null;
let listeners: Listeners | null = null;
let attached = false;
let aiModeActive = false;

// Mouse double-click middle button tracking
let lastMiddleClickTime = 0;

export function setActiveAIMode(active: boolean): void {
  log.info('Set AI mode active:', active);
  aiModeActive = active;
}

function clearPending(): void {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  if (state === 'pending') {
    log.debug('Clearing pending state');
    state = 'idle';
  }
}

function fireStart(): void {
  if (state === 'active') return;
  state = 'active';
  aiModeActive = true;
  resumeCursorTracking(); // Resume 15Hz cursor tracking for AI mode
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  log.info('Firing start at cursor:', cursor.x, cursor.y, 'display:', display.id);
  // CRITICAL FIX: use display.bounds (not workArea) so the origin matches
  // what screenshot.ts and parser.ts use. workArea excludes the taskbar,
  // which would shift every coordinate by the taskbar height.
  listeners?.onStart({
    x: cursor.x,
    y: cursor.y,
    displayId: display.id,
    displayX: display.bounds.x,
    displayY: display.bounds.y,
  });
}

function fireEnd(): void {
  if (state !== 'active') return;
  log.info('Firing end');
  state = 'idle';
  aiModeActive = false;
  pauseCursorTracking(); // Pause 15Hz cursor tracking when AI mode ends
  listeners?.onEnd();
}

function isTriggerKey(keycode: number): boolean {
  // Default: CtrlRight on Windows/Linux, MetaRight on macOS
  const triggerKey = process.platform === 'darwin' ? UiohookKey.MetaRight : UiohookKey.CtrlRight;
  return keycode === triggerKey;
}

function onKeydown(e: UiohookKeyboardEvent): void {
  if (e.keycode === UiohookKey.Escape) {
    log.debug('Escape pressed');
    if (state === 'active') fireEnd();
    else clearPending();
    return;
  }
  if (!isTriggerKey(e.keycode)) return;

  if (state === 'active') return;
  if (state !== 'idle') return;

  log.info('Trigger key pressed, entering pending state');
  state = 'pending';
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    fireStart();
  }, HOLD_KEY_MS);
}

function onKeyup(e: UiohookKeyboardEvent): void {
  if (!isTriggerKey(e.keycode)) return;
  if (state === 'pending') {
    log.debug('Trigger key released before hold threshold');
    clearPending();
  }
}

function onMouseClick(e: UiohookMouseEvent): void {
  // Middle button double-click detection
  if (e.button === 3) {
    const now = Date.now();
    log.debug('Middle click detected, time since last:', now - lastMiddleClickTime, 'ms');
    if (state === 'idle' && now - lastMiddleClickTime < DOUBLE_CLICK_MS) {
      log.info('Double click detected, firing start');
      fireStart();
      lastMiddleClickTime = 0;
    } else {
      lastMiddleClickTime = now;
    }
  }
}

export function startTriggerDetection(l: Listeners): void {
  if (attached) return;
  listeners = l;
  uIOhook.on('keydown', onKeydown);
  uIOhook.on('keyup', onKeyup);
  uIOhook.on('click', onMouseClick);
  attached = true;
  log.info('Detection started (keyboard hold + middle-double-click)');
}

export function stopTriggerDetection(): void {
  if (!attached) return;
  uIOhook.off('keydown', onKeydown);
  uIOhook.off('keyup', onKeyup);
  uIOhook.off('click', onMouseClick);
  attached = false;
  clearPending();
  state = 'idle';
  listeners = null;
}

export function endAIMode(): void {
  fireEnd();
}

export function getAIModeState(): State {
  return state;
}
