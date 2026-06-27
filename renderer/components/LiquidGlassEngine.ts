/**
 * LiquidGlassEngine — 液态玻璃折射引擎
 *
 * 移植自 liquid-glass-main 开源项目，实现物理真实的玻璃折射效果：
 * - calculateRefractionProfile: 基于表面函数 + Snell 定律计算折射偏移曲线
 * - generateDisplacementMap: 生成 SVG feDisplacementMap 使用的位移图
 * - generateSpecularMap: 生成边缘高光图
 * - buildLiquidGlassFilter: 组装完整 SVG filter 字符串
 *
 * 核心原理：模拟凸透镜折射，光线穿过曲面玻璃时产生位移，
 * 位移量取决于玻璃厚度、斜面宽度、折射率和表面形状函数。
 */

/** 表面形状函数 — 定义玻璃截面的曲线形状 */
export type SurfaceFn = (x: number) => number;

export const SURFACE_FNS: Record<string, SurfaceFn> = {
  // 凸超椭圆 — 最常用，模拟真实玻璃曲面
  convex_squircle: (x) => Math.pow(1 - Math.pow(1 - x, 4), 0.25),
  // 凸圆弧
  convex_circle: (x) => Math.sqrt(1 - (1 - x) * (1 - x)),
  // 凹面
  concave: (x) => 1 - Math.sqrt(1 - (1 - x) * (1 - x)),
  // 唇形 — 边缘凸起、中心凹陷（高级效果）
  lip: (x) => {
    const convex = Math.pow(1 - Math.pow(1 - Math.min(x * 2, 1), 4), 0.25);
    const concave = 1 - Math.sqrt(1 - (1 - x) * (1 - x)) + 0.1;
    const t = 6 * x ** 5 - 15 * x ** 4 + 10 * x ** 3;
    return convex * (1 - t) + concave * t;
  },
};

/** 折射配置参数 */
export interface RefractionConfig {
  /** 玻璃厚度 (px) */
  glassThickness: number;
  /** 斜面宽度 (px) — 边缘折射区域宽度 */
  bezelWidth: number;
  /** 折射率 (1.0~3.0) */
  refractiveIndex: number;
  /** 缩放比例 */
  scaleRatio: number;
  /** 模糊量 */
  blur: number;
  /** 高光不透明度 (0~1) */
  specularOpacity: number;
  /** 高光饱和度 (0~12) */
  specularSaturation: number;
  /** 圆角半径 (px) */
  radius: number;
  /** 表面函数 */
  surfaceFn: SurfaceFn;
}

/** 默认配置 — 对应开源项目默认值 */
export const DEFAULT_CONFIG: RefractionConfig = {
  glassThickness: 80,
  bezelWidth: 60,
  refractiveIndex: 3.0,
  scaleRatio: 1.0,
  blur: 0.3,
  specularOpacity: 0.5,
  specularSaturation: 4,
  radius: 28,
  surfaceFn: SURFACE_FNS.convex_squircle,
};

/** 预设配置 — 不同玻璃变体 */
export const PRESET_CONFIGS = {
  default: { ...DEFAULT_CONFIG },
  thick: {
    ...DEFAULT_CONFIG,
    glassThickness: 120,
    bezelWidth: 70,
    refractiveIndex: 3.0,
    blur: 0.5,
    specularOpacity: 0.65,
  },
  thin: {
    ...DEFAULT_CONFIG,
    glassThickness: 40,
    bezelWidth: 35,
    refractiveIndex: 2.0,
    blur: 0.15,
    specularOpacity: 0.35,
  },
  strong: {
    ...DEFAULT_CONFIG,
    glassThickness: 150,
    bezelWidth: 80,
    refractiveIndex: 3.0,
    blur: 0.8,
    specularOpacity: 0.8,
    specularSaturation: 6,
  },
} as const;

/**
 * 计算折射偏移曲线
 * 基于 Snell 定律：n1*sin(θ1) = n2*sin(θ2)
 * 对于每个从边缘到中心的点，计算光线穿过玻璃曲面后的水平偏移量
 */
export function calculateRefractionProfile(
  glassThickness: number,
  bezelWidth: number,
  heightFn: SurfaceFn,
  ior: number,
  samples = 128,
): Float64Array {
  const eta = 1 / ior;

  function refract(nx: number, ny: number): [number, number] | null {
    const dot = ny;
    const k = 1 - eta * eta * (1 - dot * dot);
    if (k < 0) return null;
    const sq = Math.sqrt(k);
    return [-(eta * dot + sq) * nx, eta - (eta * dot + sq) * ny];
  }

  const profile = new Float64Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = i / samples;
    const y = heightFn(x);
    const dx = x < 1 ? 0.0001 : -0.0001;
    const y2 = heightFn(x + dx);
    const deriv = (y2 - y) / dx;
    const mag = Math.sqrt(deriv * deriv + 1);
    const ref = refract(-deriv / mag, -1 / mag);
    if (!ref) {
      profile[i] = 0;
      continue;
    }
    profile[i] = (ref[0] * (y * bezelWidth + glassThickness)) / ref[1];
  }
  return profile;
}

/**
 * 生成位移图 (displacement map)
 * 位移图是一个 RGBA 图像，R/G 通道分别存储 X/Y 方向的位移量
 * 中心为灰色 (128,128) = 无位移，边缘为偏移值
 */
