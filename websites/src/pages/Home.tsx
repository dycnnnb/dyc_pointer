import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import AuroraBackground from '../components/AuroraBackground';
import BlurReveal from '../components/BlurReveal';
import NumberTicker from '../components/NumberTicker';
import ShimmerButton from '../components/ShimmerButton';
import FlipWords from '../components/FlipWords';
import CardSpotlight from '../components/CardSpotlight';
import Sparkles from '../components/Sparkles';
import RadiantText from '../components/RadiantText';
import Marquee from '../components/Marquee';
import Meteors from '../components/Meteors';
import LiquidGlass from '../components/LiquidGlass';
import ProgressiveBlur from '../components/ProgressiveBlur';
import { BentoGrid, BentoGridItem } from '../components/BentoGrid';
import { getAboutInfo, type AboutInfo } from '../lib/electron';

// 图像生成：统一走 text_to_image API。
// 安全说明：建议由自有后端（VITE_API_URL）代理转发，避免前端直连第三方服务；
// 若需直接调用，请通过 VITE_IMG_API_URL 环境变量配置，并在第三方侧配置 CORS 白名单与配额限制。
const IMG_BASE =
  import.meta.env.VITE_IMG_API_URL ??
  'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image';
function imgUrl(prompt: string, size = 'landscape_4_3') {
  return `${IMG_BASE}?prompt=${encodeURIComponent(prompt)}&image_size=${size}`;
}

const bentoFeatures = [
  {
    title: '截屏识别',
    desc: '多显示器全景截图拼接，32×24 网格标注光标位置，MiMo AI 精准理解屏幕内容。',
    colSpan: 2,
    rowSpan: 2,
    img: imgUrl('minimalist flat illustration of multiple computer monitors with grid overlay marking cursor position, soft pastel gray and blue tones, clean white background, product hero shot, no text'),
    icon: (
      <svg className="w-8 h-8 text-gray-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </svg>
    ),
  },
  {
    title: '语音交互',
    desc: 'ASR 语音听写 + TTS 语音合成，听懂你的指令，开口回应。',
    colSpan: 1,
    rowSpan: 1,
    img: imgUrl('minimalist flat illustration of microphone with soft sound waves, gray gradient, clean white background, modern product icon style, no text'),
    icon: (
      <svg className="w-7 h-7 text-gray-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M12 2a3 3 0 00-3 3v7a3 3 0 006 0V5a3 3 0 00-3-3z" />
        <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v3" />
      </svg>
    ),
  },
  {
    title: 'Ghost 自动操作',
    desc: 'AI 生成命令，Koffi FFI 调用 user32.dll，自动移动/点击/按键，多步循环执行。',
    colSpan: 1,
    rowSpan: 1,
    img: imgUrl('minimalist flat illustration of glowing cursor pointer moving on screen with motion trail, gray and silver tones, clean white background, modern tech aesthetic, no text'),
    icon: (
      <svg className="w-7 h-7 text-gray-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
      </svg>
    ),
  },
  {
    title: '场景感知',
    desc: 'PowerShell 检测活动窗口进程 + UIA 元素扫描，AI 知道你在用什么软件。',
    colSpan: 1,
    rowSpan: 1,
    img: imgUrl('minimalist flat illustration of overlapping application windows with scanning radar effect, soft gray and blue gradient, clean white background, modern UI style, no text'),
    icon: (
      <svg className="w-7 h-7 text-gray-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 1v6m0 10v6m11-11h-6M7 12H1" />
      </svg>
    ),
  },
  {
    title: '本地记忆',
    desc: 'SQLite 对话记忆 + 语义检索，跨会话记住你的偏好。智能相册自动打标签。',
    colSpan: 1,
    rowSpan: 1,
    img: imgUrl('minimalist flat illustration of stacked database cylinders with glowing memory nodes, gray gradient, clean white background, modern data visualization style, no text'),
    icon: (
      <svg className="w-7 h-7 text-gray-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
      </svg>
    ),
  },
];

