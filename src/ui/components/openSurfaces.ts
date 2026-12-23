import { useEffect } from 'react';
import { createStore } from '../store/createStore';

/** How many dialogs and full-screen editors are on screen. Things that must not cover them (the support prompt) wait for zero. */
export const surfaceStore = createStore({ open: 0 });

/** Counts the calling component as one of them while it is mounted. */
export function useOpenSurface(): void {
  useEffect(() => {
    surfaceStore.set((s) => ({ open: s.open + 1 }));
    return () => surfaceStore.set((s) => ({ open: s.open - 1 }));
  }, []);
}
