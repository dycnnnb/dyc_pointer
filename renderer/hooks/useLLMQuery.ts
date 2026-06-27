import { useState, useEffect, useCallback, useRef } from 'react';
import { ipc } from '../lib/ipc';

type LLMState = 'idle' | 'loading' | 'streaming' | 'done' | 'error';

// Strip ghost commands from response text for clean display
function stripGhostCommands(text: string): string {
  return text.replace(/\[GHOST\][\s\S]*?\[\/GHOST\]/gi, '').trim();
}

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;       // 原始内容（含 ghost 命令）
  display: string;       // 显示内容（ghost 命令已剥离）
  streaming?: boolean;   // 是否正在流式输出
};

export function useLLMQuery() {
  const [state, setState] = useState<LLMState>('idle');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState('');

  // 当前流式响应的累积文本
  const streamingTextRef = useRef('');
  const streamingIdRef = useRef('');

  useEffect(() => {
    const unsubChunk = ipc.onLLMChunk((chunk) => {
      streamingTextRef.current += chunk.text;
      const text = streamingTextRef.current;
      const id = streamingIdRef.current;

      setState('streaming');
      setMessages(prev => prev.map(m =>
        m.id === id
          ? { ...m, content: text, display: stripGhostCommands(text), streaming: true }
          : m
      ));
    });

    const unsubDone = ipc.onLLMDone(() => {
      const id = streamingIdRef.current;
      const text = streamingTextRef.current;
      setState('done');
      setMessages(prev => prev.map(m =>
        m.id === id
          ? { ...m, content: text, display: stripGhostCommands(text), streaming: false }
          : m
      ));
      streamingTextRef.current = '';
      streamingIdRef.current = '';
    });

    const unsubError = ipc.onLLMError((err) => {
      setState('error');
      setError(err.message);
      // 移除正在流式输出的空消息
      const id = streamingIdRef.current;
      if (id) {
        setMessages(prev => prev.filter(m => m.id !== id));
      }
      streamingTextRef.current = '';
      streamingIdRef.current = '';
    });

    return () => {
      unsubChunk();
      unsubDone();
      unsubError();
    };
  }, []);

  const submit = useCallback(async (prompt: string) => {
    // 添加用户消息
    const userMsg: ChatMessage = {
      id: 'user-' + Date.now(),
      role: 'user',
      content: prompt,
      display: prompt,
    };
    // 添加空的助手消息占位（流式填充）
    const assistantId = 'assistant-' + Date.now();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      display: '',
      streaming: true,
    };

    streamingTextRef.current = '';
    streamingIdRef.current = assistantId;

    setState('loading');
    setError('');
    setMessages(prev => [...prev, userMsg, assistantMsg]);

    try {
      await ipc.queryLLM(prompt);
    } catch (err) {
      console.error('[useLLMQuery] IPC queryLLM failed:', err);
      setState('error');
      setError(err instanceof Error ? err.message : String(err));
      // 移除空的助手消息
      setMessages(prev => prev.filter(m => m.id !== assistantId));
      streamingTextRef.current = '';
      streamingIdRef.current = '';
    }
  }, []);

  const reset = useCallback(() => {
    setState('idle');
    setMessages([]);
    setError('');
    streamingTextRef.current = '';
    streamingIdRef.current = '';
  }, []);

  // 直接设置消息列表（用于加载历史）
  const setMessagesDirectly = useCallback((msgs: ChatMessage[]) => {
    setState('idle');
    setError('');
    streamingTextRef.current = '';
    streamingIdRef.current = '';
    setMessages(msgs);
  }, []);

  return { state, messages, error, submit, reset, setMessages: setMessagesDirectly };
}
