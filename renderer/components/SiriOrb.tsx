/**
 * SiriOrb v4 — 液态玻璃风 (Vision Pro 材质)
 *
 * 设计原则：
 * - 北极熊完整展示，是视觉中心
 * - 液态玻璃容器：模糊 + 折射 + 虹彩边缘
 * - 状态变化通过虹彩光环颜色/速度表达
 * - 类似 Apple Vision Pro 的材质语言
 */
import { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

type OrbState = 'idle' | 'listening' | 'thinking' | 'responding' | 'done';

type Props = {
  state: OrbState;
  onClick?: () => void;
  /** 覆盖默认尺寸 */
  size?: number;
};

// 状态 → 虹彩颜色映射（模拟棱镜折射）
const PRISM_COLORS: Record<OrbState, {
  ring: string;
  ringSecondary: string;
  glow: string;
  shimmer: string;
}> = {
  idle: {
    ring: 'rgba(255,255,255,0.25)',
    ringSecondary: 'rgba(255,255,255,0.1)',
    glow: '0 0 30px rgba(255,255,255,0.08), 0 0 60px rgba(255,255,255,0.04)',
    shimmer: 'rgba(255,255,255,0.06)',
  },
  listening: {
    ring: 'rgba(255,255,255,0.4)',
    ringSecondary: 'rgba(255,255,255,0.15)',
    glow: '0 0 35px rgba(255,255,255,0.15), 0 0 70px rgba(255,255,255,0.06)',
    shimmer: 'rgba(255,255,255,0.08)',
  },
  thinking: {
    ring: 'rgba(255,255,255,0.5)',
    ringSecondary: 'rgba(255,255,255,0.2)',
    glow: '0 0 45px rgba(255,255,255,0.2), 0 0 90px rgba(255,255,255,0.08)',
    shimmer: 'rgba(255,255,255,0.1)',
  },
  responding: {
    ring: 'rgba(255,255,255,0.45)',
    ringSecondary: 'rgba(255,255,255,0.18)',
    glow: '0 0 40px rgba(255,255,255,0.18), 0 0 80px rgba(255,255,255,0.06)',
    shimmer: 'rgba(255,255,255,0.08)',
  },
  done: {
    ring: 'rgba(255,255,255,0.25)',
    ringSecondary: 'rgba(255,255,255,0.1)',
    glow: '0 0 30px rgba(255,255,255,0.08), 0 0 60px rgba(255,255,255,0.04)',
    shimmer: 'rgba(255,255,255,0.06)',
  },
};

// 状态 → 球体大小
const ORB_SIZE: Record<OrbState, number> = {
  idle: 80,
  listening: 92,
  thinking: 88,
  responding: 84,
  done: 80,
};

export function SiriOrb({ state, onClick, size: sizeProp }: Props) {
  const [logoLoaded, setLogoLoaded] = useState(false);
  const [mousePos, setMousePos] = useState({ x: 0.5, y: 0.5 });
  const lastMouseUpdate = useRef(0);
  const colors = PRISM_COLORS[state];
  const size = sizeProp ?? ORB_SIZE[state];
  const ringSize = size + 20;

  return (
    <motion.div
      className="relative cursor-pointer"
      style={{ width: size * 2.4, height: size * 2.4 }}
      onClick={onClick}
      initial={{ y: 50, opacity: 0, scale: 0.7 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 50, opacity: 0, scale: 0.7 }}
      transition={{ type: 'spring', damping: 22, stiffness: 280 }}
    >
      {/* ── 第 0 层：柔和扩散光晕（增强边缘光晕，blur 模糊） ── */}
      <motion.div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
        animate={{
          width: size * 2.8,
          height: size * 2.8,
        }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
        style={{
          background: `radial-gradient(circle, ${colors.ringSecondary} 0%, transparent 70%)`,
          filter: 'blur(20px)',
          opacity: 0.5,
        }}
      />

      {/* ── 第 1 层：最外层柔光 ── */}
      <motion.div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
        animate={{
          width: size * 2.4,
          height: size * 2.4,
          boxShadow: colors.glow,
        }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
        style={{
          background: `radial-gradient(circle, ${colors.ringSecondary} 0%, transparent 65%)`,
        }}
      />

      {/* ── 第 2 层：虹彩旋转光环 (thinking/responding) ── */}
      <AnimatePresence>
        {(state === 'thinking' || state === 'responding') && (
          <motion.div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1, rotate: 360 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={{
              opacity: { duration: 0.4 },
              scale: { duration: 0.4 },
              rotate: {
                duration: state === 'thinking' ? 3 : 5,
                repeat: Infinity,
                ease: 'linear',
              },
            }}
            style={{
              width: ringSize,
              height: ringSize,
              background: `conic-gradient(from 0deg, ${colors.ring}, ${colors.ringSecondary}, rgba(255,255,255,0.15), ${colors.ring})`,
              WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 4px))',
              mask: 'radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 4px))',
            }}
          />
        )}
      </AnimatePresence>

      {/* ── 第 2.5 层：脉动环 (listening) ── */}
      <AnimatePresence>
        {state === 'listening' && (
          <>
            <motion.div
              key="pulse1"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ border: `2px solid ${colors.ring}` }}
              initial={{ width: size, height: size, opacity: 0.7 }}
              animate={{ width: size * 2.2, height: size * 2.2, opacity: 0 }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            />
            <motion.div
              key="pulse2"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ border: `1.5px solid ${colors.ringSecondary}` }}
              initial={{ width: size, height: size, opacity: 0.5 }}
              animate={{ width: size * 2.8, height: size * 2.8, opacity: 0 }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut', delay: 0.6 }}
            />
          </>
        )}
      </AnimatePresence>

      {/* ── 第 3 层：液态玻璃容器 + 北极熊 ── */}
      <motion.div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full overflow-hidden"
        onMouseMove={(e) => {
          // 节流：16ms 内只更新一次（约 60fps）
          const now = Date.now();
          if (now - lastMouseUpdate.current < 16) return;
          lastMouseUpdate.current = now;
          const rect = e.currentTarget.getBoundingClientRect();
          setMousePos({
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          });
        }}
        onMouseLeave={() => setMousePos({ x: 0.5, y: 0.5 })}
        animate={{
          width: size,
          height: size,
          boxShadow: `
            ${colors.glow},
            0 8px 32px rgba(0,0,0,0.25),
            inset 0 1px 0 rgba(255,255,255,0.2),
            inset 0 -1px 0 rgba(0,0,0,0.08)
          `,
        }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        style={{
          background: 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.04) 100%)',
          border: '1.5px solid rgba(255,255,255,0.22)',
          backdropFilter: 'blur(24px) saturate(220%)',
          boxShadow: `
            ${colors.glow},
            0 8px 32px rgba(0,0,0,0.3),
            inset 0 2px 0 rgba(255,255,255,0.2),
            inset 0 -2px 0 rgba(0,0,0,0.1)
          `,
        }}
      >
        {/* 北极熊 logo — 完整展示 */}
        <img
          src="/mimi.jpg"
          alt="mimi"
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            objectFit: 'cover',
            objectPosition: 'center center',
            display: 'block',
            opacity: logoLoaded ? 1 : 0,
            transition: 'opacity 0.4s ease',
          }}
          onLoad={() => setLogoLoaded(true)}
        />

        {/* ── 液态玻璃折射层（Apple Vision Pro 风格） ── */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: `
              linear-gradient(
                165deg,
                rgba(255,255,255,0.45) 0%,
                rgba(255,255,255,0.15) 20%,
                transparent 45%,
                rgba(0,0,0,0.08) 75%,
                rgba(0,0,0,0.15) 100%
              )
            `,
          }}
        />

        {/* 虹彩边缘 — 棱镜色散效果（第一层，增强色差强度） */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: `
              conic-gradient(
                from 180deg,
                rgba(255,80,80,0.22),
                rgba(255,160,60,0.22),
                rgba(255,230,80,0.22),
                rgba(100,255,120,0.22),
                rgba(80,220,255,0.22),
                rgba(100,120,255,0.22),
                rgba(180,100,255,0.22),
                rgba(255,80,80,0.22)
              )
            `,
            mask: 'radial-gradient(farthest-side, transparent 50%, #000 82%)',
            WebkitMask: 'radial-gradient(farthest-side, transparent 50%, #000 82%)',
          }}
        />

        {/* 虹彩边缘 — 棱镜色散效果（第二层，更窄 mask 范围，双层色散） */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: `
              conic-gradient(
                from 0deg,
                rgba(255,80,80,0.18),
                rgba(255,160,60,0.18),
                rgba(255,230,80,0.18),
                rgba(100,255,120,0.18),
                rgba(80,220,255,0.18),
                rgba(100,120,255,0.18),
                rgba(180,100,255,0.18),
                rgba(255,80,80,0.18)
              )
            `,
            mask: 'radial-gradient(farthest-side, transparent 70%, #000 95%)',
            WebkitMask: 'radial-gradient(farthest-side, transparent 70%, #000 95%)',
          }}
        />

        {/* 内发光 — 玻璃深度感 */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 40px rgba(255,255,255,0.15), inset 0 -15px 30px rgba(0,0,0,0.15), inset 0 2px 0 rgba(255,255,255,0.2)',
          }}
        />

        {/* 深度内阴影 — 增强玻璃深度感 */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 60px rgba(0,0,0,0.12), inset 0 -20px 40px rgba(0,0,0,0.1)',
          }}
        />

        {/* 顶部高光 — 增强立体感（顶部 30% 区域更亮） */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: 'linear-gradient(180deg, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0.1) 25%, transparent 30%)',
          }}
        />

        {/* 底部微阴影 — 增加立体感 */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: 'linear-gradient(0deg, rgba(0,0,0,0.08) 0%, transparent 30%)',
          }}
        />

        {/* GlassGlow — 鼠标跟随触摸光晕（screen 混合模式） */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: `radial-gradient(circle at ${mousePos.x * 100}% ${mousePos.y * 100}%, ${colors.shimmer} 0%, transparent 40%)`,
            mixBlendMode: 'screen',
          }}
        />
      </motion.div>

      {/* ── 第 4 层：idle 呼吸光晕（增强，使用 glass-edge-glow 动画） ── */}
      <AnimatePresence>
        {state === 'idle' && (
          <>
            <motion.div
              key="idle-breath"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none glass-edge-glow"
              initial={{ opacity: 0 }}
              animate={{ opacity: [0.3, 0.6, 0.3] }}
              exit={{ opacity: 0 }}
              transition={{
                opacity: { duration: 3, repeat: Infinity, ease: 'easeInOut' },
              }}
              style={{
                width: size + 12,
                height: size + 12,
                border: '1.5px solid rgba(255,255,255,0.08)',
                boxShadow: '0 0 15px rgba(120,160,255,0.08)',
              }}
            />
            {/* idle 缓慢旋转的微弱虹彩环（微妙色彩变化） */}
            <motion.div
              key="idle-iris"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.4, rotate: 360 }}
              exit={{ opacity: 0 }}
              transition={{
                opacity: { duration: 0.6 },
                rotate: { duration: 20, repeat: Infinity, ease: 'linear' },
              }}
              style={{
                width: ringSize,
                height: ringSize,
                background: `conic-gradient(from 0deg, ${colors.ring}, ${colors.ringSecondary}, rgba(255,255,255,0.1), ${colors.ring})`,
                WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
              }}
            />
          </>
        )}
      </AnimatePresence>

      {/* ── 第 5 层：声波条 (responding) ── */}
      <AnimatePresence>
        {state === 'responding' && (
          <motion.div
            className="absolute left-1/2 -translate-x-1/2 flex items-end gap-[3px]"
            style={{ bottom: -22 }}
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
          >
            {Array.from({ length: 11 }).map((_, i) => (
              <motion.div
                key={i}
                className="w-[2.5px] rounded-full"
                style={{
                  background: 'linear-gradient(to top, rgba(34,211,238,0.4), rgba(52,211,153,0.6))',
                }}
                animate={{
                  height: [3, 8 + Math.random() * 10, 3],
                }}
                transition={{
                  duration: 0.5 + Math.random() * 0.5,
                  repeat: Infinity,
                  delay: i * 0.05,
                  ease: 'easeInOut',
                }}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
