import { ReactNode } from 'react';

interface MarqueeProps {
  children: ReactNode;
  reverse?: boolean;
  pauseOnHover?: boolean;
  repeat?: number;
  duration?: string;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/miscellaneous/marquee
// 转换自 Vue → React TSX
export default function Marquee({
  children,
  reverse = false,
  pauseOnHover = false,
  repeat = 4,
  duration = '40s',
  className = '',
}: MarqueeProps) {
  return (
    <div
      className={`group flex overflow-hidden p-2 [--gap:1rem] ${className}`}
      style={{ gap: 'var(--gap)' }}
    >
      {Array.from({ length: repeat }).map((_, i) => (
        <div
          key={i}
          className="flex shrink-0 justify-around"
          style={{
            gap: 'var(--gap)',
            animation: `marquee ${duration} linear infinite`,
            animationDirection: reverse ? 'reverse' : 'normal',
            animationPlayState: 'running',
          }}
        >
          {children}
        </div>
      ))}
      {pauseOnHover && (
        <style>{`.group:hover > div { animation-play-state: paused !important; }`}</style>
      )}
      <style>{`
        @keyframes marquee {
          from { transform: translateX(0); }
          to { transform: translateX(calc(-100% - var(--gap))); }
        }
      `}</style>
    </div>
  );
}
