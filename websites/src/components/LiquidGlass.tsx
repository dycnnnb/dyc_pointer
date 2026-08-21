import { ReactNode } from 'react';

interface LiquidGlassProps {
  children: ReactNode;
  radius?: number;
  className?: string;
  // frost: 0-1，磨砂程度
  frost?: number;
  // 是否启用折射边缘高光
  refract?: boolean;
}

// 来源: https://inspira-ui.com/docs/en/components/visualization/liquid-glass
// 转换自 Vue → React TSX
// 性能优化：原版用 SVG feDisplacementMap（GPU 开销大），这里用纯 CSS 模拟 Apple 风格液态玻璃：
// - 多层 inset shadow 模拟边缘折射高光
// - 渐变叠加模拟色散
// - 背景半透明 + saturate 模拟磨砂
export default function LiquidGlass({
  children,
  radius = 16,
  className = '',
  frost = 0.5,
  refract = true,
}: LiquidGlassProps) {
  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{
        borderRadius: `${radius}px`,
        background: `rgba(255, 255, 255, ${0.55 * (1 - frost * 0.5)})`,
        backdropFilter: `blur(${8 + frost * 12}px) saturate(${150 + frost * 50}%)`,
        WebkitBackdropFilter: `blur(${8 + frost * 12}px) saturate(${150 + frost * 50}%)`,
        // Apple 风格多层阴影：外阴影 + 双重内阴影模拟边缘折射
        boxShadow: refract
          ? `
            inset 0 1px 1px rgba(255, 255, 255, 0.6),
            inset 0 -1px 1px rgba(255, 255, 255, 0.3),
            inset 1px 0 1px rgba(255, 255, 255, 0.4),
            inset -1px 0 1px rgba(255, 255, 255, 0.4),
            0 4px 16px rgba(0, 0, 0, 0.06),
            0 8px 32px rgba(0, 0, 0, 0.04)
          `
          : `0 4px 16px rgba(0, 0, 0, 0.06)`,
        // 边框：渐变高光模拟玻璃边缘
        border: '1px solid rgba(255, 255, 255, 0.5)',
      }}
    >
      {/* 顶部高光：模拟玻璃反射 */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          borderRadius: `${radius}px`,
          background:
            'linear-gradient(135deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0) 40%, rgba(255,255,255,0) 60%, rgba(255,255,255,0.15) 100%)',
        }}
      />
      {/* 内容层 */}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
