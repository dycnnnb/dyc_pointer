import { useEffect, useState } from 'react';
import BlurReveal from '../components/BlurReveal';
import CardSpotlight from '../components/CardSpotlight';
import ShimmerButton from '../components/ShimmerButton';
import AuroraBackground from '../components/AuroraBackground';
import { getAboutStats, type AboutStats } from '../lib/electron';

// 价值主张：突出"你能得到什么"，而非罗列基础参数
const valueProps = [
  { icon: 'eye', title: '看懂屏幕', desc: '多显示器全景识别，32×24 网格精准定位光标' },
  { icon: 'hand', title: '替你操作', desc: '原生级点击与按键，多步循环自动完成繁琐任务' },
  { icon: 'voice', title: '开口即达', desc: '语音听写 + 语音合成，说一句话就能驱动 AI' },
  { icon: 'memory', title: '越用越懂你', desc: '本地记忆你的偏好，跨会话保持上下文连贯' },
];

const requirements = {
  minimum: ['Windows 10 / 11 (x64)', '4GB 内存', '200MB 可用空间', '网络连接 (调用 MiMo API)'],
  recommended: ['Windows 11 (x64)', '8GB+ 内存', 'SSD 存储', '麦克风 (ASR 语音输入)', '多显示器 (全景截图)'],
};

const setupSteps = [
  { step: '1', title: '下载安装', desc: '双击即装，零依赖，约 120MB' },
  { step: '2', title: '接入大脑', desc: '托盘 → Settings → 填入 MiMo API Key' },
  { step: '3', title: '一键召唤', desc: '长按右 Ctrl 200ms，或中键双击' },
  { step: '4', title: '开口即操作', desc: '说话或打字，AI 看懂屏幕并自动执行' },
];

const faqs = [
  { q: '如何获取 MiMo API Key？', a: '访问 xiaomimimo.com 注册账号，在控制台获取 API Key。Base URL 默认为 https://token-plan-cn.xiaomimimo.com。整个流程约 2 分钟。' },
  { q: '支持 macOS / Linux 吗？', a: '当前仅支持 Windows。Ghost 自动操作依赖 user32.dll (Koffi FFI)，macOS/Linux 需要适配不同的原生 API。' },
  { q: '我的数据会被上传吗？', a: '截图会发送给 MiMo API 进行视觉分析（这是 AI 看懂屏幕的必需步骤），对话记忆保存在本地 SQLite 数据库，不会上传到任何第三方服务器。' },
  { q: 'AI 操作出错怎么办？', a: '随时按 ESC 键立即取消当前 AI 模式。Ghost 多步任务支持中途取消，每步操作前有 2.5 秒预读延迟，你可以随时介入。' },
];

