/**
 * The frame cache of the cloth nodes, the same idea as lib/physics/sim.ts: a cloth must look the same whenever a frame is asked for
 * (play, scrub, export), so the run is a pure function of (what the user set, the values on the wires per frame). The run starts at
 * project frame 0, steps once per frame with a fixed step, and keeps every simulated frame. Scrubbing back only looks a frame up;
 * jumping ahead steps through the frames in between (their inputs are fetched with `inputsAt`, in order). Anything the cloth depends
 * on is part of the signature, so a change starts a new run from frame 0; a project that loops simply asks for frame 0 again.
 * With Loop seam = Blend (`blendedPositions`) loop frame f shows run frame X + f, and the last X frames of the loop are eased toward run
 * frames 0..X-1, so the loop runs on into its start with no jump and no second simulation.
 * Memory: positions of every frame are kept as Float32 (3 numbers per particle) up to a byte budget per run; past the budget the
 * run holds its last frame. Runs are shared by signature and the least recently used are dropped.
 */
import { seamAt, smooth01 } from '../loop-seam';
import { QUALITY } from './presets';
import { DeviceReplacedError } from '../../gpu/gpu';
import { Cloth } from './solver';
import type { ClothStepper } from './stepper';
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
  /** Makes whatever advances the cloth (default: the Fast cloth, `new Cloth(settings)`). Called again to start over after a device replacement. */
  stepper?: () => ClothStepper;
}

export interface EnsureOptions {
  /**
   * Preview quality: stop stepping once this many milliseconds are used (at least one frame is always made) and resolve to the newest
   * frame, which may be before the one asked for (`run.reaches(frame)` tells). Absent: do all the work (final quality, export, CLI).
   */
  budgetMs?: number;
  /** Clock for the budget (tests). */
  now?: () => number;
  /**
   * Cancel: once aborted, the call stops at the next piece (a slice of a frame for a stepper with `stepSome`, else a frame) and rejects with
   * an AbortError. The run stays usable: a later `ensure` carries on from where this one stopped, with the same results.
   */
  signal?: AbortSignal;
}

const abortError = (signal: AbortSignal): unknown => (signal.reason instanceof Error && signal.reason.name === 'AbortError' ? signal.reason : new DOMException('The cloth run was cancelled', 'AbortError'));

/** Restarts after a lost graphics device in one `ensure` before the error is passed on. */
const MAX_RESTARTS = 2;

export class ClothRun {
  readonly frames: Float32Array[] = [];
  /** Whatever advances this run (the Fast cloth unless the setup gave another). */
  stepper: ClothStepper;
  readonly maxFrames: number;
  lastUse = 0;
  /** What a node worked out from frame 0 and needs again on later frames (the run outlives the render that started it). */
  readonly memo: Record<string, unknown> = {};
  private started = false;
  private chain: Promise<unknown> = Promise.resolve();
  /** Set when a Detailed cloth blew up (a position stopped being a number): the run holds its last good frame from then on. */
  unstable = false;

  constructor(private readonly setup: ClothRunSetup) {
    this.stepper = setup.stepper ? setup.stepper() : new Cloth(setup.settings);
    this.maxFrames = Math.max(2, Math.min(MAX_RUN_FRAMES, Math.floor(runBytes(setup.settings) / (this.stepper.count * 12))));
  }

  /** The stepper under its old name. */
  get cloth(): ClothStepper {
    return this.stepper;
  }

  /** The most memory this run may hold. */
  get reservedBytes(): number {
    return this.maxFrames * this.stepper.count * 12;
  }

  get frontier(): number {
    return this.frames.length - 1;
  }

  private record(): void {
    const f = new Float32Array(this.stepper.count * 3);
    f.set(this.stepper.pos);
    this.frames.push(f);
  }

  /** The frame `ensure(frame)` aims for (the cap applied). */
  target(frame: number): number {
    return Math.max(0, Math.min(this.maxFrames - 1, Math.floor(frame)));
  }

