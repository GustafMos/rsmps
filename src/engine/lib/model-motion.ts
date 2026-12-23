/**
 * What a project's 3D does over time, for a saved file (lib/model-glb.ts): where every part stands and how its skeleton is posed at each
 * sample. Pure; the caller works out the parts at a time. Only matrices and poses are kept of each sample, never the meshes.
 */
import type { ModelPart, ProjectSettings } from '../types';
import { poseOf, type Pose, type PoseOrigin } from './character-skin';
import type { ParsedModel } from './gen-model';

export interface PartMotion {
  /** The placement at every time, or null when it never changes. */
  matrices: number[][] | null;
  /** The skeleton's pose at every time, or null when it never changes (or there is no skeleton). */
  poses: (Pose | null)[] | null;
  /** Whether the part is there at every time, or null when it always is. */
  shown: boolean[] | null;
}

export interface ModelMotion {
  /** Seconds, from 0. */
  times: number[];
  /** In the order of the first sample's parts, later ones after them. */
  parts: PartMotion[];
  notes: string[];
}

type Timing = Pick<ProjectSettings, 'fps' | 'duration' | 'loop' | 'loopLength'>;

const RATE = 30;
const MOST = 3000;

export interface MotionTimes {
  /** The times to work the parts out at. */
  times: number[];
  /** Loop on: one more key is due at `end`, the loop's end. */
  closes: boolean;
  end: number;
  notes: string[];
}

/** One sample per project frame, at most 30 a second: one loop with Loop on, else the whole length. */
export function motionTimes(project: Timing): MotionTimes {
  const fps = project.fps;
  const length = project.loop ? (project.loopLength ?? project.duration) : project.duration;
  const frames = Math.max(1, Math.round(length * fps));
  // (with Loop off the last moment is a sample too)
  const extra = project.loop ? 0 : 1;
  const notes: string[] = [];
  let steps = Math.max(1, Math.round((frames / fps) * Math.min(fps, RATE)));
  if (steps + extra > MOST) {
    steps = MOST - extra;
    notes.push(`The movement is long: it is saved at ${Math.round((steps / (frames / fps)) * 10) / 10} steps a second.`);
  }
  const times: number[] = [];
  let last = -1;
  for (let k = 0; k < steps + extra; k++) {
    const frame = Math.min(Math.round((k * frames) / steps), frames - 1 + extra);
    if (frame !== last) times.push((last = frame) / fps);
  }
  return { times, closes: project.loop, end: frames / fps, notes };
}

/** A part's identity over time: who made it, its name, and how many before it share both. */
export function partKeys(parts: readonly ModelPart[]): string[] {
  const seen = new Map<string, number>();
  return parts.map((q) => {
    const base = `${q.from ?? ''}\u0000${q.name ?? ''}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}\u0000${n}`;
  });
}

/** The same shape: the same object, or equal points and triangles. */
function sameShape(a: ParsedModel, b: ParsedModel): boolean {
  if (a === b) return true;
  if (a.positions.length !== b.positions.length || a.indices.length !== b.indices.length) return false;
  const size = Math.max(1e-9, ...[0, 1, 2].map((i) => a.bounds.max[i] - a.bounds.min[i]));
  for (let i = 0; i < a.positions.length; i++) if (Math.abs(a.positions[i] - b.positions[i]) > 1e-6 * size) return false;
  for (let i = 0; i < a.indices.length; i++) if (a.indices[i] !== b.indices[i]) return false;
  return true;
}

/** Everything about a part's look that is a number (its pictures are left out: the first sample's are saved). */
function lookOf(q: ModelPart): string {
  return JSON.stringify([q.shading, q.tint, q.vary, q.material ?? null], (_k, v) => {
    if (!v || typeof v !== 'object') return v;
    if (v.kind === 'image' || v.kind === 'mask') return 'picture';
    return ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v;
  });
}

interface Track {
  part: ModelPart;
  origin: PoseOrigin | null;
  look: string;
  matrices: number[][];
  poses: (Pose | null)[];
  shown: boolean[];
}

/** The numbers of one kind at every time: a matrix's move, its turn and size, a pose's moves ... */
type Series = ArrayLike<number>[];

const largest = (a: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
  return m;
};
const apart = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};
/** How far apart two samples may be and still count as equal. */
const slack = (a: ArrayLike<number>): number => 1e-6 * Math.max(1e-3, largest(a));

const changes = (series: Series[]): boolean => series.some((s) => s.some((v) => apart(v, s[0]) > slack(s[0])));

/** Going from the last sample back to the first would be a jump: over twice the largest step inside. */
function jumps(series: Series[]): boolean {
  return series.some((s) => {
    let step = 0;
    for (let i = 1; i < s.length; i++) step = Math.max(step, apart(s[i], s[i - 1]));
    return apart(s[s.length - 1], s[0]) > 2 * step + 10 * slack(s[0]);
  });
}

const placement = (t: Track): Series[] => [
  t.matrices.map((m) => [m[12], m[13], m[14]]),
  t.matrices.map((m) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]),
  t.shown.map((v) => [v ? 1 : 0]),
];

