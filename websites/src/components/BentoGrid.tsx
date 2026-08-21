import { ReactNode } from 'react';

interface BentoGridProps {
  children: ReactNode;
  className?: string;
}

// 来源: https://inspira-ui.com/docs/en/components/miscellaneous/bento-grid
// 转换自 Vue → React TSX
export function BentoGrid({ children, className = '' }: BentoGridProps) {
  return (
    <div className={`mx-auto grid max-w-[980px] grid-cols-1 gap-4 md:auto-rows-[18rem] md:grid-cols-3 ${className}`}>
      {children}
    </div>
  );
}

interface BentoGridItemProps {
  children: ReactNode;
  className?: string;
  colSpan?: 1 | 2 | 3;
  rowSpan?: 1 | 2;
}

export function BentoGridItem({ children, className = '', colSpan = 1, rowSpan = 1 }: BentoGridItemProps) {
  const colSpanClass = colSpan === 2 ? 'md:col-span-2' : colSpan === 3 ? 'md:col-span-3' : '';
  const rowSpanClass = rowSpan === 2 ? 'md:row-span-2' : '';

  return (
    <div
      className={`group/bento flex flex-col justify-between space-y-4 rounded-xl border border-gray-200/50 bg-white/60 p-5 shadow-sm transition duration-200 hover:shadow-xl ${colSpanClass} ${rowSpanClass} ${className}`}
    >
      {children}
    </div>
  );
}
