import { useState, useEffect, useCallback } from 'react';
import { ipc } from '../lib/ipc';
import type { CursorPosition } from '../../electron/types';

export function useAIMode() {
  const [active, setActive] = useState(false);
  const [startPosition, setStartPosition] = useState<CursorPosition | null>(null);

  useEffect(() => {
    const unsubStart = ipc.onAIModeStart((pos) => {
      setActive(true);
      setStartPosition(pos);
    });
    const unsubEnd = ipc.onAIModeEnd(() => {
      setActive(false);
      setStartPosition(null);
    });
    return () => {
      unsubStart();
      unsubEnd();
    };
  }, []);

  const endMode = useCallback(() => {
    setActive(false);
    setStartPosition(null);
    ipc.cancelAIMode();
  }, []);

  return { active, startPosition, endMode };
}
