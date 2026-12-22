/**
 * Why the preview is smaller than full size, from the player's real state (the label next to the picture says it):
 * `viewer` = as fine as this viewer can show, `speed` = lowered to keep playback smooth, `memory` = lowered because the graphics
 * card ran out of memory, `chosen` = the user's own fixed Preview quality, `device` = a small device's default quality. null = full size (or nothing to explain).
 */
export type PreviewReason = 'viewer' | 'speed' | 'memory' | 'chosen' | 'device';

export interface PreviewFacts {
  /** Proxy of the picture on screen (1 = full size). */
  shown: number;
  /** The user's Preview quality. */
  mode: 'auto' | number;
  /** `mode` is the device default, the user never picked it. */
  deviceDefault?: boolean;
  /** Finest level worth rendering for this viewer (1 = not limited). */
  ceiling: number;
  /** Upper bound after out-of-memory errors (1 = none). */
  memoryCap: number;
  /** The level an out-of-memory error pushed automatic playback down to, or null. */
  memoryLevel: number | null;
  playing: boolean;
  /** A live edit (walking through a scene) is going on. */
  live: boolean;
  /** Game play: the viewer's size decides, whatever the Preview quality. */
  lean: boolean;
  /** Output pixel size above 1: the picture is rendered on the art grid on purpose. */
  pixelSize: number;
}

const EPS = 1e-6;

export function previewReason(f: PreviewFacts): PreviewReason | null {
  if (f.pixelSize > 1 || f.shown >= 0.995) return null;
  if (f.memoryCap < 0.999 && f.shown <= f.memoryCap + EPS && (f.mode === 'auto' || f.mode > f.memoryCap + EPS)) return 'memory';
  if (f.lean && f.playing) return 'viewer';
  if (f.mode !== 'auto') return f.deviceDefault ? 'device' : 'chosen';
  if (f.memoryLevel !== null && Math.abs(f.shown - f.memoryLevel) < EPS) return 'memory';
  if (f.live) return 'speed';
  if (!f.playing) return null; // a playback frame that is about to be drawn again at full size
  if (f.shown < f.ceiling - EPS) return 'speed';
  return f.ceiling < 1 ? 'viewer' : null;
}
