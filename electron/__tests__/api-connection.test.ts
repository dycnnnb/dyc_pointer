/**
 * API connection & timeout tests
 *
 * Tests cover:
 * 1. Settings validation (apiBase, apiKey, volume, assistanceMode, notebookEnabled)
 * 2. API URL construction (trailing slashes, path appending, empty base)
 * 3. LLM stream completion (SSE, timeouts, abort, errors, malformed data)
 * 4. API connection test (dual-endpoint check, timeouts, network errors)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ────────────────────────────────────────────────────────────
// Mocks — must come before any import that depends on them
// ────────────────────────────────────────────────────────────

// Mock electron-store (used by settings.ts)
const mockStore: Record<string, unknown> = {};
vi.mock('electron-store', () => {
  return {
    default: class {
      store = mockStore;
      set = vi.fn((key: string, value: unknown) => { mockStore[key] = value; });
      get = vi.fn((key: string) => mockStore[key]);
    },
  };
});

// Mock electron (used by logger.ts which imports `app`)
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', emit: vi.fn() },
  ipcMain: { handle: vi.fn(), on: vi.fn() },
}));

// Mock fs (used by logger.ts for file logging)
vi.mock('fs', () => ({
  existsSync: () => false,
  mkdirSync: vi.fn(),
  createWriteStream: () => ({ on: vi.fn(), write: vi.fn(), end: vi.fn() }),
  readdirSync: () => [],
  statSync: () => ({ mtimeMs: Date.now() }),
  unlinkSync: vi.fn(),
}));

vi.mock('path', () => ({
  join: (...args: string[]) => args.join('/'),
}));

// ────────────────────────────────────────────────────────────
// Import actual modules after mocks
// ────────────────────────────────────────────────────────────
import { API_CONNECTION_TIMEOUT_MS, API_STREAM_IDLE_TIMEOUT_MS, API_REQUEST_TIMEOUT_MS } from '../constants';
import { streamCompletion } from '../llm/client';
import type { Settings } from '../types';

// ────────────────────────────────────────────────────────────
// Recreate validation logic from settings.ts for direct testing
// (We cannot easily call setSettings in isolation because it
//  writes to the mocked electron-store singleton.)
// ────────────────────────────────────────────────────────────
const validators: Record<keyof Settings, (v: unknown) => boolean> = {
  apiKey: (v) => typeof v === 'string',
  apiBase: (v) => typeof v === 'string' && (v === '' || /^https?:\/\/.+/.test(v)),
  modelName: (v) => typeof v === 'string',
  asrModelName: (v) => typeof v === 'string',
  ttsModelName: (v) => typeof v === 'string',
  assistanceMode: (v) => v === 'auto-click' || v === 'tutorial',
  language: (v) => typeof v === 'string',
  ttsEnabled: (v) => typeof v === 'boolean',
  volume: (v) => typeof v === 'number' && v >= 0 && v <= 100,
  notebookEnabled: (v) => typeof v === 'boolean',
};

// ────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────

function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    apiKey: 'test-key',
    apiBase: 'https://api.example.com',
    modelName: 'test-model',
    asrModelName: 'test-asr',
    ttsModelName: 'test-tts',
    assistanceMode: 'auto-click',
    language: 'zh-CN',
    ttsEnabled: true,
    volume: 80,
    notebookEnabled: false,
    ...overrides,
  };
}

/** Build an SSE chunk string */
function sseData(data: string): string {
  return `data: ${data}\n`;
}

/** Build a single SSE content chunk (OpenAI format) */
function sseContentChunk(text: string): string {
  return sseData(JSON.stringify({ choices: [{ delta: { content: text } }] }));
}

/** Build the [DONE] signal */
function sseDone(): string {
  return 'data: [DONE]\n';
}

/** Create a ReadableStream from string chunks, delivering them one-by-one */
function createSSEStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index++]));
      } else {
        controller.close();
      }
    },
  });
}

/** Create a mock Response with SSE body */
function mockSSEResponse(chunks: string[], status = 200, ok = true): Response {
  const body = createSSEStream(chunks);
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    text: () => Promise.resolve('error body'),
    body,
  } as unknown as Response;
}

/** Create a mock Response without a body */
function mockNoBodyResponse(): Response {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    body: null,
  } as unknown as Response;
}

