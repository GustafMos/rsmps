/**
 * Neural cloth as a "Cache simulation" job (Flag, Cape and Cloth). The cloth is worked out ONCE, in the background, in small slices
 * (neural/gpu.ts), with `job.yield()` between slices so the scheduler can hold the job while the user plays, drags or looks away. The
 * frames are stored (12 bytes a point a frame) and the node then plays them: `render` never steps Neural cloth, so the page never waits for it.
 *
 * Until the job has finished (or when it is out of date) the node shows the XPBD cloth and says so.
 * Stored: one array `pos` (frames x points x 3 floats) and `meta` (signature, frame count, measured speed).
 * Interrupted jobs go on: every few frames the frames so far and the stepper's whole state are kept (`job.partial`).
 */
import type { ProcessCtx, ProcessView } from '../../../types';
import { uncountedAlloc, type Gpu } from '../../../gpu/gpu';
import type { ClothStepper } from '../stepper';
import type { ClothFrame, ClothSettings } from '../types';
import { neuralSetup, type NeuralState } from './choose';
import type { Quality } from '../presets';
import { Cloth } from '../solver';

/** Bytes of cloth frames one job may store. */
export const CLOTH_CACHE_MAX_BYTES = 96 * 1024 * 1024;
/** Frames between saves of the unfinished job. */
export const CLOTH_SAVE_EVERY = 8;

export const NEURAL_UNSTABLE_NOTE = 'Neural cloth became unstable here. Try a heavier Fabric or less Wind.';

/** What the stored result says about itself (`ProcessResult.meta`). */
export interface ClothCacheMeta {
  /** `clothSignature(neural settings, key)`: what the frames were worked out for. */
  sig: string;
  frames: number;
  count: number;
  /** Measured, ms per frame after frame 0 (frame 0 pays for the run-up and the first compile). */
  msPerFrame: number;
  msPerNetworkRun: number;
  longestSliceMs: number;
  gpuName: string;
  slices: number;
}

/** What a node tells the job about its cloth. The job asks `inputsAt(j)` for frame j in order (0 first), once per frame. */
export interface ClothJobSetup {
  /** The Neural settings (they carry the model and budget). */
  settings: ClothSettings;
  start: ArrayLike<number> | ((first: ClothFrame) => ArrayLike<number>);
  /** The Fast (XPBD) settings of the same cloth. The run-up is done by the XPBD cloth (cheap), and the Neural cloth takes over from its last pose and velocity. */
  fast: ClothSettings;
  /** XPBD frames stepped (with frame 0's inputs) before frame 0, as the XPBD run does: frame 0 IS the XPBD frame 0. */
  warmup: number;
  inputsAt(j: number): Promise<ClothFrame> | ClothFrame;
  /** Default: the Neural stepper on the job's card (`neuralStepper`). Tests give the CPU reference. */
  stepper: () => ClothStepper;
}

/** The part of the process context the job uses. */
export type ClothJobCtx = Pick<ProcessCtx, 'frames' | 'signal' | 'yield' | 'progress' | 'store'> & Partial<Pick<ProcessCtx, 'partial'>> & { gpu: Pick<ProcessCtx['gpu'], 'device'> };

const abortError = (): Error => new DOMException('The cloth job was cancelled', 'AbortError');

/**
 * What `NeuralClothGpu` needs of the app's `Gpu`, on the card the job is given: buffers made on the card of the moment (a replaced card
 * makes it throw `DeviceReplacedError`, which the job answers by starting that frame's work again) and given back by destroying them.
 */