const stats = [
  { value: 17, label: 'IPC 通道', suffix: '' },
  { value: 32, label: '截图网格', suffix: '×24' },
  { value: 15, label: '最大迭代步数', suffix: '' },
  { value: 60, label: 'API 超时', suffix: 's' },
];

// 技术栈跑马灯
const techStack = ['Electron', 'React', 'TypeScript', 'MiMo AI', 'Koffi FFI', 'user32.dll', 'SQLite', 'PowerShell', 'UIAutomation', 'WebRTC', 'Vite', 'Node.js'];

export default function Home() {
  const [info, setInfo] = useState<AboutInfo | null>(null);

  useEffect(() => {
    let mounted = true;
    getAboutInfo().then((data) => {
      if (mounted) setInfo(data);
    });
    return () => { mounted = false; };
  }, []);

  return (
    <AuroraBackground>
      {/* Hero — 配 Sparkles 闪光粒子 */}
      <section className="relative min-h-[85vh] flex items-center justify-center px-6">
        <Sparkles
          particleColor="#6b7280"
          minSize={1}
          maxSize={2.5}
          speed={0.6}
          particleDensity={40}
          className="absolute inset-0 z-0"
        />
        <div className="relative z-10 max-w-[980px] mx-auto text-center">
          <BlurReveal delay={0.05}>
            <p className="text-gray-500 text-sm mb-4">Electron + MiMo AI · Windows 桌面智能助手</p>
          </BlurReveal>
          <BlurReveal delay={0.06}>
            <p className="text-gray-400 text-xs mb-3">
              {info ? `v${info.version}` : 'v0.0.0'}
              {info && info.buildTime ? ` · 构建 ${info.buildTime}` : ''}
            </p>
          </BlurReveal>
          <BlurReveal delay={0.1}>
            <h1 className="text-5xl md:text-7xl font-semibold tracking-tight mb-6 text-gray-900">
              看懂你的屏幕
            </h1>
          </BlurReveal>
          <BlurReveal delay={0.15}>
            <h1 className="text-5xl md:text-7xl font-semibold tracking-tight mb-6 text-gray-400">
              替你
              <FlipWords
                words={['完成操作', '点击按钮', '填写表单', '执行任务']}
                duration={2800}
                className="text-gray-700"
              />
            </h1>
          </BlurReveal>
          <BlurReveal delay={0.2}>
            <p className="text-lg text-gray-500 max-w-xl mx-auto mb-8">
              截屏识别、语音交互、自动点击。DYC Pointer 让 AI 看见你的屏幕，听懂你的指令，代替你完成繁琐操作。
            </p>
          </BlurReveal>
          <BlurReveal delay={0.25}>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <ShimmerButton
                onClick={() => window.location.href = '/download'}
                shimmerColor="#ffffff"
                background="rgba(0, 0, 0, 0.9)"
                className="text-sm font-medium"
              >
                下载体验
              </ShimmerButton>
              <Link
                to="/architecture"
                className="px-8 py-3 rounded-full text-sm font-medium text-gray-700 border border-gray-300 hover:border-gray-400 transition-colors"
              >
                查看架构
              </Link>
            </div>
          </BlurReveal>
        </div>
      </section>

      {/* 技术栈跑马灯 */}
      <section className="py-8 border-y border-gray-200/40">
        <Marquee duration="30s" pauseOnHover>
          {techStack.map((tech) => (
            <span key={tech} className="text-sm font-medium text-gray-400 mx-6 whitespace-nowrap">
              {tech}
            </span>
          ))}
        </Marquee>
      </section>

      {/* Stats — 用 LiquidGlass 包裹 */}
      <section className="py-10 px-6">
        <div className="max-w-[980px] mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {stats.map((stat, i) => (
              <LiquidGlass key={i} radius={14} frost={0.4} className="p-6 text-center">
                <div className="text-3xl font-semibold text-gray-900">
                  <NumberTicker value={stat.value} duration={2000} />
                  <span className="text-gray-400">{stat.suffix}</span>
                </div>
                <div className="text-xs text-gray-500 mt-2">{stat.label}</div>
              </LiquidGlass>
            ))}
          </div>
        </div>
      </section>

      {/* Bento Grid Features */}
      <section className="py-20 px-6">
        <div className="max-w-[980px] mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-semibold mb-4 text-gray-900">
              <RadiantText duration={5}>核心能力</RadiantText>
            </h2>
            <p className="text-gray-500">从看懂屏幕到代替操作，完整的 AI 桌面交互闭环</p>
          </div>
          <BentoGrid>
            {bentoFeatures.map((feature, i) => (
              <BentoGridItem
                key={i}
                colSpan={feature.colSpan as 1 | 2 | 3}
                rowSpan={feature.rowSpan as 1 | 2}
              >
                <LiquidGlass radius={14} frost={0.35} className="p-5 h-full">
                  <div className="flex flex-col h-full justify-between">
                    <div className="relative w-full overflow-hidden rounded-lg mb-4 flex-shrink-0 bg-gray-100/30" style={{ aspectRatio: feature.colSpan === 2 ? '16 / 9' : '4 / 3' }}>
                      <img
                        src={feature.img}
                        alt={feature.title}
                        loading="lazy"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover/bento:scale-105"
                      />
                    </div>
                    <div className="flex items-start gap-3">
                      <div className="flex-shrink-0">{feature.icon}</div>
                      <div className="group-hover/bento:translate-x-2 transition duration-200">
                        <h3 className="text-lg font-semibold text-gray-900 mb-1">{feature.title}</h3>
                        <p className="text-sm text-gray-500 leading-relaxed">{feature.desc}</p>
                      </div>
                    </div>
                  </div>
                </LiquidGlass>
              </BentoGridItem>
            ))}
          </BentoGrid>
        </div>
      </section>

      {/* Workflow — 配 Meteors 流星雨 */}
      <section className="relative py-20 px-6">
        <div className="max-w-[980px] mx-auto relative">
          <Meteors number={8} />
          <div className="text-center mb-12 relative z-10">
            <h2 className="text-3xl md:text-4xl font-semibold mb-4 text-gray-900">
              <RadiantText duration={6}>工作流程</RadiantText>
            </h2>
            <p className="text-gray-500">从触发到执行，5 步完成 AI 辅助操作</p>
          </div>
          <CardSpotlight className="p-8 md:p-12 relative z-10" gradientSize={400}>
            <LiquidGlass radius={20} frost={0.25} className="p-2">
              <div className="flex flex-col md:flex-row items-center justify-between gap-4">
                {[
                  { step: '1', title: '触发', desc: '长按 CtrlRight\n或中键双击' },
                  { step: '2', title: '截屏', desc: '隐藏自身窗口\n多显示器拼接' },
                  { step: '3', title: '理解', desc: 'MiMo AI 分析\n截图+光标+场景' },
                  { step: '4', title: '语音', desc: 'ASR 听写指令\nTTS 语音回复' },
                  { step: '5', title: '操作', desc: 'Ghost 自动执行\n多步循环' },
                ].map((item, i) => (
                  <div key={i} className="flex flex-col items-center text-center flex-1 relative">
                    {i < 4 && (
                      <div className="hidden md:block absolute top-6 left-1/2 w-full h-px bg-gray-200" style={{ zIndex: 0 }} />
                    )}
                    <div className="w-12 h-12 rounded-full bg-gray-900 text-white flex items-center justify-center text-sm font-semibold relative z-10 mb-3">
                      {item.step}
                    </div>
                    <h4 className="text-sm font-medium text-gray-900 mb-1">{item.title}</h4>
                    <p className="text-xs text-gray-500 whitespace-pre-line">{item.desc}</p>
                  </div>
                ))}
              </div>
            </LiquidGlass>
          </CardSpotlight>
        </div>
      </section>

      {/* 底部渐变模糊过渡 — Apple 风格 */}
      <div className="relative h-32 -mt-8">
        <ProgressiveBlur direction="bottom" layers={4} intensity={0.4} className="absolute inset-0" />
      </div>
    </AuroraBackground>
  );
}
