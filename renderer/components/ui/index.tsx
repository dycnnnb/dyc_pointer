/**
 * UI 组件库 — 液态玻璃设计系统
 *
 * 基于 Apple Vision Pro 材质语言：
 * - 深色背景 + 半透明玻璃层
 * - backdrop-filter 模糊 + 饱和度增强
 * - 虹彩边缘光效
 * - Superellipse (squircle) 圆角
 */
import React from 'react';
import { motion } from 'framer-motion';

// ═══════════════════════════════════════════════════
// 设计令牌 (Design Tokens)
// ═══════════════════════════════════════════════════

export const tokens = {
  // 颜色
  bg: {
    primary: 'linear-gradient(180deg, #0e0e12 0%, #0a0a0e 50%, #0e0e12 100%)',
    glass: 'rgba(255,255,255,0.03)',
    glassHover: 'rgba(255,255,255,0.06)',
    glassActive: 'rgba(255,255,255,0.1)',
    accent: 'rgba(255,255,255,0.15)',
    danger: 'rgba(255,255,255,0.08)',
  },
  text: {
    primary: 'rgba(255,255,255,0.9)',
    secondary: 'rgba(255,255,255,0.6)',
    tertiary: 'rgba(255,255,255,0.4)',
    muted: 'rgba(255,255,255,0.2)',
  },
  border: {
    subtle: '1px solid rgba(255,255,255,0.06)',
    default: '1px solid rgba(255,255,255,0.1)',
    strong: '1px solid rgba(255,255,255,0.2)',
    accent: '1px solid rgba(96,165,250,0.3)',
  },
  // 间距
  space: {
    xs: '4px',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '24px',
    '2xl': '32px',
  },
  // 圆角
  radius: {
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '20px',
    '2xl': '24px',
    full: '9999px',
  },
  // 字体
  fontSize: {
    xs: '10px',
    sm: '11px',
    md: '12px',
    base: '13px',
    lg: '14px',
    xl: '16px',
    '2xl': '18px',
    '3xl': '20px',
  },
  // 动画
  transition: {
    fast: '150ms ease-out',
    normal: '200ms ease-out',
    slow: '300ms ease-out',
  },
} as const;

// ═══════════════════════════════════════════════════
// GlassCard — 液态玻璃卡片
// ═══════════════════════════════════════════════════

type GlassCardProps = {
  children: React.ReactNode;
  variant?: 'default' | 'thick' | 'thin' | 'strong';
  padding?: string;
  className?: string;
  style?: React.CSSProperties;
  hover?: boolean;
  onClick?: () => void;
};