/** A rotation and its negative are the same: each sample takes the sign nearest the one before. */
function sameSigns(poses: Pose[]): Float32Array[] {
  const out: Float32Array[] = [];
  for (const p of poses) {
    const r = p.r.slice();
    const was = out[out.length - 1];
    if (was)
      for (let o = 0; o < r.length; o += 4)
        if (r[o] * was[o] + r[o + 1] * was[o + 1] + r[o + 2] * was[o + 2] + r[o + 3] * was[o + 3] < 0) for (let c = 0; c < 4; c++) r[o + c] = -r[o + c];
    out.push(r);
  }
  return out;
}

const posing = (t: Track): Series[] => {
  if (!t.origin) return [];
  const poses = t.poses as Pose[];
  return [poses.map((p) => p.t), sameSigns(poses), poses.map((p) => p.s), poses.map((p) => p.w ?? [])];
};

function shapeNote(names: string[]): string {
  const one = names.length === 1;
  const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `${list} ${one ? 'changes its' : 'change their'} shape over time; ${one ? 'it is' : 'they are'} saved as ${one ? 'it is' : 'they are'} at the start.`;
}

export interface MotionOptions {
  /** Called before each sample: throw here to give up. */
  check?: () => void;
  /** 0..1. */
  onProgress?: (done: number) => void;
}

/**
 * The parts over the project's time. `first` = the parts at 0 seconds, which the file's still state is. `parts` are those and the ones
 * that come later, as first seen; `motion` is null when nothing moves. `notes` say what does not move in the file, motion or not.
 */
export async function modelMotion(
  partsAt: (seconds: number) => Promise<ModelPart[]>,
  first: ModelPart[],
  project: Timing,
  opts: MotionOptions = {},
): Promise<{ motion: ModelMotion | null; parts: ModelPart[]; notes: string[] }> {
  const { times, closes, end, notes } = motionTimes(project);
  if (times.length < 2) return { motion: null, parts: first, notes };
  const tracks = new Map<string, Track>();
  const reshaped = new Set<Track>();
  const restyled = new Set<Track>();
  const begin = (key: string, part: ModelPart, before: number) => {
    const origin = poseOf(part.mesh);
    const track: Track = {
      part,
      origin,
      look: lookOf(part),
      matrices: Array.from({ length: before + 1 }, () => [...part.matrix]),
      poses: Array.from({ length: before + 1 }, () => origin?.pose ?? null),
      shown: Array.from({ length: before + 1 }, (_, i) => i === before),
    };
    tracks.set(key, track);
  };
  partKeys(first).forEach((key, i) => begin(key, first[i], 0));

  for (let k = 1; k < times.length; k++) {
    await new Promise<void>((r) => setTimeout(r, 0));
    opts.check?.();
    opts.onProgress?.(k / times.length);
    const parts = await partsAt(times[k]);
    opts.check?.();
    const here = new Map(partKeys(parts).map((key, i) => [key, parts[i]]));
    for (const [key, t] of tracks) {
      const q = here.get(key);
      t.shown.push(!!q);
      let matrix = t.matrices[k - 1];
      let pose = t.poses[k - 1];
      if (q) {
        matrix = [...q.matrix];
        const origin = poseOf(q.mesh);
        if (t.origin && origin && sameShape(t.origin.source, origin.source)) pose = origin.pose;
        else if (t.origin || origin || !sameShape(t.part.mesh, q.mesh)) reshaped.add(t);
        if (!restyled.has(t) && lookOf(q) !== t.look) restyled.add(t);
      }
      t.matrices.push(matrix);
      t.poses.push(pose);
    }
    for (const [key, q] of here) if (!tracks.has(key)) begin(key, q, k);
  }

  const all = [...tracks.values()];
  if (reshaped.size) notes.push(shapeNote([...new Set([...reshaped].map((t) => t.part.name?.trim() || 'Part'))]));
  if (restyled.size) notes.push('Colours or Material settings change over time; the file has them as they are at the start.');
  const moving = all.map((t) => ({ place: changes(placement(t).slice(0, 2)), pose: changes(posing(t)), shown: t.shown.some((v) => !v) }));
  const parts = all.map((t) => t.part);
  if (!moving.some((m) => m.place || m.pose || m.shown)) return { motion: null, parts, notes };

  if (closes) {
    times.push(end);
    for (const t of all) {
      const place = jumps(placement(t)) ? t.matrices.length - 1 : 0;
      const pose = jumps(posing(t)) ? t.poses.length - 1 : 0;
      t.matrices.push(t.matrices[place]);
      t.shown.push(t.shown[place]);
      t.poses.push(t.poses[pose]);
    }
  }
  return {
    motion: {
      times,
      parts: all.map((t, i) => ({
        matrices: moving[i].place ? t.matrices : null,
        poses: moving[i].pose ? t.poses : null,
        shown: moving[i].shown ? t.shown : null,
      })),
      notes,
    },
    parts,
    notes,
  };
}
