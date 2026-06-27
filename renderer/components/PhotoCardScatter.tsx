import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { PhotoEntry } from '../../electron/types';

const THUMB_SIZE = 90;

export type ScatterPos = {
  x: number;
  y: number;
  rotate: number;
  z: number;
};

type PhotoCardScatterProps = {
  photo: PhotoEntry;
  position: ScatterPos;
  thumbnail?: string;
  onVisible: () => void;
  onClick: (e: React.MouseEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  isSelected?: boolean;
};

export function PhotoCardScatter({ photo, position, thumbnail, onVisible, onClick, onContextMenu, isSelected }: PhotoCardScatterProps) {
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
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4 }}
      className="absolute"
      style={{
        left: `${position.x}%`,
        top: `${position.y}%`,
        transform: `translate(-50%, -50%) rotate(${position.rotate}deg) scale(${hovered ? 1.15 : 1})`,
        zIndex: hovered ? position.z + 200 : position.z,
        transition: 'transform 0.3s ease-out, z-index 0s',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <div
        style={{
          padding: 6,
          background: isSelected ? 'rgba(239,68,68,0.15)' : 'rgba(255,255,255,0.95)',
          borderRadius: 4,
          boxShadow: hovered
            ? '0 12px 40px rgba(0,0,0,0.5), 0 0 0 2px rgba(99,102,241,0.3)'
            : '0 6px 20px rgba(0,0,0,0.35)',
          transition: 'box-shadow 0.3s ease',
        }}
      >
        <div
          style={{
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            overflow: 'hidden',
            borderRadius: 2,
            background: '#18181c',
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
      </div>

      <AnimatePresence>
        {hovered && photo.aiDescription && (
          <motion.div
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 5 }}
            className="liquid-glass-thin absolute px-2.5 py-1.5"
            style={{
              top: '100%',
              left: '50%',
              transform: `translateX(-50%) rotate(${-position.rotate}deg)`,
              borderRadius: 8,
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              zIndex: 300,
              maxWidth: 220,
              marginTop: 8,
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
    </motion.div>
  );
}
