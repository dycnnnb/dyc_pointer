interface ProgressiveBlurProps {
  direction?: 'top' | 'right' | 'bottom' | 'left';
  layers?: number;
  intensity?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/special-effects/progressive-blur
// 转换自 Vue → React TSX（去掉 motion-v 依赖）
// Apple 风格渐进模糊：多层 backdrop-blur 通过遮罩分段叠加，实现从清晰到模糊的渐变过渡
// 注意：每个 layer 都是一个 backdrop-filter，叠加 4 层以下可控，超过会严重影响性能
export default function ProgressiveBlur({
  direction = 'bottom',
  layers = 4,
  intensity = 0.3,
  className = '',
}: ProgressiveBlurProps) {
  const ANGLES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270 };
  const layerCount = Math.max(layers, 2);
  const segmentSize = 1 / (layerCount + 1);

  const getGradient = (index: number) => {
    const stops = [
      (index - 1) * segmentSize,
      index * segmentSize,
      (index + 1) * segmentSize,
      (index + 2) * segmentSize,
    ].map((pos, i) => `rgba(255, 255, 255, ${i === 1 || i === 2 ? 1 : 0}) ${pos * 100}%`);
    return `linear-gradient(${ANGLES[direction]}deg, ${stops.join(', ')})`;
  };

  return (
    <div className={`relative ${className}`}>
      {Array.from({ length: layerCount }).map((_, i) => (
        <div
          key={i}
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{
            maskImage: getGradient(i + 1),
            WebkitMaskImage: getGradient(i + 1),
            backdropFilter: `blur(${i * intensity}px)`,
            WebkitBackdropFilter: `blur(${i * intensity}px)`,
          }}
        />
      ))}
    </div>
  );
}
