import { useEffect, useState } from 'react';
import { useApp } from '../store/context';
import type { Io } from '../../io/api';

/** Asks the device once whether it can draw 16-bit float pictures. 'checking' until answered; no GPU or a failed check counts as 'no'. */
export type FloatSupport = 'checking' | 'yes' | 'no';

export async function askFloatTargets(io: Io): Promise<boolean> {
  try {
    const gpu = io.engine?.gpu;
    return typeof gpu?.floatTargets === 'function' ? await gpu.floatTargets() : false;
  } catch {
    return false;
  }
}

export function useFloatTargets(): FloatSupport {
  const { io } = useApp();
  const [state, setState] = useState<FloatSupport>('checking');
  useEffect(() => {
    let live = true;
    void askFloatTargets(io).then((ok) => live && setState(ok ? 'yes' : 'no'));
    return () => {
      live = false;
    };
  }, [io]);
  return state;
}
