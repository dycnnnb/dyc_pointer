import { useState, useCallback, useRef, type ReactNode } from 'react';

type ToastType = 'success' | 'error' | 'info';

type ToastState = { message: string; type: ToastType } | null;

const TOAST_STYLES: Record<ToastType, React.CSSProperties> = {
  success: {
    background: 'rgba(255, 255, 255, 0.18)',
    backdropFilter: 'blur(8px)',
  },
  error: {
    background: 'rgba(255, 255, 255, 0.25)',
    backdropFilter: 'blur(8px)',
  },
  info: {
    background: 'rgba(255, 255, 255, 0.15)',
    backdropFilter: 'blur(8px)',
  },
};

export function useErrorToast(): {
  showError: (message: string) => void;
  showSuccess: (message: string) => void;
  showInfo: (message: string) => void;
  toast: ReactNode;
} {
  const [state, setState] = useState<ToastState>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, type: ToastType = 'error') => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    setState({ message, type });
    timerRef.current = setTimeout(() => {
      setState(null);
      timerRef.current = null;
    }, 3000);
  }, []);

  const showError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const showSuccess = useCallback((msg: string) => showToast(msg, 'success'), [showToast]);
  const showInfo = useCallback((msg: string) => showToast(msg, 'info'), [showToast]);

  const toast: ReactNode =
    state && (
      <div
        style={{
          position: 'fixed',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          padding: '10px 20px',
          borderRadius: 12,
          color: 'white',
          fontSize: 13,
          fontWeight: 500,
          animation: 'toast-fade-in 0.2s ease-out',
          maxWidth: '80%',
          textAlign: 'center',
          ...TOAST_STYLES[state.type],
        }}
      >
        {state.message}
      </div>
    );

  return { showError, showSuccess, showInfo, toast };
}
