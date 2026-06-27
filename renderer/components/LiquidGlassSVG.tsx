/**
 * LiquidGlassSVG — 液态玻璃 SVG 滤镜容器
 *
 * v3: 基于开源项目 liquid-glass-main 的物理折射引擎
 * 在挂载时生成一个静态折射 filter（lg-refract），供所有 .liquid-glass 元素使用
 * GlassContainer 可通过 useLiquidGlassFilter 获取按尺寸优化的动态 filter
 */
import { useEffect, useState, useRef } from 'react';
import {
  buildLiquidGlassFilter,
  PRESET_CONFIGS,
  RefractionConfig,
  getFilterIdForSize,
} from './LiquidGlassEngine';

// ═══════════════════════════════════════════════════
// LiquidGlassSVG — 全局 SVG defs 容器
// 挂载时自动生成静态 filter，供 CSS 直接引用
// ═══════════════════════════════════════════════════

let svgDefsEl: SVGDefsElement | null = null;

/** 生成静态折射 filter 并注入 SVG defs */
function generateStaticFilters() {
  if (!svgDefsEl) return;

  // 为每种变体生成一个静态 filter（参考尺寸 400x300）
  const variants: Array<{ name: string; config: RefractionConfig }> = [
    { name: 'lg-refract', config: { ...PRESET_CONFIGS.default, radius: 28 } },
    { name: 'lg-refract-thick', config: { ...PRESET_CONFIGS.thick, radius: 28 } },
    { name: 'lg-refract-thin', config: { ...PRESET_CONFIGS.thin, radius: 28 } },
    { name: 'lg-refract-strong', config: { ...PRESET_CONFIGS.strong, radius: 28 } },
  ];

  for (const { name, config } of variants) {
    // 如果已存在则跳过
    if (svgDefsEl.querySelector(`#${name}`)) continue;

    const filterStr = buildLiquidGlassFilter(400, 300, config);
    if (!filterStr) continue;

    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${filterStr}</svg>`,
      'image/svg+xml',
    );
    const filterNode = doc.documentElement.firstChild;
    if (filterNode) {
      (filterNode as SVGFilterElement).id = name;
      svgDefsEl.appendChild(filterNode);
    }
  }
}

export function LiquidGlassSVG() {
  useEffect(() => {
    // 延迟一帧确保 defs 已挂载
    requestAnimationFrame(() => {
      generateStaticFilters();
    });
  }, []);

  return (
    <svg
      style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
      aria-hidden="true"
    >
      <defs
        ref={(el) => {
          svgDefsEl = el;
        }}
      />
    </svg>
  );
}

// ═══════════════════════════════════════════════════
// Filter 注册表 — 动态 filter 按尺寸注册，避免重复
// ═══════════════════════════════════════════════════

const filterRegistry = new Set<string>();

/** 注册一个动态液态玻璃 filter（按元素实际尺寸），返回 filterId */
export function registerGlassFilter(
  w: number,
  h: number,
  variant: keyof typeof PRESET_CONFIGS = 'default',
): string {
  const filterId = getFilterIdForSize(w, h, variant);

  if (filterRegistry.has(filterId)) return filterId;
  if (!svgDefsEl) return 'lg-refract'; // 回退到静态 filter

  const config: RefractionConfig = { ...PRESET_CONFIGS[variant] };
  const filterStr = buildLiquidGlassFilter(w, h, config);
  if (!filterStr) return 'lg-refract';

  const parser = new DOMParser();
  const doc = parser.parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${filterStr}</svg>`,
    'image/svg+xml',
  );
  const filterNode = doc.documentElement.firstChild;
  if (filterNode) {
    (filterNode as SVGFilterElement).id = filterId;
    svgDefsEl.appendChild(filterNode);
    filterRegistry.add(filterId);
  }

  return filterId;
}

// ═══════════════════════════════════════════════════
// useLiquidGlassFilter — React hook
// 测量元素尺寸，注册按尺寸优化的 filter
// ═══════════════════════════════════════════════════

export function useLiquidGlassFilter(
  variant: keyof typeof PRESET_CONFIGS = 'default',
): [React.RefObject<HTMLDivElement>, string] {
  const ref = useRef<HTMLDivElement>(null);
  const [filterId, setFilterId] = useState<string>('lg-refract');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const updateFilter = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w < 2 || h < 2) return;
      const id = registerGlassFilter(w, h, variant);
      setFilterId(id);
    };

    updateFilter();

    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(updateFilter, 150);
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [variant]);

  return [ref, filterId];
}
