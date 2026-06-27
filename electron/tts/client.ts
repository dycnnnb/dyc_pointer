import type { Settings, TTSRequest, TTSResult } from '../types';
import { createLogger } from '../log/logger';
import { API_REQUEST_TIMEOUT_MS } from '../constants';

const log = createLogger('tts');

export async function synthesizeSpeech(
  settings: Settings,
  request: TTSRequest,
): Promise<TTSResult> {
  const { apiBase, apiKey, ttsModelName } = settings;

  if (!apiBase || !apiKey) {
    throw new Error('TTS: apiBase or apiKey not configured');
  }

  const url = `${apiBase.replace(/\/+$/, '')}/v1/chat/completions`;
  log.info('Requesting speech synthesis from:', url, 'model:', ttsModelName);

  // mimo-v2.5-tts uses chat completions endpoint:
  // - User message: instruction/context
  // - Assistant message: text to synthesize
  // Response: choices[0].message.audio.data = base64 WAV audio
  const body = JSON.stringify({
    model: ttsModelName,
    messages: [
      { role: 'user', content: '请合成以下语音' },
      { role: 'assistant', content: request.text },
    ],
    max_tokens: 4000,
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
    log.error('TTS fetch failed:', fetchErr instanceof Error ? fetchErr.message : String(fetchErr));
    throw new Error(`TTS fetch failed: ${fetchErr instanceof Error ? fetchErr.message : String(fetchErr)}`);
  }

  clearTimeout(timeoutId);

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'unknown error');
    log.error('TTS request failed:', response.status, errorText.substring(0, 200));
    throw new Error(`TTS request failed: ${response.status} ${errorText}`);
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch (jsonErr) {
    throw new Error(`TTS response JSON parse failed: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`);
  }

  const typedResult = result as {
    choices?: Array<{ message?: { audio?: { data?: string } } }>;
  };
  const audioBase64 = typedResult.choices?.[0]?.message?.audio?.data || '';

  if (!audioBase64) {
    throw new Error('TTS: no audio data in response');
  }

  log.info('Speech synthesized, audio size:', Math.round(audioBase64.length * 0.75), 'bytes');
  return { audioBase64 };
}