function ValueIcon({ name }: { name: string }) {
  const common = 'w-5 h-5 text-gray-700';
  switch (name) {
    case 'eye':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'hand':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M9 11V6a2 2 0 014 0v5M9 11V8a2 2 0 014 0v3M13 11V7a2 2 0 014 0v6a6 6 0 01-6 6h-1a6 6 0 01-6-6v-2a2 2 0 014 0" />
        </svg>
      );
    case 'voice':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2a3 3 0 00-3 3v7a3 3 0 006 0V5a3 3 0 00-3-3z" />
          <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v3" />
        </svg>
      );
    case 'memory':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Download() {
  const [stats, setStats] = useState<AboutStats | null>(null);

  useEffect(() => {
    let mounted = true;
    getAboutStats().then((data) => {
      if (mounted) setStats(data);
    });
    return () => { mounted = false; };
  }, []);

  return (
    <AuroraBackground>
      <div className="px-6 py-20">
        <div className="max-w-[980px] mx-auto">
          {/* Hero — 强调"你能得到什么" */}
          <BlurReveal delay={0.05}>
            <div className="text-center mb-14">
              <p className="text-xs font-medium tracking-[0.2em] text-gray-400 uppercase mb-4">Download</p>
              <h1 className="text-4xl md:text-5xl font-semibold mb-4 text-gray-900 tracking-tight">
                让 AI 接管你的桌面
              </h1>
              <p className="text-gray-500 max-w-xl mx-auto">
                一次下载，永久拥有一个看懂屏幕、听懂指令、替你完成繁琐操作的智能助手
              </p>
            </div>
          </BlurReveal>

          {/* 价值主张条 — 一眼看清核心能力 */}
          <BlurReveal delay={0.15}>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-16">
              {valueProps.map((v, i) => (
                <div key={i} className="flex flex-col items-center text-center gap-2 p-4 rounded-xl bg-white/40 border border-gray-200/50">
                  <ValueIcon name={v.icon} />
                  <h3 className="text-sm font-medium text-gray-900">{v.title}</h3>
                  <p className="text-xs text-gray-500 leading-relaxed">{v.desc}</p>
                </div>
              ))}
            </div>
          </BlurReveal>

          {/* 本地数据统计 — 从 Electron 主进程动态获取 */}
          <BlurReveal delay={0.1}>
            <CardSpotlight className="p-8 mb-16" gradientSize={400}>
              <div className="text-center mb-6">
                <h2 className="text-xl font-semibold mb-2 text-gray-900">本地数据</h2>
                <p className="text-xs text-gray-400">所有数据存储在本地 SQLite，不会上传第三方服务器</p>
              </div>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { label: '对话记忆', value: stats?.memoryCount, unit: '条', icon: 'memory' },
                  { label: '智能相册', value: stats?.photoCount, unit: '张', icon: 'eye' },
                  { label: 'Notebook 笔记', value: stats?.notebookCount, unit: '条', icon: 'hand' },
                ].map((item, i) => (
                  <div key={i} className="flex flex-col items-center text-center gap-2 p-4 rounded-xl bg-white/30">
                    <ValueIcon name={item.icon} />
                    <div className="text-2xl font-semibold text-gray-900">
                      {item.value ?? '—'}
                      <span className="text-sm text-gray-400 ml-1">{item.value !== undefined ? item.unit : ''}</span>
                    </div>
                    <div className="text-xs text-gray-500">{item.label}</div>
                  </div>
                ))}
              </div>
            </CardSpotlight>
          </BlurReveal>

          {/* 下载主卡片 — 按钮居中 + 液态玻璃层次 */}
          <BlurReveal delay={0.1}>
            <CardSpotlight className="p-10 md:p-14 mb-16" gradientSize={400}>
              <div className="flex flex-col items-center text-center">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-6 bg-gray-900 shadow-lg shadow-gray-900/10">
                  <svg className="w-8 h-8 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <rect x="2" y="3" width="20" height="14" rx="2" />
                    <path d="M8 21h8M12 17v4" />
                  </svg>
                </div>
                <h2 className="text-2xl font-semibold mb-2 text-gray-900">立即开始</h2>
                <p className="text-sm text-gray-500 mb-8">Windows x64 · 安装包约 120MB · 双击即装</p>

                {/* 修复：ShimmerButton 为 display:flex 块级元素，text-center 无法居中，改用 flex 容器居中 */}
                <div className="flex justify-center w-full mb-4">
                  <ShimmerButton
                    onClick={() => window.location.href = '/download'}
                    shimmerColor="#ffffff"
                    background="rgba(0, 0, 0, 0.9)"
                    className="text-sm font-medium"
                  >
                    <span className="inline-flex items-center gap-2">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
                      </svg>
                      下载安装包
                    </span>
                  </ShimmerButton>
                </div>

                <p className="text-xs text-gray-400">安装后填入 MiMo API Key 即可启用，约 2 分钟完成配置</p>
              </div>
            </CardSpotlight>
          </BlurReveal>

          {/* 系统要求 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-16">
            <BlurReveal delay={0.1}>
              <CardSpotlight className="p-8 h-full">
                <h3 className="text-lg font-semibold mb-1 text-gray-900">最低配置</h3>
                <p className="text-xs text-gray-400 mb-4">可运行，满足基础交互</p>
                <ul className="space-y-2">
                  {requirements.minimum.map((req, i) => (
                    <li key={i} className="flex items-center gap-2 text-sm text-gray-500">
                      <span className="w-1 h-1 rounded-full bg-gray-400" />
                      {req}
                    </li>
                  ))}
                </ul>
              </CardSpotlight>
            </BlurReveal>
            <BlurReveal delay={0.2}>
              <CardSpotlight className="p-8 h-full">
                <h3 className="text-lg font-semibold mb-1 text-gray-900">推荐配置</h3>
                <p className="text-xs text-gray-400 mb-4">体验最佳，发挥全部能力</p>
                <ul className="space-y-2">
                  {requirements.recommended.map((req, i) => (
                    <li key={i} className="flex items-center gap-2 text-sm text-gray-500">
                      <span className="w-1 h-1 rounded-full bg-gray-400" />
                      {req}
                    </li>
                  ))}
                </ul>
              </CardSpotlight>
            </BlurReveal>
          </div>

          {/* 快速开始 — 强调"轻量、即开即用" */}
          <div className="mb-16">
            <BlurReveal delay={0.1}>
              <div className="text-center mb-8">
                <h2 className="text-2xl font-semibold mb-2 text-gray-900">四步上线</h2>
                <p className="text-sm text-gray-500">从下载到 AI 接管，全程不到 5 分钟</p>
              </div>
            </BlurReveal>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {setupSteps.map((item, i) => (
                <BlurReveal key={i} delay={0.15 + i * 0.1}>
                  <CardSpotlight className="p-6 text-center h-full">
                    <div className="w-10 h-10 rounded-full bg-gray-900 text-white flex items-center justify-center text-sm font-semibold mx-auto mb-3">
                      {item.step}
                    </div>
                    <h4 className="text-sm font-medium text-gray-900 mb-1">{item.title}</h4>
                    <p className="text-xs text-gray-400 leading-relaxed">{item.desc}</p>
                  </CardSpotlight>
                </BlurReveal>
              ))}
            </div>
          </div>

          {/* FAQ */}
          <div>
            <BlurReveal delay={0.1}>
              <div className="text-center mb-8">
                <h2 className="text-2xl font-semibold mb-2 text-gray-900">常见问题</h2>
                <p className="text-sm text-gray-500">还有疑问？这里或许有答案</p>
              </div>
            </BlurReveal>
            <div className="max-w-2xl mx-auto space-y-4">
              {faqs.map((faq, i) => (
                <BlurReveal key={i} delay={0.1 + i * 0.08}>
                  <CardSpotlight className="p-6">
                    <h3 className="font-medium mb-2 text-sm text-gray-900">{faq.q}</h3>
                    <p className="text-sm text-gray-500 leading-relaxed">{faq.a}</p>
                  </CardSpotlight>
                </BlurReveal>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AuroraBackground>
  );
}
