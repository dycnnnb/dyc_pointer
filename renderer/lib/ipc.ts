import type { DycPointerAPI } from '../../electron/types';

function getApi(): DycPointerAPI | null {
  if (typeof window === 'undefined' || !window.dycPointer) {
    return null;
  }
  return window.dycPointer;
}

// No-op fallback — prevents white screen when preload script hasn't loaded yet
function noopWarn(name: string) {
  console.warn(`[ipc] window.dycPointer not available — "${name}" call ignored (preload not loaded?)`);
  return Promise.resolve(undefined);
}

export const ipc = new Proxy<DycPointerAPI>({} as DycPointerAPI, {
  get(_t, prop: keyof DycPointerAPI) {
    const api = getApi();
    if (!api) {
      return (..._args: unknown[]) => noopWarn(prop);
    }
    return api[prop];
  },
});

/** 从 IPC 返回值中提取错误消息（如果存在） */
export function getIpcError(result: unknown): string | null {
  if (result && typeof result === 'object' && 'error' in result) {
    const err = (result as { error: unknown }).error;
    return typeof err === 'string' ? err : String(err);
  }
  return null;
}
