/**
 * Blending a simulation over the loop seam (the "Loop seam" setting): the numbers shared by the nodes that do it. A simulation cannot run
 * round a loop by itself, so over the last frames of the loop its picture is blended into how it looked at (or just before) frame 0.
 */

/** Frames at the end of a loop over which a seam is blended: 0.8 s, at most a quarter of the loop. */
export const seamFrames = (fps: number, loopFrames: number): number => Math.max(1, Math.min(Math.round(0.8 * fps), Math.floor(0.25 * loopFrames)));

/** Position 0..1 (never 0 or 1) of loop frame `frame` in a seam window of `X` frames at the end of the loop; 0 outside the window. */
export function seamAt(loopFrames: number, frame: number, X: number): number {
  if (loopFrames <= 0 || X <= 0) return 0;
  const k = frame - (loopFrames - X);
  return k >= 0 && frame < loopFrames ? (k + 1) / (X + 1) : 0;
}

/** Smooth 0..1. */
export const smooth01 = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** The loop length in frames when a simulation is to blend over the seam, else 0 (Loop off, Start over, or a project from before the setting). */
export const seamLoopFrames = (setting: unknown, loop: boolean, loopSeconds: number, fps: number): number => (setting === 'blend' && loop ? Math.max(1, Math.round(loopSeconds * fps)) : 0);
