import type { Settings, ASRTranscribeRequest, ASRTranscribeResult } from '../types';
import { createLogger } from '../log/logger';
import { API_REQUEST_TIMEOUT_MS } from '../constants';

const log = createLogger('asr');

export async function transcribeAudio(
  settings: Settings,
  request: ASRTranscribeRequest,
): Promise<ASRTranscribeResult> {
  const { apiBase, apiKey, asrModelName } = settings;

  // Convert base64 audio to data URL format (required by mimo-v2.5-asr API).
  // The API expects: data:<mime>;base64,<data> — not bare base64.
  const dataUrl = `data:${request.mimeType};base64,${request.audioBase64}`;

  // Determine audio format for the API.
  // MediaRecorder produces webm/opus, but mimo-v2.5-asr may not support it.
  // The API's `format` field tells it how to decode the audio data.
  let format = 'wav';
  if (request.mimeType.includes('webm')) format = 'webm';
  else if (request.mimeType.includes('mp3')) format = 'mp3';
  else if (request.mimeType.includes('ogg')) format = 'ogg';

  const url = `${apiBase.replace(/\/+$/, '')}/v1/chat/completions`;
  log.info('Requesting transcription from:', url, 'model:', asrModelName, 'format:', format);

  const body = JSON.stringify({
    model: asrModelName,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'input_audio',
            input_audio: {
              data: dataUrl,
              format,
            },
          },
        ],
      },
    ],
    max_tokens: 2000,
  });

  // 使用 AbortController + setTimeout 替代 AbortSignal.timeout()，更稳定
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body,
      signal: controller.signal,
    });
  } catch (fetchErr) {
    clearTimeout(timeoutId);
    log.error('ASR fetch failed:', fetchErr instanceof Error ? fetchErr.message : String(fetchErr));
    throw new Error(`ASR fetch failed: ${fetchErr instanceof Error ? fetchErr.message : String(fetchErr)}`);
  }

  clearTimeout(timeoutId);

  if (!response.ok) {
    const errorText = await response.text();
    log.error('ASR request failed:', response.status, errorText.substring(0, 200));
    throw new Error(`ASR request failed: ${response.status} ${errorText}`);
  }

  const result = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = result.choices?.[0]?.message?.content || '';
  log.info('Transcription result:', text.substring(0, 100));

  return { text };
}