// ────────────────────────────────────────────────────────────
// 1. Settings validation
// ────────────────────────────────────────────────────────────

describe('Settings validation', () => {
  describe('apiBase', () => {
    it('accepts http:// URLs', () => {
      expect(validators.apiBase('http://localhost:8080')).toBe(true);
    });

    it('accepts https:// URLs', () => {
      expect(validators.apiBase('https://api.example.com')).toBe(true);
    });

    it('accepts URLs with paths and ports', () => {
      expect(validators.apiBase('https://api.example.com:8443/v1')).toBe(true);
    });

    it('accepts empty string (allows clearing)', () => {
      expect(validators.apiBase('')).toBe(true);
    });

    it('rejects missing protocol', () => {
      expect(validators.apiBase('api.example.com')).toBe(false);
    });

    it('rejects just domain with trailing slash', () => {
      expect(validators.apiBase('example.com/')).toBe(false);
    });

    it('rejects ftp:// protocol', () => {
      expect(validators.apiBase('ftp://files.example.com')).toBe(false);
    });

    it('rejects non-string values', () => {
      expect(validators.apiBase(123)).toBe(false);
      expect(validators.apiBase(null)).toBe(false);
      expect(validators.apiBase(undefined)).toBe(false);
    });

    it('rejects bare protocol without host', () => {
      expect(validators.apiBase('https://')).toBe(false);
    });
  });

  describe('apiKey', () => {
    it('accepts non-empty string', () => {
      expect(validators.apiKey('sk-abc123')).toBe(true);
    });

    it('accepts empty string', () => {
      expect(validators.apiKey('')).toBe(true);
    });

    it('rejects non-string values', () => {
      expect(validators.apiKey(42)).toBe(false);
      expect(validators.apiKey(null)).toBe(false);
    });
  });

  describe('volume', () => {
    it('accepts 0', () => {
      expect(validators.volume(0)).toBe(true);
    });

    it('accepts 100', () => {
      expect(validators.volume(100)).toBe(true);
    });

    it('accepts 50', () => {
      expect(validators.volume(50)).toBe(true);
    });

    it('rejects -1', () => {
      expect(validators.volume(-1)).toBe(false);
    });

    it('rejects 101', () => {
      expect(validators.volume(101)).toBe(false);
    });

    it('rejects non-number values', () => {
      expect(validators.volume('80')).toBe(false);
      expect(validators.volume(null)).toBe(false);
    });
  });

  describe('assistanceMode', () => {
    it('accepts auto-click', () => {
      expect(validators.assistanceMode('auto-click')).toBe(true);
    });

    it('accepts tutorial', () => {
      expect(validators.assistanceMode('tutorial')).toBe(true);
    });

    it('rejects other strings', () => {
      expect(validators.assistanceMode('manual')).toBe(false);
      expect(validators.assistanceMode('')).toBe(false);
    });

    it('rejects non-string values', () => {
      expect(validators.assistanceMode(1)).toBe(false);
    });
  });

  describe('notebookEnabled', () => {
    it('accepts true', () => {
      expect(validators.notebookEnabled(true)).toBe(true);
    });

    it('accepts false', () => {
      expect(validators.notebookEnabled(false)).toBe(true);
    });

    it('rejects truthy non-boolean', () => {
      expect(validators.notebookEnabled(1)).toBe(false);
      expect(validators.notebookEnabled('true')).toBe(false);
    });
  });
});

// ────────────────────────────────────────────────────────────
// 2. API URL construction
// ────────────────────────────────────────────────────────────