export function jobGpu(g: Pick<ProcessCtx['gpu'], 'device'>): Gpu {
  return {
    get device() {
      return g.device;
    },
    scratch: (size: number, usage: number, label = 'scratch') => uncountedAlloc(g.device).create({ label, size: Math.max(4, Math.ceil(size / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST }),
    releaseScratch: (b: GPUBuffer) => b.destroy(),
  } as unknown as Gpu;
}

/** The Neural stepper for a job, or the reason it cannot run (weights not downloaded, no model file). */
export async function neuralStepper(job: Pick<ProcessCtx['gpu'], 'device'>, settings: ClothSettings, quality: Quality): Promise<{ settings: ClothSettings; stepper: () => ClothStepper } | { state: Exclude<NeuralState, 'fast' | 'detailed'> }> {
  const choice = await neuralSetup({ gpu: jobGpu(job) }, settings, quality);
  if (choice.state !== 'detailed' || !choice.stepper) return { state: choice.state as Exclude<NeuralState, 'fast' | 'detailed'> };
  return { settings: choice.settings, stepper: choice.stepper };
}

const fmtSeconds = (s: number): string => (s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);

/** "about 2 min" for the node's note and the panel, from a rough speed (before anything is measured). */
export const neuralTimeWords = (frames: number, quality: Quality): string => `about ${fmtSeconds(frames * ({ phone: 0.7, normal: 2, high: 4 }[quality] ?? 2))}`;

const adapterWords = (device: GPUDevice): string => {
  try {
    const i = (device as unknown as { adapterInfo?: { description?: string; vendor?: string; architecture?: string } }).adapterInfo;
    return [i?.description || [i?.vendor, i?.architecture].filter(Boolean).join(' ')].filter(Boolean).join('') || 'unknown graphics card';
  } catch {
    return 'unknown graphics card';
  }
};

/** The line the owner can copy after a run. */
export const clothStatsLine = (m: Partial<ClothCacheMeta>): string =>
  `${m.gpuName ?? 'unknown card'} · ${Math.round(m.msPerFrame ?? 0)} ms a frame · ${(m.msPerNetworkRun ?? 0).toFixed(1)} ms a network run · longest slice ${(m.longestSliceMs ?? 0).toFixed(1)} ms · ${m.slices ?? 0} slices`;

interface Saved {
  sig: string;
  done: number;
  snap: string;
  segs: number[];
}

/** Does the job go on from a save? Returns the frames done and the stepper state, or null. */
async function resumeFrom(job: ClothJobCtx, sig: string, count: number, all: Float32Array): Promise<{ done: number; snap: Uint8Array; segs: number[] } | null> {
  const partial = job.partial;
  if (!partial) return null;
  try {
    const names = partial.names();
    if (!names.includes('meta')) return null;
    const meta = JSON.parse(new TextDecoder().decode((await partial.read('meta')) ?? new Uint8Array())) as Saved;
    if (meta.sig !== sig || !(meta.done > 0) || meta.done > all.length / (count * 3)) return null;
    const snap = await partial.read(meta.snap);
    if (!snap) return null;
    let at = 0;
    for (const from of meta.segs) {
      const b = await partial.read(`seg${from}`);
      if (!b) return null;
      const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      all.set(f, from * count * 3);
      at += f.length / (count * 3);
    }
    if (at !== meta.done) return null;
    return { done: meta.done, snap, segs: meta.segs };
  } catch {
    return null;
  }
}

/**
 * The job. Frame 0 is the state after the run-up; frame f is the state after f more frames. A cancelled job (signal, or `yield` throwing
 * AbortError) leaves nothing stored; a lost card is waited for by the scheduler and the work of that frame is done again.
 */
export async function runClothCache(job: ClothJobCtx, setup: ClothJobSetup, sig: string, options: { saveEvery?: number } = {}): Promise<{ meta: Record<string, unknown> }> {
  const frames = Math.max(1, job.frames);
  const stepper = setup.stepper();
  const count = stepper.count;
  if (frames * count * 12 > CLOTH_CACHE_MAX_BYTES) {
    throw new Error(`This cloth would take about ${Math.round((frames * count * 12) / 1048576)} MB (${frames} frames of ${count.toLocaleString('en-US')} points), more than the ${Math.round(CLOTH_CACHE_MAX_BYTES / 1048576)} MB limit. Use Quality Phone or a shorter project.`);
  }
  const all = new Float32Array(frames * count * 3);
  const stop = () => {
    if (job.signal?.aborted) throw abortError();
  };
  try {
    stop();
    const f0 = await setup.inputsAt(0);
    const start = typeof setup.start === 'function' ? setup.start(f0) : setup.start;
    const initial = Float64Array.from({ length: count * 3 }, (_, i) => Number(start[i]) || 0);
    if (stepper.getReady) await stepper.getReady();

    // the run-up is the XPBD cloth's (free); the Neural cloth starts from its last pose and velocity, so frame 0 is the XPBD frame 0
    const warmup = Math.max(0, setup.warmup);
    const units = frames;
    let doneFrames = 0;
    await stepper.reset(initial, f0.pins ?? null);
    const resumed = stepper.restore ? await resumeFrom(job, sig, count, all) : null;
    if (resumed) {
      await stepper.restore!(resumed.snap);
      doneFrames = resumed.done;
    }
    const t0 = performance.now();
    let tAfterFirst = -1;
    let frameCount = 0;
    const report = (unitsDone: number) => {
      const spent = performance.now() - t0;
      const perUnit = tAfterFirst >= 0 && frameCount > 0 ? (performance.now() - tAfterFirst) / frameCount : unitsDone > 0 ? spent / unitsDone : 0;
      const left = perUnit > 0 ? ((units - unitsDone) * perUnit) / 1000 : 0;
      const shown = Math.min(frames, Math.max(0, unitsDone));
      job.progress(Math.min(1, unitsDone / units), `Frame ${shown} of ${frames}${left > 0 ? ` · about ${fmtSeconds(left)} left` : ''}`, { frame: shown, frames, seconds: Math.round(left), bytes: shown * count * 12 });
    };

    /** One project frame in slices: yields between them. */
    const stepFrame = async (f: ClothFrame): Promise<void> => {
      if (stepper.stepSome) {
        while (!(await stepper.stepSome(f, () => true))) {
          await job.yield();
          stop();
        }
      } else await stepper.step(f);
    };
    const checkStable = (): void => {
      let bad = (stepper as { unstable?: boolean }).unstable === true;
      const p = stepper.pos;
      for (let k = 0; k < count * 3 && !bad; k++) if (!Number.isFinite(p[k])) bad = true;
      if (bad) throw new Error(NEURAL_UNSTABLE_NOTE);
    };

    if (doneFrames === 0) {
      const xp = new Cloth(setup.fast);
      xp.reset(initial, f0.pins ?? null);
      for (let w = 0; w < warmup; w++) {
        if (w % 8 === 0) {
          await job.yield();
          stop();
        }
        xp.step(f0);
      }
      all.set(xp.pos, 0); // frame 0, exactly the XPBD frame 0 (stored as float32, as the XPBD run does)
      await stepper.reset(xp.pos, f0.pins ?? null, xp.vel);
      doneFrames = 1;
      report(1);
    } else report(doneFrames);

    let saved = resumed ? doneFrames : 0;
    let saves = 0;
    const segs: number[] = resumed ? [...resumed.segs] : [];
    const save = async (): Promise<void> => {
      const p = job.partial;
      if (!p || !stepper.snapshot || saved >= doneFrames) return;
      try {
        const snap = await stepper.snapshot();
        const from = saved;
        const piece = all.slice(from * count * 3, doneFrames * count * 3);
        await p.write(`seg${from}`, piece);
        const name = saves++ % 2 === 0 ? 'snapA' : 'snapB';
        await p.write(name, snap);
        segs.push(from);
        await p.write('meta', new TextEncoder().encode(JSON.stringify({ sig, done: doneFrames, snap: name, segs } satisfies Saved)));
        saved = doneFrames;
      } catch {
        // the host cannot keep it: the job simply cannot be resumed
      }
    };
    for (let f = doneFrames; f < frames; f++) {
      await job.yield();
      stop();
      const inputs = await setup.inputsAt(f);
      await stepFrame(inputs);
      checkStable();
      all.set(stepper.pos as ArrayLike<number>, f * count * 3);
      doneFrames = f + 1;
      if (tAfterFirst < 0) tAfterFirst = performance.now();
      else frameCount++;
      report(doneFrames);
      if (doneFrames - saved >= (options.saveEvery ?? CLOTH_SAVE_EVERY)) await save();
    }
    stop();
    job.store.array('pos', all);
    const stats = (stepper as { stats?: { slices: number; longestSliceMs: number; msPerNetworkRun: number } }).stats;
    const meta: ClothCacheMeta = {
      sig,
      frames,
      count,
      msPerFrame: frameCount > 0 ? (performance.now() - tAfterFirst) / frameCount : (performance.now() - t0) / Math.max(1, units),
      msPerNetworkRun: stats?.msPerNetworkRun ?? 0,
      longestSliceMs: stats?.longestSliceMs ?? 0,
      gpuName: adapterWords(job.gpu.device),
      slices: stats?.slices ?? 0,
    };
    return { meta: meta as unknown as Record<string, unknown> };
  } finally {
    stepper.dispose?.();
  }
}

/* ----------------------------------------------------------------------------------------------------------------------------- */
/* Reading what the job stored                                                                                                   */
/* ----------------------------------------------------------------------------------------------------------------------------- */

const arrays = new Map<string, Promise<Float32Array | null>>();

/**
 * Positions of stored frame `frame` (clamped to the stored frames), or null when there is no stored result, it is out of date, or it was made
 * for other cloth (`sig`). Never steps anything: this is all `render` does with Neural cloth.
 */
export async function cachedClothFrame(ps: ProcessView | undefined, sig: string, count: number, frame: number): Promise<{ positions: Float32Array; frames: number } | null> {
  const res = ps?.result;
  if (!ps || !res || !ps.servable) return null;
  const meta = res.meta as unknown as Partial<ClothCacheMeta>;
  if (meta.sig !== sig || meta.count !== count || !(Number(meta.frames) > 0)) return null;
  const key = `${res.createdAt}|${res.items.pos?.id ?? ''}`;
  let p = arrays.get(key);
  if (!p) {
    while (arrays.size >= 2) arrays.delete(arrays.keys().next().value as string);
    p = ps.array('pos').then((a) => (a instanceof Float32Array ? a : null));
    arrays.set(key, p);
  }
  const all = await p;
  if (!all) {
    arrays.delete(key);
    return null;
  }
  const frames = meta.frames!;
  const f = Math.max(0, Math.min(frames - 1, Math.floor(frame)));
  if ((f + 1) * count * 3 > all.length) return null;
  return { positions: all.subarray(f * count * 3, (f + 1) * count * 3), frames };
}
