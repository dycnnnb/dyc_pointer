import ReactMarkdown from 'react-markdown';

type Props = {
  content: string;
};

export function ResponseDisplay({ content }: Props) {
  if (!content) return null;

  return (
    <div className="ai-md text-[14px] leading-[1.6] text-white/95 overflow-y-auto max-h-[400px] pr-2 scrollbar-thin">
      <ReactMarkdown
        components={{
          p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
          strong: ({ children }) => <strong className="text-white font-semibold">{children}</strong>,
          em: ({ children }) => <em className="text-white italic">{children}</em>,
          code: ({ children }) => (
            <code className="liquid-glass-thin squircle-sm px-1.5 py-0.5 text-white text-[13px] font-mono" style={{ position: 'relative' }}>
              <span style={{ position: 'relative', zIndex: 3 }}>{children}</span>
            </code>
          ),
          pre: ({ children }) => (
            <pre className="liquid-glass-strong squircle p-3 my-2 overflow-x-auto text-[13px] font-mono">
              <span style={{ position: 'relative', zIndex: 3, display: 'block' }}>{children}</span>
            </pre>
          ),
          ol: ({ children }) => <ol className="list-decimal list-inside space-y-2 mb-3 pl-1">{children}</ol>,
          ul: ({ children }) => <ul className="list-disc list-inside space-y-2 mb-3 pl-1">{children}</ul>,
          li: ({ children }) => <li className="text-white/90">{children}</li>,
          h1: ({ children }) => <h1 className="text-lg font-bold text-white mb-2">{children}</h1>,
          h2: ({ children }) => <h2 className="text-base font-semibold text-white mb-2">{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-medium text-white/90 mb-1">{children}</h3>,
          blockquote: ({ children }) => (
            <blockquote className="liquid-glass-thin squircle-sm border-l-2 border-white/40 pl-3 my-2 text-white/80">
              <span style={{ position: 'relative', zIndex: 3, display: 'block' }}>{children}</span>
            </blockquote>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
