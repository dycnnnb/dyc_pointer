import { useEffect, useRef } from 'react';

interface SparklesProps {
  particleColor?: string;
  minSize?: number;
  maxSize?: number;
  speed?: number;
  particleDensity?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/backgrounds/sparkles
// 转换自 Vue → React TSX（用 @vueuse/core 的 useRafFn → 原生 RAF）
export default function Sparkles({
  particleColor = '#9ca3af',
  minSize = 1,
  maxSize = 3,
  speed = 1,
  particleDensity = 60,
  className = '',
}: SparklesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    interface P { x: number; y: number; size: number; vx: number; vy: number; phase: number; }
    let particles: P[] = [];

    function resize() {
      if (!canvas || !container) return;
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvas.style.width = rect.width + 'px';
      canvas.style.height = rect.height + 'px';
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function generate() {
      const arr: P[] = [];
      for (let i = 0; i < particleDensity; i++) {
        arr.push({
          x: Math.random() * 100,
          y: Math.random() * 100,
          size: Math.random() * (maxSize - minSize) + minSize,
          vx: (Math.random() - 0.5) * 0.05 * speed,
          vy: ((Math.random() - 0.5) * 0.05 - 0.015) * speed,
          phase: Math.random() * Math.PI * 2,
        });
      }
      particles = arr;
    }

    resize();
    generate();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    const phaseSpeed = 0.02;

    function draw() {
      if (!canvas || !ctx) return;
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.clearRect(0, 0, w, h);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.phase += phaseSpeed;
        if (p.x < -2) p.x = 102;
        if (p.x > 102) p.x = -2;
        if (p.y < -2) p.y = 102;
        if (p.y > 102) p.y = -2;

        const opacity = 0.3 + (Math.sin(p.phase) * 0.3 + 0.3);
        ctx.beginPath();
        ctx.arc((p.x * w) / 100, (p.y * h) / 100, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `${particleColor}${Math.floor(opacity * 255).toString(16).padStart(2, '0')}`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(draw);
    }
    draw();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [particleColor, minSize, maxSize, speed, particleDensity]);

  return (
    <div ref={containerRef} className={`relative overflow-hidden ${className}`} aria-hidden>
      <canvas ref={canvasRef} className="absolute inset-0" />
    </div>
  );
}
