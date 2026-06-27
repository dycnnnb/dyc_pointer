import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { PhotoEntry } from '../../electron/types';

const THUMB_SIZE = 90;

type PhotoCard3DProps = {
  photo: PhotoEntry;
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  thumbnail?: string;
  onVisible: () => void;
  onClick: () => void;
};

export function PhotoCard3D({ photo, x, y, z, rotX, rotY, thumbnail, onVisible, onClick }: PhotoCard3DProps) {
  const [hovered, setHovered] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        onVisible();
      }
    }, { threshold: 0.01 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible]);

  return (
    <div
      ref={ref}
      className="absolute"
      style={{
        width: THUMB_SIZE,
        height: THUMB_SIZE,
        transform: `translate3d(${x}px, ${y}px, ${z}px) rotateY(${rotY}deg) rotateX(${rotX}deg) scale(${hovered ? 1.4 : 1})`,
        transformStyle: 'preserve-3d',
        transition: 'transform 0.3s ease-out',
        marginLeft: -THUMB_SIZE / 2,
        marginTop: -THUMB_SIZE / 2,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
    >
      <div
        className="w-full h-full overflow-hidden"
        style={{
          borderRadius: 8,
          border: '2px solid rgba(255,255,255,0.15)',
          boxShadow: hovered
            ? '0 8px 32px rgba(99,102,241,0.4), 0 0 0 2px rgba(99,102,241,0.3)'
            : '0 4px 16px rgba(0,0,0,0.4)',
          background: 'rgba(255,255,255,0.05)',
        }}
      >
        {thumbnail ? (
          <img
            src={`data:image/jpeg;base64,${thumbnail}`}
            alt={photo.fileName}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <span className="text-[9px] text-white/20">...</span>
          </div>
        )}
      </div>

      <AnimatePresence>
        {hovered && photo.aiDescription && (
          <motion.div
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 5 }}
            className="liquid-glass-thin absolute px-2.5 py-1.5"
            style={{
              top: THUMB_SIZE + 6,
              left: '50%',
              transform: 'translateX(-50%)',
              borderRadius: 8,
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              zIndex: 10,
              maxWidth: 200,
            }}
          >
            <p className="text-[10px] text-white/70 truncate">{photo.aiDescription}</p>
            {photo.aiTags && (
              <p className="text-[9px] text-white/30 mt-0.5 truncate">
                {photo.aiTags.split(',').slice(0, 4).join(' · ')}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export { THUMB_SIZE };
