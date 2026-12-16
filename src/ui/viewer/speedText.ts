import { PATH_SEP } from '../../engine/group';
import type { PerfSnapshot } from '../../io/perf';

export type SpeedTone = 'ok' | 'warm' | 'hot';

/** Colour of a time badge: plain under about 2 ms, amber above, red for the single most expensive node (when it is amber or worse). */
export function speedTone(ms: number, isTop: boolean): SpeedTone {
  if (ms < 2) return 'ok';
  return isTop ? 'hot' : 'warm';
}

/** Row id for every hidden Orbit view camera (`__wc0`, `__wc1`, ...) added together. */
export const ORBIT_ROW = '__orbit';
export const ORBIT_NAME = 'Orbit view';

/** Is this the id of a node Orbit view added to the copy it shows (the hidden work cameras)? Nothing the user made. */
export const isOrbitId = (id: string): boolean => id === ORBIT_ROW || /^__wc\d*$/.test(id);

/** The node on the top level a timing id belongs to (inside a group or Repeat the id is a path). */
export function topLevelId(id: string): string {
  const i = id.indexOf(PATH_SEP);
  return i < 0 ? id : id.slice(0, i);
}

/** The words for a timing row: a node's own name, or "Orbit view" for the viewer's hidden cameras (no internal id on screen). */
export function rowName(id: string, nameOf: (id: string) => string): string {
  return isOrbitId(id) ? ORBIT_NAME : nameOf(id);
}

/** Per top-level node: the times of everything inside it added up, slowest first. */
export function rollUp(times: Iterable<readonly [string, number]>): { id: string; ms: number }[] {
  const sums = new Map<string, number>();
  for (const [id, ms] of times) {
    const row = isOrbitId(topLevelId(id)) ? ORBIT_ROW : topLevelId(id);
    sums.set(row, (sums.get(row) ?? 0) + ms);
  }
  return [...sums].map(([id, ms]) => ({ id, ms })).sort((a, b) => b.ms - a.ms);
}

/** One plain sentence about what limits the speed. */
export function speedSentence(s: PerfSnapshot, nameOf: (id: string) => string, top?: { id: string; ms: number }, opts?: { measuring?: boolean; nodeSum?: number }): string {
  const w = s.window;
  const fps = Math.round(s.projectFps);
  if (!s.playing || w.frames === 0) return 'Press play to measure the speed while it runs.';
  const reached = w.shownPerSecond;
  if (reached >= s.projectFps * 0.93) {
    return `Your project runs at ${fps} fps and keeps up. It cannot go faster than that: raise the speed in Project settings to go faster.`;
  }
  // The wait is long while the evaluation itself was short, over a run of frames: the browser reports "done" late (measured, not sniffed).
  if (w.frames >= 5 && w.gpuWaitAvg > 50 && w.gpuWaitAvg > w.evalAvg * 4) {
    return 'The browser is slow to report when the graphics card is done. Chrome, Edge or the desktop app play this faster.';
  }
  const waiting = w.readbackAvg + w.gpuWaitAvg;
  if (w.evalAvg > 0 && waiting > w.evalAvg * 0.4 && waiting > 6) {
    return 'A lot of each picture is spent waiting for the graphics card. Fewer or lighter effects, or a smaller picture, will help.';
  }
  // The effects' own times explain little of the picture time: the rest is graphics card work that only shows with the switch on.
  if (!opts?.measuring && opts?.nodeSum !== undefined && reached > 0 && opts.nodeSum < (1000 / reached) * 0.3) {
    return 'The effects take little time to set up; most of each picture is graphics card work. Turn on "Include graphics card time" below to see which effect is slow.';
  }
  return top ? `Slowest part: ${rowName(top.id, nameOf)} (${top.ms < 10 ? top.ms.toFixed(1) : Math.round(top.ms)} ms each picture).` : 'It cannot keep up with the project speed.';
}
