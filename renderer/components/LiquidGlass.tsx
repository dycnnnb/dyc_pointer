/**
 * LiquidGlass — 液态玻璃 React 组件系统 v3
 *
 * v3 核心改进：使用动态折射引擎 (LiquidGlassEngine)
 * 根据元素实际尺寸生成物理真实的位移图和高光图
 *
 * 对应关系：
 * GLSL refract()           → feDisplacementMap + 动态位移图
 * GLSL chromaticAberration  → CSS conic-gradient 色差边缘
 * GLSL calculateLighting()  → 动态 specular map + CSS gradient
 * GLSL getHeight(sd)        → inset box-shadow + 折射曲线
 * GLSL SDF squircle         → border-radius
 */
import React, { useCallback, useState } from 'react';
import { useMotionValue } from 'framer-motion';
import { useLiquidGlassFilter } from './LiquidGlassSVG';

// ═══════════════════════════════════════════════════
// GlassContainer — 液态玻璃容器（动态真折射）
// ═══════════════════════════════════════════════════

type GlassVariant = 'default' | 'thick' | 'thin' | 'strong';

type GlassContainerProps = {
  children: React.ReactNode;
  variant?: GlassVariant;
  /** 圆角半径 (px) */
  borderRadius?: number;
  /** 自定义 CSS 变量覆盖 */
  style?: React.CSSProperties;
  className?: string;
  /** 是否启用 GlassGlow 鼠标跟随光晕 */
  glow?: boolean;
  /** 是否启用 LiquidStretch 果冻拉伸 */
  stretch?: boolean;
  /** 点击回调 */
  onClick?: () => void;
};

const VARIANT_CLASS: Record<GlassVariant, string> = {
  default: '',
  thick: 'liquid-glass-thick',
  thin: 'liquid-glass-thin',
  strong: 'liquid-glass-strong',
};

export function GlassContainer({
  children,
  variant = 'default',
  borderRadius,
  style,
  className = '',
  glow = false,
  stretch = false,
  onClick,
}: GlassContainerProps) {
  // 动态折射 filter — 根据元素尺寸生成物理位移图
  const [filterRef, filterId] = useLiquidGlassFilter(variant);
  const glowX = useMotionValue(50);
  const glowY = useMotionValue(50);

  // GlassGlow: 跟踪鼠标位置
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!filterRef.current || !glow) return;
    const rect = filterRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    glowX.set(x);
    glowY.set(y);
  }, [glow, glowX, glowY, filterRef]);

  const variantClass = VARIANT_CLASS[variant];
  const hasDynamicFilter = filterId !== 'lg-fallback';

  return (
    <div
      ref={filterRef}
      className={`liquid-glass ${variantClass} ${glow ? 'glass-glow' : ''} ${stretch ? 'liquid-stretch' : ''} ${className}`}
      style={{
        ...(borderRadius ? { borderRadius } : {}),
        // 动态折射 filter：直接在主元素上设置 backdrop-filter
        ...(hasDynamicFilter ? {
          backdropFilter: `url(#${filterId}) blur(8px) saturate(180%)`,
          WebkitBackdropFilter: `url(#${filterId}) blur(8px) saturate(180%)`,
        } : {}),
        ...(glow ? {
          '--glow-x': `${glowX.get()}%`,
          '--glow-y': `${glowY.get()}%`,
        } as React.CSSProperties : {}),
        ...style,
      }}
      onMouseMove={handleMouseMove}
      onClick={onClick}
    >
      {/* 内容层 — z-index 高于 ::before */}
      <div style={{ position: 'relative', zIndex: 2 }}>
        {children}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassLogo — 液态玻璃 Logo 容器
// ═══════════════════════════════════════════════════

type GlassLogoProps = {
  src: string;
  alt?: string;
  size?: number;
  /** 状态颜色光晕 */
  glowColor?: string;
  /** 是否显示色差边缘 */
  chromatic?: boolean;
  style?: React.CSSProperties;
  className?: string;
};

export function GlassLogo({
  src,
  alt = 'logo',
  size = 32,
  glowColor,
  chromatic = true,
  style,
  className = '',
}: GlassLogoProps) {
  const [loaded, setLoaded] = useState(false);

  return (
    <div
      className={`logo-glass ${chromatic ? '' : 'logo-glass-no-chromatic'} ${className}`}
      style={{
        width: size,
        height: size,
        ...(glowColor ? {
          boxShadow: `0 0 16px ${glowColor}25, 0 2px 8px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.25), inset 0 -1px 0 rgba(0,0,0,0.08)`,
          borderColor: `${glowColor}40`,
        } : {}),
        ...style,
      }}
    >
      <img
        src={src}
        alt={alt}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
          opacity: loaded ? 1 : 0,
          transition: 'opacity 0.4s ease',
          position: 'relative',
          zIndex: 1,
        }}
        onLoad={() => setLoaded(true)}
      />
      {/* 状态光晕 */}
      {glowColor && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            pointerEvents: 'none',
            zIndex: 4,
            background: `radial-gradient(circle, ${glowColor}15 0%, transparent 70%)`,
          }}
        />
      )}
    </div>
  );
}
