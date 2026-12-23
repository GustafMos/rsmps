/**
 * Where a wired Motion was at earlier moments, for nodes that leave things behind (Footprints, Drip Trail). Every frame they ask for the
 * whole time so far, and each ask draws the nodes upstream again, so a long scene got slower with every second. A moment once asked for is
 * kept: for this document (every edit makes a new one), for the same wiring and finished analyses. A live source is asked every time, and
 * nothing is kept of a picture that is still catching up.
 */
import type { MotionValue } from '../types';

interface Ctx {
  doc?: object;
  path: string;
  quality: string;
  item: { index: number; count: number };
  inputIsLive(input: never): boolean;
  inputSignature(input: never): string;
  inputProcessKey(input: never): string;
  inputsKey?(): string | null;
  pull(input: never, at: { seconds: number; fractional: boolean }): Promise<unknown>;
}

const kept = new WeakMap<object, Map<string, MotionValue>>();
/** About an hour of two feet; beyond that the whole list starts again. */
const MOST = 100_000;

export function pastMotion(ctx: Ctx, input: string): (seconds: number) => Promise<MotionValue | null> {
  const port = input as never;
  const ask = (seconds: number) => ctx.pull(port, { seconds, fractional: true }) as Promise<MotionValue | null>;
  if (!ctx.doc || ctx.inputIsLive(port) || ctx.inputsKey?.() === null) return ask;
  let map = kept.get(ctx.doc);
  if (!map) kept.set(ctx.doc, (map = new Map()));
  const from = `${ctx.path}|${ctx.item.index}/${ctx.item.count}|${input}|${ctx.quality}|${ctx.inputSignature(port)}|${ctx.inputProcessKey(port)}|`;
  return async (seconds) => {
    const key = from + seconds;
    const have = map.get(key);
    if (have) return have;
    const got = await ask(seconds);
    if (got) {
      if (map.size >= MOST) map.clear();
      map.set(key, got);
    }
    return got;
  };
}