describe('API URL construction', () => {
  it('strips trailing slashes from apiBase', () => {
    const base = 'https://api.example.com///';
    const url = `${base.replace(/\/+$/, '')}/v1/models`;
    expect(url).toBe('https://api.example.com/v1/models');
  });

  it('appends /v1/models correctly', () => {
    const base = 'https://api.example.com';
    expect(`${base.replace(/\/+$/, '')}/v1/models`).toBe('https://api.example.com/v1/models');
  });

  it('appends /v1/chat/completions correctly', () => {
    const base = 'https://api.example.com';
    expect(`${base.replace(/\/+$/, '')}/v1/chat/completions`).toBe('https://api.example.com/v1/chat/completions');
  });

  it('handles apiBase with single trailing slash', () => {
    const base = 'https://api.example.com/';
    const url = `${base.replace(/\/+$/, '')}/v1/chat/completions`;
    expect(url).toBe('https://api.example.com/v1/chat/completions');
  });

  it('handles apiBase with path component and trailing slash', () => {
    const base = 'https://api.example.com/proxy/';
    const url = `${base.replace(/\/+$/, '')}/v1/models`;
    expect(url).toBe('https://api.example.com/proxy/v1/models');
  });

  it('empty apiBase does not crash (produces relative path)', () => {
    const base = '';
    const url = `${base.replace(/\/+$/, '')}/v1/models`;
    // No crash — just produces "/v1/models"
    expect(url).toBe('/v1/models');
  });

  it('base with port number preserves port', () => {
    const base = 'http://localhost:8080/';
    const url = `${base.replace(/\/+$/, '')}/v1/chat/completions`;
    expect(url).toBe('http://localhost:8080/v1/chat/completions');
  });
});

// ────────────────────────────────────────────────────────────
// 3. LLM stream completion
// ────────────────────────────────────────────────────────────

