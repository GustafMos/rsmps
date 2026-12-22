/**
 * The frame cache of Jelly 3D, the same idea as lib/cloth/run.ts: a soft body must look the same whenever a frame is asked for (play,
 * scrub, export), so the run is a pure function of the settings, the model at frame 0 and the wires per frame. It starts at frame 0, steps
 * once per frame and keeps every frame's particles; scrubbing back only looks a frame up. Runs are shared by signature, oldest dropped.
 */
import { Jelly, bindPart, buildLattice, scenePoints, type JellyFrame, type JellySettings } from './sim';
import type { ModelPart } from '../../types';

/** Bytes of positions kept per run; past it the run holds its last frame. */
export const RUN_BYTES = 32 * 1024 * 1024;
const MAX_RUNS = 4;

export class JellyRun {
  readonly jelly: Jelly;
  readonly skins: ReturnType<typeof bindPart>[];
  readonly frames: Float32Array[] = [];
  private readonly maxFrames: number;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(readonly parts: readonly ModelPart[], settings: JellySettings) {
    const points = parts.map(scenePoints);
    const lattice = buildLattice(parts, points, settings.detail);
    this.jelly = new Jelly(lattice, settings);
    this.skins = parts.map((p, i) => bindPart(lattice, p, points[i]));
    this.maxFrames = Math.max(2, Math.min(12000, Math.floor(RUN_BYTES / (this.jelly.count * 12))));
    this.frames.push(Float32Array.from(this.jelly.pos));
  }

  /** The particles of frame `frame`, stepping forward as needed; `inputsAt(k)` is asked once per new frame, in order. */
  ensure(frame: number, inputsAt: (k: number) => Promise<JellyFrame>): Promise<Float32Array> {
    const want = Math.max(0, Math.min(this.maxFrames - 1, Math.floor(frame)));
    const job = this.chain.then(async () => {
      while (this.frames.length <= want) {
        this.jelly.step(await inputsAt(this.frames.length));
        this.frames.push(Float32Array.from(this.jelly.pos));
      }
      return this.frames[want];
    });
    this.chain = job.catch(() => undefined);
    return job;
  }
}

const runs = new Map<string, JellyRun>();

export function getJellyRun(signature: string, make: () => JellyRun): JellyRun {
  const r = runs.get(signature) ?? make();
  runs.delete(signature);
  runs.set(signature, r);
  while (runs.size > MAX_RUNS) runs.delete(runs.keys().next().value!);
  return r;
}

export const clearJellyRuns = (): void => runs.clear();