  /** Is frame `frame` there (or as near as it will ever get: past the cap, or after the cloth became unstable)? */
  reaches(frame: number): boolean {
    return this.unstable || this.frontier >= this.target(frame);
  }

  /** Detailed cloth only: did the last step leave a position that is not a number? (The Fast cloth cleans its own numbers, so it is not asked.) */
  private blewUp(): boolean {
    if (this.setup.settings.solver !== 'neural') return false;
    if ((this.stepper as { unstable?: boolean }).unstable) return true;
    const p = this.stepper.pos;
    for (let k = 0; k < this.stepper.count * 3; k++) if (!Number.isFinite(p[k])) return true;
    return false;
  }

  /** Give the stepper's buffers back once everything queued on this run has settled. The run is not used after this. */
  dispose(): void {
    const s = this.stepper;
    this.chain = this.chain.then(() => { try { s.dispose?.(); } catch { /* already gone */ } });
  }

  /** The graphics device was replaced: what lives on the card is gone, so start again from frame 0 with a new stepper. Kept frames go too. */
  private restart(): void {
    this.stepper.dispose?.();
    this.stepper = this.setup.stepper ? this.setup.stepper() : new Cloth(this.setup.settings);
    this.frames.length = 0;
    this.first = null;
    this.initial = null;
    this.resetting = null;
    this.resetDone = false;
    this.warmDone = 0;
    this.pending = null;
    this.started = false;
    this.unstable = false;
  }

