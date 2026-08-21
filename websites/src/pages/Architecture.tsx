import BlurReveal from '../components/BlurReveal';
import CardSpotlight from '../components/CardSpotlight';
import AuroraBackground from '../components/AuroraBackground';

const layers = [
  {
    name: '渲染层 (Renderer)',
    items: [
      { name: 'Overlay 窗口', desc: '全屏透明，渲染 Ghost 光标和网格' },
      { name: 'Chat 窗口', desc: 'AI 对话界面，ASR 录音 + TTS 播放' },
      { name: 'Settings 窗口', desc: 'API Key、模型、音量等配置' },
      { name: 'Album 窗口', desc: '截图相册管理 + AI 标签' },
    ],
  },
  {
    name: 'IPC 桥接 (Preload)',
    items: [
      { name: 'contextBridge', desc: '安全暴露 API 到渲染进程' },
      { name: '17 个通道', desc: 'ai-mode / llm / ghost / tts / asr / settings' },
    ],
  },
  {
    name: '主进程 (Main Process)',
    items: [
      { name: 'Input Trigger', desc: 'uIOhook 全局键监听，CtrlRight 长按 / 中键双击触发' },
      { name: 'Capture', desc: 'desktopCapturer 截图 + 网格生成 + 多显示器拼接' },
      { name: 'LLM Engine', desc: 'Prompt 构建 + MiMo API 流式调用 + 上下文管理' },
      { name: 'Ghost Engine', desc: 'Koffi FFI 原生操作 + 多步任务循环 + UIA 吸附' },
      { name: 'TTS / ASR', desc: '语音合成 / 语音识别客户端' },
      { name: 'Memory DB', desc: 'SQLite 对话记忆 + 语义检索 + 偏好学习' },
    ],
  },
];

const dataFlow = [
  { from: '用户触发', to: 'Input Trigger', desc: 'CtrlRight 长按 200ms' },
  { from: 'Input Trigger', to: 'prepareAIMode', desc: '获取光标位置 + 显示器' },
  { from: 'prepareAIMode', to: 'Capture', desc: '隐藏自身窗口 → 截图 → 恢复' },
  { from: 'Capture', to: 'LLM Engine', desc: '截图 base64 + 网格信息' },
  { from: 'LLM Engine', to: 'MiMo API', desc: 'POST /v1/chat/completions (SSE)' },
  { from: 'MiMo API', to: 'LLM Engine', desc: '流式文本 + [GHOST] 命令' },
  { from: 'LLM Engine', to: 'Ghost Engine', desc: '解析命令 → startGhostSequence' },
  { from: 'Ghost Engine', to: 'user32.dll', desc: 'SetCursorPos / mouse_event / keybd_event' },
  { from: 'Ghost Engine', to: 'LLM Engine', desc: '完成 → continueMultiStepTask → 重新截图' },
];

