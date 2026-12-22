/**
 * Counters for measuring live pictures on a real device (docs/ENGINE.md, "Held live pictures"): read `rsmpsLive` in the browser console.
 * Plain numbers since the page loaded (set them to 0 to start over); nothing in the app reads them.
 */
export const liveDebug = {
  /** Camera / URL pictures uploaded, and renders that kept the last one (no new picture). */
  uploads: 0,
  unchanged: 0,
  /** Uploads that took another texture because the engine still held the last one. */
  movedFromHeld: 0,
  /** Uploads at a smaller size than the source's own (they go through `createImageBitmap`). */
  resized: 0,
  /** Renders answered with a copy taken for a held moment instead of the running picture. */
  heldMoment: 0,
  /** Held pictures whose tracker result was their own, and those that took a neighbour's. */
  fits: 0,
  misses: 0,
  /** Times a tracker fell back to one job at a time. */
  oneAtATime: 0,
  /** Switch for a test: Camera In copies its picture even with Mirror off (`rsmpsLive.copy = true`). */
  copy: false,
};
(globalThis as { rsmpsLive?: typeof liveDebug }).rsmpsLive = liveDebug;
