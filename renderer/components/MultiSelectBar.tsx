import { motion, AnimatePresence } from 'framer-motion';

type MultiSelectBarProps = {
  count: number;
  onDelete: () => void;
  onClear: () => void;
};

export function MultiSelectBar({ count, onDelete, onClear }: MultiSelectBarProps) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ y: 60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 60, opacity: 0 }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 liquid-glass flex items-center gap-3 px-5 py-3"
          style={{ zIndex: 150, borderRadius: 16, background: 'rgba(18,18,20,0.95)', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          <span className="text-[13px] text-white/70">
            已选 <span className="text-white font-bold">{count}</span> 张
          </span>
          <button
            onClick={onClear}
            className="px-3 py-1.5 rounded-lg text-[12px] text-white/50 hover:bg-white/10 transition-colors"
          >
            取消选择
          </button>
          <button
            onClick={onDelete}
            className="px-4 py-1.5 rounded-lg text-[12px] font-medium bg-white/15 text-white/70 hover:bg-white/25 transition-colors"
          >
            🗑️ 删除选中
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