export default function Architecture() {
  return (
    <AuroraBackground>
      <div className="px-6 py-20">
        <div className="max-w-[980px] mx-auto">
          <BlurReveal delay={0.2}>
            <div className="text-center mb-16">
              <h1 className="text-4xl md:text-5xl font-semibold mb-4 text-gray-900">系统架构</h1>
              <p className="text-gray-500">三层架构 · 17 个 IPC 通道 · 9 步工作流</p>
            </div>
          </BlurReveal>

          {/* 架构分层图 */}
          <div className="mb-20">
            <BlurReveal delay={0.15}>
              <h2 className="text-2xl font-semibold mb-8 text-gray-900">分层架构</h2>
            </BlurReveal>
            <div className="space-y-3">
              {layers.map((layer, li) => (
                <CardSpotlight key={li} className="p-6" gradientSize={300} gradientColor="#3b82f6" gradientOpacity={0.05}>
                  <div className="flex items-center gap-3 mb-4">
                    <span className="text-xs font-mono text-gray-400">L{li + 1}</span>
                    <h3 className="text-sm font-semibold text-gray-900">{layer.name}</h3>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {layer.items.map((item, ii) => (
                      <div key={ii} className="bg-white/40 rounded-lg p-3 border border-gray-200/50">
                        <h4 className="text-xs font-medium text-gray-800 mb-1">{item.name}</h4>
                        <p className="text-xs text-gray-400 leading-relaxed">{item.desc}</p>
                      </div>
                    ))}
                  </div>
                </CardSpotlight>
              ))}
            </div>
          </div>

          {/* 数据流图 */}
          <div className="mb-20">
            <BlurReveal delay={0.15}>
              <h2 className="text-2xl font-semibold mb-8 text-gray-900">数据流</h2>
            </BlurReveal>
            <CardSpotlight className="p-8 md:p-10" gradientSize={400}>
              <div className="space-y-2">
                {dataFlow.map((flow, i) => (
                  <div key={i} className="flex items-center gap-3 text-sm flex-wrap">
                    <span className="text-xs font-mono text-gray-300 w-6">{i + 1}</span>
                    <span className="px-3 py-1.5 bg-gray-900 text-white rounded-md text-xs font-medium whitespace-nowrap">
                      {flow.from}
                    </span>
                    <svg className="w-4 h-4 text-gray-300 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                    <span className="px-3 py-1.5 bg-gray-200 text-gray-700 rounded-md text-xs font-medium whitespace-nowrap">
                      {flow.to}
                    </span>
                    <span className="text-xs text-gray-400 truncate">{flow.desc}</span>
                  </div>
                ))}
              </div>
            </CardSpotlight>
          </div>

          {/* IPC 通道表 */}
          <div className="mb-20">
            <BlurReveal delay={0.15}>
              <h2 className="text-2xl font-semibold mb-8 text-gray-900">IPC 通道</h2>
            </BlurReveal>
            <CardSpotlight className="overflow-hidden" gradientSize={400}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200/50">
                    <th className="text-left px-6 py-3 text-xs font-medium text-gray-500">通道</th>
                    <th className="text-left px-6 py-3 text-xs font-medium text-gray-500">方向</th>
                    <th className="text-left px-6 py-3 text-xs font-medium text-gray-500">用途</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { ch: 'ai-mode:start', dir: 'Main → Renderer', desc: '广播 AI 模式启动' },
                    { ch: 'ai-mode:end', dir: 'Main → Renderer', desc: '广播 AI 模式结束' },
                    { ch: 'llm:query', dir: 'Renderer → Main', desc: '提交 LLM 查询' },
                    { ch: 'llm:chunk', dir: 'Main → Renderer', desc: '流式文本块' },
                    { ch: 'llm:done', dir: 'Main → Renderer', desc: 'LLM 完成' },
                    { ch: 'ghost:command', dir: 'Main → Renderer', desc: 'Ghost 命令广播' },
                    { ch: 'asr:transcribe', dir: 'Renderer → Main', desc: 'ASR 语音识别' },
                    { ch: 'tts:synthesize', dir: 'Renderer → Main', desc: 'TTS 语音合成' },
                    { ch: 'tts:audio', dir: 'Main → Renderer', desc: 'TTS 音频广播' },
                    { ch: 'settings:get/set', dir: 'Renderer → Main', desc: '设置读写' },
                  ].map((row, i) => (
                    <tr key={i} className="border-b border-gray-100/50 last:border-0">
                      <td className="px-6 py-3 font-mono text-xs text-gray-700">{row.ch}</td>
                      <td className="px-6 py-3 text-xs text-gray-400">{row.dir}</td>
                      <td className="px-6 py-3 text-xs text-gray-500">{row.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardSpotlight>
          </div>

          {/* 关键常量 */}
          <div>
            <BlurReveal delay={0.15}>
              <h2 className="text-2xl font-semibold mb-8 text-gray-900">关键参数</h2>
            </BlurReveal>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: '截图最大尺寸', value: '1280px' },
                { label: '网格', value: '32 × 24' },
                { label: 'API 超时', value: '60s' },
                { label: '多步最大迭代', value: '15' },
                { label: 'TTS 最大文本', value: '2000' },
                { label: '会话历史', value: '20 条' },
                { label: '空闲清除', value: '5 min' },
                { label: '光标追踪', value: '15 Hz' },
              ].map((item, i) => (
                <CardSpotlight key={i} className="p-4 text-center">
                  <div className="text-lg font-semibold text-gray-900">{item.value}</div>
                  <div className="text-xs text-gray-400 mt-1">{item.label}</div>
                </CardSpotlight>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AuroraBackground>
  );
}
