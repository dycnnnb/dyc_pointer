import type { GridInfo } from '../../ghost/parser';
import type { UIAElement } from '../../accessibility/uia';

// ── Shared state (used by llm.ts and core.ts) ──
export let currentDisplayId = -1;
export let currentScreenshotBase64 = '';
export let currentCursorX = 0;
export let currentCursorY = 0;
export let currentGridInfo: GridInfo | null = null;
export let abortController: AbortController | null = null;
export let currentSessionMessages: Array<{ role: string; content: string }> = [];
export let cachedScreenElements: UIAElement[] | null = null;
export let cachedScreenElementsTimer: ReturnType<typeof setTimeout> | null = null;

// Mutators for shared state (used by llm.ts)
export function setCurrentDisplayId(v: number) { currentDisplayId = v; }
export function setCurrentScreenshotBase64(v: string) { currentScreenshotBase64 = v; }
export function setCurrentCursorX(v: number) { currentCursorX = v; }
export function setCurrentCursorY(v: number) { currentCursorY = v; }
export function setCurrentGridInfo(v: GridInfo | null) { currentGridInfo = v; }
export function setAbortController(v: AbortController | null) { abortController = v; }
export function setCurrentSessionMessages(v: Array<{ role: string; content: string }>) { currentSessionMessages = v; }
export function setCachedScreenElements(v: UIAElement[] | null) { cachedScreenElements = v; }
export function setCachedScreenElementsTimer(v: ReturnType<typeof setTimeout> | null) { cachedScreenElementsTimer = v; }