export function GlassCard({
  children,
  variant = 'default',
  padding = tokens.space.lg,
  className = '',
  style,
  hover = false,
  onClick,
}: GlassCardProps) {
  const variantClass = {
    default: 'liquid-glass',
    thick: 'liquid-glass-thick',
    thin: 'liquid-glass-thin',
    strong: 'liquid-glass-strong',
  }[variant];

  return (
    <div
      className={`${variantClass} squircle-lg ${hover ? 'hover:bg-white/5 transition-colors cursor-pointer' : ''} ${className}`}
      style={{
        padding,
        ...style,
      }}
      onClick={onClick}
    >
      <div style={{ position: 'relative', zIndex: 2 }}>
        {children}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassButton — 液态玻璃按钮
// ═══════════════════════════════════════════════════

type GlassButtonProps = {
  children: React.ReactNode;
  variant?: 'default' | 'accent' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  onClick?: () => void;
};

export function GlassButton({
  children,
  variant = 'default',
  size = 'md',
  icon,
  loading = false,
  disabled = false,
  className = '',
  onClick,
}: GlassButtonProps) {
  const sizeClass = {
    sm: 'px-3 py-1.5 text-[11px]',
    md: 'px-4 py-2 text-[12px]',
    lg: 'px-6 py-3 text-[14px]',
  }[size];

  const variantStyle: React.CSSProperties = {
    default: {
      background: 'rgba(255,255,255,0.06)',
      border: '1px solid rgba(255,255,255,0.15)',
      color: 'rgba(255,255,255,0.8)',
    },
    accent: {
      background: 'linear-gradient(135deg, rgba(96,165,250,0.3), rgba(139,92,246,0.3))',
      border: '1px solid rgba(96,165,250,0.4)',
      color: 'white',
    },
    danger: {
      background: 'rgba(239,68,68,0.08)',
      border: '1px solid rgba(239,68,68,0.2)',
      color: 'rgba(239,68,68,0.8)',
    },
    ghost: {
      background: 'transparent',
      border: '1px solid transparent',
      color: 'rgba(255,255,255,0.5)',
    },
  }[variant];

  return (
    <motion.button
      className={`squircle font-medium transition-all duration-150 ease-out flex items-center justify-center gap-2 ${sizeClass} ${disabled ? 'opacity-30 cursor-not-allowed' : 'hover:scale-[1.02] active:scale-[0.98]'} ${className}`}
      style={variantStyle}
      whileHover={disabled ? {} : { scale: 1.02 }}
      whileTap={disabled ? {} : { scale: 0.98 }}
      disabled={disabled || loading}
      onClick={onClick}
    >
      {loading ? (
        <span className="animate-spin">⟳</span>
      ) : icon ? (
        <span className="flex-shrink-0">{icon}</span>
      ) : null}
      <span style={{ position: 'relative', zIndex: 3 }}>{children}</span>
    </motion.button>
  );
}

// ═══════════════════════════════════════════════════
// GlassInput — 液态玻璃输入框
// ═══════════════════════════════════════════════════

type GlassInputProps = {
  value: string;
  onChange?: (value: string) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  placeholder?: string;
  type?: 'text' | 'password' | 'email';
  disabled?: boolean;
  className?: string;
};

export function GlassInput({
  value,
  onChange,
  onKeyDown,
  placeholder,
  type = 'text',
  disabled = false,
  className = '',
}: GlassInputProps) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange?.(e.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      disabled={disabled}
      className={`squircle w-full px-4 py-3 text-[13px] text-white placeholder-white/20 outline-none transition-colors ${disabled ? 'opacity-30' : 'focus:border-white/20'} ${className}`}
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)',
        userSelect: 'text',
        cursor: 'text',
      }}
    />
  );
}

// ═══════════════════════════════════════════════════
// GlassTextarea — 液态玻璃文本域
// ═══════════════════════════════════════════════════

type GlassTextareaProps = {
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
};

export function GlassTextarea({
  value,
  onChange,
  placeholder,
  rows = 4,
  className = '',
}: GlassTextareaProps) {
  return (
    <textarea
      value={value}
      onChange={e => onChange?.(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      className={`squircle w-full px-4 py-3 text-[13px] text-white placeholder-white/20 outline-none resize-y min-h-[120px] ${className}`}
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.08)',
        userSelect: 'text',
        cursor: 'text',
      }}
    />
  );
}

// ═══════════════════════════════════════════════════
// GlassToggle — 液态玻璃开关
// ═══════════════════════════════════════════════════

type GlassToggleProps = {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  description?: string;
};

export function GlassToggle({
  checked,
  onChange,
  label,
  description,
}: GlassToggleProps) {
  return (
    <div className="flex items-center justify-between">
      {(label || description) && (
        <div>
          {label && <label className="block text-[12px] text-white/60 font-medium">{label}</label>}
          {description && <p className="text-[11px] text-white/25 mt-0.5">{description}</p>}
        </div>
      )}
      <button
        onClick={() => onChange?.(!checked)}
        className="relative w-11 h-6 rounded-full transition-colors duration-200"
        style={{
          background: checked ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.08)',
          border: checked ? '1px solid rgba(255,255,255,0.5)' : '1px solid rgba(255,255,255,0.1)',
        }}
      >
        <div
          className="absolute top-0.5 w-4.5 h-4.5 rounded-full transition-all duration-200"
          style={{
            left: checked ? '22px' : '2px',
            width: 18,
            height: 18,
            background: checked ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.3)',
            boxShadow: checked ? '0 0 8px rgba(255,255,255,0.4)' : 'none',
          }}
        />
      </button>
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassSection — 液态玻璃分组
// ═══════════════════════════════════════════════════

type GlassSectionProps = {
  title: string;
  color?: string;
  children: React.ReactNode;
  className?: string;
};