  /** Make frame `frame` available (stepping forward as needed). `inputsAt(k)` gives the wire values of frame k; it is asked once per new frame, in order. Resolves to the frame that exists (the last one past the cap; with a budget, possibly before the one asked for). */
  ensure(frame: number, inputsAt: (k: number) => Promise<ClothFrame> | ClothFrame, options: EnsureOptions = {}): Promise<number> {
    const want = this.target(frame);
    const now = options.now ?? (() => performance.now());
    const signal = options.signal;
    const job = this.chain.then(async () => {
      if (signal?.aborted) throw abortError(signal);
      const t0 = now();
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.advance(want, inputsAt, options.budgetMs, t0, now, signal);
        } catch (e) {
          if (!(e instanceof DeviceReplacedError) || attempt >= MAX_RESTARTS) throw e;
          this.restart();
        }
      }
    });
    this.chain = job.catch(() => undefined);
    return job;
  }

  /** Frame 0's inputs, and where the cloth starts: known as soon as the first evaluation begins, so a picture exists before any step is made. */
  private first: ClothFrame | null = null;
  private initial: ArrayLike<number> | null = null;
  private resetting: Promise<void> | null = null;
  private resetDone = false;
  private warmDone = 0;
  /** A frame begun but not finished (a slow card makes a frame in pieces): its number and inputs, so they are not asked for again. */
  private pending: { k: number; frame: ClothFrame } | null = null;

  /** Wait for `p`, but for a preview only as long as the budget lasts: false = not finished yet (it carries on, the next call waits for it again). */
  private async waited(p: Promise<void>, budgetMs: number | undefined, t0: number, now: () => number): Promise<boolean> {
    if (budgetMs === undefined) { await p; return true; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), Math.max(0, budgetMs - (now() - t0))); });
    try {
      return await Promise.race([p.then(() => true), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * One piece of stepping: the whole frame for a plain stepper, or small steps until the budget is used for one that can stop part way.
   * At least one piece is always made, so every call progresses.
   */
  private async stepOne(f: ClothFrame, budgetMs: number | undefined, t0: number, now: () => number, signal?: AbortSignal): Promise<boolean> {
    const s = this.stepper;
    if (s.stepSome) return s.stepSome(f, () => !!signal?.aborted || (budgetMs !== undefined && now() - t0 >= budgetMs));
    await s.step(f);
    return true;
  }

  private async advance(want: number, inputsAt: (k: number) => Promise<ClothFrame> | ClothFrame, budgetMs: number | undefined, t0: number, now: () => number, signal?: AbortSignal): Promise<number> {
    const stop = () => { if (signal?.aborted) throw abortError(signal); };
    const over = () => budgetMs !== undefined && now() - t0 >= budgetMs;
    if (!this.started) {
      if (!this.first) {
        const f0 = await inputsAt(0);
        const start = typeof this.setup.start === 'function' ? this.setup.start(f0) : this.setup.start;
        this.initial = Float64Array.from({ length: this.stepper.count * 3 }, (_, i) => Number(start[i]) || 0);
        this.first = f0;
      }
      const f0 = this.first;
      if (!this.resetting) {
        const go = async () => {
          if (this.stepper.getReady) await this.stepper.getReady();
          await this.stepper.reset(this.initial!, f0.pins ?? null);
          this.resetDone = true;
        };
        this.resetting = go();
        this.resetting.catch(() => undefined);
      }
      stop();
      if (!this.resetDone && !(await this.waited(this.resetting, budgetMs, t0, now))) return this.frontier;
      await this.resetting; // a failure surfaces here (and a restart clears it)
      // the run-up before frame 0, a piece at a time under a budget
      let made = false;
      while (this.warmDone < (this.setup.warmup ?? 0)) {
        stop();
        if (made && over()) return this.frontier;
        if (await this.stepOne(f0, budgetMs, t0, now, signal)) this.warmDone++;
        made = true;
        stop();
      }
      this.record();
      this.started = true; // only once frame 0 exists: a failed or cancelled first pull leaves the run to start over
    }
    while (this.frontier < want && !this.unstable) {
      stop();
      if (over()) break; // a call begins under its budget, so every call still makes progress
      const k = this.frontier + 1;
      if (!this.pending || this.pending.k !== k) this.pending = { k, frame: await inputsAt(k) };
      const done = await this.stepOne(this.pending.frame, budgetMs, t0, now, signal);
      if (!done) {
        stop(); // cut short by the signal (the frame is continued by the next call), or by the budget
        break;
      }
      this.pending = null;
      if (this.blewUp()) {
        this.unstable = true;
        break;
      }
      this.record();
    }
    return Math.min(want, this.frontier);
  }

  /** Positions of frame `k` (clamped to what exists), 3 numbers per particle. */
  positions(k: number): Float32Array | null {
    return this.frames[Math.max(0, Math.min(this.frontier, Math.floor(k)))] ?? (this.initial ? Float32Array.from(this.initial) : null);
  }
}

/**
 * The cloth of loop frame `frame` of a loop of `loop` frames, blended over the seam across `X` frames (0 = not blended: run frame `frame`).
 * Blended, `inputsAt(k)` must give the inputs of loop frame `seamInputFrame(k, loop, X)`. A run too short to hold X more frames than the
 * loop (`maxFrames`) is shown unblended.
 */
export async function blendedPositions(run: ClothRun, frame: number, loop: number, X: number, inputsAt: (k: number) => Promise<ClothFrame> | ClothFrame): Promise<Float32Array | null> {
  if (X <= 0 || loop + X > run.maxFrames) return run.positions(await run.ensure(frame, inputsAt));
  const got = await run.ensure(frame + X, inputsAt);
  const a = run.positions(got);
  const u = seamAt(loop, frame, X);
  if (!a || u <= 0) return a;
  const b = run.positions(frame + X - loop)!;
  const k = smooth01(u);
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}

/** The loop frame whose inputs feed run frame `k` when blending: run frame X is loop frame 0. */
export const seamInputFrame = (k: number, loop: number, X: number): number => (((k - X) % loop) + loop) % loop;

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
      oldest[1].dispose();
    }
  }
  r.lastUse = ++useClock;
  return r;
}

export function clearClothRuns(): void {
  const old = [...runs.values()];
  runs.clear();
  for (const r of old) r.dispose();
}