describe('LLM streamCompletion', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('streams multiple SSE chunks and calls onDone after [DONE]', async () => {
    const chunks = [
      sseContentChunk('Hello'),
      sseContentChunk(' world'),
      sseDone(),
    ];
    fetchSpy.mockResolvedValue(mockSSEResponse(chunks));

    const onChunk = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk, onDone, onError },
    );

    expect(onChunk).toHaveBeenCalledTimes(2);
    expect(onChunk).toHaveBeenCalledWith('Hello');
    expect(onChunk).toHaveBeenCalledWith(' world');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('calls onDone when stream ends without [DONE] signal', async () => {
    const chunks = [sseContentChunk('Hi')];
    fetchSpy.mockResolvedValue(mockSSEResponse(chunks));

    const onDone = vi.fn();
    const onError = vi.fn();

    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk: vi.fn(), onDone, onError },
    );

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('handles HTTP error responses by calling onError', async () => {
    const errorCases = [
      { status: 401, label: 'Unauthorized' },
      { status: 429, label: 'Too Many Requests' },
      { status: 500, label: 'Internal Server Error' },
    ];

    for (const { status } of errorCases) {
      fetchSpy.mockResolvedValue(mockSSEResponse([], status, false));

      const onError = vi.fn();
      await streamCompletion(
        makeSettings(),
        [{ role: 'user', content: 'hi' }],
        new AbortController().signal,
        { onChunk: vi.fn(), onDone: vi.fn(), onError },
      );

      expect(onError).toHaveBeenCalledWith(expect.stringContaining(`API error ${status}`));
    }
  });

  it('calls onError when response has no body reader', async () => {
    fetchSpy.mockResolvedValue(mockNoBodyResponse());

    const onError = vi.fn();
    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk: vi.fn(), onDone: vi.fn(), onError },
    );

    expect(onError).toHaveBeenCalledWith('No response body');
  });

  it('skips malformed SSE lines gracefully', async () => {
    const chunks = [
      'data: {invalid json}\n',
      sseContentChunk('good'),
      'not an SSE line\n',
      sseDone(),
    ];
    fetchSpy.mockResolvedValue(mockSSEResponse(chunks));

    const onChunk = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk, onDone, onError },
    );

    // Only 'good' content chunk should be emitted; malformed lines are skipped
    expect(onChunk).toHaveBeenCalledTimes(1);
    expect(onChunk).toHaveBeenCalledWith('good');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('skips empty and non-data SSE lines', async () => {
    const chunks = [
      '\n',
      ': this is a comment\n',
      sseContentChunk('visible'),
      sseDone(),
    ];
    fetchSpy.mockResolvedValue(mockSSEResponse(chunks));

    const onChunk = vi.fn();
    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk, onDone: vi.fn(), onError: vi.fn() },
    );

    expect(onChunk).toHaveBeenCalledTimes(1);
    expect(onChunk).toHaveBeenCalledWith('visible');
  });

  it('skips SSE chunks with non-string or empty content', async () => {
    const chunks = [
      sseData(JSON.stringify({ choices: [{ delta: { content: null } }] })),
      sseData(JSON.stringify({ choices: [{ delta: { content: '' } }] })),
      sseData(JSON.stringify({ choices: [{ delta: { reasoning_content: 'thinking...' } }] })),
      sseContentChunk('actual'),
      sseDone(),
    ];
    fetchSpy.mockResolvedValue(mockSSEResponse(chunks));

    const onChunk = vi.fn();
    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk, onDone: vi.fn(), onError: vi.fn() },
    );

    // Only 'actual' passes the typeof content === 'string' && content check
    expect(onChunk).toHaveBeenCalledTimes(1);
    expect(onChunk).toHaveBeenCalledWith('actual');
  });

  it('does not call onError when user-initiated abort occurs', async () => {
    const userController = new AbortController();

    // Return a response whose reader throws AbortError when read
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        throw new DOMException('The operation was aborted.', 'AbortError');
      },
    });
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      body: stream,
    } as unknown as Response);

    const onError = vi.fn();
    const onDone = vi.fn();

    // Abort the user controller before calling (signal.aborted = true)
    userController.abort();

    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      userController.signal,
      { onChunk: vi.fn(), onDone, onError },
    );

    // User-initiated abort: signal.aborted is true, so onError should NOT be called
    expect(onError).not.toHaveBeenCalled();
  });

  it('calls onError on timeout abort (not user-initiated)', async () => {
    // User signal is NOT aborted (fresh controller) — simulates internal timeout
    const userSignal = new AbortController().signal;

    // Return a response whose reader throws AbortError (simulates timeout abort)
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        throw new DOMException('The operation was aborted.', 'AbortError');
      },
    });
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      body: stream,
    } as unknown as Response);

    const onError = vi.fn();
    const onDone = vi.fn();

    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      userSignal,
      { onChunk: vi.fn(), onDone, onError },
    );

    // Since userSignal.aborted is false, the abort is treated as a timeout
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('timed out'));
  });

  it('calls onError on non-abort stream errors', async () => {
    // Return a successful response, but make the reader throw a generic error
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error('Simulated read failure');
      },
    });
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      body: stream,
    } as unknown as Response);

    const onError = vi.fn();
    await streamCompletion(
      makeSettings(),
      [{ role: 'user', content: 'hi' }],
      new AbortController().signal,
      { onChunk: vi.fn(), onDone: vi.fn(), onError },
    );

    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Simulated read failure'));
  });

  it('sends correct headers and body in fetch request', async () => {
    fetchSpy.mockResolvedValue(mockSSEResponse([sseDone()]));

    const settings = makeSettings({ apiKey: 'sk-test-key', modelName: 'my-model' });
    const messages = [{ role: 'user', content: 'hello' }];

    await streamCompletion(
      settings,
      messages,
      new AbortController().signal,
      { onChunk: vi.fn(), onDone: vi.fn(), onError: vi.fn() },
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect(options.method).toBe('POST');
    expect(options.headers['Authorization']).toBe('Bearer sk-test-key');
    expect(options.headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(options.body);
    expect(body.model).toBe('my-model');
    expect(body.stream).toBe(true);
    expect(body.messages).toEqual(messages);
  });
});

// ────────────────────────────────────────────────────────────
// 4. API connection test (dual-endpoint check)
// ────────────────────────────────────────────────────────────

/**
 * Recreate the API test logic from core.ts IPC handler.
 * We test the logic directly rather than through IPC to avoid
 * needing a full Electron environment.
 */
