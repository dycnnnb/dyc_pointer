import { useEffect, useRef, useState, ReactNode } from 'react';

interface BlurRevealProps {
  // 接受单个子元素或数组：运行时已分别处理两种情况，类型不应强制要求数组
  children: ReactNode;
  duration?: number;
  delay?: number;
  blur?: string;
  yOffset?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/text-animations/blur-reveal
// 转换自 Vue → React TSX
// 性能优化：blur 20px→8px，duration 1s→0.5s，默认 delay 0.3→0.1（filter:blur 在 transition 中非常耗 GPU，缩短时长可大幅降低卡顿）
export default function BlurReveal({
  children,
  duration = 0.5,
  delay = 0.1,
  blur = '8px',
  yOffset = 16,
  className = '',
}: BlurRevealProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className={className}>
      {Array.isArray(children) ? children.map((child, index) => (
        <div
          key={index}
          style={{
            opacity: visible ? 1 : 0,
            filter: visible ? 'blur(0px)' : `blur(${blur})`,
            transform: visible ? 'translateY(0)' : `translateY(${yOffset}px)`,
            transition: `opacity ${duration}s ease-out ${delay * index}s, filter ${duration}s ease-out ${delay * index}s, transform ${duration}s ease-out ${delay * index}s`,
          }}
        >
          {child}
        </div>
      )) : (
        <div
          style={{
            opacity: visible ? 1 : 0,
            filter: visible ? 'blur(0px)' : `blur(${blur})`,
            transform: visible ? 'translateY(0)' : `translateY(${yOffset}px)`,
            // 修复：单子元素分支此前完全忽略 delay，导致所有段落同时弹出（“突然出现”）
            // delay 在此处作为绝对延迟，使独立包裹的区域能按预期级联入场
            transition: `opacity ${duration}s ease-out ${delay}s, filter ${duration}s ease-out ${delay}s, transform ${duration}s ease-out ${delay}s`,
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
