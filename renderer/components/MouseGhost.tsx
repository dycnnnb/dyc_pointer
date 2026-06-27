import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, useSpring, useMotionValue, AnimatePresence } from 'framer-motion';
import { ipc } from '../lib/ipc';
import type { GhostCommand } from '../../electron/types';

export function MouseGhost() {
  const [visible, setVisible] = useState(false);
  const [clicking, setClicking] = useState(false);
  const [tooltip, setTooltip] = useState<string | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [pauseMessage, setPauseMessage] = useState('');
  const [assistanceMode, setAssistanceMode] = useState<string>('auto-click');
  // 使用 ref 跟踪位置，避免每帧 setState 触发重渲染
  const posRef = useRef({ x: 0, y: 0 });
  const [pos, setPos] = useState({ x: 0, y: 0 });
  // 仅在 tooltip 可见时才用 useState 触发重渲染（tooltip 需要实时位置）
  const [tooltipVisible, setTooltipVisible] = useState(false);

  // 获取当前辅助模式
  useEffect(() => {
    ipc.getSettings().then(s => setAssistanceMode(s.assistanceMode)).catch(() => {});
  }, []);

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { damping: 20, stiffness: 200 });
  const springY = useSpring(y, { damping: 20, stiffness: 200 });

  // Track position for tooltip positioning
  useEffect(() => {
    const unsubX = springX.on('change', (v) => {
      posRef.current.x = v;
      // 仅 tooltip 可见时才触发重渲染
      if (tooltipVisible) setPos({ ...posRef.current });
    });
    const unsubY = springY.on('change', (v) => {
      posRef.current.y = v;
      if (tooltipVisible) setPos({ ...posRef.current });
    });
    return () => { unsubX(); unsubY(); };
  }, [springX, springY, tooltipVisible]);

  const clickTimeoutRef = useRef<number>(0);

  // 全局屏幕坐标 → overlay 窗口本地坐标
  // overlay 是全屏窗口，window.screenX/Y 就是显示器在全局坐标中的偏移
  const toLocalX = (globalX: number) => globalX - window.screenX;
  const toLocalY = (globalY: number) => globalY - window.screenY;

  const handleResume = useCallback(() => {
    setPaused(false);
    setPauseMessage('');
    ipc.resumeGhost();
  }, []);

  useEffect(() => {
    const unsubCmd = ipc.onGhostCommand((cmd: GhostCommand) => {
      // Any new command clears pause state
      setPaused(false);
      setPauseMessage('');

      if (cmd.action === 'tooltip' && cmd.message) {
        if (cmd.x != null && cmd.y != null) {
          setVisible(true);
          x.set(toLocalX(cmd.x));
          y.set(toLocalY(cmd.y));
        }
        setTooltip(cmd.message);
        setTooltipVisible(true);
        setStep(cmd.step ?? null);
      } else if (cmd.action === 'move' && cmd.x != null && cmd.y != null) {
        setVisible(true);
        setTooltip(null);
        setTooltipVisible(false);
        x.set(toLocalX(cmd.x));
        y.set(toLocalY(cmd.y));
      } else if (cmd.action === 'click' || cmd.action === 'realClick') {
        if (cmd.x != null && cmd.y != null) {
          setVisible(true);
          x.set(toLocalX(cmd.x));
          y.set(toLocalY(cmd.y));
        }
        setClicking(true);
        // 清除前一个点击动画的 timeout，防止过早清除新动画
        if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
        clickTimeoutRef.current = window.setTimeout(() => setClicking(false), 800);
      } else if (cmd.action === 'drag') {
        if (cmd.x != null && cmd.y != null) {
          setVisible(true);
          x.set(toLocalX(cmd.x));
          y.set(toLocalY(cmd.y));
        }
      } else if (cmd.action === 'wait') {
        // keep current state
      } else if (cmd.action === 'stop') {
        setVisible(false);
        setTooltip(null);
        setTooltipVisible(false);
        setStep(null);
      }
    });

    const unsubPause = ipc.onGhostPause((data: { message: string; step?: number }) => {
      setPaused(true);
      setPauseMessage(data.message);
      setStep(data.step ?? null);
    });

    const unsubStop = ipc.onGhostStop(() => {
      setVisible(false);
      setTooltip(null);
      setTooltipVisible(false);
      setStep(null);
      setPaused(false);
      setPauseMessage('');
    });

    return () => {
      unsubCmd();
      unsubPause();
      unsubStop();
    };
  }, [x, y]);

  if (!visible && !paused) return null;

  return (
    <>
      {/* Ghost cursor */}
      {visible && (
        <motion.div
          className="fixed z-[10000] pointer-events-none"
          style={{
            x: springX,
            y: springY,
            translateX: '-50%',
            translateY: '-50%',
            willChange: 'transform',
          }}
        >
          <motion.svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            style={{
              filter: 'drop-shadow(0 0 6px rgba(255, 255, 255, 0.5)) drop-shadow(0 0 12px rgba(255, 255, 255, 0.3))',
            }}
            animate={{
              scale: clicking ? [1, 0.7, 1] : 1,
            }}
            transition={{
              scale: { duration: 0.3 },
            }}
          >
            <path
              d="M5 3l14 8-6 1.5L9.5 19z"
              fill="rgba(255, 255, 255, 0.9)"
              stroke="rgba(255, 255, 255, 0.9)"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="9" cy="10" r="8" fill="rgba(255, 255, 255, 0.3)" />
          </motion.svg>

          {clicking && (
            <motion.div
              className="absolute top-0 left-0 w-8 h-8 rounded-full"
              initial={{ scale: 0.5, opacity: 0.6 }}
              animate={{ scale: 3.5, opacity: 0 }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
              style={{
                translateX: '-25%',
                translateY: '-25%',
                background: 'radial-gradient(circle, rgba(255, 255, 255, 0.4) 0%, rgba(255, 255, 255, 0.2) 40%, transparent 70%)',
                border: '1px solid rgba(255, 255, 255, 0.3)',
                backdropFilter: 'blur(2px)',
                WebkitBackdropFilter: 'blur(2px)',
              }}
            />
          )}
        </motion.div>
      )}

      {/* Tooltip */}
      <AnimatePresence>
        {tooltip && !paused && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.9 }}
            className="fixed z-[10001] pointer-events-none"
            style={{
              position: 'fixed',
              transform: `translate(${Math.min(pos.x + 24, window.innerWidth - 240)}px, ${Math.max(pos.y - 16, 8)}px)`,
              left: 0,
              top: 0,
            }}
          >
            <div
              className="liquid-glass-strong squircle px-3 py-2 text-sm font-medium max-w-[220px]"
              style={{
                // 蓝紫渐变色调作为玻璃底色
                '--lg-glass-color': 'rgba(255, 255, 255, 0.22)',
                color: 'white',
                lineHeight: 1.4,
                // 色差边缘 + 单色光晕
                boxShadow: '0 4px 24px rgba(255, 255, 255, 0.35), 0 0 12px rgba(255, 255, 255, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.15)',
              } as React.CSSProperties}
            >
              <span style={{ position: 'relative', zIndex: 3, display: 'inline' }}>
                {step != null && (
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.25)',
                    backdropFilter: 'blur(8px)',
                    WebkitBackdropFilter: 'blur(8px)',
                    border: '1px solid rgba(255,255,255,0.3)',
                    fontSize: 10,
                    fontWeight: 700,
                    marginRight: 6,
                    verticalAlign: 'middle',
                  }}>
                    {step}
                  </span>
                )}
                {tooltip}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pause overlay — Tutorial: waiting for action / Auto: Continue button */}
      <AnimatePresence>
        {paused && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="fixed z-[10002]"
            style={{
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'auto',
            }}
          >
            <div
              className="liquid-glass-strong squircle-lg glass-glow px-5 py-4 text-center max-w-[300px]"
              style={{
                '--lg-glass-color': 'rgba(18, 18, 20, 0.4)',
                color: 'white',
              } as React.CSSProperties}
            >
              <div style={{ position: 'relative', zIndex: 3 }}>
                {step != null && (
                  <div
                    className="liquid-glass squircle inline-flex items-center justify-center w-8 h-8 text-sm font-bold mb-2"
                    style={{
                      '--lg-glass-color': 'rgba(255, 255, 255, 0.22)',
                      color: 'rgba(255,255,255,0.9)',
                    } as React.CSSProperties}
                  >
                    <span style={{ position: 'relative', zIndex: 3 }}>Step {step}</span>
                  </div>
                )}
                <p className="text-sm text-white/80 mb-3" style={{ lineHeight: 1.5 }}>
                  {pauseMessage}
                </p>
                {assistanceMode === 'tutorial' ? (
                  <div className="flex items-center justify-center gap-3">
                    <span className="text-[12px] text-white/30 animate-pulse">等待操作中...</span>
                    <button
                      onClick={handleResume}
                      className="btn-glass squircle px-4 py-2 text-[11px] font-medium transition-all duration-200 hover:scale-105"
                      style={{ color: 'rgba(255,255,255,0.4)', cursor: 'pointer' }}
                    >
                      跳过
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={handleResume}
                    className="btn-glass-accent squircle px-6 py-2.5 text-sm font-medium transition-all duration-200 hover:scale-105"
                    style={{
                      color: 'white',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ position: 'relative', zIndex: 3 }}>Continue</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
