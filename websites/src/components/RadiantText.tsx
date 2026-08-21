import { ReactNode } from 'react';

interface RadiantTextProps {
  children: ReactNode;
  duration?: number;
  radiantWidth?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/text-animations/radiant-text
// 转换自 Vue → React TSX
export default function RadiantText({
  children,
  duration = 6,
  radiantWidth = 100,
  className = '',
}: RadiantTextProps) {
  return (
    <>
      <span
        className={`radiant-animation bg-clip-text text-transparent ${className}`}
        style={{
          backgroundImage:
            'linear-gradient(to right, transparent, rgba(120,120,140,0.9) 50%, transparent)',
          backgroundSize: `${radiantWidth}px 100%`,
          backgroundRepeat: 'no-repeat',
          backgroundPosition: '0 0',
          // @ts-ignore 自定义属性
          '--radiant-anim-duration': `${duration}s`,
          '--radiant-width': `${radiantWidth}px`,
        }}
      >
        {children}
      </span>
      <style>{`
        @keyframes radiant {
          0%, 90%, 100% { background-position: calc(-100% - var(--radiant-width)) 0; }
          30%, 60% { background-position: calc(100% + var(--radiant-width)) 0; }
        }
        .radiant-animation {
          animation: radiant var(--radiant-anim-duration) infinite;
        }
      `}</style>
    </>
  );
}
