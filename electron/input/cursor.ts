import { screen } from 'electron';
import { broadcastCursorPosition } from '../ipc/handlers';

// BUG-22 fix: throttle cursor broadcast to ~15Hz instead of ~30Hz.
// High-frequency IPC floods the renderer with redundant position updates
// (the cursor rarely moves more than once per frame) and wastes CPU on
// both sides. 15Hz is smooth enough for tooltip/ghost positioning while
// halving the IPC traffic.
const POLL_INTERVAL_MS = 66; // ~15Hz
// Minimum movement (in logical pixels) required to re-broadcast.
// Keeps the channel quiet when the cursor is idle.
const MIN_MOVE_DELTA = 2;

let interval: NodeJS.Timeout | null = null;
let lastX = -1;
let lastY = -1;
let lastDisplayId = -1;
let lastBroadcastTs = 0;
// Track whether cursor tracking is needed (AI mode active or overlay visible)
let trackingNeeded = false;

function tick(): void {
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);

  const displayChanged = display.id !== lastDisplayId;
  const moved = displayChanged ||
                Math.abs(cursor.x - lastX) >= MIN_MOVE_DELTA ||
                Math.abs(cursor.y - lastY) >= MIN_MOVE_DELTA;

  // Always update cached position so the next tick can delta against it
  lastX = cursor.x;
  lastY = cursor.y;
  lastDisplayId = display.id;

  // Skip broadcast if nothing actually moved
  if (!moved) return;

  // Throttle: never broadcast faster than POLL_INTERVAL_MS
  const now = Date.now();
  if (now - lastBroadcastTs < POLL_INTERVAL_MS) return;
  lastBroadcastTs = now;

  broadcastCursorPosition();
}

export function startCursorTracking(): void {
  if (interval) return;
  trackingNeeded = true;
  lastX = -1;
  lastY = -1;
  lastDisplayId = -1;
  lastBroadcastTs = 0;
  broadcastCursorPosition();
  interval = setInterval(tick, POLL_INTERVAL_MS);
}

export function stopCursorTracking(): void {
  if (!interval) return;
  clearInterval(interval);
  interval = null;
  trackingNeeded = false;
}

/** Pause cursor tracking when AI mode is not active (saves CPU) */
export function pauseCursorTracking(): void {
  if (!interval) return;
  clearInterval(interval);
  interval = null;
}

/** Resume cursor tracking when AI mode becomes active again */
export function resumeCursorTracking(): void {
  if (interval) return; // already running
  if (!trackingNeeded) return; // was never started
  lastBroadcastTs = 0;
  interval = setInterval(tick, POLL_INTERVAL_MS);
}
