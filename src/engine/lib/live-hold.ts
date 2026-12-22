/**
 * Holding the live picture back for a tracker (docs/ENGINE.md, "Held live pictures"): a finder is a few pictures behind, so the sources
 * wired into it are shown that many pictures late and its result fits the movement (each picture has a result of its own). Every `createLiveTracker` node has the setting and an
 * input flagged `freshLive`, and runs its tracker through `runHeld`.
 */
import type { ImageValue } from '../types';
import type { LiveRun, LiveTracker } from './live-detect';

export const HOLD_PARAM = {
  type: 'bool' as const,
  default: true,
  advanced: true,
  label: 'Hold picture',
  hint: 'On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little.',
};

interface HoldCtx {
  newest(input: 'image'): Promise<unknown>;
  holdLive(input: 'image', pictures: number): void;
  liveHeld(input: 'image'): number;
  liveStamps(input: 'image'): { newest: string; shown: string; view: string } | undefined;
  readonly pictureNumber: number;
}

/**
 * `tracker.run` on the newest picture of the `image` input, answering with the result that fits the held one, then asking for the hold.
 * `run` gets the picture to look in; `fallback` is used when there is no newer one.
 */
export async function runHeld<T>(ctx: HoldCtx, on: boolean, tracker: LiveTracker<T>, key: string, fallback: ImageValue | null, run: (newest: ImageValue) => LiveRun<T>): Promise<T> {
  const newest = ((await ctx.newest('image')) as ImageValue | null) ?? fallback!;
  const at = ctx.liveStamps('image');
  const value = await tracker.run(key, { ...run(newest), held: ctx.liveHeld('image'), picture: ctx.pictureNumber, stamp: at?.newest, shownStamp: at?.shown, view: at?.view, pipeline: on });
  if (on) ctx.holdLive('image', tracker.lag(key));
  return value;
}
