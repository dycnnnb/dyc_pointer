import { useEffect, useState } from 'react';

interface FlipWordsProps {
  words: string[];
  duration?: number;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/text-animations/flip-words
// 转换自 Vue → React TSX
export default function FlipWords({
  words,
  duration = 3000,
  className = '',
}: FlipWordsProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    if (!isVisible) return;
    const timeout = setTimeout(() => {
      setIsVisible(false);
      setTimeout(() => {
        setCurrentIndex((prev) => (prev + 1) % words.length);
        setIsVisible(true);
      }, 600);
    }, duration);
    return () => clearTimeout(timeout);
  }, [isVisible, words, duration]);

  const currentWord = words[currentIndex];

  return (
    <div className={`relative inline-block ${className}`}>
      <div
        className="inline-block text-left"
        style={{
          opacity: isVisible ? 1 : 0,
          transform: isVisible ? 'translateY(0) scale(1)' : 'translateY(6px) scale(1.08)',
          filter: isVisible ? 'blur(0)' : 'blur(4px)',
          transition: 'all 0.5s ease-in-out',
        }}
      >
        {currentWord.split('').map((letter, i) => (
          <span
            key={i}
            className="inline-block"
            style={{
              opacity: isVisible ? 1 : 0,
              transform: isVisible ? 'translateY(0)' : 'translateY(6px)',
              filter: isVisible ? 'blur(0)' : 'blur(4px)',
              transition: `all 0.25s ease ${isVisible ? i * 0.04 : 0}s`,
            }}
          >
            {letter}
          </span>
        ))}
      </div>
    </div>
  );
}
