import { motion, AnimatePresence } from 'framer-motion';

type DeleteConfirmDialogProps = {
  count: number;
  onConfirm: () => void;
  onCancel: () => void;
};

export function DeleteConfirmDialog({ count, onConfirm, onCancel }: DeleteConfirmDialogProps) {
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 flex items-center justify-center"
        style={{ background: 'rgba(0,0,0,0.6)', zIndex: 300 }}
        onClick={onCancel}
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          className="liquid-glass p-6"
          style={{ borderRadius: 16, background: 'rgba(18,18,20,0.98)', border: '1px solid rgba(255,255,255,0.1)', minWidth: 320 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-[15px] font-medium text-white/90 mb-2">确认删除</div>
          <div className="text-[13px] text-white/50 mb-5">
            确定要删除 {count} 张照片吗？此操作不可撤销。
          </div>
          <div className="flex gap-3 justify-end">
            <button
              onClick={onCancel}
              className="px-4 py-2 rounded-lg text-[12px] text-white/50 hover:bg-white/10 transition-colors"
            >
              取消
            </button>
            <button
              onClick={onConfirm}
              className="px-4 py-2 rounded-lg text-[12px] font-medium bg-white/15 text-white/70 hover:bg-white/25 transition-colors"
            >
              删除
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
