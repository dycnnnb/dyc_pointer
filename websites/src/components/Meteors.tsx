interface MeteorsProps {
  number?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/special-effects/meteors
// 转换自 Vue → React TSX
export default function Meteors({ number = 12, className = '' }: MeteorsProps) {
  const meteors = Array.from({ length: number });
  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden>
      {meteors.map((_, idx) => {
        const left = Math.floor(Math.random() * (400 - -400) + -400);
        const delay = Math.random() * (0.8 - 0.2) + 0.2;
        const duration = Math.floor(Math.random() * (10 - 2) + 2);
        return (
          <span
            key={idx}
            className="meteor absolute top-0 h-0.5 w-0.5 rotate-45 rounded-full bg-slate-400"
            style={{
              left: `${left}px`,
              animationDelay: `${delay}s`,
              animationDuration: `${duration}s`,
            }}
          />
        );
      })}
      <style>{`
        @keyframes meteor {
          0% { transform: rotate(215deg) translateX(0); opacity: 1; }
          70% { opacity: 1; }
          100% { transform: rotate(215deg) translateX(-500px); opacity: 0; }
        }
        .meteor {
          box-shadow: 0 0 0 1px #ffffff10;
        }
        .meteor::before {
          content: '';
          position: absolute;
          top: 50%;
          height: 1px;
          width: 50px;
          transform: translateY(-50%);
          background: linear-gradient(to right, #64748b, transparent);
        }
        .meteor {
          animation: meteor 5s linear infinite;
        }
      `}</style>
    </div>
  );
}
