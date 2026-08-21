import { ReactNode, useRef, useState, useEffect } from 'react';

interface CardSpotlightProps {
  children: ReactNode;
  className?: string;
  gradientSize?: number;
  gradientColor?: string;
  gradientOpacity?: number;
}

// 来源: https://inspira-ui.com/docs/en/components/cards/card-spotlight
// 转换自 Vue → React TSX
// 性能优化：mousemove 用 requestAnimationFrame 节流，避免每次鼠标移动都同步写 DOM
export default function CardSpotlight({
  children,
  className = '',
  gradientSize = 200,
  gradientColor = '#262626',
  gradientOpacity = 0.08,
}: CardSpotlightProps) {
  const mouseX = useRef(-gradientSize * 10);
  const mouseY = useRef(-gradientSize * 10);
  const overlayRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [hovered, setHovered] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.current = e.clientX - rect.left;
    mouseY.current = e.clientY - rect.top;
    // RAF 节流：一帧最多写一次 DOM
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (overlayRef.current) {
          overlayRef.current.style.background = `radial-gradient(circle at ${mouseX.current}px ${mouseY.current}px, ${gradientColor} 0%, rgba(0,0,0,0) 70%)`;
        }
      });
    }
  };

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border border-gray-200/50 bg-white/60 ${className}`}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative z-10">{children}</div>
      <div
        ref={overlayRef}
        className="pointer-events-none absolute inset-0 rounded-xl transition-opacity duration-300"
        style={{
          opacity: hovered ? gradientOpacity : 0,
          background: `radial-gradient(circle at ${mouseX.current}px ${mouseY.current}px, ${gradientColor} 0%, rgba(0,0,0,0) 70%)`,
        }}
      />
    </div>
  );
}