export function GlassSection({
  title,
  color = 'rgba(255,255,255,0.6)',
  children,
  className = '',
}: GlassSectionProps) {
  return (
    <div className={`mb-6 ${className}`}>
      <h3
        className="text-[11px] font-semibold tracking-widest uppercase mb-3"
        style={{ color }}
      >
        {title}
      </h3>
      <GlassCard className="flex flex-col gap-4">
        <div style={{ position: 'relative', zIndex: 2 }}>
          {children}
        </div>
      </GlassCard>
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassField — 表单字段
// ═══════════════════════════════════════════════════

type GlassFieldProps = {
  label: string;
  children: React.ReactNode;
};

export function GlassField({ label, children }: GlassFieldProps) {
  return (
    <div>
      <label className="block text-[12px] text-white/40 font-medium mb-2">
        {label}
      </label>
      {children}
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassTag — 液态玻璃标签
// ═══════════════════════════════════════════════════

type GlassTagProps = {
  children: React.ReactNode;
  color?: string;
  selected?: boolean;
  onClick?: () => void;
};

export function GlassTag({
  children,
  color = 'rgba(255,255,255,0.6)',
  selected = false,
  onClick,
}: GlassTagProps) {
  return (
    <button
      onClick={onClick}
      className="squircle-sm px-2.5 py-1 text-[10px] font-medium rounded-md transition-colors"
      style={{
        background: selected ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.04)',
        border: selected ? '1px solid rgba(255,255,255,0.3)' : '1px solid rgba(255,255,255,0.06)',
        color: selected ? '#ffffff' : color,
      }}
    >
      {children}
    </button>
  );
}

// ═══════════════════════════════════════════════════
// GlassAvatar — 液态玻璃头像
// ═══════════════════════════════════════════════════

type GlassAvatarProps = {
  src?: string;
  alt?: string;
  size?: number;
  glowColor?: string;
};

export function GlassAvatar({
  src,
  alt = 'avatar',
  size = 36,
  glowColor = 'rgba(255,255,255,0.6)',
}: GlassAvatarProps) {
  return (
    <div
      className="rounded-full overflow-hidden flex-shrink-0"
      style={{
        width: size,
        height: size,
        boxShadow: `0 0 ${size / 3}px ${glowColor}40, 0 2px 8px rgba(0,0,0,0.3)`,
        border: '1px solid rgba(255,255,255,0.2)',
      }}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{ background: 'rgba(255,255,255,0.1)' }}
        >
          <span style={{ fontSize: size / 2 }}>👤</span>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassHeader — 页面头部
// ═══════════════════════════════════════════════════

type GlassHeaderProps = {
  title: string;
  subtitle?: string;
  avatar?: string;
  actions?: React.ReactNode;
  className?: string;
};

export function GlassHeader({
  title,
  subtitle,
  avatar,
  actions,
  className = '',
}: GlassHeaderProps) {
  return (
    <div className={`flex items-center gap-4 mb-8 ${className}`}>
      <GlassAvatar src={avatar} size={48} />
      <div className="flex-1 min-w-0">
        <h1 className="slogan-glass text-xl font-bold">{title}</h1>
        {subtitle && (
          <p className="text-[12px] text-white/30 mt-0.5">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════
// GlassDivider — 液态玻璃分割线
// ═══════════════════════════════════════════════════

export function GlassDivider({ className = '' }: { className?: string }) {
  return (
    <div
      className={`h-px my-8 ${className}`}
      style={{
        background: 'linear-gradient(to right, transparent, rgba(255,255,255,0.1), rgba(255,255,255,0.1), transparent)',
      }}
    />
  );
}

// ═══════════════════════════════════════════════════
// GlassEmptyState — 空状态
// ═══════════════════════════════════════════════════

type GlassEmptyStateProps = {
  icon: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
};

export function GlassEmptyState({
  icon,
  title,
  description,
  action,
}: GlassEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4">
      <span style={{ fontSize: '48px', opacity: 0.3 }}>{icon}</span>
      <div className="text-center">
        <div className="text-[14px] text-white/30">{title}</div>
        {description && (
          <div className="text-[11px] text-white/15 mt-1">{description}</div>
        )}
      </div>
      {action}
    </div>
  );
}