export function generateDisplacementMap(
  w: number,
  h: number,
  radius: number,
  bezelWidth: number,
  profile: Float64Array,
  maxDisp: number,
): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(w, h);
  const d = img.data;

  // 初始化为无位移 (128, 128, 0, 255)
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 128;
    d[i + 1] = 128;
    d[i + 2] = 0;
    d[i + 3] = 255;
  }

  const r = radius;
  const rSq = r * r;
  const r1Sq = (r + 1) ** 2;
  const rBSq = Math.max(r - bezelWidth, 0) ** 2;
  const wB = w - r * 2;
  const hB = h - r * 2;
  const S = profile.length;

  for (let y1 = 0; y1 < h; y1++) {
    for (let x1 = 0; x1 < w; x1++) {
      const x = x1 < r ? x1 - r : x1 >= w - r ? x1 - r - wB : 0;
      const y = y1 < r ? y1 - r : y1 >= h - r ? y1 - r - hB : 0;
      const dSq = x * x + y * y;
      if (dSq > r1Sq || dSq < rBSq) continue;
      const dist = Math.sqrt(dSq);
      const fromSide = r - dist;
      const op =
        dSq < rSq ? 1 : 1 - (dist - Math.sqrt(rSq)) / (Math.sqrt(r1Sq) - Math.sqrt(rSq));
      if (op <= 0 || dist === 0) continue;
      const cos = x / dist;
      const sin = y / dist;
      const bi = Math.min(((fromSide / bezelWidth) * S) | 0, S - 1);
      const disp = profile[bi] || 0;
      const dX = (-cos * disp) / maxDisp;
      const dY = (-sin * disp) / maxDisp;
      const idx = (y1 * w + x1) * 4;
      d[idx] = (128 + dX * 127 * op + 0.5) | 0;
      d[idx + 1] = (128 + dY * 127 * op + 0.5) | 0;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

/**
 * 生成高光图 (specular map)
 * 模拟光源照射在玻璃边缘产生的高光反射
 */
export function generateSpecularMap(
  w: number,
  h: number,
  radius: number,
  bezelWidth: number,
  angle = Math.PI / 3,
): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(w, h);
  const d = img.data;
  d.fill(0);

  const r = radius;
  const rSq = r * r;
  const r1Sq = (r + 1) ** 2;
  const rBSq = Math.max(r - bezelWidth, 0) ** 2;
  const wB = w - r * 2;
  const hB = h - r * 2;
  const sv = [Math.cos(angle), Math.sin(angle)];

  for (let y1 = 0; y1 < h; y1++) {
    for (let x1 = 0; x1 < w; x1++) {
      const x = x1 < r ? x1 - r : x1 >= w - r ? x1 - r - wB : 0;
      const y = y1 < r ? y1 - r : y1 >= h - r ? y1 - r - hB : 0;
      const dSq = x * x + y * y;
      if (dSq > r1Sq || dSq < rBSq) continue;
      const dist = Math.sqrt(dSq);
      const fromSide = r - dist;
      const op =
        dSq < rSq ? 1 : 1 - (dist - Math.sqrt(rSq)) / (Math.sqrt(r1Sq) - Math.sqrt(rSq));
      if (op <= 0 || dist === 0) continue;
      const cos = x / dist;
      const sin = -y / dist;
      const dot = Math.abs(cos * sv[0] + sin * sv[1]);
      const edge = Math.sqrt(Math.max(0, 1 - (1 - fromSide) ** 2));
      const coeff = dot * edge;
      const col = (255 * coeff) | 0;
      const alpha = (col * coeff * op) | 0;
      const idx = (y1 * w + x1) * 4;
      d[idx] = col;
      d[idx + 1] = col;
      d[idx + 2] = col;
      d[idx + 3] = alpha;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

/**
 * 构建完整的 SVG filter 字符串
 * 组合位移折射 + 饱和度 + 高光
 */
export function buildLiquidGlassFilter(
  w: number,
  h: number,
  config: RefractionConfig,
): string {
  if (w < 2 || h < 2) return '';

  const { glassThickness, bezelWidth, refractiveIndex, scaleRatio, blur,
    specularOpacity, specularSaturation, radius, surfaceFn } = config;

  const clampedBezel = Math.min(bezelWidth, radius - 1, Math.min(w, h) / 2 - 1);
  if (clampedBezel < 1) return '';

  const profile = calculateRefractionProfile(glassThickness, clampedBezel, surfaceFn, refractiveIndex, 128);
  const maxDisp = Math.max(...Array.from(profile).map(Math.abs)) || 1;
  const dispUrl = generateDisplacementMap(w, h, radius, clampedBezel, profile, maxDisp);
  const specUrl = generateSpecularMap(w, h, radius, clampedBezel * 2.5);
  const scale = maxDisp * scaleRatio;

  return `
    <filter id="liquid-glass-filter" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="blurred_source" />
      <feImage href="${dispUrl}" x="0" y="0" width="${w}" height="${h}" result="disp_map" />
      <feDisplacementMap in="blurred_source" in2="disp_map"
        scale="${scale}" xChannelSelector="R" yChannelSelector="G"
        result="displaced" />
      <feColorMatrix in="displaced" type="saturate" values="${specularSaturation}" result="displaced_sat" />
      <feImage href="${specUrl}" x="0" y="0" width="${w}" height="${h}" result="spec_layer" />
      <feComposite in="displaced_sat" in2="spec_layer" operator="in" result="spec_masked" />
      <feComponentTransfer in="spec_layer" result="spec_faded">
        <feFuncA type="linear" slope="${specularOpacity}" />
      </feComponentTransfer>
      <feBlend in="spec_masked" in2="displaced" mode="normal" result="with_sat" />
      <feBlend in="spec_faded" in2="with_sat" mode="normal" />
    </filter>
  `;
}

/**
 * 为指定尺寸生成唯一的 filter ID
 * 不同尺寸的元素需要不同的 filter（因为位移图与尺寸相关）
 */
export function getFilterIdForSize(w: number, h: number, variant: string): string {
  return `lg-filter-${variant}-${w}x${h}`;
}
