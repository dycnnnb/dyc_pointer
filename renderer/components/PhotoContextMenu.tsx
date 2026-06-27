import type { PhotoEntry } from '../../electron/types';

type ContextMenuState = {
  x: number;
  y: number;
  photo: PhotoEntry;
};

type ContextMenuItem = {
  label: string;
  icon?: string;
  danger?: boolean;
  onClick: () => void;
};

type PhotoContextMenuProps = {
  contextMenu: ContextMenuState | null;
  items: ContextMenuItem[];
};

export function PhotoContextMenu({ contextMenu, items }: PhotoContextMenuProps) {
  if (!contextMenu) return null;

  return (
    <div
      className="fixed liquid-glass"
      style={{
        position: 'fixed',
        left: contextMenu.x,
        top: contextMenu.y,
        zIndex: 200,
        borderRadius: 10,
        padding: '4px 0',
        minWidth: 160,
        background: 'rgba(20,20,35,0.96)',
        border: '1px solid rgba(255,255,255,0.1)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item, i) => (
        item.label === '---' ? (
          <div key={i} style={{ height: 1, background: 'rgba(255,255,255,0.06)', margin: '4px 0' }} />
        ) : (
          <button
            key={i}
            className={`w-full text-left px-4 py-2 text-[12px] hover:bg-white/10 transition-colors flex items-center gap-2 ${
              item.danger ? 'text-white/70 hover:bg-white/10' : 'text-white/80'
            }`}
            onClick={item.onClick}
          >
            {item.icon && <span>{item.icon}</span>}
            {item.label}
          </button>
        )
      ))}
    </div>
  );
}

export type { ContextMenuState, ContextMenuItem };
