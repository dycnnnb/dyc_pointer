import { ReactNode } from 'react';

interface AuroraBackgroundProps {
  children?: ReactNode;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/backgrounds/aurora-background
// 转换自 Vue → React TSX
// 性能优化：blur 10px→4px，opacity 50%→35%，移除 will-change-transform（持续动画 + will-change 会一直占 GPU）
export default function AuroraBackground({ children, className = '' }: AuroraBackgroundProps) {
  return (
    <div className={`relative flex min-h-screen flex-col items-center justify-center bg-[#f5f5f7] text-slate-950 overflow-hidden ${className}`}>
      <div className="absolute inset-0 overflow-hidden">
        <div
          className="pointer-events-none absolute -inset-[10px] opacity-35 blur-[4px]"
          style={{
            backgroundImage: `
              repeating-linear-gradient(100deg, #fff 0%, #fff 7%, transparent 10%, transparent 12%, #fff 16%),
              repeating-linear-gradient(100deg, #3b82f6 10%, #a5b4fc 15%, #93c5fd 20%, #ddd6fe 25%, #60a5fa 30%)
            `,
            backgroundSize: '300% 200%',
            backgroundPosition: '50% 50%, 50% 50%',
            maskImage: 'radial-gradient(ellipse at 100% 0%, black 10%, transparent 70%)',
            WebkitMaskImage: 'radial-gradient(ellipse at 100% 0%, black 10%, transparent 70%)',
            animation: 'aurora 60s linear infinite',
          }}
        />
      </div>
      <div className="relative z-10 w-full">{children}</div>
      <style>{`
        @keyframes aurora {
          0% { background-position: 50% 50%, 50% 50%; }
          50% { background-position: 350% 50%, 350% 50%; }
          100% { background-position: 50% 50%, 50% 50%; }
        }
      `}</style>
    </div>
  );
}
