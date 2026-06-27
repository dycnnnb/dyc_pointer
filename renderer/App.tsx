/**
 * App — overlay 渲染入口
 *
 * - AI 模式激活时：渲染 MouseGhost（幽灵光标）
 * - AI 模式未激活时：渲染 AmbientDashboard（液态玻璃仪表盘，90% 透明）
 *
 * 液态玻璃使用 SVG feDisplacementMap 实现真折射效果，
 * 对应 flutter_liquid_glass_renderer 的 GLSL shader。
 */
import { useEffect, useState } from 'react';
import { useAIMode } from './hooks/useAIMode';
import { MouseGhost } from './components/MouseGhost';
import { GlassContainer } from './components/LiquidGlass';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';
import { ipc } from './lib/ipc';

/** 环境仪表盘 — 液态玻璃风格，90% 透明时可见 */
function AmbientDashboard() {
  const [time, setTime] = useState(new Date());

  useEffect(() => {
    // 只在分钟变化时更新，避免每秒重渲染整个 overlay
    const update = () => setTime(new Date());
    update();
    // 计算到下一分钟的延迟
    const now = Date.now();
    const nextMinute = Math.ceil(now / 60_000) * 60_000;
    const initialDelay = nextMinute - now;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const initTimer = setTimeout(() => {
      update();
      intervalId = setInterval(update, 60_000);
    }, initialDelay);
    return () => {
      clearTimeout(initTimer);
      if (intervalId) clearInterval(intervalId);
    };
  }, []);

  const hh = time.getHours().toString().padStart(2, '0');
  const mm = time.getMinutes().toString().padStart(2, '0');
  const ss = time.getSeconds().toString().padStart(2, '0');

  return (
    <div style={{
      position: 'fixed',
      bottom: '24px',
      right: '24px',
      pointerEvents: 'none',
      zIndex: 9999,
    }}>
      <GlassContainer variant="thin" borderRadius={20} style={{ padding: '14px 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {/* 状态指示灯 */}
          <div style={{
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: 'rgba(255,255,255,0.7)',
            boxShadow: '0 0 10px rgba(255,255,255,0.5)',
            animation: 'siri-pulse 2s ease-in-out infinite',
          }} />
          {/* 时钟 */}
          <span style={{
            fontSize: '18px',
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '0.5px',
            opacity: 0.85,
          }}>
            {hh}:{mm}<span style={{ opacity: 0.4, fontSize: '14px', marginLeft: '2px' }}>{ss}</span>
          </span>
          {/* 分隔线 */}
          <div style={{
            width: 1,
            height: 20,
            background: 'rgba(255,255,255,0.15)',
          }} />
          {/* AI 状态 */}
          <span style={{
            fontSize: '13px',
            fontWeight: 500,
            opacity: 0.5,
            letterSpacing: '0.3px',
          }}>
            Mimi 就绪
          </span>
        </div>
      </GlassContainer>
    </div>
  );
}

export default function App() {
  const { active } = useAIMode();

  // Report overlay interactivity
  useEffect(() => {
    if (!active) {
      ipc.setInteractive(false);
      return;
    }
    ipc.setInteractive(true);
  }, [active]);

  return (
    <div className="w-full h-full">
      {/* SVG 滤镜定义 — 全局只渲染一次 */}
      <LiquidGlassSVG />
      {active ? <MouseGhost /> : <AmbientDashboard />}
    </div>
  );
}
