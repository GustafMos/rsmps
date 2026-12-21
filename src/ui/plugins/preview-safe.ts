/** Helpers for `api.ui.Preview`: the picture feed needs a GPU, and a page without one (or a feed that throws) must show a plain box, never crash the page. */

/** True when this browser has no WebGPU, so the player's node feed cannot run. */
export function noGpu(nav: { gpu?: unknown } | undefined = typeof navigator === 'undefined' ? undefined : (navigator as { gpu?: unknown })): boolean {
  return !nav || !nav.gpu;
}

/** Starts a node feed; false when there is no GPU or the player throws. */
export function startFeedSafe(start: () => void, nav?: { gpu?: unknown }): boolean {
  if (noGpu(nav)) return false;
  try {
    start();
    return true;
  } catch {
    return false;
  }
}

/** Reads the feed canvas; null when the player throws. */
export function feedCanvasSafe<T>(read: () => T | null): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}
