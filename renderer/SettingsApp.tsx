/**
 * SettingsApp — 暗色液态玻璃风格设置界面
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { ipc, getIpcError } from './lib/ipc';
import type { Settings } from '../electron/types';
import { GlassLogo } from './components/LiquidGlass';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';
import { useErrorToast } from './hooks/useErrorToast';

const LANGUAGES = [
  { value: 'zh-CN', label: '中文' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語' },
];

const MODES = [
  { value: 'auto-click', label: '自动点击', desc: 'AI 自动执行操作', icon: '🖱️' },
  { value: 'tutorial', label: '引导模式', desc: 'AI 引导你操作', icon: '📖' },
];

export function SettingsApp() {
  const { showError, toast } = useErrorToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(true); // 初始为 true（未修改状态）
  const [saveError, setSaveError] = useState<string | null>(null);
  const [apiTestResult, setApiTestResult] = useState<{ success: boolean; message?: string; error?: string } | null>(null);
  const [apiTesting, setApiTesting] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 自动保存的 debounce timer
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 从 store 加载设置
  const loadSettings = useCallback(() => {
    ipc.getSettings().then(s => {
      if (s && 'error' in s) showError('加载设置失败：' + (getIpcError(s) ?? '未知错误'));
      else {
        setSettings(s);
        setSaved(true);
        setSaveError(null);
      }
    }).catch(err => showError('加载设置失败：' + (err instanceof Error ? err.message : String(err))));
  }, [showError]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // 窗口重新显示时，从 store 重新加载最新设置
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadSettings();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [loadSettings]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  // 自动保存：每次修改后 500ms 自动保存
  const autoSave = useCallback((newSettings: Settings) => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(async () => {
      setSaving(true);
      setSaveError(null);
      try {
        const updated = await ipc.setSettings(newSettings);
        if (updated && 'error' in updated) { showError('保存设置失败：' + (getIpcError(updated) ?? '未知错误')); return; }
        // 验证 apiKey 保存是否成功
        const keyBefore = newSettings.apiKey?.length ?? 0;
        const keyAfter = updated.apiKey?.length ?? 0;
        if (keyBefore > 0 && keyAfter === 0) {
          setSaveError('API Key 保存失败：写入后丢失，请检查配置文件权限');
          setSettings(updated);
          return;
        }
        setSettings(updated);
        setSaved(true);
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        savedTimerRef.current = setTimeout(() => setSaved(false), 2000);
      } catch (err) {
        console.error('[Settings] Auto-save failed:', err);
        setSaveError(err instanceof Error ? err.message : String(err));
      } finally {
        setSaving(false);
      }
    }, 500);
  }, [showError]);

  const update = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings(prev => {
      if (!prev) return prev;
      const next = { ...prev, [key]: value };
      setSaved(false);
      autoSave(next);
      return next;
    });
  }, [autoSave]);

  const handleTestApi = useCallback(async () => {
    setApiTesting(true);
    setApiTestResult(null);
    try {
      const result = await ipc.testApiConnection();
      setApiTestResult(result);
    } catch (err) {
      setApiTestResult({ success: false, error: String(err) });
    } finally {
      setApiTesting(false);
    }
  }, []);

  if (!settings) {
    return (
      <div className="w-full h-screen flex items-center justify-center bg-[#0e0e12]">
        <div className="text-white/40 text-sm">加载中...</div>
      </div>
    );
  }

  return (
    <div
      className="w-full h-screen overflow-y-auto"
      style={{
        background: 'linear-gradient(180deg, #0e0e12 0%, #0a0a0e 50%, #0e0e12 100%)',
        color: 'white',
      }}
    >
      <LiquidGlassSVG />
      <div className="max-w-lg mx-auto px-6 py-8">
        {/* 头部 */}
        <div className="flex items-center gap-4 mb-8">
          <GlassLogo src="/mimi.jpg" size={48} glowColor="rgba(255,255,255,0.6)" chromatic />
          <div>
            <h1 className="slogan-glass text-xl font-bold">设置</h1>
            <p className="text-[12px] text-white/30 mt-0.5">配置你的 AI 助手</p>
          </div>
        </div>

        {/* 保存状态指示器 */}
        {!saved && (
          <div className="mb-4 px-4 py-2 rounded-lg text-[12px]" style={{
            background: 'rgba(255,255,255,0.1)',
            border: '1px solid rgba(255,255,255,0.2)',
            color: 'rgba(255,255,255,0.9)',
          }}>
            {saving ? '⏳ 正在保存...' : '修改中，即将自动保存...'}
          </div>
        )}
        {saveError && (
          <div className="mb-4 px-4 py-2 rounded-lg text-[12px]" style={{
            background: 'rgba(255,255,255,0.1)',
            border: '1px solid rgba(255,255,255,0.2)',
            color: 'rgba(255,255,255,0.9)',
          }}>
            ❌ {saveError}
          </div>
        )}
        {saved && !saveError && (
          <div className="mb-4 px-4 py-2 rounded-lg text-[12px]" style={{
            background: 'rgba(255,255,255,0.1)',
            border: '1px solid rgba(255,255,255,0.2)',
            color: 'rgba(255,255,255,0.7)',
          }}>
            ✅ 设置已保存
          </div>
        )}

        {/* ── API 配置 ── */}
        <GlassSection title="API 配置" color="rgba(255,255,255,0.6)">
          <GlassField label="API Key">
            <input
              type="password"
              value={settings.apiKey}
              onChange={e => update('apiKey', e.target.value)}
              placeholder="sk-..."
              className={inputClass}
              style={inputStyle}
            />
          </GlassField>
          <GlassField label="API Base">
            <input
              type="text"
              value={settings.apiBase}
              onChange={e => update('apiBase', e.target.value)}
              placeholder="https://api.example.com"
              className={inputClass}
              style={inputStyle}
            />
          </GlassField>
          <div className="flex items-center gap-3 mt-1">
            <button
              onClick={handleTestApi}
              disabled={apiTesting}
              className="btn-glass squircle px-4 py-2 text-[12px] font-medium disabled:opacity-30 transition-all duration-150 ease-out hover:scale-[1.03] active:scale-[0.97]"
              style={{
                color: 'rgba(255,255,255,0.7)',
              }}
            >
              {apiTesting ? '测试中...' : '测试连接'}
            </button>
            {apiTestResult && (
              <span className="text-[12px]" style={{
                color: apiTestResult.success ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.9)',
              }}>
                {apiTestResult.success ? apiTestResult.message : apiTestResult.error}
              </span>
            )}
          </div>
        </GlassSection>

        {/* ── 模型配置 ── */}
        <GlassSection title="模型配置" color="rgba(255,255,255,0.6)">
          <GlassField label="对话模型">
            <input
              type="text"
              value={settings.modelName}
              onChange={e => update('modelName', e.target.value)}
              placeholder="mimo-v2.5"
              className={inputClass}
              style={inputStyle}
            />
          </GlassField>
          <GlassField label="语音识别模型">
            <input
              type="text"
              value={settings.asrModelName}
              onChange={e => update('asrModelName', e.target.value)}
              placeholder="mimo-v2.5-asr"
              className={inputClass}
              style={inputStyle}
            />
          </GlassField>
          <GlassField label="语音合成模型">
            <input
              type="text"
              value={settings.ttsModelName}
              onChange={e => update('ttsModelName', e.target.value)}
              placeholder="mimo-v2.5-tts"
              className={inputClass}
              style={inputStyle}
            />
          </GlassField>
        </GlassSection>

        {/* ── 基本功能 ── */}
        <GlassSection title="基本功能" color="rgba(255,255,255,0.6)">
          {/* TTS 开关 */}
          <div className="flex items-center justify-between">
            <div>
              <label className="block text-[12px] text-white/60 font-medium">语音合成 (TTS)</label>
              <p className="text-[11px] text-white/25 mt-0.5">AI 回复后自动朗读</p>
            </div>
            <button
              onClick={() => update('ttsEnabled', !settings.ttsEnabled)}
              className="relative w-11 h-6 rounded-full transition-colors duration-200"
              style={{
                background: settings.ttsEnabled ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.08)',
                border: settings.ttsEnabled ? '1px solid rgba(255,255,255,0.5)' : '1px solid rgba(255,255,255,0.1)',
              }}
            >
              <div
                className="absolute top-0.5 w-4.5 h-4.5 rounded-full transition-all duration-200"
                style={{
                  left: settings.ttsEnabled ? '22px' : '2px',
                  width: 18,
                  height: 18,
                  background: settings.ttsEnabled ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.3)',
                  boxShadow: settings.ttsEnabled ? '0 0 8px rgba(255,255,255,0.4)' : 'none',
                }}
              />
            </button>
          </div>

          {/* 音量滑块 */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[12px] text-white/60 font-medium">总音量</label>
              <span className="text-[12px] text-white/40">{settings.volume}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={settings.volume}
              onChange={e => update('volume', parseInt(e.target.value, 10))}
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
              style={{
                background: `linear-gradient(to right, rgba(255,255,255,0.6) ${settings.volume}%, rgba(255,255,255,0.08) ${settings.volume}%)`,
              }}
            />
            <div className="flex justify-between mt-1">
              <span className="text-[10px] text-white/15">静音</span>
              <span className="text-[10px] text-white/15">最大</span>
            </div>
          </div>
        </GlassSection>

        {/* ── 语言 ── */}
        <GlassSection title="语言" color="rgba(255,255,255,0.6)">
          <div className="flex gap-3">
            {LANGUAGES.map(lang => (
              <button
                key={lang.value}
                onClick={() => update('language', lang.value)}
                className={`btn-glass squircle liquid-stretch flex-1 py-3 text-[13px] font-medium transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] ${settings.language === lang.value ? 'glass-edge-glow' : ''}`}
                style={{
                  color: settings.language === lang.value ? '#ffffff' : 'rgba(255,255,255,0.4)',
                }}
              >
                {lang.label}
              </button>
            ))}
          </div>
          <div className="text-[11px] text-white/25 mt-2">语音识别将使用所选语言</div>
        </GlassSection>

        {/* ── 辅助模式 ── */}
        <GlassSection title="辅助模式" color="rgba(255,255,255,0.6)">
          <div className="flex gap-3">
            {MODES.map(mode => (
              <button
                key={mode.value}
                onClick={() => update('assistanceMode', mode.value as Settings['assistanceMode'])}
                className={`btn-glass squircle liquid-stretch flex-1 flex flex-col items-center gap-3 py-4 transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] ${settings.assistanceMode === mode.value ? 'glass-edge-glow' : ''}`}
              >
                <span className="text-2xl">{mode.icon}</span>
                <div className="text-center">
                  <div className="text-[13px] font-medium" style={{ color: settings.assistanceMode === mode.value ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.5)' }}>
                    {mode.label}
                  </div>
                  <div className="text-[11px] text-white/25 mt-1">{mode.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </GlassSection>

        {/* ── Skills 市场 ── */}
        <GlassSection title="Skills 市场" color="rgba(255,255,255,0.6)">
          <p className="text-[12px] text-white/40 mb-3">发现、安装和管理 Agent Skills</p>
          <button
            onClick={() => { try { ipc.openSkillsWindow(); } catch (err) { showError('打开 Skills 市场失败：' + (err instanceof Error ? err.message : String(err))); } }}
            className="btn-glass-accent btn-ripple squircle px-6 py-3 text-[14px] text-white font-semibold w-full transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98]"
          >
            <span style={{ position: 'relative', zIndex: 3 }}>打开 Skills 市场</span>
          </button>
        </GlassSection>

        {/* ── Notebook LM ── */}
        <GlassSection title="Notebook LM" color="rgba(255,255,255,0.6)">
          <p className="text-[12px] text-white/40 mb-3">本地知识库，AI 增强搜索与管理笔记</p>
          {/* 开关 */}
          <div className="flex items-center justify-between mb-3">
            <div>
              <label className="block text-[12px] text-white/60 font-medium">启用 Notebook LM</label>
              <p className="text-[11px] text-white/25 mt-0.5">开启后可使用本地知识库功能</p>
            </div>
            <button
              onClick={() => update('notebookEnabled', !settings.notebookEnabled)}
              className="relative w-11 h-6 rounded-full transition-colors duration-200"
              style={{
                background: settings.notebookEnabled ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.08)',
                border: settings.notebookEnabled ? '1px solid rgba(255,255,255,0.5)' : '1px solid rgba(255,255,255,0.1)',
              }}
            >
              <div
                className="absolute top-0.5 w-4.5 h-4.5 rounded-full transition-all duration-200"
                style={{
                  left: settings.notebookEnabled ? '22px' : '2px',
                  width: 18,
                  height: 18,
                  background: settings.notebookEnabled ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.3)',
                  boxShadow: settings.notebookEnabled ? '0 0 8px rgba(255,255,255,0.4)' : 'none',
                }}
              />
            </button>
          </div>
          <button
            onClick={() => { try { ipc.openNotebookWindow(); } catch (err) { showError('打开 Notebook LM 失败：' + (err instanceof Error ? err.message : String(err))); } }}
            className="btn-glass-accent btn-ripple squircle px-6 py-3 text-[14px] text-white font-semibold w-full transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98]"
          >
            <span style={{ position: 'relative', zIndex: 3 }}>打开 Notebook LM</span>
          </button>
        </GlassSection>

        {/* 底部虹彩线 */}
        <div className="mt-10 mb-4 h-px" style={{
          background: 'linear-gradient(to right, transparent, rgba(255,255,255,0.1), rgba(255,255,255,0.1), rgba(255,255,255,0.1), transparent)',
        }} />
      </div>
      {toast}
    </div>
  );
}

function GlassSection({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h3 className="text-[11px] font-semibold tracking-widest uppercase mb-3" style={{ color }}>
        {title}
      </h3>
      <div
        className="section-glass squircle-lg flex flex-col gap-4 p-5"
      >
        <div style={{ position: 'relative', zIndex: 2 }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function GlassField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[12px] text-white/40 font-medium mb-2">{label}</label>
      {children}
    </div>
  );
}

const inputClass = 'input-glass squircle w-full px-4 py-3 text-[13px] text-white placeholder-white/20 outline-none';

const inputStyle = {
  WebkitAppRegion: 'no-drag',
  userSelect: 'text' as const,
  cursor: 'text' as const,
} as React.CSSProperties;
