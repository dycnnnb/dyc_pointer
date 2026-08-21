import { useEffect, useRef, useState } from 'react';

interface NumberTickerProps {
  value: number;
  direction?: 'up' | 'down';
  duration?: number;
  delay?: number;
  decimalPlaces?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/text-animations/number-ticker
// 转换自 Vue → React TSX
export default function NumberTicker({
  value,
  direction = 'up',
  duration = 1500,
  delay = 0,
  decimalPlaces = 0,
  className = '',
}: NumberTickerProps) {
  const spanRef = useRef<HTMLSpanElement>(null);
  const [displayValue, setDisplayValue] = useState(direction === 'down' ? value : 0);
  const [hasBeenInView, setHasBeenInView] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasBeenInView) {
          setHasBeenInView(true);
        }
      },
      { threshold: 0 }
    );
    if (spanRef.current) observer.observe(spanRef.current);
    return () => observer.disconnect();
  }, [hasBeenInView]);

  useEffect(() => {
    if (!hasBeenInView) return;

    const startValue = direction === 'down' ? value : 0;
    const endValue = direction === 'down' ? 0 : value;
    const startTime = performance.now() + delay;

    let raf = 0;
    const tick = (now: number) => {
      if (now < startTime) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(startValue + (endValue - startValue) * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hasBeenInView, value, direction, duration, delay]);

  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(Number(displayValue.toFixed(decimalPlaces)));

  return (
    <span ref={spanRef} className={`inline-block tracking-wider tabular-nums ${className}`}>
      {formatted}
    </span>
  );
}
