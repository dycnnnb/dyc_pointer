/**
 * ChatApp — 独立 AI 对话窗口
 *
 * 在独立的 BrowserWindow 中运行，不受 overlay 穿透模式影响
 * 包含完整的 AI 对话流程：ASR → LLM → TTS
 *
 * 关键设计：
 * - 不依赖 useAIMode hook（那是给 overlay 用的）
 * - 通过 CHAT_TRIGGER 通道接收 main 进程的触发数据
 * - 支持两种使用方式：overlay 触发（自动开始 ASR）和手动打开（自由输入）
 * - 完整对话历史，流式输出，不隐藏上文
 */
import React, { useEffect, useMemo, useCallback, useRef, useState } from 'react';
import { useLLMQuery, type ChatMessage } from './hooks/useLLMQuery';
import { useSpeechRecognition } from './hooks/useSpeechRecognition';
import { useTTS } from './hooks/useTTS';
import { ipc } from './lib/ipc';
import { useErrorToast } from './hooks/useErrorToast';
const ResponseDisplay = React.lazy(() => import('./components/ResponseDisplay').then(m => ({ default: m.ResponseDisplay })));
const SiriOrb = React.lazy(() => import('./components/SiriOrb').then(m => ({ default: m.SiriOrb })));
import { motion, AnimatePresence } from 'framer-motion';
import type { CursorPosition, HistoryEntry } from '../electron/types';
import { GlassLogo } from './components/LiquidGlass';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';
import { SlashCommandPanel, shouldShowSlashPanel } from './components/SlashCommandPanel';
import type { CommandItem } from './components/SlashCommandPanel';

type OrbState = 'idle' | 'listening' | 'thinking' | 'responding' | 'done';

/** 快捷提问卡片 */
const QUICK_PROMPTS = [
  { icon: '👀', label: '看看屏幕', prompt: '帮我看看屏幕上有什么，我该怎么操作' },
  { icon: '🔍', label: '这是什么', prompt: '帮我看看这个是什么意思' },
  { icon: '💡', label: '教我操作', prompt: '教我怎么完成这个操作' },
];

const STATE_DOT_COLOR: Record<string, string> = {
  idle: 'rgba(255,255,255,0.4)',
  listening: 'rgba(255,255,255,0.6)',
  thinking: 'rgba(255,255,255,0.8)',
  responding: 'rgba(255,255,255,0.7)',
  done: 'rgba(255,255,255,0.4)',
  error: 'rgba(255,255,255,0.5)',
};

const STATE_LABELS: Record<string, string> = {
  idle: 'Mimi',
  listening: '正在聆听...',
  thinking: '正在思考...',
  responding: '正在回复...',
  done: 'Mimi',
  error: '出了点问题',
};

