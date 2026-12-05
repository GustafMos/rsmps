import { PATH_SEP } from '../../engine/group';
import type { PerfSnapshot } from '../../io/perf';

export type SpeedTone = 'ok' | 'warm' | 'hot';

/** Colour of a time badge: plain under about 2 ms, amber above, red for the single most expensive node (when it is amber or worse). */
export function speedTone(ms: number, isTop: boolean): SpeedTone {
  if (ms < 2) return 'ok';
  return isTop ? 'hot' : 'warm';
}

/** The node on the top level a timing id belongs to (inside a group or Repeat the id is a path). */
export function topLevelId(id: string): string {
  const i = id.indexOf(PATH_SEP);
  return i < 0 ? id : id.slice(0, i);
}

/** Per top-level node: the times of everything inside it added up, slowest first. */
export function rollUp(times: Iterable<readonly [string, number]>): { id: string; ms: number }[] {
  const sums = new Map<string, number>();
  for (const [id, ms] of times) sums.set(topLevelId(id), (sums.get(topLevelId(id)) ?? 0) + ms);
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
  const waiting = w.readbackAvg + w.gpuWaitAvg;
  if (w.evalAvg > 0 && waiting > w.evalAvg * 0.4 && waiting > 6) {
    return 'A lot of each picture is spent waiting for the graphics card. Fewer or lighter effects, or a smaller picture, will help.';
  }
  // The effects' own times explain little of the picture time: the rest is graphics card work that only shows with the switch on.
  if (!opts?.measuring && opts?.nodeSum !== undefined && reached > 0 && opts.nodeSum < (1000 / reached) * 0.3) {
    return 'The effects take little time to set up; most of each picture is graphics card work. Turn on "Include graphics card time" below to see which effect is slow.';
  }
  return top ? `Slowest part: ${nameOf(top.id)} (${top.ms < 10 ? top.ms.toFixed(1) : Math.round(top.ms)} ms each picture).` : 'It cannot keep up with the project speed.';
}
