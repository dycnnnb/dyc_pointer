import type { Settings } from '../types';
import type { ContentBlock } from './prompt';
import { createLogger } from '../log/logger';
import { API_CONNECTION_TIMEOUT_MS, API_STREAM_IDLE_TIMEOUT_MS } from '../constants';

const log = createLogger('llm');

type StreamHandlers = {
  onChunk: (text: string) => void;
  onDone: () => void;
  onError: (message: string) => void;
};

export async function streamCompletion(
  settings: Settings,
  messages: Array<{ role: string; content: string | ContentBlock[] }>,
  signal: AbortSignal,
  handlers: StreamHandlers,
): Promise<void> {
  const url = `${settings.apiBase.replace(/\/+$/, '')}/v1/chat/completions`;
  log.info('[llm] Sending request to:', url);
  log.info('[llm] Model:', settings.modelName);
  log.info('[llm] Messages count:', messages.length);

  const body = JSON.stringify({
    model: settings.modelName,
    messages,
    stream: true,
    max_tokens: 4096,
  });

  // Combine caller's abort signal with a 30s connection timeout and a 15s
  // stream-idle timeout (if no chunk arrives within 15s, abort the request).
  const controller = new AbortController();
  const connectionTimeoutId = setTimeout(() => {
    log.info('[llm] Connection timeout (30s), aborting');
    controller.abort();
  }, API_CONNECTION_TIMEOUT_MS);
  // If the caller also aborts, forward that.
  signal.addEventListener('abort', () => controller.abort(), { once: true });

  // Stream-idle timer: resets every time we receive a content chunk.
  // If no chunk arrives for 15 seconds, we consider the stream stalled.
  const STREAM_IDLE_MS = API_STREAM_IDLE_TIMEOUT_MS;
  let idleTimeoutId: ReturnType<typeof setTimeout> | null = null;
  const resetIdleTimer = () => {
    if (idleTimeoutId) clearTimeout(idleTimeoutId);
    idleTimeoutId = setTimeout(() => {
      log.info('[llm] Stream idle timeout (15s with no data), aborting');
      controller.abort();
    }, STREAM_IDLE_MS);
  };
  resetIdleTimer();

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(connectionTimeoutId);
    if (idleTimeoutId) clearTimeout(idleTimeoutId);
  }

  log.info('[llm] Response status:', response.status, response.statusText);
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    log.info('[llm] API error response:', text.substring(0, 500));
    handlers.onError(`API error ${response.status}: ${text.slice(0, 200)}`);
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    log.info('[llm] No response body reader');
    handlers.onError('No response body');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let chunkCount = 0;
  let done = false; // Guard against double onDone calls
  let hasReasoning = false; // Track if we've seen reasoning_content

  try {
    while (!done) {
      const { done: streamEnded, value } = await reader.read();
      if (streamEnded) {
        log.info('[llm] Stream ended, total chunks:', chunkCount);
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const data = trimmed.slice(6);
        if (data === '[DONE]') {
          log.info('[llm] Received [DONE] signal');
          if (idleTimeoutId) clearTimeout(idleTimeoutId);
          done = true;
          handlers.onDone();
          return;
        }

        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta;
          // mimo-v2.5 is a reasoning model: content may come after reasoning_content.
          // We only emit content chunks (not reasoning) to the UI.
          const reasoning = delta?.reasoning_content;
          const content = delta?.content;

          // Reset idle timer on ANY chunk (reasoning or content) —
          // otherwise long reasoning phases (>15s) cause premature abort
          if ((typeof content === 'string' && content) || (typeof reasoning === 'string' && reasoning)) {
            resetIdleTimer();
          }

          // Broadcast "thinking" indicator on first reasoning chunk
          if (typeof reasoning === 'string' && reasoning && !hasReasoning) {
            hasReasoning = true;
            handlers.onChunk('🤔 ');
          }

          if (typeof content === 'string' && content) {
            chunkCount++;
            if (chunkCount % 10 === 0) {
              log.info('[llm] Processed', chunkCount, 'chunks');
            }
            handlers.onChunk(content);
          }
        } catch (e) {
          log.info('[llm] Failed to parse SSE line:', data.substring(0, 100));
        }
      }
    }

    if (!done) {
      done = true;
      if (idleTimeoutId) clearTimeout(idleTimeoutId);
      handlers.onDone();
    }
  } catch (err) {
    if (idleTimeoutId) clearTimeout(idleTimeoutId);
    if ((err as Error).name === 'AbortError') {
      log.info('[llm] Request aborted (timeout or user cancel)');
      // Distinguish timeout from user-initiated cancel
      if (!signal.aborted) {
        handlers.onError('LLM request timed out — server took too long to respond.');
      }
      return;
    }
    log.info('[llm] Stream error:', err);
    if (!done) {
      handlers.onError(`Stream error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