export function ChatApp() {
  const { showError, toast } = useErrorToast();
  const [triggered, setTriggered] = useState(false);
  const submittedRef = useRef(false);
  const asrAttemptedRef = useRef(false);
  const submitRef = useRef<(prompt: string) => Promise<void>>();

  const { state, messages, error, submit, reset, setMessages } = useLLMQuery();
  submitRef.current = submit;

  const { state: ttsState, stop: stopTTS } = useTTS();

  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showSlashPanel, setShowSlashPanel] = useState(false);

  // === 对话历史侧栏 ===
  const [showHistory, setShowHistory] = useState(false);
  const [historyList, setHistoryList] = useState<HistoryEntry[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  // === Ghost pause 状态（引导暂停时的 Continue 按钮） ===
  const [ghostPaused, setGhostPaused] = useState(false);
  const [ghostPauseMsg, setGhostPauseMsg] = useState('');
  const [ghostStep, setGhostStep] = useState<number | null>(null);
  const [assistanceMode, setAssistanceMode] = useState<string>('auto-click');
  useEffect(() => {
    ipc.getSettings().then(s => setAssistanceMode(s.assistanceMode)).catch((err: unknown) => showError('加载设置失败：' + (err instanceof Error ? err.message : String(err))));
  }, []);
  useEffect(() => {
    const unsubPause = ipc.onGhostPause((data: { message: string; step?: number }) => {
      setGhostPaused(true);
      setGhostPauseMsg(data.message);
      setGhostStep(data.step ?? null);
    });
    const unsubStop = ipc.onGhostStop(() => {
      setGhostPaused(false);
      setGhostPauseMsg('');
      setGhostStep(null);
    });
    const unsubCmd = ipc.onGhostCommand(() => {
      setGhostPaused(false);
      setGhostPauseMsg('');
    });
    return () => { unsubPause(); unsubStop(); unsubCmd(); };
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const list = await ipc.getHistory();
      setHistoryList(list);
    } catch (err) {
      console.error('[ChatApp] Failed to load history:', err);
      showError('加载历史失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);
  useEffect(() => { if (state === 'done') void loadHistory(); }, [state, loadHistory]);

  // ASR
  // ASR — 使用用户设置的语言
  const [asrLang, setAsrLang] = useState('zh-CN');
  useEffect(() => {
    ipc.getSettings().then(s => setAsrLang(s.language || 'zh-CN')).catch((err: unknown) => showError('加载设置失败：' + (err instanceof Error ? err.message : String(err))));
  }, []);

  const handleASRResult = useCallback((text: string) => {
    const trimmed = text.trim();
    if (submittedRef.current) return;
    submittedRef.current = true;
    if (trimmed) {
      submitRef.current?.(trimmed);
    } else {
      submitRef.current?.('帮我看看屏幕上有什么，我该怎么操作');
    }
  }, []);

  const { state: asrState, getAudioLevels, start: startListening, stop: stopListening } = useSpeechRecognition({
    lang: asrLang,
    onResult: handleASRResult,
  });

  const isListening = asrState === 'listening';
  const isTranscribing = asrState === 'transcribing';

  // === 实时音量电平 ===
  const [audioLevel, setAudioLevel] = useState(0);
  const audioLevelRef = useRef(0);
  useEffect(() => {
    if (!isListening) {
      setAudioLevel(0);
      audioLevelRef.current = 0;
      return;
    }
    let raf = 0;
    const tick = () => {
      const freq = getAudioLevels();
      if (freq && freq.length > 0) {
        const usable = Math.floor(freq.length * 0.75);
        let sum = 0;
        for (let i = 0; i < usable; i++) sum += freq[i];
        const level = (sum / usable) / 255;
        audioLevelRef.current = audioLevelRef.current * 0.7 + level * 0.3;
        setAudioLevel(audioLevelRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isListening, getAudioLevels]);

  // 监听 CHAT_TRIGGER — immediately show listening state, start ASR in background
  useEffect(() => {
    const unsub = ipc.onChatTrigger((_pos: CursorPosition) => {
      setTriggered(true);
      submittedRef.current = false;
      asrAttemptedRef.current = false;
      // Start ASR immediately — no delay. The UI already shows "正在聆听"
      // via the orbState computed from asrState, so even if getUserMedia
      // takes a moment, the user sees immediate feedback.
      void startListening();
    });
    return () => unsub();
  }, [startListening]);

  // VAD auto-stop
  const vadStateRef = useRef({ speechStarted: false, lastLoudAt: 0 });
  useEffect(() => {
    if (!isListening) {
      vadStateRef.current = { speechStarted: false, lastLoudAt: 0 };
      return;
    }
    const SPEECH_THRESHOLD = 0.12;
    const SILENCE_MS = 2000;
    const interval = setInterval(() => {
      const freq = getAudioLevels();
      if (!freq) return;
      const usable = Math.floor(freq.length * 0.75);
      let sum = 0;
      for (let i = 0; i < usable; i++) sum += freq[i];
      const level = sum / usable / 255;
      const now = Date.now();
      const vs = vadStateRef.current;
      if (level > SPEECH_THRESHOLD) {
        if (!vs.speechStarted) vs.speechStarted = true;
        vs.lastLoudAt = now;
      } else if (vs.speechStarted && now - vs.lastLoudAt > SILENCE_MS) {
        clearInterval(interval);
        void stopListening();
      }
    }, 150);
    return () => clearInterval(interval);
  }, [isListening, getAudioLevels, stopListening]);

  // ASR timeout
  useEffect(() => {
    if (!isListening) return;
    const t = setTimeout(() => { void stopListening(); }, 10000);
    return () => clearTimeout(t);
  }, [isListening, stopListening]);

  // ASR idle fallback
  useEffect(() => { if (isListening) asrAttemptedRef.current = true; }, [isListening]);
  useEffect(() => {
    if (!triggered) return;
    if (asrState !== 'idle' || submittedRef.current || state !== 'idle') return;
    if (!asrAttemptedRef.current) return;
    const t = setTimeout(() => {
      if (!submittedRef.current && state === 'idle') {
        submittedRef.current = true;
        submit('帮我看看屏幕上有什么，我该怎么操作');
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [triggered, asrState, state, submit]);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Auto-focus input when idle
  useEffect(() => {
    if (state === 'idle' || state === 'done') {
      const timer = setTimeout(() => inputRef.current?.focus(), 200);
      return () => clearTimeout(timer);
    }
  }, [state]);

  // Compute orb state
  const orbState: OrbState = useMemo(() => {
    if (isListening || isTranscribing) return 'listening';
    if (state === 'loading') return 'thinking';
    if (state === 'streaming') return 'responding';
    if (ttsState === 'playing') return 'responding';
    if (state === 'done' || state === 'error') return 'done';
    return 'idle';
  }, [isListening, isTranscribing, state, ttsState]);

  const dotColor = STATE_DOT_COLOR[orbState] || STATE_DOT_COLOR.idle;
  const isGenerating = state === 'loading' || state === 'streaming';

  // Submit text input
  const handleSubmit = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed) return;
    submittedRef.current = true;
    try {
      submit(trimmed);
    } catch (err: unknown) {
      showError('发送失败：' + (err instanceof Error ? err.message : String(err)));
    }
    setInput('');
    setShowSlashPanel(false);
  }, [input, submit, showError]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // 如果快捷指令面板打开，让面板处理键盘事件
    if (showSlashPanel) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSlashPanel(false);
        return;
      }
      // 上下箭头、Enter、Tab 由面板处理
      if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(e.key)) {
        return; // 面板的 keydown listener 会处理
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }, [handleSubmit, showSlashPanel]);

  // 输入变化时检测是否显示快捷指令面板
  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInput(value);
    setShowSlashPanel(shouldShowSlashPanel(value));
  }, []);

  // 快捷指令选择
  const handleSlashSelect = useCallback((item: CommandItem) => {
    setShowSlashPanel(false);
    setInput('');

    switch (item.action) {
      case 'prompt':
        // 直接提交 prompt
        submittedRef.current = true;
        submit(item.promptText || item.name);
        break;
      case 'navigate':
        // 导航到对应窗口
        if (item.id === 'cmd-market') {
          try { ipc.openSkillsWindow(); } catch (err: unknown) { showError('打开窗口失败：' + (err instanceof Error ? err.message : String(err))); }
        } else if (item.id === 'cmd-settings') {
          try { ipc.openSettingsWindow(); } catch (err: unknown) { showError('打开窗口失败：' + (err instanceof Error ? err.message : String(err))); }
        }
        break;
      case 'install':
        // 安装市场 Skill
        if (item.extra?.skillId && item.extra?.installed !== 'true') {
          ipc.installOnlineSkill({
            id: item.extra.skillId,
            name: item.name,
            description: item.description,
            category: item.extra.category || '',
            repo: item.extra.repo || '',
            stars: item.extra.stars || '',
            updatedAt: '',
            detailUrl: '',
            installed: false,
          }).then(result => {
            if (result.success) {
              submittedRef.current = true;
              submit(`已成功安装 ${item.name} Skill，请介绍它的功能和使用方法`);
            }
          }).catch((err: unknown) => { showError('安装 Skill 失败：' + (err instanceof Error ? err.message : String(err))); });
        } else if (item.extra?.installed === 'true') {
          // 已安装的 Skill，直接使用
          submittedRef.current = true;
          submit(`使用 ${item.name} Skill：${item.description}`);
        }
        break;
    }
  }, [submit, showError]);

  // Close window
  const handleClose = useCallback(() => {
    void stopListening();
    ipc.cancelAIMode();
    window.close(); // 触发 main.ts 中 chatWindow 的 close 事件（hide 而非销毁）
  }, [stopListening]);

  // New conversation
  const handleNewChat = useCallback(() => {
    void stopListening();
    reset();
    submittedRef.current = false;
    setTriggered(false);
    setInput('');
  }, [stopListening, reset]);

  // Quick prompt click
  const handleQuickPrompt = useCallback((prompt: string) => {
    submittedRef.current = true;
    submit(prompt);
  }, [submit]);

  const hasMessages = messages.length > 0;

  return (
    <div
      className="w-full h-screen flex flex-col overflow-hidden relative"
      style={{
        background: 'linear-gradient(180deg, rgba(12,12,14,0.88) 0%, rgba(10,10,12,0.92) 50%, rgba(12,12,14,0.88) 100%)',
        color: 'white',
      }}
    >
      {/* SVG 滤镜定义 — 液态玻璃折射 */}
      <LiquidGlassSVG />
      {/* ── 背景装饰光效（带动画） ── */}
      <div className="bg-float-orbs" style={{ zIndex: 0 }}>
        {/* 浮动光斑 1 */}
        <div
          className="orb"
          style={{
            width: 400, height: 400, top: '-15%', left: '10%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.04) 0%, transparent 60%)',
            animation: 'float-orb-1 20s ease-in-out infinite',
          }}
        />
        {/* 浮动光斑 2 */}
        <div
          className="orb"
          style={{
            width: 350, height: 350, bottom: '5%', right: '10%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.03) 0%, transparent 60%)',
            animation: 'float-orb-2 25s ease-in-out infinite',
          }}
        />
        {/* 浮动光斑 3 */}
        <div
          className="orb"
          style={{
            width: 300, height: 300, top: '35%', left: '55%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.02) 0%, transparent 60%)',
            animation: 'float-orb-3 18s ease-in-out infinite',
          }}
        />
      </div>

      {/* ── 顶部标题栏（Apple 液态玻璃） ── */}
      <div
        className="relative liquid-glass glass-edge-glow flex items-center justify-between px-5 py-3"
        style={{
          WebkitAppRegion: 'drag',
          zIndex: 10,
        } as React.CSSProperties}
      >
        <div className="flex items-center gap-3" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          {/* 头像 — 液态玻璃 Logo */}
          <GlassLogo
            src="/mimi.jpg"
            alt="mimi"
            size={32}
            glowColor={dotColor}
            chromatic
          />
          <div className="flex items-center gap-2">
            <div className="relative w-2 h-2">
              <div
                className={`w-2 h-2 rounded-full ${(orbState === 'thinking' || orbState === 'listening') ? 'status-dot-active' : ''}`}
                style={{ background: dotColor, boxShadow: `0 0 8px ${dotColor}80`, color: dotColor }}
              />
              {(orbState === 'thinking' || orbState === 'listening') && (
                <div
                  className="absolute inset-0 rounded-full"
                  style={{ background: `${dotColor}40`, animation: 'status-dot-ripple 1.5s ease-out infinite' }}
                />
              )}
            </div>
            <span
              className="text-[11px] font-medium tracking-widest uppercase"
              style={{ color: `${dotColor}80` }}
            >
              {STATE_LABELS[orbState]}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <button
            onClick={() => setShowHistory(v => !v)}
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-all duration-200 hover:bg-white/8"
            style={{
              background: showHistory ? 'rgba(255,255,255,0.1)' : 'transparent',
            }}
            title="历史对话"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
              <path d="M3 12a9 9 0 109-9 9 9 0 00-9 9z" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" />
              <path d="M12 7v5l3 2" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
          {hasMessages && (
            <button
              onClick={handleNewChat}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/8 transition-all duration-200"
              title="新对话"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                <path d="M12 5v14M5 12h14" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
          <button
            onClick={() => ipc.openSettingsWindow()}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/8 transition-all duration-200"
            title="设置"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
              <path d="M12 15a3 3 0 100-6 3 3 0 000 6z" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />
            </svg>
          </button>
          <button
            onClick={() => ipc.openSkillsWindow()}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/8 transition-all duration-200"
            title="Skills 市场"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
              <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </button>
          {messages.some(m => m.role === 'assistant' && !m.streaming) && ttsState === 'playing' && (
            <button
              onClick={stopTTS}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/8 transition-all duration-200"
              title="停止朗读"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
                <rect x="6" y="4" width="4" height="16" rx="1" fill="rgba(255,255,255,0.45)" />
                <rect x="14" y="4" width="4" height="16" rx="1" fill="rgba(255,255,255,0.45)" />
              </svg>
            </button>
          )}
          <button
            onClick={handleClose}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/8 transition-all duration-200"
            title="关闭"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
              <path d="M2 2l8 8M10 2l-8 8" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* ── 历史页面（独立全屏） ── */}
      <AnimatePresence mode="wait">
        {showHistory && (
          <motion.div
            key="history-page"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            className="absolute inset-0 flex flex-col"
            style={{ zIndex: 50, background: 'linear-gradient(180deg, rgba(12,12,14,0.96) 0%, rgba(10,10,12,0.98) 50%, rgba(12,12,14,0.96) 100%)' }}
          >
            {/* 历史页面标题栏 */}
            <div
              className="relative liquid-glass flex items-center justify-between px-5 py-3"
              style={{ WebkitAppRegion: 'drag', zIndex: 10 } as React.CSSProperties}
            >
              <div className="flex items-center gap-3" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
                <button
                  onClick={() => setShowHistory(false)}
                  className="flex items-center gap-1.5 text-[13px] text-white/50 hover:text-white/80 transition-colors"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                    <path d="M15 18l-6-6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  返回对话
                </button>
              </div>
              <div className="flex items-center gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
                <span className="text-[14px] font-medium text-white/70">历史对话</span>
                {historyList.length > 0 && (
                  <button
                    onClick={async () => { try { await ipc.clearHistory(); setHistoryList([]); setSelectedSessionId(null); } catch (err: unknown) { showError('清空历史失败：' + (err instanceof Error ? err.message : String(err))); } }}
                    className="text-[11px] text-white/20 hover:text-white/60 transition-colors px-2 py-1 rounded-md hover:bg-white/5"
                    title="清空历史"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>

            {/* 历史列表 */}
            <div className="flex-1 overflow-y-auto px-6 py-4" style={{ scrollbarWidth: 'thin' }}>
              {historyList.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full gap-4">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
                    <path d="M3 12a9 9 0 109-9 9 9 0 00-9 9z" stroke="rgba(255,255,255,0.08)" strokeWidth="1.5" />
                    <path d="M12 7v5l3 2" stroke="rgba(255,255,255,0.08)" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  <span className="text-[13px] text-white/15">暂无对话记录</span>
                </div>
              ) : (
                <div className="flex flex-col gap-2 max-w-2xl mx-auto">
                  {historyList.map((session) => {
                    const isSelected = selectedSessionId === session.id;
                    const firstPrompt = session.turns[0]?.prompt || '对话';
                    const turnCount = session.turns.length;
                    return (
                      <button
                        key={session.id}
                        onClick={() => {
                          setSelectedSessionId(session.id);
                          reset();
                          setMessages(
                            session.turns.flatMap(t => [
                              { id: 'h-u-' + t.id, role: 'user' as const, content: t.prompt, display: t.prompt },
                              { id: 'h-a-' + t.id, role: 'assistant' as const, content: t.response, display: t.response },
                            ])
                          );
                          setShowHistory(false);
                        }}
                        className="liquid-glass text-left px-5 py-4 rounded-2xl transition-all duration-200 group hover:scale-[1.01]"
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className="mt-1.5 flex-shrink-0"
                            style={{
                              width: 6, height: 6, borderRadius: '50%',
                              background: isSelected ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.3)',
                              boxShadow: isSelected ? '0 0 8px rgba(255,255,255,0.4)' : 'none',
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[14px] truncate leading-snug"
                              style={{ color: isSelected ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.55)' }}
                            >
                              {firstPrompt}
                            </div>
                            {turnCount > 1 && (
                              <span className="text-[11px] mt-1 inline-block" style={{ color: 'rgba(255,255,255,0.2)' }}>
                                {turnCount} 轮对话
                              </span>
                            )}
                            <div className="text-[11px] mt-1.5" style={{ color: 'rgba(255,255,255,0.18)' }}>
                              {new Date(session.startTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 对话区 ── */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-6 py-4 relative"
        style={{
          scrollbarWidth: 'thin',
          scrollbarColor: 'rgba(255,255,255,0.06) transparent',
          zIndex: 1,
        }}
      >
        {/* ═══ 空状态 ═══ */}
        {!hasMessages && !error && orbState === 'idle' && (
          <motion.div
            className="flex flex-col items-center justify-center h-full gap-6"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          >
            {/* SiriOrb 作为视觉焦点 */}
            <React.Suspense fallback={null}>
              <SiriOrb state="idle" />
            </React.Suspense>

            {/* 欢迎文案 */}
            <div className="text-center mt-4">
              <motion.h1
                className="slogan-glass text-xl font-semibold mb-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
              >
                你好，我是 Mimi ✨
              </motion.h1>
              <motion.p
                className="liquid-glass-thin inline-block px-4 py-1.5 rounded-full text-[13px] text-white/50"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.5 }}
              >
                随时为你提供帮助，试试问我点什么
              </motion.p>
            </div>

            {/* 快捷提问卡片 */}
            <motion.div
              className="flex gap-3 mt-2"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7 }}
            >
              {QUICK_PROMPTS.map((q, i) => (
                <motion.button
                  key={`quick-${q.label}`}
                  onClick={() => handleQuickPrompt(q.prompt)}
                  className="quick-card-glass glass-shimmer squircle group flex flex-col items-center gap-2 px-5 py-4"
                  style={{
                    animation: `card-float 3s ease-in-out ${i * 0.5}s infinite`,
                  }}
                >
                  <span className="text-lg">{q.icon}</span>
                  <span className="text-[12px] text-white/40 group-hover:text-white/60 transition-colors">
                    {q.label}
                  </span>
                </motion.button>
              ))}
            </motion.div>
          </motion.div>
        )}

        {/* ═══ 对话消息列表 ═══ */}
        {hasMessages && (
          <div className="max-w-2xl mx-auto flex flex-col gap-4">
            <AnimatePresence initial={false}>
              {messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                >
                  <MessageBubble message={msg} dotColor={dotColor} />
                </motion.div>
              ))}
            </AnimatePresence>

            {/* 思考动画 */}
            {isGenerating && messages.length > 0 && messages[messages.length - 1].role === 'assistant' && !messages[messages.length - 1].display && (
              <div className="flex items-center gap-2 pl-10">
                {[0, 1, 2].map(i => (
                  <div
                    key={i}
                    className="think-dot w-1.5 h-1.5 rounded-full"
                    style={{
                      background: dotColor,
                      color: dotColor,
                      animationDelay: `${i * 0.15}s`,
                    }}
                  />
                ))}
              </div>
            )}

            {/* 错误 */}
            {error && (
              <div
                className="error-msg text-sm px-3 py-2 rounded-lg"
                style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.7)' }}
              >
                {error}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Ghost pause 引导暂停条 ── */}
      <AnimatePresence>
        {ghostPaused && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="liquid-glass glass-glow mx-5 mb-3 squircle p-3 flex items-center gap-3"
          >
            {ghostStep != null && (
              <div
                className="flex items-center justify-center w-7 h-7 rounded-full text-[12px] font-bold flex-shrink-0"
                style={{ background: 'rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.9)' }}
              >
                {ghostStep}
              </div>
            )}
            <p className="flex-1 text-[13px] text-white/80" style={{ lineHeight: 1.4 }}>
              {ghostPauseMsg}
            </p>
            {assistanceMode === 'tutorial' ? (
              <>
                <span className="text-[11px] text-white/30 flex-shrink-0 animate-pulse">等待操作中...</span>
                <button
                  onClick={() => {
                    setGhostPaused(false);
                    setGhostPauseMsg('');
                    ipc.resumeGhost();
                  }}
                  className="btn-glass px-3 py-1.5 text-[11px] font-medium transition-all hover:scale-105 flex-shrink-0"
                  style={{ cursor: 'pointer', color: 'rgba(255,255,255,0.4)' }}
                >
                  跳过
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  setGhostPaused(false);
                  setGhostPauseMsg('');
                  try {
                    ipc.resumeGhost();
                  } catch (err: unknown) {
                    showError('恢复Ghost失败：' + (err instanceof Error ? err.message : String(err)));
                  }
                }}
                className="btn-glass-accent px-4 py-1.5 text-[12px] font-medium transition-all hover:scale-105 flex-shrink-0"
                style={{ cursor: 'pointer' }}
              >
                继续
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 底部输入区（Apple 液态玻璃） ── */}
      <div
        className="liquid-glass px-5 py-4 relative"
        style={{
          zIndex: 10,
        }}
      >
        {/* 渐变分割线 */}
        <div
          className="h-px mb-4 -mx-1"
          style={{
            background: 'linear-gradient(to right, transparent, rgba(255,255,255,0.15), transparent)',
          }}
        />

        {/* === 语音输入区 === */}
        {isListening && (
          <motion.div
            className="flex items-center gap-3 max-w-2xl mx-auto mb-3 px-1"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <div className="flex items-center gap-2 flex-1">
              <div className="flex items-end gap-[3px] h-6 flex-1">
                {Array.from({ length: 16 }).map((_, i) => {
                  const threshold = i / 16;
                  const active = audioLevel > threshold;
                  return (
                    <div
                      key={`audio-bar-${i}`}
                      className="flex-1 rounded-full transition-all duration-75"
                      style={{
                        height: active ? `${30 + threshold * 70}%` : '15%',
                        background: active
                          ? 'linear-gradient(to top, rgba(255,255,255,0.4), rgba(255,255,255,0.8))'
                          : 'rgba(255,255,255,0.06)',
                        boxShadow: active ? '0 0 8px rgba(255,255,255,0.3)' : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </div>
            <span className="text-[11px] text-white/40 whitespace-nowrap">
              {isTranscribing ? '识别中...' : '正在聆听'}
            </span>
            <button
              onClick={() => void stopListening()}
              disabled={isTranscribing}
              className="btn-glass px-3 py-1.5 text-[12px] font-medium transition-all disabled:opacity-30 hover:scale-105"
              title="结束说话并识别"
            >
              结束
            </button>
          </motion.div>
        )}

        {/* 输入行 */}
        <div className="flex items-center gap-3 max-w-2xl mx-auto">
          {/* 麦克风按钮 */}
          <motion.button
            onClick={() => {
              if (isListening) void stopListening();
              else void startListening();
            }}
            className={`btn-glass relative w-11 h-11 flex items-center justify-center flex-shrink-0 squircle ${isListening ? 'mic-recording' : ''}`}
            style={{
              color: isListening ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)',
            }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.95 }}
            transition={{ duration: 0.15 }}
            title={isListening ? '停止语音' : '语音输入'}
          >
            {isListening && (
              <span
                className="pulse-ring absolute inset-0"
                style={{ borderRadius: '20px', border: '1.5px solid rgba(255,255,255,0.4)' }}
              />
            )}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="relative z-10">
              {isListening ? (
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              ) : (
                <>
                  <path d="M12 2C10.34 2 9 3.34 9 5V12C9 13.66 10.34 15 12 15C13.66 15 15 13.66 15 12V5C15 3.34 13.66 2 12 2Z" fill="currentColor"/>
                  <path d="M17 12C17 14.76 14.76 17 12 17C9.24 17 7 14.76 7 12H5C5 15.53 7.61 18.43 11 18.92V22H13V18.92C16.39 18.43 19 15.53 19 12H17Z" fill="currentColor"/>
                </>
              )}
            </svg>
          </motion.button>

          {/* 输入框 */}
          <div className="flex-1 relative">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={isListening ? '正在聆听...' : '输入 / 查看快捷指令...'}
              disabled={isGenerating}
              className="input-glass w-full px-4 py-3 text-[14px] text-white placeholder-white/25 outline-none disabled:opacity-20"
            />
            {/* 快捷指令面板 */}
            {showSlashPanel && (
              <SlashCommandPanel
                query={input}
                onSelect={handleSlashSelect}
                onClose={() => setShowSlashPanel(false)}
              />
            )}
          </div>

          {/* 发送按钮 */}
          <motion.button
            onClick={handleSubmit}
            disabled={!input.trim() || isGenerating}
            className={`btn-glass-accent w-11 h-11 flex items-center justify-center text-white flex-shrink-0 squircle btn-ripple ${(!input.trim() || isGenerating) ? '' : 'send-btn-ready'}`}
            whileHover={!input.trim() || isGenerating ? {} : { scale: 1.1 }}
            whileTap={!input.trim() || isGenerating ? {} : { scale: 0.92 }}
            transition={{ duration: 0.15 }}
            title="发送"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path d="M5 12h14M12 5l7 7-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.button>
        </div>
      </div>
      {toast}
    </div>
  );
}

/** 单条消息气泡 */
function MessageBubble({ message, dotColor }: { message: ChatMessage; dotColor: string }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div
          className="bubble-glass-user squircle msg-bubble max-w-[80%] px-5 py-3 text-[14px] text-white/90"
          style={{
            borderRadius: '24px 24px 8px 24px',
          }}
        >
          {message.display}
        </div>
      </div>
    );
  }

  // 助手消息
  if (!message.display && message.streaming) {
    return null;
  }

  return (
    <div className="flex gap-3 items-start">
      <GlassLogo
        src="/mimi.jpg"
        alt="mimi"
        size={32}
        glowColor={dotColor}
        chromatic
      />
      <div
        className="bubble-glass-assistant squircle flex-1 min-w-0 px-5 py-3.5"
        style={{
          borderRadius: '8px 24px 24px 24px',
        }}
      >
        {message.display ? (
          <React.Suspense fallback={null}>
            <ResponseDisplay content={message.display} />
          </React.Suspense>
        ) : null}
        {message.streaming && message.display && (
          <span
            className="inline-block w-1.5 h-4 ml-0.5 align-middle"
            style={{ background: dotColor, borderRadius: 1 }}
          >
            <motion.span
              className="block w-full h-full"
              animate={{ opacity: [1, 0, 1] }}
              transition={{ duration: 0.8, repeat: Infinity }}
              style={{ background: dotColor, borderRadius: 1 }}
            />
          </span>
        )}
      </div>
    </div>
  );
}
