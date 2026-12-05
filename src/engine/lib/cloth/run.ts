/**
 * The frame cache of the cloth nodes, the same idea as lib/physics/sim.ts: a cloth must look the same whenever a frame is asked for
 * (play, scrub, export), so the run is a pure function of (what the user set, the values on the wires per frame). The run starts at
 * project frame 0, steps once per frame with a fixed step, and keeps every simulated frame. Scrubbing back only looks a frame up;
 * jumping ahead steps through the frames in between (their inputs are fetched with `inputsAt`, in order). Anything the cloth depends
 * on is part of the signature, so a change starts a new run from frame 0; a project that loops simply asks for frame 0 again.
 * Memory: positions of every frame are kept as Float32 (3 numbers per particle) up to a byte budget per run; past the budget the
 * run holds its last frame. Runs are shared by signature and the least recently used are dropped.
 */
import { QUALITY } from './presets';
import { Cloth } from './solver';
import type { ClothFrame, ClothSettings } from './types';

/** Frames kept per run at most (a run longer than this holds its last frame). */
export const MAX_RUN_FRAMES = 12000;
/** Bytes of positions kept per run. */
export const RUN_BYTES = 48 * 1024 * 1024;
/** The same for the Phone quality (recognised by its step count), which has less memory to spare. */
export const RUN_BYTES_PHONE = 16 * 1024 * 1024;
/** Bytes all runs together may reserve (their per-run caps added up); the least recently used runs are dropped past it. */
export const TOTAL_RUN_BYTES = 96 * 1024 * 1024;
const MAX_RUNS = 4;
const runBytes = (s: ClothSettings): number => (s.substeps <= QUALITY.phone.substeps ? RUN_BYTES_PHONE : RUN_BYTES);

export interface ClothRunSetup {
  settings: ClothSettings;
  /** Where the cloth starts (3 per particle), or a function of the inputs of frame 0 (a cape starts from the body it hangs on). */
  start: ArrayLike<number> | ((first: ClothFrame) => ArrayLike<number>);
  /** Frames stepped (with the inputs of frame 0) BEFORE frame 0 is recorded: lets a flag start already flying, a cape already hanging. */
  warmup?: number;
}

export class ClothRun {
  readonly frames: Float32Array[] = [];
  readonly cloth: Cloth;
  readonly maxFrames: number;
  lastUse = 0;
  /** What a node worked out from frame 0 and needs again on later frames (the run outlives the render that started it). */
  readonly memo: Record<string, unknown> = {};
  private started = false;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly setup: ClothRunSetup) {
    this.cloth = new Cloth(setup.settings);
    this.maxFrames = Math.max(2, Math.min(MAX_RUN_FRAMES, Math.floor(runBytes(setup.settings) / (this.cloth.count * 12))));
  }

  /** The most memory this run may hold. */
  get reservedBytes(): number {
    return this.maxFrames * this.cloth.count * 12;
  }

  get frontier(): number {
    return this.frames.length - 1;
  }

  private record(): void {
    const f = new Float32Array(this.cloth.count * 3);
    f.set(this.cloth.pos);
    this.frames.push(f);
  }

  /** Make frame `frame` available (stepping forward as needed). `inputsAt(k)` gives the wire values of frame k; it is asked once per new frame, in order. Resolves to the frame that exists (the last one past the cap). */
  ensure(frame: number, inputsAt: (k: number) => Promise<ClothFrame> | ClothFrame): Promise<number> {
    const want = Math.max(0, Math.min(this.maxFrames - 1, Math.floor(frame)));
    const job = this.chain.then(async () => {
      if (!this.started) {
        const f0 = await inputsAt(0);
        this.cloth.reset(typeof this.setup.start === 'function' ? this.setup.start(f0) : this.setup.start, f0.pins ?? null);
        for (let i = 0; i < (this.setup.warmup ?? 0); i++) this.cloth.step(f0);
        this.record();
        this.started = true; // only once frame 0 exists: a failed or cancelled first pull leaves the run to start over
      }
      while (this.frontier < want) {
        this.cloth.step(await inputsAt(this.frontier + 1));
        this.record();
      }
      return Math.min(want, this.frontier);
    });
    this.chain = job.catch(() => undefined);
    return job;
  }

  /** Positions of frame `k` (clamped to what exists), 3 numbers per particle. */
  positions(k: number): Float32Array | null {
    return this.frames[Math.max(0, Math.min(this.frontier, Math.floor(k)))] ?? null;
  }
}

export const clothSignature = (settings: ClothSettings, setupKey: string, wires = ''): string => JSON.stringify([settings, setupKey, wires]);

const runs = new Map<string, ClothRun>();
let useClock = 0;
let started = 0;

/** How many runs were ever started (a restart shows up as a new one): for tests. */
export const clothRunsStarted = (): number => started;

/** The run for a signature (made when new). Old runs are dropped, least recently used first. */
export function getClothRun(signature: string, setup: ClothRunSetup): ClothRun {
  let r = runs.get(signature);
  if (!r) {
    r = new ClothRun(setup);
    started++;
    runs.set(signature, r);
    const total = () => { let t = 0; for (const e of runs.values()) t += e.reservedBytes; return t; };
    while (runs.size > MAX_RUNS || (runs.size > 1 && total() > TOTAL_RUN_BYTES)) {
      let oldest: [string, ClothRun] | null = null;
      for (const e of runs) if (e[1] !== r && (!oldest || e[1].lastUse < oldest[1].lastUse)) oldest = e;
      if (!oldest) break;
      runs.delete(oldest[0]);
    }
  }
  r.lastUse = ++useClock;
  return r;
}

export function clearClothRuns(): void {
  runs.clear();
}
