import { createStore, useSelector } from './createStore';

/**
 * Which Walk Controls node is being walked right now (null: none). Only one walks at a time; starting another stops the first.
 * The keys, the mouse and the joystick act on this node only (viewer/WalkDriver.tsx).
 */
export const walkStore = createStore<{ nodeId: string | null }>({ nodeId: null });

export const startWalking = (nodeId: string): void => walkStore.set({ nodeId });
export const stopWalking = (): void => walkStore.set({ nodeId: null });
export const useWalkingId = (): string | null => useSelector(walkStore, (s) => s.nodeId);
