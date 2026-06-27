import { useState, useRef, useCallback, useEffect } from 'react';
import { ipc } from '../lib/ipc';

type SpeechState = 'idle' | 'listening' | 'transcribing';

type UseSpeechRecognitionOptions = {
  lang?: string;
  onResult?: (text: string) => void;
};

export function useSpeechRecognition(options: UseSpeechRecognitionOptions = {}) {
  const { lang = 'zh-CN', onResult } = options;
  const [state, setState] = useState<SpeechState>('idle');
  const [isSupported, setIsSupported] = useState(true);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);

  // Audio analysis — for real-time waveform visualization
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    // Check if MediaRecorder is available
    setIsSupported(typeof MediaRecorder !== 'undefined');
    return () => { mountedRef.current = false; };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaRecorderRef.current = null;
      teardownAudioAnalysis();
    };
  }, []);

  const teardownAudioAnalysis = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      try { audioContextRef.current.close(); } catch { /* ignore */ }
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    freqDataRef.current = null;
  }, []);

  /**
   * Returns the latest frequency-bin data (0..255 per bin) from the mic analyser.
   * Returns null when not listening or analyser not ready.
   * The canvas reads this every frame — no React state involved, so it stays at 60fps.
   */
  const getAudioLevels = useCallback((): Uint8Array<ArrayBuffer> | null => {
    const analyser = analyserRef.current;
    if (!analyser) return null;
    let data = freqDataRef.current;
    if (!data || data.length !== analyser.frequencyBinCount) {
      data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      freqDataRef.current = data;
    }
    analyser.getByteFrequencyData(data);
    return data;
  }, []);

  const stop = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      teardownAudioAnalysis();
      return;
    }

    return new Promise<void>((resolve) => {
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        chunksRef.current = [];

        // Release mic + analyser now that we have the full recording
        teardownAudioAnalysis();

        if (blob.size === 0) {
          if (mountedRef.current) setState('idle');
          resolve();
          return;
        }

        // Convert to base64
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = (reader.result as string).split(',')[1];

          if (mountedRef.current) setState('transcribing');

          try {
            const result = await ipc.transcribeAudio({
              audioBase64: base64,
              mimeType: recorder.mimeType,
              language: lang,
            });

            if (result.text && onResult) {
              onResult(result.text);
            }
          } catch (err) {
            console.error('[STT] Transcription failed:', err);
          } finally {
            if (mountedRef.current) setState('idle');
            resolve();
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.stop();
      mediaRecorderRef.current = null;
    });
  }, [lang, onResult, teardownAudioAnalysis]);

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // --- Set up audio analysis for waveform visualization ---
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;          // 128 bins — plenty for a voice waveform
        analyser.smoothingTimeConstant = 0.75;
        source.connect(analyser);
        audioContextRef.current = audioCtx;
        analyserRef.current = analyser;
        freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch (err) {
        console.warn('[STT] Audio analysis setup failed (non-critical):', err);
      }

      // Choose a supported MIME type — webm/opus is preferred but not available on all systems
      let mimeType = 'audio/webm;codecs=opus';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'audio/webm';
        if (!MediaRecorder.isTypeSupported(mimeType)) {
          mimeType = 'audio/ogg;codecs=opus';
          if (!MediaRecorder.isTypeSupported(mimeType)) {
            mimeType = '';  // Let the browser choose
          }
        }
      }
      const recorderOptions: MediaRecorderOptions = {};
      if (mimeType) recorderOptions.mimeType = mimeType;
      const recorder = new MediaRecorder(stream, recorderOptions);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      // 注意：不要在这里设置 recorder.onstop，因为 stop() 函数会设置它来处理音频数据
      // 如果在这里覆盖，stop() 的处理逻辑会被替换掉

      mediaRecorderRef.current = recorder;
      recorder.start(100); // Collect data every 100ms

      if (mountedRef.current) setState('listening');
    } catch (err) {
      console.error('[STT] Failed to start recording:', err);
      teardownAudioAnalysis();
      if (mountedRef.current) setState('idle');
      // Notify user about microphone permission issue
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        alert('无法访问麦克风，请检查权限设置。\n\nWindows: 设置 → 隐私 → 麦克风 → 允许桌面应用访问');
      }
    }
  }, [lang, teardownAudioAnalysis]);

  const toggle = useCallback(async () => {
    if (state === 'listening') {
      await stop();
    } else if (state === 'idle') {
      await start();
    }
  }, [state, start, stop]);

  return { state, isSupported, start, stop, toggle, getAudioLevels };
}
