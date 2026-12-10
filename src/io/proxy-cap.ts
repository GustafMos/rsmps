/**
 * The lowest share the preview may be pushed to after the graphics card ran out of memory. Each out-of-memory error lowers it by 30 %
 * of what is rendered now (1 -> 0.7 -> 0.49 -> 0.34 ...), never below a quarter, and never above the cap already in force.
 */
export const MIN_MEMORY_CAP = 0.25;

export function lowerProxyCap(cap: number, current: number): number {
  return Math.max(MIN_MEMORY_CAP, Math.min(cap, current * 0.7));
}
