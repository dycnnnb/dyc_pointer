import { ButtonHTMLAttributes, ReactNode } from 'react';

interface ShimmerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  shimmerColor?: string;
  shimmerSize?: string;
  borderRadius?: string;
  shimmerDuration?: string;
  background?: string;
  children?: ReactNode;
}

// 来源: https://inspira-ui.com/docs/en/components/buttons/shimmer-button
// 转换自 Vue → React TSX
export default function ShimmerButton({
  shimmerColor = '#ffffff',
  shimmerSize = '0.05em',
  borderRadius = '100px',
  shimmerDuration = '3s',
  background = 'rgba(0, 0, 0, 1)',
  children,
  className = '',
  ...props
}: ShimmerButtonProps) {
  return (
    <>
      <button
        className={`group relative z-0 flex cursor-pointer items-center justify-center overflow-hidden border border-white/10 px-6 py-3 whitespace-nowrap text-white transition-transform duration-300 active:translate-y-px ${className}`}
        style={{
          // @ts-ignore
          '--spread': '90deg',
          '--shimmer-color': shimmerColor,
          '--radius': borderRadius,
          '--speed': shimmerDuration,
          '--cut': shimmerSize,
          '--bg': background,
          borderRadius,
          background: 'var(--bg)',
        }}
        {...props}
      >
        <div className="absolute inset-0 -z-30 overflow-visible blur-[2px]">
          <div
            className="absolute inset-0 aspect-[1] animate-shimmer-slide"
            style={{ height: '100%' }}
          >
            <div
              className="absolute -inset-full w-auto animate-shimmer-spin"
              style={{
                background: `conic-gradient(from calc(270deg - (var(--spread) * 0.5)), transparent 0, var(--shimmer-color) var(--spread), transparent var(--spread))`,
              }}
            />
          </div>
        </div>
        <div className="absolute inset-0 -z-20" style={{ borderRadius, background: 'var(--bg)' }} />
        <div
          className="absolute inset-0 size-full transform-gpu px-4 py-1.5 text-sm font-medium shadow-[inset_0_-8px_10px_#ffffff1f] transition-all duration-300 group-hover:shadow-[inset_0_-6px_10px_#ffffff3f] group-active:shadow-[inset_0_-10px_10px_#ffffff3f]"
          style={{ borderRadius }}
        />
        {children}
      </button>
      <style>{`
        @keyframes shimmer-slide {
          to { transform: translate(calc(100% - 100%), 0); }
        }
        @keyframes shimmer-spin {
          0% { transform: translateZ(0) rotate(0); }
          15%, 35% { transform: translateZ(0) rotate(90deg); }
          65%, 85% { transform: translateZ(0) rotate(270deg); }
          100% { transform: translateZ(0) rotate(360deg); }
        }
        .animate-shimmer-slide {
          animation: shimmer-slide var(--speed) ease-in-out infinite alternate;
        }
        .animate-shimmer-spin {
          animation: shimmer-spin calc(var(--speed) * 2) infinite linear;
        }
      `}</style>
    </>
  );
}
