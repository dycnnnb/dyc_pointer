import { useEffect, useState } from 'react';
import BlurReveal from '../components/BlurReveal';
import CardSpotlight from '../components/CardSpotlight';
import AuroraBackground from '../components/AuroraBackground';
import { getShortcuts } from '../lib/electron';

const featureGroups = [
  {
    title: 'AI 智能核心',
    features: [
      { title: '截屏识别', description: '多显示器全景截图拼接，JPEG 压缩后发送给 MiMo AI，光标位置标注在 32x24 网格上精确定位。' },
      { title: '场景分析', description: '自动检测活动窗口进程、UIA 元素扫描、窗口列表枚举，AI 综合判断当前使用场景。' },
      { title: '多轮对话', description: '会话历史保持上下文，支持连续追问。5 分钟空闲后自动清理，避免旧上下文干扰。' },
      { title: 'MCP 工具调用', description: '支持 PowerShell 脚本执行、剪贴板读写、程序启动等 MCP 工具，AI 可自主调用完成复杂任务。' },
    ],
  },
  {
    title: 'Ghost 自动操作',
    features: [
      { title: '视觉引导', description: 'Ghost 光标在屏幕上动画移动，操作前 2.5 秒延迟让用户预读说明。' },
      { title: '原生点击', description: '通过 Koffi FFI 调用 user32.dll 的 mouse_event / keybd_event，实现真实的硬件级点击。' },
      { title: '多步循环', description: 'AI 完成一步后重新截图、分析、继续下一步，最多 15 步迭代，支持中途取消。' },
      { title: 'UIA 吸附', description: '点击位置自动吸附到最近的 UIA 可交互元素中心，提高点击精度。' },
    ],
  },
  {
    title: '语音交互',
    features: [
      { title: 'ASR 语音识别', description: 'MediaRecorder 录制音频，VAD 语音活动检测自动停止，MiMo ASR API 转文字。' },
      { title: 'TTS 语音合成', description: 'AI 回复自动合成语音播放，支持音量控制和文本截断（最大 2000 字符）。' },
      { title: '实时波形', description: '录音时显示音频电平可视化，Siri Orb 动画反馈聆听/思考/回复状态。' },
    ],
  },
  {
    title: '辅助功能',
    features: [
      { title: 'AI 记忆系统', description: '对话自动保存到本地 SQLite 数据库，语义检索 + 时间衰减，跨会话记住用户偏好。' },
      { title: '智能相册', description: '批量截图管理，AI 自动打标签，支持按标签、日期、软件类型搜索。' },
      { title: 'Notebook LM', description: '本地笔记本知识库，用户可手动录入笔记，AI 回答时自动注入相关知识。' },
      { title: '系统托盘', description: '常驻后台，快捷设置开关，API Key 配置，模型选择，一键启动/退出。' },
    ],
  },
];

export default function Features() {
  const [triggers, setTriggers] = useState<string[] | null>(null);

  useEffect(() => {
    let mounted = true;
    getShortcuts().then((data) => {
      if (mounted) setTriggers(data.triggers);
    });
    return () => { mounted = false; };
  }, []);

  return (
    <AuroraBackground>
      <div className="px-6 py-20">
        <div className="max-w-[980px] mx-auto">
          <BlurReveal delay={0.2}>
            <div className="text-center mb-16">
              <h1 className="text-4xl md:text-5xl font-semibold mb-4 text-gray-900">功能详情</h1>
              <p className="text-gray-500">每个模块都经过实际测试验证</p>
            </div>
          </BlurReveal>

          {featureGroups.map((group, gi) => (
            <div key={gi} className="mb-16">
              <BlurReveal delay={0.15}>
                <h2 className="text-2xl font-semibold mb-6 text-gray-900">{group.title}</h2>
              </BlurReveal>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {group.features.map((feature, fi) => (
                  <CardSpotlight key={fi} className="p-6" gradientColor="#3b82f6" gradientOpacity={0.06}>
                    <h3 className="text-base font-semibold mb-2 text-gray-900">{feature.title}</h3>
                    <p className="text-sm text-gray-500 leading-relaxed">{feature.description}</p>
                  </CardSpotlight>
                ))}
              </div>
            </div>
          ))}

          {/* 触发方式 — 从 Electron 主进程动态获取 */}
          <div className="mb-16">
            <BlurReveal delay={0.15}>
              <h2 className="text-2xl font-semibold mb-6 text-gray-900">触发方式</h2>
            </BlurReveal>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(triggers ?? ['加载中…']).length === 0 ? (
                <CardSpotlight className="p-6" gradientColor="#3b82f6" gradientOpacity={0.06}>
                  <p className="text-sm text-gray-500">暂无触发方式</p>
                </CardSpotlight>
              ) : (
                (triggers ?? ['加载中…']).map((trigger, ti) => (
                  <CardSpotlight key={ti} className="p-6" gradientColor="#3b82f6" gradientOpacity={0.06}>
                    <div className="flex items-start gap-3">
                      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-gray-900 text-white flex items-center justify-center text-sm font-semibold">
                        {ti + 1}
                      </div>
                      <p className="text-sm text-gray-700 leading-relaxed pt-1">{trigger}</p>
                    </div>
                  </CardSpotlight>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AuroraBackground>
  );
}
