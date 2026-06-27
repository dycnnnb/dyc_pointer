import { useState, useRef, useCallback, useEffect } from 'react';
import { ipc } from '../lib/ipc';

type TTSState = 'idle' | 'playing';

export function useTTS() {
  const [state, setState] = useState<TTSState>('idle');
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const mountedRef = useRef(true);
  const volumeRef = useRef(0.8); // 默认 80%

  // 加载音量设置
  useEffect(() => {
    ipc.getSettings().then(s => {
      volumeRef.current = (s.volume ?? 80) / 100;
    }).catch(() => {});
  }, []);

  // 监听设置变化（其他窗口保存后刷新）
  useEffect(() => {
    const interval = setInterval(() => {
      ipc.getSettings().then(s => {
        volumeRef.current = (s.volume ?? 80) / 100;
        // 实时更新正在播放的音量
        if (gainNodeRef.current) {
          gainNodeRef.current.gain.value = volumeRef.current;
        }
      }).catch(() => {});
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (sourceRef.current) {
        try { sourceRef.current.stop(); } catch {}
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  // Listen for TTS audio events
  useEffect(() => {
    const unsubscribe = ipc.onTTSAudio(async (data) => {
      if (!mountedRef.current) return;

      try {
        // Create or reuse AudioContext
        if (!audioContextRef.current) {
          audioContextRef.current = new AudioContext();
        }
        const ctx = audioContextRef.current;

        // Resume if suspended (browser policy)
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        // Stop any currently playing audio
        if (sourceRef.current) {
          try { sourceRef.current.stop(); } catch {}
          sourceRef.current = null;
        }

        // Decode base64 to audio buffer
        const binaryString = atob(data.audioBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const audioBuffer = await ctx.decodeAudioData(bytes.buffer);

        // Create GainNode for volume control
        if (!gainNodeRef.current) {
          gainNodeRef.current = ctx.createGain();
          gainNodeRef.current.connect(ctx.destination);
        }
        gainNodeRef.current.gain.value = volumeRef.current;

        // Create and play source
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(gainNodeRef.current);

        source.onended = () => {
          console.log('[TTS] Playback ended');
          sourceRef.current = null;
          if (mountedRef.current) setState('idle');
        };

        sourceRef.current = source;
        source.start();
        setState('playing');
      } catch (err) {
        console.error('[TTS] Playback failed:', err);
        if (mountedRef.current) setState('idle');
      }
    });

    return () => unsubscribe();
  }, []);

  const stop = useCallback(() => {
    if (sourceRef.current) {
      try { sourceRef.current.stop(); } catch {}
      sourceRef.current = null;
    }
    if (mountedRef.current) setState('idle');
  }, []);

  return { state, stop };
}