async function testApiConnection(
  settings: Settings,
  fetchImpl: typeof fetch,
): Promise<{ success: boolean; message?: string; error?: string }> {
  if (!settings.apiKey || !settings.apiBase) {
    return { success: false, error: 'API Key 或 API Base 未配置' };
  }
  try {
    const baseUrl = settings.apiBase.replace(/\/+$/, '');

    // 1. Test models endpoint
    const modelsUrl = `${baseUrl}/v1/models`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10_000);
    const response = await fetchImpl(modelsUrl, {
      headers: { 'Authorization': `Bearer ${settings.apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!response.ok) {
      return { success: false, error: `Models 端点失败 HTTP ${response.status}: ${response.statusText}` };
    }

    // 2. Test completions endpoint
    const completionsUrl = `${baseUrl}/v1/chat/completions`;
    const controller2 = new AbortController();
    const timeoutId2 = setTimeout(() => controller2.abort(), 15_000);
    const compResponse = await fetchImpl(completionsUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model: settings.modelName,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
        stream: false,
      }),
      signal: controller2.signal,
    });
    clearTimeout(timeoutId2);
    if (!compResponse.ok) {
      const errText = await compResponse.text().catch(() => '');
      return { success: false, error: `Completions 端点失败 HTTP ${compResponse.status}: ${errText.substring(0, 100)}` };
    }
    return { success: true, message: '连接成功（models + completions 端点均正常）' };
  } catch (err) {
    return { success: false, error: `连接失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

describe('API connection test', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns error when apiKey is empty', async () => {
    const result = await testApiConnection(
      makeSettings({ apiKey: '' }),
      fetchSpy,
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('API Key');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns error when apiBase is empty', async () => {
    const result = await testApiConnection(
      makeSettings({ apiBase: '' }),
      fetchSpy,
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('API Base');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns success when both endpoints respond OK', async () => {
    fetchSpy
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK' })
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK', text: () => Promise.resolve('') });

    const result = await testApiConnection(makeSettings(), fetchSpy);

    expect(result.success).toBe(true);
    expect(result.message).toContain('连接成功');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Verify models URL
    const [modelsUrl] = fetchSpy.mock.calls[0];
    expect(modelsUrl).toBe('https://api.example.com/v1/models');

    // Verify completions URL
    const [compUrl, compOpts] = fetchSpy.mock.calls[1];
    expect(compUrl).toBe('https://api.example.com/v1/chat/completions');
    expect(compOpts.method).toBe('POST');
  });

  it('returns early error when models endpoint returns HTTP 401', async () => {
    fetchSpy.mockResolvedValueOnce({ ok: false, status: 401, statusText: 'Unauthorized' });

    const result = await testApiConnection(makeSettings(), fetchSpy);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Models 端点失败');
    expect(result.error).toContain('401');
    // Should NOT call completions endpoint
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('returns error when models succeeds but completions fails', async () => {
    fetchSpy
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK' })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        text: () => Promise.resolve('model not available'),
      });

    const result = await testApiConnection(makeSettings(), fetchSpy);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Completions 端点失败');
    expect(result.error).toContain('403');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('handles network errors', async () => {
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await testApiConnection(makeSettings(), fetchSpy);

    expect(result.success).toBe(false);
    expect(result.error).toContain('连接失败');
    expect(result.error).toContain('Failed to fetch');
  });

  it('handles timeout (AbortError) on models endpoint', async () => {
    // Simulate abort by having fetch reject with AbortError
    fetchSpy.mockImplementation((_url: string, options: { signal: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        if (options.signal.aborted) {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        }
        // Simulate immediate abort (timeout)
        setTimeout(() => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        }, 0);
      });
    });

    const result = await testApiConnection(makeSettings(), fetchSpy);

    expect(result.success).toBe(false);
    expect(result.error).toContain('连接失败');
  });

  it('strips trailing slashes from apiBase before constructing URLs', async () => {
    fetchSpy
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK' })
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK', text: () => Promise.resolve('') });

    await testApiConnection(
      makeSettings({ apiBase: 'https://api.example.com///' }),
      fetchSpy,
    );

    const [modelsUrl] = fetchSpy.mock.calls[0];
    expect(modelsUrl).toBe('https://api.example.com/v1/models');
  });
});

// ────────────────────────────────────────────────────────────
// 5. Constants verification
// ────────────────────────────────────────────────────────────

describe('API timeout constants', () => {
  it('API_CONNECTION_TIMEOUT_MS is 30000 (30s)', () => {
    expect(API_CONNECTION_TIMEOUT_MS).toBe(30_000);
  });

  it('API_STREAM_IDLE_TIMEOUT_MS is 15000 (15s)', () => {
    expect(API_STREAM_IDLE_TIMEOUT_MS).toBe(15_000);
  });

  it('API_REQUEST_TIMEOUT_MS is 60000 (60s)', () => {
    expect(API_REQUEST_TIMEOUT_MS).toBe(60_000);
  });
});
